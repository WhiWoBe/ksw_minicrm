import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type AppDatabase } from "./db.js";
import { calendarEvents, dealItems, dealProducts, deals, devicePresets, documents, logEntries, salesProcesses } from "./schema.js";
import { registerContactRoutes } from "./contact.js";

const opened: { dir: string; db: AppDatabase }[] = [];

function testApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-contact-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  const app = new Hono();
  registerContactRoutes(app, db, (id) => db.select().from(deals).where(eq(deals.id, id)).get(), path.join(dir, "files"));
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
  return app.request(`/api/deals/${id}/plan/done`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ uid: `${id}-plan`, note: "Gespräch notiert", ...body }),
  });
}

function snapshot(db: AppDatabase, id: string) {
  const row = db.select().from(deals).where(eq(deals.id, id)).get();
  const plans = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, id)).all();
  const logs = db.select().from(logEntries).where(eq(logEntries.dealId, id)).all();
  const processes = db.select().from(salesProcesses).where(eq(salesProcesses.dealId, id)).all();
  return {
    stage: row?.stage,
    chance: row?.chance,
    qualified: row?.qualified,
    docOffer: row?.docOffer,
    nextDate: row?.nextDate,
    probeAt: row?.probeAt,
    deviceSource: row?.deviceSource,
    plans: plans.map((plan) => ({ status: plan.status, dtstart: plan.dtstart })),
    logs: logs.map((entry) => ({ kind: entry.kind, body: entry.body })),
    processes: processes.map((process) => process.status),
  };
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("contact documentation", () => {
  it("records a planned contact and replaces the calendar action", async () => {
    const { app, db } = testApp();
    lead(db, { id: "stay", stage: "QUAL" });
    const response = await post(app, "stay", {
      outcome: "reached",
      next: "stay",
      followUp: { action: "WAIT", date: "2026-11-20", time: "10:15" },
    });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "stay");
    expect(saved.stage).toBe("QUAL");
    expect(saved.logs).toEqual([{ kind: "outcome", body: "Erreicht: Gespräch notiert" }]);
    expect(saved.plans.map((plan) => plan.status).sort()).toEqual(["CANCELLED", "CONFIRMED"]);
    expect(saved.nextDate).toBe("2026-11-20");
    expect(saved.plans.find((plan) => plan.status === "CONFIRMED")?.dtstart).toBe("2026-11-20T10:15:00");
  });

  it("keeps mailbox in the stage and requires a follow-up date", async () => {
    const { app, db } = testApp();
    lead(db, { id: "mail", stage: "QUAL" });
    const before = snapshot(db, "mail");
    const missing = await post(app, "mail", { outcome: "mailbox", next: "stay" });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "Folgeaktion braucht ein Datum" });
    expect(snapshot(db, "mail")).toEqual(before);
    const advanced = await post(app, "mail", { outcome: "mailbox", next: "advance", followUp: { date: "2026-11-20" } });
    expect(advanced.status).toBe(400);
    expect(snapshot(db, "mail")).toEqual(before);
    const saved = await post(app, "mail", { outcome: "mailbox", next: "stay", followUp: { date: "2026-11-21", time: "09:00" } });
    expect(saved.status).toBe(200);
    expect(snapshot(db, "mail").stage).toBe("QUAL");
    expect(snapshot(db, "mail").logs[0]?.body).toBe("Mailbox: Gespräch notiert");
    expect(snapshot(db, "mail").nextDate).toBe("2026-11-21");
  });

  it("keeps a callback in the stage with a follow-up", async () => {
    const { app, db } = testApp();
    lead(db, { id: "call", stage: "OFFER" });
    const response = await post(app, "call", { outcome: "callback", next: "stay", followUp: { date: "2026-11-18", time: "08:30" } });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "call");
    expect(saved.stage).toBe("OFFER");
    expect(saved.logs[0]?.body).toBe("Rückruf vereinbart: Gespräch notiert");
    expect(saved.nextDate).toBe("2026-11-18");
  });

  it("moves an accepted offer or trial to decide at 90 percent", async () => {
    const { app, db } = testApp();
    lead(db, { id: "offer", stage: "OFFER" });
    lead(db, { id: "probe", stage: "PROBE", probeAt: "2026-11-12T09:00:00", deviceSource: "stock" });
    lead(db, { id: "early", stage: "QUAL" });
    const offer = await post(app, "offer", { outcome: "accepted", next: "advance" });
    const probe = await post(app, "probe", { outcome: "accepted", next: "advance" });
    const before = snapshot(db, "early");
    const early = await post(app, "early", { outcome: "accepted", next: "advance" });
    expect(offer.status).toBe(200);
    expect(probe.status).toBe(200);
    expect(snapshot(db, "offer")).toMatchObject({ stage: "DECIDE", chance: 90 });
    expect(snapshot(db, "probe")).toMatchObject({ stage: "DECIDE", chance: 90 });
    expect(early.status).toBe(400);
    expect(snapshot(db, "early")).toEqual(before);
  });

  it("records no interest as a loss and rejects a missing reason", async () => {
    const { app, db } = testApp();
    lead(db, { id: "loss", stage: "QUAL" });
    const before = snapshot(db, "loss");
    const missing = await post(app, "loss", { outcome: "declined", next: "lost" });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "Grund fehlt" });
    expect(snapshot(db, "loss")).toEqual(before);
    const saved = await post(app, "loss", { outcome: "declined", next: "lost", lossReason: "Zu teuer" });
    expect(saved.status).toBe(200);
    const after = snapshot(db, "loss");
    expect(after.stage).toBe("NOSALE");
    expect(after.logs.map((entry) => entry.kind)).toEqual(["outcome", "stage", "loss"]);
    expect(after.logs[2]?.body).toBe("Zu teuer");
    expect(after.processes).toEqual(["loss"]);
    expect(after.plans.every((plan) => plan.status === "CANCELLED")).toBe(true);
  });

  it("sells only with a signed offer and leaves the lead unchanged otherwise", async () => {
    const { app, db } = testApp();
    lead(db, { id: "decide", stage: "DECIDE" });
    lead(db, { id: "fresh", stage: "NEW" });
    const before = snapshot(db, "decide");
    const unsigned = await post(app, "decide", { outcome: "reached", next: "sold", signed: false });
    expect(unsigned.status).toBe(400);
    expect(await unsigned.json()).toEqual({ error: "Unterschriebenes Angebot fehlt" });
    expect(snapshot(db, "decide")).toEqual(before);
    const freshBefore = snapshot(db, "fresh");
    const tooEarly = await post(app, "fresh", { outcome: "reached", next: "sold", signed: true });
    expect(tooEarly.status).toBe(400);
    expect(snapshot(db, "fresh")).toEqual(freshBefore);
    const sold = await post(app, "decide", { outcome: "reached", next: "sold", signed: true });
    expect(sold.status).toBe(200);
    expect(snapshot(db, "decide")).toMatchObject({ stage: "SALE", docOffer: 1, processes: ["sale"] });
  });

  it("advances only to the next stage the lead can reach", async () => {
    const { app, db } = testApp();
    lead(db, { id: "new", stage: "NEW", qualified: 0 });
    lead(db, { id: "bare", stage: "QUAL" });
    lead(db, { id: "ready", stage: "QUAL" });
    device(db, "ready");
    const moved = await post(app, "new", { outcome: "reached", next: "advance" });
    expect(moved.status).toBe(200);
    expect(snapshot(db, "new")).toMatchObject({ stage: "QUAL", qualified: 1 });
    const before = snapshot(db, "bare");
    const blocked = await post(app, "bare", { outcome: "reached", next: "advance" });
    expect(blocked.status).toBe(400);
    expect(snapshot(db, "bare")).toEqual(before);
    const offered = await post(app, "ready", { outcome: "reached", next: "advance" });
    expect(offered.status).toBe(200);
    expect(snapshot(db, "ready").stage).toBe("OFFER");
  });

  it("records an unplanned contact without cancelling a calendar action", async () => {
    const { app, db } = testApp();
    lead(db, { id: "open", stage: "QUAL" });
    const response = await post(app, "open", {
      uid: "",
      outcome: "reached",
      next: "stay",
      followUp: { date: "2026-11-22", time: "11:00" },
    });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "open");
    expect(saved.stage).toBe("QUAL");
    expect(saved.logs).toEqual([{ kind: "outcome", body: "Erreicht: Gespräch notiert" }]);
    expect(saved.plans.find((plan) => plan.dtstart === "2026-11-06T09:00:00")?.status).toBe("CONFIRMED");
    expect(saved.plans.filter((plan) => plan.status === "CONFIRMED")).toHaveLength(2);
    expect(saved.nextDate).toBe("2026-11-06");
  });

  it("moves an offer into a trial and completes the planned action", async () => {
    const { app, db } = testApp();
    lead(db, { id: "trial", stage: "OFFER" });
    preset(db, "device-1", "Gerät Beispiel", 20000);
    const response = await post(app, "trial", {
      outcome: "trial",
      next: "trial",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "stock" },
    });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "trial");
    expect(saved).toMatchObject({ stage: "PROBE", probeAt: "2026-11-19T14:30:00", deviceSource: "stock" });
    expect(saved.logs).toEqual([
      { kind: "outcome", body: "Probestellung vereinbart: 19.11.2026 14:30 · Gerät Beispiel · Eigenes Lager. Gespräch notiert" },
      { kind: "stage", body: "OFFER → PROBE" },
    ]);
    const plans = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "trial")).all();
    expect(plans.find((plan) => plan.uid === "trial-plan")?.status).toBe("CANCELLED");
    expect(plans.find((plan) => plan.uid === "plan:trial:probe")).toMatchObject({
      status: "CONFIRMED",
      summary: "Probestellung: Ada Beispiel",
      dtstart: "2026-11-19T14:30:00",
    });
    expect(db.select().from(dealProducts).where(eq(dealProducts.dealId, "trial")).get()?.devicePresetId).toBe("device-1");
  });

  it("keeps a mailbox on a planned trial in the offer stage and reschedules that action", async () => {
    const { app, db } = testApp();
    lead(db, { id: "again", stage: "OFFER" });
    db.update(calendarEvents).set({ action: "TRIAL", summary: "Probestellung vereinbaren: Ada Beispiel" }).where(eq(calendarEvents.uid, "again-plan")).run();
    const response = await post(app, "again", {
      outcome: "mailbox",
      next: "stay",
      followUp: { action: "TRIAL", date: "2026-11-21", time: "11:30" },
    });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "again");
    expect(saved.stage).toBe("OFFER");
    expect(saved.probeAt ?? null).toBeNull();
    expect(saved.logs[0]?.body).toBe("Mailbox: Gespräch notiert");
    const plans = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "again")).all();
    expect(plans.find((plan) => plan.uid === "again-plan")?.status).toBe("CANCELLED");
    expect(plans.find((plan) => plan.status === "CONFIRMED")).toMatchObject({ action: "TRIAL", dtstart: "2026-11-21T11:30:00" });
    lead(db, { id: "later", stage: "OFFER" });
    db.update(calendarEvents).set({ action: "TRIAL" }).where(eq(calendarEvents.uid, "later-plan")).run();
    const callback = await post(app, "later", {
      outcome: "callback",
      next: "stay",
      followUp: { action: "TRIAL", date: "2026-11-22", time: "08:15" },
    });
    expect(callback.status).toBe(200);
    expect(snapshot(db, "later").stage).toBe("OFFER");
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "later")).all().find((plan) => plan.status === "CONFIRMED")).toMatchObject({
      action: "TRIAL",
      dtstart: "2026-11-22T08:15:00",
    });
  });

  it("completes a trial without a note and keeps the history line clean", async () => {
    const { app, db } = testApp();
    lead(db, { id: "quiet", stage: "OFFER" });
    db.update(calendarEvents).set({ action: "TRIAL" }).where(eq(calendarEvents.uid, "quiet-plan")).run();
    preset(db, "device-1", "Gerät Beispiel", 20000);
    const response = await post(app, "quiet", {
      outcome: "trial",
      next: "trial",
      note: "  ",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "delivery" },
    });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "quiet");
    expect(saved.stage).toBe("PROBE");
    expect(saved.logs).toEqual([
      { kind: "outcome", body: "Probestellung vereinbart: 19.11.2026 14:30 · Gerät Beispiel · Lieferung" },
      { kind: "stage", body: "OFFER → PROBE" },
    ]);
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.uid, "quiet-plan")).get()?.status).toBe("CANCELLED");
  });

  it("rejects a new trial follow-up outside the offer stage", async () => {
    const { app, db } = testApp();
    lead(db, { id: "early", stage: "QUAL" });
    const before = snapshot(db, "early");
    const response = await post(app, "early", {
      outcome: "mailbox",
      next: "stay",
      followUp: { action: "TRIAL", date: "2026-11-21", time: "11:30" },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Probestellung erst im Angebot" });
    expect(snapshot(db, "early")).toEqual(before);
  });

  it("rejects a trial with missing fields and leaves the lead unchanged", async () => {
    const { app, db } = testApp();
    lead(db, { id: "gap", stage: "OFFER" });
    const before = snapshot(db, "gap");
    const bodies = [
      { date: "", time: "14:30", devicePresetId: "device-1", source: "stock" },
      { date: "2026-11-19", time: "", devicePresetId: "device-1", source: "stock" },
      { date: "2026-11-19", time: "14:30", devicePresetId: "", source: "stock" },
      { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "later" },
    ];
    for (const trial of bodies) {
      const response = await post(app, "gap", { outcome: "trial", next: "trial", note: "", trial });
      expect(response.status).toBe(400);
      expect(snapshot(db, "gap")).toEqual(before);
    }
  });

  it("rejects an unknown trial device without changing the lead", async () => {
    const { app, db } = testApp();
    lead(db, { id: "unknown", stage: "OFFER" });
    device(db, "unknown");
    const before = snapshot(db, "unknown");
    const response = await post(app, "unknown", {
      outcome: "trial",
      next: "trial",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "missing", source: "stock" },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Gerät nicht gefunden" });
    expect(snapshot(db, "unknown")).toEqual(before);
  });

  it("keeps the current device and synchronizes its offer and documents", async () => {
    const { app, db, dir } = testApp();
    lead(db, { id: "same", stage: "OFFER" });
    preset(db, "device-1", "Gerät Beispiel", 20000);
    device(db, "same");
    offerLine(db, "same", "device-1", "Alt", 1);
    presetFile(dir, db, "device-1", "handbuch.txt");
    const response = await post(app, "same", {
      outcome: "trial",
      next: "trial",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "delivery" },
    });
    expect(response.status).toBe(200);
    expect(db.select().from(dealProducts).where(eq(dealProducts.dealId, "same")).get()?.devicePresetId).toBe("device-1");
    expect(db.select().from(dealItems).where(eq(dealItems.dealId, "same")).get()).toMatchObject({
      devicePresetId: "device-1",
      name: "Gerät Beispiel",
      listGross: 20000,
      offerGross: 20000,
      productSlotId: "same-product",
    });
    const copies = db.select().from(documents).where(eq(documents.ownerId, "same")).all();
    expect(copies.map((row) => row.sourceId)).toEqual(["device-1-doc"]);
  });

  it("switches the trial device and synchronizes the offer and documents", async () => {
    const { app, db, dir } = testApp();
    lead(db, { id: "swap", stage: "OFFER" });
    preset(db, "device-1", "Gerät Beispiel", 20000);
    preset(db, "device-2", "Anderes Gerät", 34000);
    device(db, "swap", "device-1");
    offerLine(db, "swap", "device-1", "Gerät Beispiel", 20000);
    presetFile(dir, db, "device-1", "alt.txt");
    presetFile(dir, db, "device-2", "neu.txt");
    db.insert(documents).values({
      id: "copied-old",
      ownerKind: "deal",
      ownerId: "swap",
      name: "alt.txt",
      mime: "text/plain",
      sourceId: "device-1-doc",
      sort: 1,
    }).run();
    fs.copyFileSync(path.join(dir, "files", "device-1-doc"), path.join(dir, "files", "copied-old"));
    const response = await post(app, "swap", {
      outcome: "trial",
      next: "trial",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-2", source: "stock" },
    });
    expect(response.status).toBe(200);
    expect(db.select().from(dealProducts).where(eq(dealProducts.dealId, "swap")).get()?.devicePresetId).toBe("device-2");
    expect(db.select().from(deals).where(eq(deals.id, "swap")).get()?.devicePresetId).toBe("device-2");
    expect(db.select().from(dealItems).where(eq(dealItems.dealId, "swap")).get()).toMatchObject({
      devicePresetId: "device-2",
      name: "Anderes Gerät",
      listGross: 34000,
      offerGross: 34000,
    });
    const copies = db.select().from(documents).where(eq(documents.ownerId, "swap")).all();
    expect(copies.map((row) => row.sourceId)).toEqual(["device-2-doc"]);
    expect(copies.some((row) => row.id === "copied-old")).toBe(false);
  });

  it("rolls a trial device change back when the transaction fails", async () => {
    const { app, db, dir } = testApp();
    lead(db, { id: "back", stage: "OFFER" });
    preset(db, "device-1", "Gerät Beispiel", 20000);
    preset(db, "device-2", "Anderes Gerät", 34000);
    device(db, "back", "device-1");
    offerLine(db, "back", "device-1", "Gerät Beispiel", 20000);
    presetFile(dir, db, "device-2", "neu.txt");
    const before = {
      ...snapshot(db, "back"),
      product: db.select().from(dealProducts).where(eq(dealProducts.dealId, "back")).get()?.devicePresetId,
      item: db.select().from(dealItems).where(eq(dealItems.dealId, "back")).get()?.devicePresetId,
      documents: db.select().from(documents).where(eq(documents.ownerId, "back")).all().length,
    };
    db.$client.exec("CREATE TRIGGER fail_trial BEFORE UPDATE ON deals BEGIN SELECT RAISE(ABORT, 'rollback'); END");
    const response = await post(app, "back", {
      outcome: "trial",
      next: "trial",
      trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-2", source: "stock" },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect({
      ...snapshot(db, "back"),
      product: db.select().from(dealProducts).where(eq(dealProducts.dealId, "back")).get()?.devicePresetId,
      item: db.select().from(dealItems).where(eq(dealItems.dealId, "back")).get()?.devicePresetId,
      documents: db.select().from(documents).where(eq(documents.ownerId, "back")).all().length,
    }).toEqual(before);
  });

  it("rolls every contact write back when the transaction fails", async () => {
    const { app, db } = testApp();
    lead(db, { id: "roll", stage: "QUAL" });
    db.$client.exec("CREATE TRIGGER fail_contact BEFORE UPDATE ON deals BEGIN SELECT RAISE(ABORT, 'rollback'); END");
    const before = snapshot(db, "roll");
    const response = await post(app, "roll", {
      outcome: "reached",
      next: "stay",
      followUp: { date: "2026-11-20", time: "09:00" },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(snapshot(db, "roll")).toEqual(before);
  });

  it("rejects a sale before decide and sells from decide with a signed offer", async () => {
    const { app, db } = testApp();
    lead(db, { id: "early-sale", stage: "OFFER" });
    device(db, "early-sale");
    lead(db, { id: "close", stage: "DECIDE" });
    const before = snapshot(db, "early-sale");
    const early = await post(app, "early-sale", { outcome: "reached", next: "sold", signed: true });
    expect(early.status).toBe(400);
    expect(snapshot(db, "early-sale")).toEqual(before);
    const unsigned = await post(app, "close", { outcome: "reached", next: "sold", signed: false });
    expect(unsigned.status).toBe(400);
    expect(snapshot(db, "close").stage).toBe("DECIDE");
    const sold = await post(app, "close", { outcome: "reached", next: "sold", signed: true });
    expect(sold.status).toBe(200);
    expect(snapshot(db, "close")).toMatchObject({ stage: "SALE", docOffer: 1, processes: ["sale"] });
  });

  it("rejects an empty note without changing the lead", async () => {
    const { app, db } = testApp();
    lead(db, { id: "note", stage: "QUAL" });
    const before = snapshot(db, "note");
    const response = await post(app, "note", { outcome: "reached", next: "stay", note: "  ", followUp: { date: "2026-11-20" } });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Notiz fehlt" });
    expect(snapshot(db, "note")).toEqual(before);
  });
});