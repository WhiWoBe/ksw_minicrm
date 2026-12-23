import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { nextProgressLabel, progressActionForTarget, progressChoices } from "../shared/progress.js";
import { verbalCommitmentFromLogs } from "../shared/verbal.js";
import { migratePrepStages, openDatabase, type AppDatabase } from "./db.js";
import { applyProgress, stagePatchError, verbalPatchError } from "./progress.js";
import { calendarEvents, dealItems, dealProducts, deals, devicePresets, documents, logEntries, salesProcesses } from "./schema.js";

const opened: { dir: string; db: AppDatabase }[] = [];

function testApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-progress-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  const app = new Hono();
  app.post("/api/deals/:id/progress", async (c) => {
    const id = c.req.param("id") ?? "";
    const result = applyProgress(db, id, await c.req.json(), path.join(dir, "files"), () => ({ filename: "out.eml", names: ["Angebot.pdf"] }));
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ ok: true });
  });
  app.patch("/api/deals/:id", async (c) => {
    const current = db.select().from(deals).where(eq(deals.id, c.req.param("id") ?? "")).get();
    if (!current) return c.json({ error: "Nicht gefunden" }, 404);
    const body = await c.req.json<{ stage?: string; nosaleChoice?: string; signed?: boolean; verbal?: unknown; chance?: number | null }>();
    const verbalBlocked = verbalPatchError(body);
    if (verbalBlocked) return c.json({ error: verbalBlocked }, 400);
    const blocked = stagePatchError(current.stage, body);
    if (blocked) return c.json({ error: blocked }, 400);
    if (body.chance !== undefined) db.update(deals).set({ chance: body.chance }).where(eq(deals.id, current.id)).run();
    return c.json({ ok: true, stage: current.stage });
  });
  return { app, db, dir };
}

function lead(db: AppDatabase, values: Partial<typeof deals.$inferInsert> & { id: string; stage: string }) {
  const stamp = "2026-11-01T08:00:00.000Z";
  db.insert(deals).values({
    name: "Ada Beispiel",
    qualified: values.stage === "NEW" ? 0 : 1,
    nextAction: "CONTACT",
    nextDate: "2026-11-06",
    chance: 25,
    createdAt: stamp,
    updatedAt: stamp,
    ...values,
  }).run();
  db.insert(calendarEvents).values({
    uid: `${values.id}-plan`,
    dealId: values.id,
    action: "CONTACT",
    summary: "Kontakt: Ada Beispiel",
    description: "",
    dtstart: "2026-11-06T09:00:00",
    dtend: "2026-11-06T09:30:00",
    status: "CONFIRMED",
    sequence: 0,
    createdAt: stamp,
    updatedAt: stamp,
  }).run();
}

function device(db: AppDatabase, dealId: string, presetId = "device-1") {
  db.insert(dealProducts).values({ id: `${dealId}-product`, dealId, devicePresetId: presetId, sort: 1 }).run();
}

function preset(db: AppDatabase, id: string, name: string, listPrice: number) {
  db.insert(devicePresets).values({ id, name, listPrice, purchaseNet: 1000, sort: 1 }).run();
}

function offerLine(db: AppDatabase, dealId: string, presetId: string, name: string, price: number) {
  db.insert(dealItems).values({
    id: `${dealId}-item`,
    dealId,
    priceItemId: null,
    kind: "device",
    name,
    purchaseNet: 1000,
    accessoryAmount: 0,
    listGross: price,
    saleGross: null,
    devicePresetId: presetId,
    productSlotId: `${dealId}-product`,
    offerGross: price,
    sort: 1,
  }).run();
}

function presetFile(dir: string, db: AppDatabase, presetId: string, name: string) {
  const id = `${presetId}-doc`;
  fs.mkdirSync(path.join(dir, "files"), { recursive: true });
  fs.writeFileSync(path.join(dir, "files", id), name);
  db.insert(documents).values({
    id,
    ownerKind: "preset",
    ownerId: presetId,
    name,
    mime: "text/plain",
    sourceId: null,
    sort: 1,
  }).run();
}

function post(app: Hono, id: string, body: Record<string, unknown>) {
  return app.request(`/api/deals/${id}/progress`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function snapshot(db: AppDatabase, id: string) {
  const row = db.select().from(deals).where(eq(deals.id, id)).get();
  if (!row) throw new Error(`Vorgang ${id} fehlt`);
  return {
    stage: row.stage,
    chance: row.chance,
    qualified: row.qualified,
    docOffer: row.docOffer,
    nextDate: row.nextDate,
    nextAction: row.nextAction,
    probeAt: row.probeAt,
    offerSentAt: row.offerSentAt ?? null,
    offerRevision: row.offerRevision,
    pickupPending: row.pickupPending,
    trialStatus: row.trialStatus,
    deviceSource: row.deviceSource,
    devicePresetId: row.devicePresetId,
    logs: db.select().from(logEntries).where(eq(logEntries.dealId, id)).all().map((entry) => ({ kind: entry.kind, body: entry.body })),
    processes: db.select().from(salesProcesses).where(eq(salesProcesses.dealId, id)).all().map((process) => process.status),
    plans: db.select().from(calendarEvents).where(eq(calendarEvents.dealId, id)).all().map((plan) => ({ uid: plan.uid, status: plan.status, action: plan.action, dtstart: plan.dtstart, summary: plan.summary })),
  };
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const validBodies: Record<string, Record<string, unknown>> = {
  qualify: {},
  prepare: {},
  offer: { followUpDate: "2026-11-20" },
  trial: { trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "stock" }, note: "Gespräch notiert" },
  completeTrial: {},
  cancelTrial: {},
  accept: { confirmed: true, note: "Passt" },
  sale: { signed: true },
  loss: { lossReason: "Zu teuer" },
  reopen: {},
  restart: {},
};

describe("pipeline progression", () => {
  it("runs an offer-first workflow and an offer-only close", async () => {
    const { app, db } = testApp();
    preset(db, "device-1", "Gerät Beispiel", 20000);
    lead(db, { id: "first", stage: "QUAL" });
    device(db, "first");
    const prepared = await post(app, "first", { action: "prepare" });
    expect(prepared.status).toBe(200);
    expect(snapshot(db, "first")).toMatchObject({ stage: "PREP", offerSentAt: null, trialStatus: "none" });
    expect(progressActionForTarget({ stage: "QUAL" }, "PREP")).toBe("prepare");
    const sent = await post(app, "first", { action: "offer", followUpDate: "2026-11-20" });
    expect(sent.status).toBe(200);
    const offered = snapshot(db, "first");
    expect(offered.stage).toBe("PREP");
    expect(offered.offerSentAt).toBeTruthy();
    expect(offered.trialStatus).toBe("none");
    expect(offered.logs.map((entry) => entry.kind)).toEqual(["stage", "mail"]);
    expect(offered.logs[1]?.body).toContain("Angebot gesendet");
    const closed = await post(app, "first", { action: "accept", confirmed: true });
    expect(closed.status).toBe(200);
    expect(snapshot(db, "first").stage).toBe("DECIDE");
  });

  it("runs a trial before the offer and blocks closing until both allow it", async () => {
    const { app, db, dir } = testApp();
    preset(db, "device-1", "Gerät Beispiel", 20000);
    preset(db, "device-2", "Anderes Gerät", 34000);
    lead(db, { id: "trial", stage: "PREP", offerSentAt: null, trialStatus: "none" });
    device(db, "trial", "device-1");
    offerLine(db, "trial", "device-1", "Alt", 1);
    presetFile(dir, db, "device-2", "neu.txt");
    const early = await post(app, "trial", { action: "accept", confirmed: true });
    expect(early.status).toBe(400);
    expect(await early.json()).toEqual({ error: "Angebot nicht versendet" });
    const scheduled = await post(app, "trial", {
      action: "trial",
      uid: "trial-plan",
      note: "Gespräch notiert",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-2", source: "stock" },
    });
    expect(scheduled.status).toBe(200);
    const saved = snapshot(db, "trial");
    expect(saved).toMatchObject({ stage: "PREP", trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00", deviceSource: "stock", devicePresetId: "device-2" });
    expect(saved.offerSentAt).toBeNull();
    expect(saved.logs[0]).toEqual({ kind: "outcome", body: "Probestellung vereinbart: 19.11.2026 14:30 · Anderes Gerät · Eigenes Lager. Gespräch notiert" });
    expect(saved.logs.some((entry) => entry.kind === "stage")).toBe(false);
    expect(saved.plans.find((plan) => plan.uid === "plan:trial:probe")).toMatchObject({ status: "CONFIRMED", summary: "Probestellung: Ada Beispiel" });
    expect(db.select().from(dealItems).where(eq(dealItems.dealId, "trial")).get()?.devicePresetId).toBe("device-2");
    expect(progressChoices(saved)).toEqual(["revise", "verbal", "sale", "loss"]);
    const sent = await post(app, "trial", { action: "offer", followUpDate: "2026-11-20" });
    expect(sent.status).toBe(400);
    const finished = await post(app, "trial", { action: "completeTrial" });
    expect(finished.status).toBe(400);
    expect(snapshot(db, "trial").stage).toBe("PREP");
    expect(snapshot(db, "trial").trialStatus).toBe("scheduled");
  });

  it("keeps the agreed trial in history when the old cancel step is rejected", async () => {
    const { app, db } = testApp();
    preset(db, "device-1", "Gerät Beispiel", 20000);
    lead(db, { id: "quiet", stage: "PREP", offerSentAt: "2026-11-02T09:00:00.000Z", trialStatus: "none" });
    const response = await post(app, "quiet", {
      action: "trial",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "delivery" },
    });
    expect(response.status).toBe(200);
    expect(snapshot(db, "quiet").logs[0]?.body).toBe("Probestellung vereinbart: 19.11.2026 14:30 · Gerät Beispiel · Lieferung");
    const before = snapshot(db, "quiet");
    const cancelled = await post(app, "quiet", { action: "cancelTrial" });
    expect(cancelled.status).toBe(400);
    expect(snapshot(db, "quiet")).toEqual(before);
  });

  it("rejects skipped stages and missing fields without writing", async () => {
    const { app, db } = testApp();
    preset(db, "device-1", "Gerät Beispiel", 20000);
    lead(db, { id: "offer", stage: "PREP" });
    device(db, "offer");
    lead(db, { id: "bare", stage: "PREP" });
    lead(db, { id: "trial", stage: "PREP" });
    lead(db, { id: "plan", stage: "PREP" });
    lead(db, { id: "ready", stage: "PREP", offerSentAt: "2026-11-02T09:00:00.000Z" });
    lead(db, { id: "sale", stage: "DECIDE" });
    lead(db, { id: "loss", stage: "QUAL" });
    const skips = [
      ["NEW", "offer"],
      ["NEW", "trial"],
      ["PREP", "qualify"],
      ["PREP", "sale"],
      ["SALE", "loss"],
    ] as const;
    for (const [stage, action] of skips) {
      const id = `skip-${stage}-${action}`;
      lead(db, { id, stage, offerSentAt: stage === "PREP" ? "2026-11-02T09:00:00.000Z" : null });
      const before = snapshot(db, id);
      const response = await post(app, id, { action, ...validBodies[action] });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Dieser Schritt passt nicht" });
      expect(snapshot(db, id)).toEqual(before);
    }
    const cases: [string, Record<string, unknown>, string][] = [
      ["offer", { action: "offer" }, "Nächster Termin fehlt"],
      ["bare", { action: "offer", followUpDate: "2026-11-20" }, "Kein Gerät ausgewählt"],
      ["trial", { action: "trial", trial: { date: "", time: "14:30", devicePresetId: "device-1", source: "stock" } }, "Termin fehlt"],
      ["trial", { action: "trial", trial: { date: "2026-11-19", time: "14:30", devicePresetId: "", source: "stock" } }, "Kein Gerät ausgewählt"],
      ["trial", { action: "trial", trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "later" } }, "Geräteherkunft fehlt"],
      ["trial", { action: "trial", trial: { date: "2026-11-19", time: "14:30", devicePresetId: "missing", source: "stock" } }, "Gerät nicht gefunden"],
      ["ready", { action: "accept" }, "Bestätigung fehlt"],
      ["sale", { action: "sale" }, "Unterschriebenes Angebot fehlt"],
      ["loss", { action: "loss", lossReason: "  " }, "Grund fehlt"],
      ["plan", { action: "trial", uid: "missing", trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "stock" } }, "Aktion fehlt"],
    ];
    for (const [id, body, error] of cases) {
      const before = snapshot(db, id);
      const response = await post(app, id, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error });
      expect(snapshot(db, id)).toEqual(before);
    }
  });

  it("sells, loses, reopens a preparation loss, and starts a new lead", async () => {
    const { app, db } = testApp();
    lead(db, { id: "sold", stage: "DECIDE", offerSentAt: "2026-11-01T08:00:00.000Z" });
    const sale = await post(app, "sold", { action: "sale", signed: true });
    expect(sale.status).toBe(200);
    expect(snapshot(db, "sold")).toMatchObject({ stage: "SALE", docOffer: 1, processes: ["sale"] });
    lead(db, { id: "lost", stage: "PREP", offerSentAt: "2026-11-01T08:00:00.000Z" });
    const loss = await post(app, "lost", { action: "loss", lossReason: "Zu teuer" });
    expect(loss.status).toBe(200);
    expect(snapshot(db, "lost").stage).toBe("NOSALE");
    lead(db, { id: "back", stage: "NOSALE", qualified: 1, offerSentAt: "2026-11-01T08:00:00.000Z", trialStatus: "completed" });
    db.insert(logEntries).values({
      id: "back-log",
      dealId: "back",
      processId: "closed",
      kind: "stage",
      body: "OFFER → NOSALE",
      audioPath: null,
      filePath: null,
      createdAt: "2026-11-01T08:00:00.000Z",
    }).run();
    const reopened = await post(app, "back", { action: "reopen" });
    expect(reopened.status).toBe(200);
    expect(snapshot(db, "back")).toMatchObject({ stage: "PREP", offerSentAt: "2026-11-01T08:00:00.000Z", trialStatus: "completed" });
    lead(db, { id: "fresh", stage: "NOSALE", offerSentAt: "2026-11-01T08:00:00.000Z", trialStatus: "completed", probeAt: "2026-11-19T14:30:00" });
    const restarted = await post(app, "fresh", { action: "restart" });
    expect(restarted.status).toBe(200);
    expect(snapshot(db, "fresh")).toMatchObject({ stage: "NEW", qualified: 0, offerSentAt: null, trialStatus: "none", probeAt: null });
  });

  it("documents each trial closeout once and gates sale, follow-up, and pickup", async () => {
    const { app, db } = testApp();
    preset(db, "device-1", "Gerät Beispiel", 20000);
    const scheduled = { stage: "PREP", offerSentAt: "2026-11-02T09:00:00.000Z", trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" } as const;

    lead(db, { id: "revise", ...scheduled });
    device(db, "revise");
    expect(nextProgressLabel(scheduled)).toBe("Abschluss dokumentieren");
    const missingDate = await post(app, "revise", { action: "verbal" });
    expect(await missingDate.json()).toEqual({ error: "Nächster Termin fehlt" });
    const revised = await post(app, "revise", { action: "revise" });
    expect(revised.status).toBe(200);
    expect(snapshot(db, "revise")).toMatchObject({ stage: "DECIDE", offerRevision: 1, trialStatus: "scheduled", nextAction: "OFFER", processes: ["open"] });
    expect(nextProgressLabel({ stage: "DECIDE", offerRevision: 1 })).toBe("Angebot erneut senden");
    expect(progressChoices({ stage: "DECIDE", offerRevision: 1, trialStatus: "scheduled", probeAt: scheduled.probeAt })[0]).toBe("offer");
    expect(snapshot(db, "revise").logs.filter((entry) => entry.body === "Angebot muss aktualisiert werden")).toHaveLength(1);
    const resent = await post(app, "revise", { action: "offer", followUpDate: "2026-11-21" });
    expect(resent.status).toBe(200);
    const revisedAgain = snapshot(db, "revise");
    expect(revisedAgain).toMatchObject({ stage: "DECIDE", offerRevision: 0, nextAction: "CONTACT", nextDate: "2026-11-21" });
    expect(revisedAgain.plans.some((plan) => plan.action === "CONTACT" && plan.dtstart.startsWith("2026-11-21") && plan.status === "CONFIRMED")).toBe(true);

    lead(db, { id: "verbal", ...scheduled });
    const verbal = await post(app, "verbal", { action: "verbal", followUpDate: "2026-11-20" });
    expect(verbal.status).toBe(200);
    const promised = snapshot(db, "verbal");
    expect(promised).toMatchObject({ stage: "DECIDE", chance: 90, trialStatus: "scheduled", nextAction: "CONTACT", nextDate: "2026-11-20", processes: ["open"] });
    expect(promised.logs.filter((entry) => entry.body === "Mündliche Zusage. Folgetermin 20.11.2026")).toHaveLength(1);
    expect(promised.plans.some((plan) => plan.action === "CONTACT" && plan.status === "CONFIRMED" && plan.dtstart.startsWith("2026-11-20"))).toBe(true);
    const repeated = await post(app, "verbal", { action: "verbal", followUpDate: "2026-11-22" });
    expect(repeated.status).toBe(400);

    lead(db, { id: "unsigned", ...scheduled, docOffer: 0 });
    const blocked = await post(app, "unsigned", { action: "sale", signed: true });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: "Unterschriebenes Angebot fehlt" });
    expect(snapshot(db, "unsigned").stage).toBe("PREP");
    lead(db, { id: "signed", ...scheduled, docOffer: 1 });
    const sold = await post(app, "signed", { action: "sale" });
    expect(sold.status).toBe(200);
    expect(snapshot(db, "signed")).toMatchObject({ stage: "SALE", docOffer: 1, processes: ["sale"], trialStatus: "scheduled" });
    expect(snapshot(db, "signed").logs.filter((entry) => entry.body === "Verkauf")).toHaveLength(1);

    lead(db, { id: "held", ...scheduled });
    const held = await post(app, "held", { action: "loss", lossReason: "Passt nicht" });
    expect(held.status).toBe(200);
    const waiting = snapshot(db, "held");
    expect(waiting).toMatchObject({ stage: "DECIDE", pickupPending: 1, trialStatus: "scheduled", processes: ["open"] });
    expect(nextProgressLabel({ stage: "DECIDE", pickupPending: 1, trialStatus: "scheduled", probeAt: scheduled.probeAt })).toBe("Abholung organisieren");
    expect(progressChoices({ stage: "DECIDE", pickupPending: 1 })).toEqual(["pickup"]);
    expect(waiting.logs.filter((entry) => entry.body === "Absage")).toHaveLength(1);
    const early = await post(app, "held", { action: "loss", lossReason: "Nochmals" });
    expect(early.status).toBe(400);
    expect(snapshot(db, "held").stage).toBe("DECIDE");
    const picked = await post(app, "held", { action: "pickup" });
    expect(picked.status).toBe(200);
    expect(snapshot(db, "held")).toMatchObject({ stage: "NOSALE", pickupPending: 0, processes: ["loss"] });
    expect(snapshot(db, "held").logs.filter((entry) => entry.body === "Abholung abgeschlossen")).toHaveLength(1);

    lead(db, { id: "plain", stage: "PREP", offerSentAt: "2026-11-02T09:00:00.000Z", trialStatus: "none" });
    const plain = await post(app, "plain", { action: "loss", lossReason: "Kein Bedarf" });
    expect(plain.status).toBe(200);
    expect(snapshot(db, "plain")).toMatchObject({ stage: "NOSALE", pickupPending: 0, processes: ["loss"] });
  });

  it("migrates offer, trial, decide, and sale without inventing a completed trial", () => {
    const { db } = testApp();
    const stamp = "2026-11-01T08:00:00.000Z";
    lead(db, { id: "old-offer", stage: "OFFER", updatedAt: stamp });
    lead(db, { id: "old-probe", stage: "PROBE", probeAt: "2026-11-19T14:30:00", updatedAt: stamp });
    lead(db, { id: "bare-probe", stage: "PROBE", probeAt: null, updatedAt: stamp });
    lead(db, { id: "decide", stage: "DECIDE", offerSentAt: null, updatedAt: stamp });
    lead(db, { id: "sold", stage: "SALE", offerSentAt: null, updatedAt: stamp });
    db.insert(logEntries).values({
      id: "keep-log",
      dealId: "old-offer",
      processId: "closed",
      kind: "stage",
      body: "QUAL → OFFER",
      audioPath: null,
      filePath: null,
      createdAt: stamp,
    }).run();
    const plansBefore = snapshot(db, "old-offer").plans;
    migratePrepStages(db.$client);
    migratePrepStages(db.$client);
    expect(snapshot(db, "old-offer")).toMatchObject({ stage: "PREP", offerSentAt: stamp, trialStatus: "none", plans: plansBefore });
    expect(snapshot(db, "old-offer").logs).toEqual([{ kind: "stage", body: "QUAL → OFFER" }]);
    expect(snapshot(db, "old-probe")).toMatchObject({ stage: "PREP", offerSentAt: stamp, trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" });
    expect(snapshot(db, "bare-probe")).toMatchObject({ stage: "PREP", offerSentAt: stamp, trialStatus: "none" });
    expect(snapshot(db, "decide")).toMatchObject({ stage: "DECIDE", offerSentAt: stamp, trialStatus: "none" });
    expect(snapshot(db, "sold")).toMatchObject({ stage: "SALE", offerSentAt: stamp, trialStatus: "none" });
  });

  it("rolls the transition back when the write fails", async () => {
    const { app, db } = testApp();
    lead(db, { id: "roll", stage: "NEW", qualified: 0 });
    const before = snapshot(db, "roll");
    db.$client.exec("CREATE TRIGGER fail_progress BEFORE UPDATE ON deals BEGIN SELECT RAISE(ABORT, 'rollback'); END");
    const response = await post(app, "roll", { action: "qualify" });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(snapshot(db, "roll")).toEqual(before);
  });

  it("rejects a verbal flag on the generic patch without creating a commitment", async () => {
    const { app, db } = testApp();
    lead(db, { id: "flag", stage: "PREP", chance: 25, trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" });
    const before = snapshot(db, "flag");
    const rejected = await app.request("/api/deals/flag", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verbal: true, chance: 90 }),
    });
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: "Mündliche Zusage nur über den Vorgang" });
    expect(snapshot(db, "flag")).toEqual(before);

    const edited = await app.request("/api/deals/flag", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chance: 90 }),
    });
    expect(edited.status).toBe(200);
    const after = snapshot(db, "flag");
    expect(after.chance).toBe(90);
    expect(after.stage).toBe("PREP");
    expect(after.logs).toEqual(before.logs);
    expect(after.plans).toEqual(before.plans);
    expect(verbalCommitmentFromLogs(after.logs.map((entry) => ({ body: entry.body, createdAt: "" })))).toEqual({ verbalCommitment: false, verbalCommitmentAt: null });
  });

  it("rejects a generic stage patch", async () => {
    const { app, db } = testApp();
    for (const stage of ["NEW", "QUAL", "PREP", "DECIDE", "NOSALE"]) {
      lead(db, { id: stage, stage });
      const before = snapshot(db, stage);
      const response = await app.request(`/api/deals/${stage}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stage: stage === "DECIDE" ? "SALE" : "PREP", signed: true, nosaleChoice: "new" }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Stufe nur über den Vorgang" });
      expect(snapshot(db, stage)).toEqual(before);
    }
  });
});

