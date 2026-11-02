import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type AppDatabase } from "./db.js";
import { saleTransitionError } from "./deal-stage.js";
import { calendarEvents, deals, logEntries } from "./schema.js";

const opened: { dir: string; db: AppDatabase }[] = [];

function testApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-stage-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  const app = new Hono();
  app.patch("/api/deals/:id", async (c) => {
    const current = db.select().from(deals).where(eq(deals.id, c.req.param("id"))).get();
    if (!current) return c.json({ error: "Nicht gefunden" }, 404);
    const body = await c.req.json<{ stage?: string; signed?: boolean }>();
    const nextStage = typeof body.stage === "string" ? body.stage : current.stage;
    const error = saleTransitionError(current.stage, nextStage, body.signed);
    if (error) return c.json({ error }, 400);
    if (nextStage === "SALE" && current.stage !== "SALE") {
      const stamp = new Date().toISOString();
      db.update(deals).set({ stage: "SALE", docOffer: 1, updatedAt: stamp }).where(eq(deals.id, current.id)).run();
      db.insert(logEntries).values({
        id: crypto.randomUUID(),
        dealId: current.id,
        processId: "process-1",
        kind: "stage",
        body: `${current.stage} → SALE`,
        audioPath: null,
        filePath: null,
        createdAt: stamp,
      }).run();
    }
    return c.json({ ok: true });
  });
  return { app, db };
}

function lead(db: AppDatabase, id: string, stage: string) {
  const stamp = "2026-11-01T08:00:00.000Z";
  db.insert(deals).values({ id, name: "Ada Beispiel", stage, chance: 25, createdAt: stamp, updatedAt: stamp }).run();
  db.insert(calendarEvents).values({
    uid: `${id}-plan`,
    dealId: id,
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
  db.insert(logEntries).values({
    id: `${id}-log`,
    dealId: id,
    processId: "process-1",
    kind: "note",
    body: "Bestehend",
    audioPath: null,
    filePath: null,
    createdAt: stamp,
  }).run();
}

function snapshot(db: AppDatabase, id: string) {
  const row = db.select().from(deals).where(eq(deals.id, id)).get();
  return {
    stage: row?.stage,
    docOffer: row?.docOffer,
    chance: row?.chance,
    plans: db.select().from(calendarEvents).where(eq(calendarEvents.dealId, id)).all().map((plan) => plan.status),
    logs: db.select().from(logEntries).where(eq(logEntries.dealId, id)).all().map((entry) => ({ kind: entry.kind, body: entry.body })),
  };
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("sale transitions", () => {
  it("rejects every sale before decide and leaves the deal unchanged", async () => {
    const { app, db } = testApp();
    for (const stage of ["NEW", "QUAL", "OFFER", "PROBE"]) {
      lead(db, stage, stage);
      const before = snapshot(db, stage);
      const response = await app.request(`/api/deals/${stage}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stage: "SALE", signed: true }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Verkauf erst im Abschluss" });
      expect(snapshot(db, stage)).toEqual(before);
    }
  });

  it("rejects an unsigned sale from decide and accepts a confirmed one", async () => {
    const { app, db } = testApp();
    lead(db, "open", "DECIDE");
    lead(db, "ready", "DECIDE");
    const before = snapshot(db, "open");
    const unsigned = await app.request("/api/deals/open", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stage: "SALE" }),
    });
    expect(unsigned.status).toBe(400);
    expect(await unsigned.json()).toEqual({ error: "Unterschriebenes Angebot fehlt" });
    expect(snapshot(db, "open")).toEqual(before);
    const signed = await app.request("/api/deals/ready", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stage: "SALE", signed: true }),
    });
    expect(signed.status).toBe(200);
    expect(snapshot(db, "ready")).toMatchObject({
      stage: "SALE",
      docOffer: 1,
      plans: ["CONFIRMED"],
      logs: [
        { kind: "note", body: "Bestehend" },
        { kind: "stage", body: "DECIDE → SALE" },
      ],
    });
  });
});
