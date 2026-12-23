import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { eventTimes, isNextAction, planDescription, planSummary } from "../shared/calendar.js";
import { isProgressAction, progressChoices, trialDeviceOut, trialState, type ProgressAction } from "../shared/progress.js";
import { isStage, type Stage } from "../shared/stages.js";
import { saleTransitionError } from "./deal-stage.js";
import type { AppDatabase } from "./db.js";
import { assignProductDevice, type SyncEffects } from "./product-sync.js";
import { calendarEvents, dealProducts, deals, devicePresets, logEntries, salesProcesses } from "./schema.js";

export type ProgressBody = {
  action?: string;
  followUpDate?: string | null;
  note?: string;
  confirmed?: boolean;
  signed?: boolean;
  lossReason?: string;
  uid?: string;
  trial?: { date?: string; time?: string; devicePresetId?: string; source?: string };
};

type Failure = { ok: false; status: 400 | 404; error: string };
type Success = { ok: true };

type SentMail = { filename: string; names: string[] };

export function stagePatchError(stage: string, body: { stage?: unknown; nosaleChoice?: unknown }) {
  if (body.nosaleChoice !== undefined) return "Stufe nur über den Vorgang";
  if (typeof body.stage === "string" && body.stage !== stage) return "Stufe nur über den Vorgang";
  return null;
}

export function verbalPatchError(body: object) {
  if ("verbal" in body) return "Mündliche Zusage nur über den Vorgang";
  return null;
}

function stageBeforeLoss(db: AppDatabase, dealId: string) {
  const logs = db.select().from(logEntries).where(eq(logEntries.dealId, dealId)).all();
  const hit = [...logs].reverse().find((entry) => entry.kind === "stage" && entry.body.endsWith("→ NOSALE"));
  const from = hit?.body.split(" → ")[0] ?? "";
  if (from === "INFO") return "QUAL";
  if (from === "PROC" || from === "TRIAL") return "DECIDE";
  if (from === "OFFER" || from === "PROBE") return "PREP";
  if (from === "NEW" || from === "QUAL" || from === "PREP" || from === "DECIDE" || from === "SALE") return from;
  return "QUAL";
}

function sentNote(nextDate: string, names: string[]) {
  const when = `${nextDate.slice(8, 10)}.${nextDate.slice(5, 7)}.${nextDate.slice(0, 4)}`;
  const files = names.length ? `Dateien: ${names.join(", ")}.` : "Keine Dateien im Postausgang.";
  return `Angebot gesendet. Nächster Termin ${when}. ${files}`;
}

function localStamp(value: string) {
  const [date, time = ""] = value.split("T");
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}${time ? ` ${time.slice(0, 5)}` : ""}`;
}

export function applyProgress(
  db: AppDatabase,
  dealId: string,
  body: ProgressBody,
  fileDirectory: string,
  recordOffer?: (deal: typeof deals.$inferSelect) => SentMail,
): Failure | Success {
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  if (!row) return { ok: false, status: 404, error: "Nicht gefunden" };
  if (!body.action || !isProgressAction(body.action)) return { ok: false, status: 400, error: "Dieser Schritt passt nicht" };
  if (body.action === "accept" && !row.offerSentAt) return { ok: false, status: 400, error: "Angebot nicht versendet" };
  if (body.action === "accept" && trialState(row.trialStatus) === "scheduled") return { ok: false, status: 400, error: "Probestellung läuft noch" };
  if (body.action === "accept" && body.confirmed !== true) return { ok: false, status: 400, error: "Bestätigung fehlt" };
  if (!progressChoices(row).includes(body.action)) return { ok: false, status: 400, error: "Dieser Schritt passt nicht" };
  const action = body.action;
  const followUpDate = body.followUpDate?.trim() ?? "";
  const note = body.note?.trim() ?? "";
  const lossReason = body.lossReason?.trim() ?? "";
  const deviceOut = trialDeviceOut(row);
  if ((action === "offer" || action === "verbal") && !/^\d{4}-\d{2}-\d{2}$/.test(followUpDate)) return { ok: false, status: 400, error: "Nächster Termin fehlt" };
  if (action === "sale" && trialState(row.trialStatus) === "scheduled" && row.docOffer !== 1) return { ok: false, status: 400, error: "Unterschriebenes Angebot fehlt" };
  if (action === "sale" && trialState(row.trialStatus) !== "scheduled") {
    const saleError = saleTransitionError(row.stage, "SALE", body.signed);
    if (saleError) return { ok: false, status: 400, error: saleError };
  }
  if (action === "loss" && !lossReason) return { ok: false, status: 400, error: "Grund fehlt" };

  const products = db.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).all();
  const hasDevice = products.length > 0 && products.every((product) => Boolean(product.devicePresetId));
  if (action === "offer" && !hasDevice) return { ok: false, status: 400, error: "Kein Gerät ausgewählt" };

  const trialDate = body.trial?.date?.trim() ?? "";
  const trialTime = body.trial?.time?.trim() ?? "";
  const trialTimes = action === "trial" ? eventTimes(trialDate, trialTime) : null;
  const trialDevice = body.trial?.devicePresetId?.trim() ?? "";
  const trialSource = body.trial?.source === "stock" || body.trial?.source === "delivery" ? body.trial.source : "";
  if (action === "trial" && !trialTimes) return { ok: false, status: 400, error: "Termin fehlt" };
  if (action === "trial" && !trialDevice) return { ok: false, status: 400, error: "Kein Gerät ausgewählt" };
  if (action === "trial" && !trialSource) return { ok: false, status: 400, error: "Geräteherkunft fehlt" };
  const trialPreset = action === "trial"
    ? db.select().from(devicePresets).where(eq(devicePresets.id, trialDevice)).get()
    : undefined;
  if (action === "trial" && !trialPreset) return { ok: false, status: 400, error: "Gerät nicht gefunden" };

  const uid = body.uid?.trim() ?? "";
  const plan = uid
    ? db.select().from(calendarEvents).where(and(eq(calendarEvents.uid, uid), eq(calendarEvents.dealId, dealId))).get()
    : undefined;
  if (uid && (!plan || plan.status !== "CONFIRMED")) return { ok: false, status: 400, error: "Aktion fehlt" };

  const reopened = stageBeforeLoss(db, dealId);
  const target: Stage = action === "reopen"
    ? (isStage(reopened) ? reopened : "QUAL")
    : action === "restart" ? "NEW"
      : action === "qualify" ? "QUAL"
        : action === "offer" && row.stage === "DECIDE" ? "DECIDE"
        : action === "prepare" || action === "offer" || action === "trial" || action === "completeTrial" || action === "cancelTrial" ? "PREP"
          : action === "revise" || action === "verbal" || action === "accept" ? "DECIDE"
            : action === "loss" && deviceOut ? "DECIDE"
              : action === "sale" ? "SALE"
                : "NOSALE";
  const sent = action === "offer" ? (recordOffer?.(row) ?? { filename: "", names: [] }) : null;
  const stamp = new Date().toISOString();
  const effects: SyncEffects = { deleteFiles: [] };

  db.transaction((tx) => {
    const open = tx.select().from(salesProcesses).where(and(eq(salesProcesses.dealId, dealId), eq(salesProcesses.status, "open"))).get();
    let processId = open?.id ?? "";
    if (!processId) {
      processId = crypto.randomUUID();
      tx.insert(salesProcesses).values({ id: processId, dealId, status: "open", openedAt: stamp, closedAt: null }).run();
    }
    const write = (kind: string, text: string, filePath: string | null = null) => {
      tx.insert(logEntries).values({
        id: crypto.randomUUID(),
        dealId,
        processId,
        kind,
        body: text,
        audioPath: null,
        filePath,
        createdAt: stamp,
      }).run();
    };
    if (action === "revise") write("outcome", "Angebot muss aktualisiert werden");
    if (action === "verbal") {
      const when = `${followUpDate.slice(8, 10)}.${followUpDate.slice(5, 7)}.${followUpDate.slice(0, 4)}`;
      write("outcome", `Mündliche Zusage. Folgetermin ${when}`);
    }
    if (action === "sale" && trialState(row.trialStatus) === "scheduled") write("outcome", "Verkauf");
    if (action === "loss" && deviceOut) write("outcome", "Absage");
    if (action === "pickup") write("outcome", "Abholung abgeschlossen");
    if (action === "accept") write("outcome", note ? `Angebot angenommen: ${note}` : "Angebot angenommen");
    if (action === "completeTrial") write("outcome", note ? `Probestellung abgeschlossen: ${note}` : "Probestellung abgeschlossen");
    if (action === "cancelTrial") write("outcome", note ? `Probestellung abgebrochen: ${note}` : "Probestellung abgebrochen");
    if (action === "trial" && trialTimes && trialPreset) {
      const origin = trialSource === "stock" ? "Eigenes Lager" : "Lieferung";
      const details = [localStamp(trialTimes.dtstart), trialPreset.name, origin].filter(Boolean).join(" · ");
      write("outcome", note ? `Probestellung vereinbart: ${details}. ${note}` : `Probestellung vereinbart: ${details}`);
    }
    if (target !== row.stage) write("stage", `${row.stage} → ${target}`);
    if (action === "loss") write("loss", lossReason);
    if (action === "offer" && sent) write("mail", sentNote(followUpDate, sent.names), sent.filename || null);
    if (action === "sale") tx.update(salesProcesses).set({ status: "sale", closedAt: stamp }).where(eq(salesProcesses.id, processId)).run();
    if (action === "pickup" || (action === "loss" && !deviceOut)) tx.update(salesProcesses).set({ status: "loss", closedAt: stamp }).where(eq(salesProcesses.id, processId)).run();
    if (plan) {
      tx.update(calendarEvents).set({ status: "CANCELLED", sequence: plan.sequence + 1, updatedAt: stamp }).where(eq(calendarEvents.uid, plan.uid)).run();
    }
    if (action === "cancelTrial") {
      const probe = tx.select().from(calendarEvents).where(eq(calendarEvents.uid, `plan:${dealId}:probe`)).get();
      if (probe && probe.status === "CONFIRMED") {
        tx.update(calendarEvents).set({ status: "CANCELLED", sequence: probe.sequence + 1, updatedAt: stamp }).where(eq(calendarEvents.uid, probe.uid)).run();
      }
    }
    if (action === "offer" || action === "verbal") {
      const times = eventTimes(followUpDate, "09:00");
      if (!times) throw new Error("Nächster Termin fehlt");
      tx.insert(calendarEvents).values({
        uid: `plan:${dealId}:${crypto.randomUUID()}`,
        dealId,
        action: "CONTACT",
        summary: planSummary("CONTACT", row.name),
        description: planDescription(row),
        dtstart: times.dtstart,
        dtend: times.dtend,
        status: "CONFIRMED",
        sequence: 0,
        createdAt: stamp,
        updatedAt: stamp,
      }).run();
    }
    if (trialTimes) {
      const probeUid = `plan:${dealId}:probe`;
      const existing = tx.select().from(calendarEvents).where(eq(calendarEvents.uid, probeUid)).get();
      const summary = `Probestellung: ${row.name}`;
      const description = planDescription(row);
      if (existing) {
        tx.update(calendarEvents).set({
          action: "CONTACT",
          summary,
          description,
          dtstart: trialTimes.dtstart,
          dtend: trialTimes.dtend,
          status: "CONFIRMED",
          sequence: existing.sequence + 1,
          updatedAt: stamp,
        }).where(eq(calendarEvents.uid, probeUid)).run();
      } else {
        tx.insert(calendarEvents).values({
          uid: probeUid,
          dealId,
          action: "CONTACT",
          summary,
          description,
          dtstart: trialTimes.dtstart,
          dtend: trialTimes.dtend,
          status: "CONFIRMED",
          sequence: 0,
          createdAt: stamp,
          updatedAt: stamp,
        }).run();
      }
      const slots = tx.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).all();
      const matched = slots.find((product) => product.devicePresetId === trialDevice);
      const empty = slots.find((product) => !product.devicePresetId);
      const slotId = matched?.id ?? empty?.id ?? slots[0]?.id ?? crypto.randomUUID();
      if (!slots.some((product) => product.id === slotId)) {
        tx.insert(dealProducts).values({ id: slotId, dealId, devicePresetId: null, sort: slots.length + 1 }).run();
      }
      const deviceError = assignProductDevice(tx, fileDirectory, dealId, slotId, trialDevice, effects);
      if (deviceError) throw new Error(deviceError);
    }
    const upcoming = tx.select().from(calendarEvents).where(and(eq(calendarEvents.dealId, dealId), eq(calendarEvents.status, "CONFIRMED"))).all()
      .sort((left, right) => left.dtstart.localeCompare(right.dtstart) || left.uid.localeCompare(right.uid))[0];
    tx.update(deals).set({
      stage: target,
      qualified: target === "NEW" ? 0 : target === "QUAL" || target === "PREP" ? 1 : row.qualified,
      chance: action === "accept" || action === "verbal" ? 90 : row.chance,
      docOffer: action === "sale" ? 1 : row.docOffer,
      offerSentAt: action === "offer" ? stamp : action === "restart" ? null : row.offerSentAt,
      offerRevision: action === "revise" ? 1 : action === "offer" || action === "restart" ? 0 : row.offerRevision,
      pickupPending: action === "loss" && deviceOut ? 1 : action === "pickup" || action === "restart" ? 0 : row.pickupPending,
      trialStatus: action === "trial" ? "scheduled" : action === "completeTrial" ? "completed" : action === "cancelTrial" ? "cancelled" : action === "restart" ? "none" : trialState(row.trialStatus),
      trialResolvedAt: action === "completeTrial" || action === "cancelTrial" ? stamp : action === "trial" || action === "restart" ? null : row.trialResolvedAt,
      probeAt: action === "restart" ? null : trialTimes ? trialTimes.dtstart : row.probeAt,
      deviceSource: action === "restart" ? null : trialSource || row.deviceSource,
      devicePresetId: trialDevice || row.devicePresetId,
      nextAction: action === "revise" ? "OFFER" : action === "offer" || action === "verbal" ? "CONTACT" : upcoming && isNextAction(upcoming.action) ? upcoming.action : row.nextAction,
      nextDate: action === "revise" ? null : action === "offer" || action === "verbal" ? followUpDate : upcoming ? upcoming.dtstart.slice(0, 10) : null,
      updatedAt: stamp,
    }).where(eq(deals.id, dealId)).run();
  });
  for (const id of effects.deleteFiles) fs.rmSync(path.join(fileDirectory, id), { force: true });
  return { ok: true };
}
