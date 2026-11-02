import { asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { LOOKUP_KINDS, type LookupKind, OPEN_STAGES, STAGES } from "../../shared/stages.js";
import type { AppDatabase } from "../db.js";
import { lookups, settings } from "../schema.js";
import { loadSettings } from "../seed.js";

const NUMERIC_SETTINGS = ["vatRate", "leaseMonths", "leaseResidual", "leaseRate", "followUpDays"] as const;

function invalidNumber(value: unknown) {
  return value !== undefined && value !== null && !Number.isFinite(value);
}

export function registerSettingsRoutes(app: Hono, db: AppDatabase) {
  app.get("/api/meta", (c) => {
    const rows = db.select().from(lookups).orderBy(asc(lookups.sort)).all();
    const grouped = Object.fromEntries(LOOKUP_KINDS.map((kind) => [kind, rows.filter((row) => row.kind === kind)]));
    return c.json({
      settings: loadSettings(db),
      lookups: grouped,
      stages: STAGES,
      openStages: OPEN_STAGES,
    });
  });

  app.patch("/api/settings", async (c) => {
    const body = await c.req.json<{
      vatRate?: number;
      leaseMonths?: number;
      leaseResidual?: number;
      leaseResidualMode?: string;
      leaseRate?: number;
      followUpDays?: number;
      mailBody?: string;
      offerRequestTo?: string;
      defaultLineId?: string | null;
      defaultOwnerId?: string | null;
    }>();
    if (NUMERIC_SETTINGS.some((key) => invalidNumber(body[key]))) {
      return c.json({ error: "Ungültige Zahl" }, 400);
    }
    const current = loadSettings(db);
    db.update(settings)
      .set({
        vatRate: body.vatRate ?? current.vatRate,
        leaseMonths: body.leaseMonths ?? current.leaseMonths,
        leaseResidual: body.leaseResidual ?? current.leaseResidual,
        leaseResidualMode: body.leaseResidualMode === "amount" || body.leaseResidualMode === "rate" ? body.leaseResidualMode : current.leaseResidualMode,
        leaseRate: body.leaseRate ?? current.leaseRate,
        followUpDays: body.followUpDays === undefined ? current.followUpDays : Math.max(0, Math.round(body.followUpDays)),
        mailBody: body.mailBody === undefined ? current.mailBody : body.mailBody.trim() || "Guten Tag {name},\n\nanbei die Unterlagen.",
        offerRequestTo: body.offerRequestTo === undefined ? current.offerRequestTo : body.offerRequestTo.trim(),
        defaultLineId: body.defaultLineId === undefined ? current.defaultLineId : body.defaultLineId,
        defaultOwnerId: body.defaultOwnerId === undefined ? current.defaultOwnerId : body.defaultOwnerId,
      })
      .where(eq(settings.id, 1))
      .run();
    return c.json(loadSettings(db));
  });

  app.post("/api/lookups/:kind", async (c) => {
    const kind = c.req.param("kind");
    if (!LOOKUP_KINDS.includes(kind as LookupKind)) return c.json({ error: "Unbekannte Liste" }, 400);
    const body = await c.req.json<{ name?: string }>();
    const name = body.name?.trim();
    if (!name) return c.json({ error: "Name fehlt" }, 400);
    const siblings = db.select().from(lookups).where(eq(lookups.kind, kind)).all();
    const row = { id: crypto.randomUUID(), kind, name, sort: siblings.length + 1 };
    db.insert(lookups).values(row).run();
    return c.json(row);
  });

  app.patch("/api/lookups/:id", async (c) => {
    const body = await c.req.json<{ name?: string }>();
    const name = body.name?.trim();
    if (!name) return c.json({ error: "Name fehlt" }, 400);
    const id = c.req.param("id");
    const existing = db.select().from(lookups).where(eq(lookups.id, id)).get();
    if (!existing) return c.json({ error: "Eintrag nicht gefunden" }, 404);
    db.update(lookups).set({ name }).where(eq(lookups.id, id)).run();
    return c.json({ ok: true });
  });
}
