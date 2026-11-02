import { asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
import type { AppDatabase } from "../db.js";
import { dealItems, devicePresets, priceItems } from "../schema.js";

function finite(value: unknown, fallback: number) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

export function pushPresetToDeals(
  db: AppDatabase,
  preset: { id: string; name: string; listPrice: number; purchaseNet: number },
) {
  const items = db.select().from(priceItems).where(eq(priceItems.devicePresetId, preset.id)).all();
  db.update(priceItems)
    .set({ name: preset.name, listGross: preset.listPrice, purchaseNet: preset.purchaseNet })
    .where(eq(priceItems.devicePresetId, preset.id))
    .run();
  for (const item of items) {
    db.update(dealItems)
      .set({ name: preset.name, listGross: preset.listPrice, purchaseNet: preset.purchaseNet })
      .where(eq(dealItems.priceItemId, item.id))
      .run();
  }
}

export function registerDevicePresetRoutes(
  app: Hono,
  db: AppDatabase,
  options: { removePresetDocuments: (presetId: string) => void },
) {
  app.get("/api/device-presets", (c) => {
    return c.json(db.select().from(devicePresets).orderBy(asc(devicePresets.sort)).all());
  });

  app.post("/api/device-presets", async (c) => {
    const body = await c.req.json<{ name?: string }>();
    const name = body.name?.trim();
    if (!name) return c.json({ error: "Name fehlt" }, 400);
    const count = db.select().from(devicePresets).all().length;
    const row = {
      id: crypto.randomUUID(),
      name,
      listPrice: 0,
      purchaseNet: 0,
      serviceYearly: 0,
      revisionCost: 0,
      revisionMillion: 1,
      impulses: 2000,
      leaseMonthly: 400,
      sort: count + 1,
    };
    db.insert(devicePresets).values(row).run();
    return c.json(row);
  });

  app.patch("/api/device-presets/:id", async (c) => {
    const current = db.select().from(devicePresets).where(eq(devicePresets.id, c.req.param("id"))).get();
    if (!current) return c.json({ error: "Nicht gefunden" }, 404);
    const body = await c.req.json<Partial<typeof current>>();
    db.update(devicePresets)
      .set({
        name: body.name?.trim() || current.name,
        listPrice: finite(body.listPrice, current.listPrice),
        purchaseNet: finite(body.purchaseNet, current.purchaseNet),
        serviceYearly: finite(body.serviceYearly, current.serviceYearly),
        revisionCost: finite(body.revisionCost, current.revisionCost),
        revisionMillion: finite(body.revisionMillion, current.revisionMillion),
        impulses: finite(body.impulses, current.impulses),
        leaseMonthly: finite(body.leaseMonthly, current.leaseMonthly),
      })
      .where(eq(devicePresets.id, current.id))
      .run();
    const saved = db.select().from(devicePresets).where(eq(devicePresets.id, current.id)).get();
    if (saved) pushPresetToDeals(db, saved);
    return c.json(saved);
  });

  app.delete("/api/device-presets/:id", (c) => {
    const id = c.req.param("id");
    options.removePresetDocuments(id);
    db.delete(devicePresets).where(eq(devicePresets.id, id)).run();
    return c.json({ ok: true });
  });
}
