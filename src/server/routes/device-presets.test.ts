import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type AppDatabase } from "../db.js";
import { dealItems, devicePresets, priceItems } from "../schema.js";
import { seedDevicePresets } from "../seed.js";
import { registerDevicePresetRoutes } from "./device-presets.js";

const opened: { dir: string; db: AppDatabase }[] = [];

function testApp(removed: string[] = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-presets-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  seedDevicePresets(db);
  const app = new Hono();
  registerDevicePresetRoutes(app, db, {
    removePresetDocuments(id) {
      removed.push(id);
    },
  });
  return { app, db };
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("device preset routes", () => {
  it("lists presets ordered by sort", async () => {
    const { app, db } = testApp();
    db.insert(devicePresets).values({
      id: "later",
      name: "Später",
      listPrice: 1,
      purchaseNet: 1,
      serviceYearly: 0,
      revisionCost: 0,
      revisionMillion: 1,
      impulses: 2000,
      leaseMonthly: 400,
      sort: 3,
    }).run();
    db.insert(devicePresets).values({
      id: "earlier",
      name: "Früher",
      listPrice: 2,
      purchaseNet: 2,
      serviceYearly: 0,
      revisionCost: 0,
      revisionMillion: 1,
      impulses: 2000,
      leaseMonthly: 400,
      sort: 0,
    }).run();
    const response = await app.request("/api/device-presets");
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.map((row: { id: string }) => row.id)).toEqual(["earlier", "device-1", "later"]);
  });

  it("creates a preset, trims the name, and stores numeric defaults", async () => {
    const { app } = testApp();
    const response = await app.request("/api/device-presets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "  Mobil Beispiel  " }),
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.name).toBe("Mobil Beispiel");
    expect(body.sort).toBe(2);
    expect(body).toMatchObject({
      listPrice: 0,
      purchaseNet: 0,
      serviceYearly: 0,
      revisionCost: 0,
      revisionMillion: 1,
      impulses: 2000,
      leaseMonthly: 400,
    });
    expect(body.id).toEqual(expect.any(String));
  });

  it("rejects an empty preset name", async () => {
    const { app } = testApp();
    const response = await app.request("/api/device-presets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "   " }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Name fehlt" });
  });

  it("updates an existing preset and trims the name", async () => {
    const { app, db } = testApp();
    const response = await app.request("/api/device-presets/device-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "  Kompakt  ", listPrice: 15000, purchaseNet: "7000" }),
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.name).toBe("Kompakt");
    expect(body.listPrice).toBe(15000);
    expect(body.purchaseNet).toBe(7000);
    expect(body.serviceYearly).toBe(500);
    const stored = db.select().from(devicePresets).where(eq(devicePresets.id, "device-1")).get();
    expect(stored?.name).toBe("Kompakt");
    expect(stored?.purchaseNet).toBe(7000);
  });

  it("keeps the current number when numeric input is not finite", async () => {
    const { app } = testApp();
    const response = await app.request("/api/device-presets/device-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        listPrice: "NaN",
        purchaseNet: "Infinity",
        serviceYearly: "nope",
        revisionCost: "-Infinity",
      }),
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.listPrice).toBe(20000);
    expect(body.purchaseNet).toBe(6000);
    expect(body.serviceYearly).toBe(500);
    expect(body.revisionCost).toBe(1000);
  });

  it("stores zero when a numeric field is null", async () => {
    const { app } = testApp();
    const response = await app.request("/api/device-presets/device-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ listPrice: null }),
    });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.listPrice).toBe(0);
  });

  it("returns 404 when the preset does not exist", async () => {
    const { app } = testApp();
    const response = await app.request("/api/device-presets/missing", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Neu" }),
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Nicht gefunden" });
  });

  it("copies the saved name and prices onto linked price and deal rows", async () => {
    const { app, db } = testApp();
    db.insert(priceItems).values({
      id: "price-linked",
      kind: "device",
      name: "Gerät Beispiel",
      purchaseNet: 6000,
      accessoryAmount: 0,
      listGross: 20000,
      devicePresetId: "device-1",
      sort: 1,
    }).run();
    db.insert(priceItems).values({
      id: "price-other",
      kind: "accessory",
      name: "Unberührt",
      purchaseNet: 10,
      accessoryAmount: 0,
      listGross: 20,
      devicePresetId: null,
      sort: 2,
    }).run();
    db.insert(dealItems).values({
      id: "deal-item-1",
      dealId: "deal-1",
      priceItemId: "price-linked",
      kind: "device",
      name: "Gerät Beispiel",
      purchaseNet: 6000,
      accessoryAmount: 0,
      listGross: 20000,
      offerGross: 18000,
      sort: 1,
    }).run();
    const response = await app.request("/api/device-presets/device-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Neu", listPrice: 21000, purchaseNet: 6100 }),
    });
    expect(response.status).toBe(200);
    expect(db.select().from(priceItems).where(eq(priceItems.id, "price-linked")).get()).toMatchObject({
      name: "Neu",
      listGross: 21000,
      purchaseNet: 6100,
    });
    expect(db.select().from(priceItems).where(eq(priceItems.id, "price-other")).get()?.name).toBe("Unberührt");
    expect(db.select().from(dealItems).where(eq(dealItems.id, "deal-item-1")).get()).toMatchObject({
      name: "Neu",
      listGross: 21000,
      purchaseNet: 6100,
      offerGross: 18000,
    });
  });

  it("deletes a preset and asks for its documents to be removed", async () => {
    const removed: string[] = [];
    const { app, db } = testApp(removed);
    const response = await app.request("/api/device-presets/device-1", { method: "DELETE" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(removed).toEqual(["device-1"]);
    expect(db.select().from(devicePresets).all()).toEqual([]);
  });

  it("returns success when deleting a preset that does not exist", async () => {
    const removed: string[] = [];
    const { app, db } = testApp(removed);
    const response = await app.request("/api/device-presets/missing", { method: "DELETE" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(removed).toEqual(["missing"]);
    expect(db.select().from(devicePresets).all()).toHaveLength(1);
  });
});
