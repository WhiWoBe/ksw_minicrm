import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type AppDatabase } from "./db.js";
import { saleTransitionError } from "./deal-stage.js";
import { stagePatchError } from "./progress.js";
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
    const body = await c.req.json<{ stage?: string; signed?: boolean; nosaleChoice?: string }>();
    const blocked = stagePatchError(current.stage, body);
    if (blocked) return c.json({ error: blocked }, 400);
    const error = saleTransitionError(current.stage, typeof body.stage === "string" ? body.stage : current.stage, body.signed);
    if (error) return c.json({ error }, 400);
    return c.json({ ok: true, stage: current.stage });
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
    for (const stage of ["NEW", "QUAL", "PREP"]) {
      lead(db, stage, stage);
      const before = snapshot(db, stage);
      const response = await app.request(`/api/deals/${stage}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stage: "SALE", signed: true }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Stufe nur über den Vorgang" });
      expect(snapshot(db, stage)).toEqual(before);
    }
  });

  it("rejects a signed sale patch and keeps the sale rule for the progression service", async () => {
    const { app, db } = testApp();
    lead(db, "ready", "DECIDE");
    const before = snapshot(db, "ready");
    const signed = await app.request("/api/deals/ready", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stage: "SALE", signed: true }),
    });
    expect(signed.status).toBe(400);
    expect(await signed.json()).toEqual({ error: "Stufe nur über den Vorgang" });
    expect(snapshot(db, "ready")).toEqual(before);
    expect(saleTransitionError("DECIDE", "SALE", true)).toBeNull();
    expect(saleTransitionError("PREP", "SALE", true)).toBe("Verkauf erst im Abschluss");
    expect(saleTransitionError("DECIDE", "SALE", false)).toBe("Unterschriebenes Angebot fehlt");
  });
});
