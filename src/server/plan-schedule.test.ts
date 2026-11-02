import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { eventTimes } from "../shared/calendar.js";
import { openDatabase, type AppDatabase } from "./db.js";
import { postPlan } from "./plan-schedule.js";
import { calendarEvents, deals } from "./schema.js";

const opened: { dir: string; db: AppDatabase }[] = [];

function testApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-plan-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  const app = new Hono();
  app.post("/api/deals/:id/plan", (c) => postPlan(c, db, (deal, action, date, time, uid) => {
    const times = eventTimes(date, time);
    if (!times) return null;
    const existing = uid
      ? db.select().from(calendarEvents).where(and(eq(calendarEvents.uid, uid), eq(calendarEvents.dealId, deal.id))).get()
      : undefined;
    if (existing) {
      db.update(calendarEvents).set({ action, dtstart: times.dtstart, dtend: times.dtend, status: "CONFIRMED" }).where(eq(calendarEvents.uid, existing.uid)).run();
    } else {
      db.insert(calendarEvents).values({
        uid: uid || `plan:${deal.id}:new`,
        dealId: deal.id,
        action,
        summary: action,
        description: "",
        dtstart: times.dtstart,
        dtend: times.dtend,
        status: "CONFIRMED",
        sequence: 0,
        createdAt: "2026-11-02T08:00:00.000Z",
        updatedAt: "2026-11-02T08:00:00.000Z",
      }).run();
    }
    return true;
  }, (id) => ({ id })));
  return { app, db };
}

function lead(db: AppDatabase, id: string, stage: string, action = "CONTACT") {
  const stamp = "2026-11-01T08:00:00.000Z";
  db.insert(deals).values({ id, name: "Ada Beispiel", stage, createdAt: stamp, updatedAt: stamp }).run();
  db.insert(calendarEvents).values({
    uid: `${id}-plan`,
    dealId: id,
    action,
    summary: action,
    description: "",
    dtstart: "2026-11-06T09:00:00",
    dtend: "2026-11-06T09:30:00",
    status: "CONFIRMED",
    sequence: 0,
    createdAt: stamp,
    updatedAt: stamp,
  }).run();
}

function post(app: Hono, id: string, body: Record<string, unknown>) {
  return app.request(`/api/deals/${id}/plan`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("trial planning", () => {
  it("rejects a new trial action outside the offer stage", async () => {
    const { app, db } = testApp();
    for (const stage of ["NEW", "QUAL", "PROBE", "DECIDE"]) {
      lead(db, stage.toLowerCase(), stage);
      const response = await post(app, stage.toLowerCase(), { action: "TRIAL", date: "2026-11-20", time: "10:00" });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Probestellung erst im Angebot" });
      expect(db.select().from(calendarEvents).where(eq(calendarEvents.dealId, stage.toLowerCase())).all().map((plan) => plan.action)).toEqual(["CONTACT"]);
    }
  });

  it("schedules a new trial action from the offer stage", async () => {
    const { app, db } = testApp();
    lead(db, "offer", "OFFER");
    const response = await post(app, "offer", { action: "TRIAL", date: "2026-11-20", time: "10:00" });
    expect(response.status).toBe(200);
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "offer")).all().some((plan) => plan.action === "TRIAL" && plan.dtstart === "2026-11-20T10:00:00")).toBe(true);
  });

  it("keeps an existing trial action editable after the lead leaves the offer stage", async () => {
    const { app, db } = testApp();
    lead(db, "later", "PROBE", "TRIAL");
    const edited = await post(app, "later", { action: "TRIAL", date: "2026-11-21", time: "15:00", uid: "later-plan" });
    expect(edited.status).toBe(200);
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.uid, "later-plan")).get()).toMatchObject({
      action: "TRIAL",
      status: "CONFIRMED",
      dtstart: "2026-11-21T15:00:00",
    });
  });

  it("does not turn another action into a trial outside the offer stage", async () => {
    const { app, db } = testApp();
    lead(db, "probe", "PROBE");
    const response = await post(app, "probe", { action: "TRIAL", date: "2026-11-21", time: "15:00", uid: "probe-plan" });
    expect(response.status).toBe(400);
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.uid, "probe-plan")).get()).toMatchObject({
      action: "CONTACT",
      dtstart: "2026-11-06T09:00:00",
    });
  });
});
