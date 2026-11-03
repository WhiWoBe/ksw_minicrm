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

describe("reminder planning", () => {
  it("schedules only a new contact or wait reminder", async () => {
    const { app, db } = testApp();
    lead(db, "prep", "PREP");
    for (const action of ["TRIAL", "OFFER"]) {
      const before = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "prep")).all();
      const response = await post(app, "prep", { action, date: "2026-11-20", time: "10:00" });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Nur Kontakt oder Warten" });
      expect(db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "prep")).all()).toEqual(before);
    }
    const contact = await post(app, "prep", { action: "CONTACT", date: "2026-11-20", time: "10:00", uid: "prep-contact" });
    const wait = await post(app, "prep", { action: "WAIT", date: "2026-11-21", time: "11:00", uid: "prep-wait" });
    expect(contact.status).toBe(200);
    expect(wait.status).toBe(200);
    const planned = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, "prep")).all();
    expect(planned.find((plan) => plan.uid === "prep-contact")).toMatchObject({ action: "CONTACT", dtstart: "2026-11-20T10:00:00" });
    expect(planned.find((plan) => plan.uid === "prep-wait")).toMatchObject({ action: "WAIT", dtstart: "2026-11-21T11:00:00" });
  });

  it("keeps an existing offer or trial action editable", async () => {
    const { app, db } = testApp();
    lead(db, "trial", "DECIDE", "TRIAL");
    lead(db, "offer", "PREP", "OFFER");
    const trial = await post(app, "trial", { action: "TRIAL", date: "2026-11-21", time: "15:00", uid: "trial-plan" });
    const offer = await post(app, "offer", { action: "OFFER", date: "2026-11-22", time: "08:30", uid: "offer-plan" });
    expect(trial.status).toBe(200);
    expect(offer.status).toBe(200);
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.uid, "trial-plan")).get()).toMatchObject({
      action: "TRIAL",
      status: "CONFIRMED",
      dtstart: "2026-11-21T15:00:00",
    });
    expect(db.select().from(calendarEvents).where(eq(calendarEvents.uid, "offer-plan")).get()).toMatchObject({
      action: "OFFER",
      dtstart: "2026-11-22T08:30:00",
    });
  });

  it("does not turn a reminder into an offer or trial", async () => {
    const { app, db } = testApp();
    lead(db, "keep", "PREP");
    for (const action of ["TRIAL", "OFFER"]) {
      const response = await post(app, "keep", { action, date: "2026-11-21", time: "15:00", uid: "keep-plan" });
      expect(response.status).toBe(400);
      expect(db.select().from(calendarEvents).where(eq(calendarEvents.uid, "keep-plan")).get()).toMatchObject({
        action: "CONTACT",
        dtstart: "2026-11-06T09:00:00",
      });
    }
  });
});
