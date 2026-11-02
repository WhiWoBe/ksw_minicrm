import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { LOOKUP_KINDS, OPEN_STAGES, STAGES } from "../../shared/stages.js";
import { openDatabase, type AppDatabase } from "../db.js";
import { seedIfEmpty } from "../seed.js";
import { registerSettingsRoutes } from "./settings.js";

const opened: { dir: string; db: AppDatabase }[] = [];

function testApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-settings-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  seedIfEmpty(db);
  const app = new Hono();
  registerSettingsRoutes(app, db);
  return app;
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("settings routes", () => {
  it("returns settings, grouped lookups, stages, and open stages", async () => {
    const app = testApp();
    const response = await app.request("/api/meta");
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.settings.vatRate).toBe(0.19);
    expect(body.settings.followUpDays).toBe(7);
    expect(Object.keys(body.lookups)).toEqual([...LOOKUP_KINDS]);
    expect(body.lookups.source.map((row: { name: string }) => row.name)).toContain("Web");
    expect(body.lookups.product.map((row: { name: string }) => row.name)).toContain("Gerät Beispiel");
    expect(body.stages).toEqual([...STAGES]);
    expect(body.openStages).toEqual([...OPEN_STAGES]);
  });

  it("creates and trims a valid lookup", async () => {
    const app = testApp();
    const response = await app.request("/api/lookups/source", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "  Kollege  " }),
    });
    const body = await response.json();
    const listed = await (await app.request("/api/meta")).json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ kind: "source", name: "Kollege", sort: 5 });
    expect(listed.lookups.source.map((row: { name: string }) => row.name)).toContain("Kollege");
  });

  it("rejects an unknown lookup kind", async () => {
    const app = testApp();
    const response = await app.request("/api/lookups/linie", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "A" }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Unbekannte Liste" });
  });

  it("rejects an empty lookup name", async () => {
    const app = testApp();
    const response = await app.request("/api/lookups/source", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "   " }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Name fehlt" });
  });

  it("updates an existing lookup", async () => {
    const app = testApp();
    const response = await app.request("/api/lookups/source-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "  Website  " }),
    });
    const listed = await (await app.request("/api/meta")).json();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(listed.lookups.source.find((row: { id: string }) => row.id === "source-1").name).toBe("Website");
  });

  it("returns 404 when the lookup does not exist", async () => {
    const app = testApp();
    const response = await app.request("/api/lookups/missing", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Weg" }),
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Eintrag nicht gefunden" });
  });

  it("updates valid settings and leaves omitted fields unchanged", async () => {
    const app = testApp();
    const response = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ vatRate: 0.07, followUpDays: 3.6, offerRequestTo: " buero@example.com " }),
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.vatRate).toBe(0.07);
    expect(body.followUpDays).toBe(4);
    expect(body.offerRequestTo).toBe("buero@example.com");
    expect(body.leaseMonths).toBe(60);
    expect(body.leaseResidual).toBe(0.2);
    expect(body.mailBody).toBe("Guten Tag {name},\n\nanbei die Unterlagen.");
  });

  it("rejects NaN and Infinity without storing any of the request", async () => {
    const app = testApp();
    const infinity = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: '{"vatRate":1e309,"offerRequestTo":"nicht@example.com"}',
    });
    const nan = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ leaseRate: "NaN", mailBody: "Nicht speichern" }),
    });
    const saved = await (await app.request("/api/meta")).json();
    expect(infinity.status).toBe(400);
    expect(await infinity.json()).toEqual({ error: "Ungültige Zahl" });
    expect(nan.status).toBe(400);
    expect(await nan.json()).toEqual({ error: "Ungültige Zahl" });
    expect(saved.settings.vatRate).toBe(0.19);
    expect(saved.settings.leaseRate).toBe(0.08);
    expect(saved.settings.offerRequestTo).toBe("");
    expect(saved.settings.mailBody).toBe("Guten Tag {name},\n\nanbei die Unterlagen.");
  });
});
