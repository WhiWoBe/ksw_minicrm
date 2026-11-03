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
  registerContactRoutes(app, db, (id) => db.select().from(deals).where(eq(deals.id, id)).get());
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
    lead(db, { id: "call", stage: "PREP" });
    const response = await post(app, "call", { outcome: "callback", next: "stay", followUp: { date: "2026-11-18", time: "08:30" } });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "call");
    expect(saved.stage).toBe("PREP");
    expect(saved.logs[0]?.body).toBe("Rückruf vereinbart: Gespräch notiert");
    expect(saved.nextDate).toBe("2026-11-18");
  });

  it("rejects outcomes that would change the stage", async () => {
    const { app, db } = testApp();
    const bodies = [
      { id: "offer", stage: "PREP", body: { outcome: "accepted", next: "advance" } },
      { id: "loss", stage: "QUAL", body: { outcome: "declined", next: "lost", lossReason: "Zu teuer" } },
      { id: "decide", stage: "DECIDE", body: { outcome: "reached", next: "sold", signed: true } },
      { id: "fresh", stage: "NEW", body: { outcome: "reached", next: "advance" } },
      { id: "trial", stage: "PREP", body: { outcome: "trial", next: "trial", trial: { date: "2026-11-19", time: "14:30", devicePresetId: "device-1", source: "stock" } } },
    ];
    for (const item of bodies) {
      lead(db, { id: item.id, stage: item.stage });
      const before = snapshot(db, item.id);
      const response = await post(app, item.id, item.body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Dieser nächste Schritt passt nicht" });
      expect(snapshot(db, item.id)).toEqual(before);
    }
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

  it("keeps a mailbox on a planned trial and replaces it with a reminder", async () => {
    const { app, db } = testApp();
    lead(db, { id: "again", stage: "PREP" });
    db.update(calendarEvents).set({ action: "TRIAL", summary: "Probestellung vereinbaren: Ada Beispiel" }).where(eq(calendarEvents.uid, "again-plan")).run();
    const blocked = await post(app, "again", {
      outcome: "mailbox",
      next: "stay",
      followUp: { action: "TRIAL", date: "2026-11-21", time: "11:30" },
    });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: "Nur Kontakt oder Warten" });
    expect(snapshot(db, "again").plans.find((plan) => plan.dtstart === "2026-11-06T09:00:00")?.status).toBe("CONFIRMED");
    const response = await post(app, "again", {
      outcome: "mailbox",
      next: "stay",
      followUp: { action: "WAIT", date: "2026-11-21", time: "11:30" },
    });
    expect(response.status).toBe(200);
    const saved = snapshot(db, "again");
    expect(saved.stage).toBe("PREP");
    expect(saved.logs[0]?.body).toBe("Mailbox: Gespräch notiert");
    const plans = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "again")).all();
    expect(plans.find((plan) => plan.uid === "again-plan")?.status).toBe("CANCELLED");
    expect(plans.find((plan) => plan.status === "CONFIRMED")).toMatchObject({ action: "WAIT", dtstart: "2026-11-21T11:30:00" });
  });

  it("rejects a new offer or trial follow-up", async () => {
    const { app, db } = testApp();
    lead(db, { id: "early", stage: "PREP" });
    for (const action of ["TRIAL", "OFFER"]) {
      const before = snapshot(db, "early");
      const response = await post(app, "early", {
        outcome: "mailbox",
        next: "stay",
        followUp: { action, date: "2026-11-21", time: "11:30" },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Nur Kontakt oder Warten" });
      expect(snapshot(db, "early")).toEqual(before);
    }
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