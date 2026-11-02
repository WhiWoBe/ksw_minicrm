import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { eventTimes, isNextAction, planDescription, planSummary } from "../shared/calendar.js";
import {
  contactOptions,
  CONTACT_OUTCOME_LABEL,
  isContactOutcome,
  type ContactLead,
  type ContactNext,
  type ContactOutcome,
} from "../shared/contact.js";
import type { Stage } from "../shared/stages.js";
import { trialScheduleError } from "../shared/form.js";
import { saleTransitionError } from "./deal-stage.js";
import type { AppDatabase } from "./db.js";
import { assignProductDevice, type SyncEffects } from "./product-sync.js";
import { calendarEvents, dealProducts, deals, devicePresets, logEntries, salesProcesses } from "./schema.js";

type ContactBody = {
  uid?: string;
  outcome?: string;
  note?: string;
  next?: string;
  followUp?: { action?: string; date?: string; time?: string };
  lossReason?: string;
  signed?: boolean;
  trial?: { date?: string; time?: string; devicePresetId?: string; source?: string };
};

type Failure = { ok: false; status: 400 | 404; error: string };
type Success = { ok: true };

function leadFacts(db: AppDatabase, dealId: string, stage: string): ContactLead {
  const products = db.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).all();
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  return {
    stage,
    hasDevice: products.length > 0 && products.every((product) => Boolean(product.devicePresetId)),
    probeReady: Boolean(row?.probeAt) && (row?.deviceSource === "stock" || row?.deviceSource === "delivery"),
  };
}

export function documentContact(db: AppDatabase, dealId: string, body: ContactBody, fileDirectory: string): Failure | Success {
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  if (!row) return { ok: false, status: 404, error: "Nicht gefunden" };
  if (!body.outcome || !isContactOutcome(body.outcome)) return { ok: false, status: 400, error: "Ausgang fehlt" };
  const outcome = body.outcome;
  const note = body.note?.trim() ?? "";
  if (outcome !== "trial" && !note) return { ok: false, status: 400, error: "Notiz fehlt" };
  const uid = body.uid?.trim() ?? "";
  const plan = uid
    ? db.select().from(calendarEvents).where(and(eq(calendarEvents.uid, uid), eq(calendarEvents.dealId, dealId))).get()
    : undefined;
  if (uid && (!plan || plan.status !== "CONFIRMED")) return { ok: false, status: 400, error: "Aktion fehlt" };

  const lead = leadFacts(db, dealId, row.stage);
  const options = contactOptions(outcome, lead);
  const next = body.next as ContactNext;
  const choice = options.find((option) => option.next === next);
  if (!choice) return { ok: false, status: 400, error: "Dieser nächste Schritt passt nicht" };

  const followDate = body.followUp?.date?.trim() ?? "";
  const followTime = body.followUp?.time?.trim() || "09:00";
  const followAction = body.followUp?.action && isNextAction(body.followUp.action) ? body.followUp.action : "CONTACT";
  if (choice.next === "stay" && followAction === "TRIAL") {
    const trialError = trialScheduleError(row.stage, followAction);
    if (trialError) return { ok: false, status: 400, error: trialError };
  }
  const followTimes = choice.next === "stay" ? eventTimes(followDate, followTime) : null;
  if (choice.next === "stay" && !followTimes) return { ok: false, status: 400, error: "Folgeaktion braucht ein Datum" };

  const lossReason = body.lossReason?.trim() ?? "";
  if (choice.next === "lost" && !lossReason) return { ok: false, status: 400, error: "Grund fehlt" };
  if (choice.next === "sold") {
    const saleError = saleTransitionError(row.stage, "SALE", body.signed);
    if (saleError) return { ok: false, status: 400, error: saleError };
  }

  const trialDate = body.trial?.date?.trim() ?? "";
  const trialTime = body.trial?.time?.trim() ?? "";
  const trialTimes = choice.next === "trial" ? eventTimes(trialDate, trialTime) : null;
  const trialDevice = body.trial?.devicePresetId?.trim() ?? "";
  const trialSource = body.trial?.source === "stock" || body.trial?.source === "delivery" ? body.trial.source : "";
  if (choice.next === "trial" && !trialTimes) return { ok: false, status: 400, error: "Termin fehlt" };
  if (choice.next === "trial" && !trialDevice) return { ok: false, status: 400, error: "Kein Gerät ausgewählt" };
  if (choice.next === "trial" && !trialSource) return { ok: false, status: 400, error: "Geräteherkunft fehlt" };
  const trialPreset = choice.next === "trial"
    ? db.select().from(devicePresets).where(eq(devicePresets.id, trialDevice)).get()
    : undefined;
  if (choice.next === "trial" && !trialPreset) return { ok: false, status: 400, error: "Gerät nicht gefunden" };

  const target = choice.stage ?? (row.stage as Stage);
  const stamp = new Date().toISOString();
  const label = CONTACT_OUTCOME_LABEL[outcome as ContactOutcome];
  const effects: SyncEffects = { deleteFiles: [] };

  db.transaction((tx) => {
    const open = tx.select().from(salesProcesses).where(and(eq(salesProcesses.dealId, dealId), eq(salesProcesses.status, "open"))).get();
    let processId = open?.id ?? "";
    if (!processId) {
      processId = crypto.randomUUID();
      tx.insert(salesProcesses).values({ id: processId, dealId, status: "open", openedAt: stamp, closedAt: null }).run();
    }
    const write = (kind: string, text: string) => {
      tx.insert(logEntries).values({
        id: crypto.randomUUID(),
        dealId,
        processId,
        kind,
        body: text,
        audioPath: null,
        filePath: null,
        createdAt: stamp,
      }).run();
    };
    const origin = trialSource === "stock" ? "Eigenes Lager" : trialSource === "delivery" ? "Lieferung" : "";
    const when = trialTimes ? localStamp(trialTimes.dtstart) : "";
    const details = [when, trialPreset?.name, origin].filter(Boolean).join(" · ");
    const outcomeBody = choice.next === "trial"
      ? `${label}: ${details}${note ? `. ${note}` : ""}`
      : `${label}: ${note}`;
    write("outcome", outcomeBody);
    if (target !== row.stage) write("stage", `${row.stage} → ${target}`);
    if (choice.next === "lost") write("loss", lossReason);
    if (target === "SALE") {
      tx.update(salesProcesses).set({ status: "sale", closedAt: stamp }).where(eq(salesProcesses.id, processId)).run();
    }
    if (choice.next === "lost") {
      tx.update(salesProcesses).set({ status: "loss", closedAt: stamp }).where(eq(salesProcesses.id, processId)).run();
    }
    if (plan) {
      tx.update(calendarEvents)
        .set({ status: "CANCELLED", sequence: plan.sequence + 1, updatedAt: stamp })
        .where(eq(calendarEvents.uid, plan.uid))
        .run();
    }
    if (trialTimes) {
      const probeUid = `plan:${dealId}:probe`;
      const existing = tx.select().from(calendarEvents).where(eq(calendarEvents.uid, probeUid)).get();
      const summary = `Probestellung: ${row.name}`;
      const description = planDescription(row);
      if (existing) {
        tx.update(calendarEvents)
          .set({
            action: "CONTACT",
            summary,
            description,
            dtstart: trialTimes.dtstart,
            dtend: trialTimes.dtend,
            status: "CONFIRMED",
            sequence: existing.sequence + 1,
            updatedAt: stamp,
          })
          .where(eq(calendarEvents.uid, probeUid))
          .run();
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
      const products = tx.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).all();
      const matched = products.find((product) => product.devicePresetId === trialDevice);
      const empty = products.find((product) => !product.devicePresetId);
      const slotId = matched?.id ?? empty?.id ?? products[0]?.id ?? crypto.randomUUID();
      if (!products.some((product) => product.id === slotId)) {
        tx.insert(dealProducts).values({ id: slotId, dealId, devicePresetId: null, sort: products.length + 1 }).run();
      }
      const deviceError = assignProductDevice(tx, fileDirectory, dealId, slotId, trialDevice, effects);
      if (deviceError) throw new Error(deviceError);
    }
    if (followTimes) {
      tx.insert(calendarEvents).values({
        uid: `plan:${dealId}:${crypto.randomUUID()}`,
        dealId,
        action: followAction,
        summary: planSummary(followAction, row.name),
        description: planDescription(row),
        dtstart: followTimes.dtstart,
        dtend: followTimes.dtend,
        status: "CONFIRMED",
        sequence: 0,
        createdAt: stamp,
        updatedAt: stamp,
      }).run();
    }
    const upcoming = tx.select().from(calendarEvents).where(and(eq(calendarEvents.dealId, dealId), eq(calendarEvents.status, "CONFIRMED"))).all()
      .sort((left, right) => left.dtstart.localeCompare(right.dtstart) || left.uid.localeCompare(right.uid))[0];
    tx.update(deals)
      .set({
        stage: target,
        qualified: target === "NEW" ? 0 : target === "QUAL" ? 1 : row.qualified,
        chance: outcome === "accepted" ? 90 : row.chance,
        docOffer: choice.next === "sold" ? 1 : row.docOffer,
        probeAt: trialTimes ? trialTimes.dtstart : row.probeAt,
        deviceSource: trialSource || row.deviceSource,
        devicePresetId: trialDevice || row.devicePresetId,
        nextAction: upcoming && isNextAction(upcoming.action) ? upcoming.action : row.nextAction,
        nextDate: upcoming ? upcoming.dtstart.slice(0, 10) : null,
        updatedAt: stamp,
      })
      .where(eq(deals.id, dealId))
      .run();
  });
  for (const id of effects.deleteFiles) fs.rmSync(path.join(fileDirectory, id), { force: true });
  return { ok: true };
}

function localStamp(value: string) {
  const [date, time = ""] = value.split("T");
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}${time ? ` ${time.slice(0, 5)}` : ""}`;
}

export function registerContactRoutes(app: Hono, db: AppDatabase, present: (dealId: string) => unknown, fileDirectory: string) {
  app.post("/api/deals/:id/plan/done", async (c) => {
    const result = documentContact(db, c.req.param("id"), await c.req.json<ContactBody>(), fileDirectory);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json(present(c.req.param("id")));
  });
}
