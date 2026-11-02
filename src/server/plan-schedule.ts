import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import { isNextAction } from "../shared/calendar.js";
import { trialScheduleError } from "../shared/form.js";
import type { NextAction } from "../shared/stages.js";
import type { AppDatabase } from "./db.js";
import { calendarEvents, deals } from "./schema.js";

type PlanBody = { action?: string; date?: string; time?: string; uid?: string };

export async function postPlan(
  c: Context,
  db: AppDatabase,
  save: (deal: typeof deals.$inferSelect, action: NextAction, date: string, time: string, uid?: string) => unknown,
  present: (dealId: string) => unknown,
) {
  const dealId = c.req.param("id") ?? "";
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<PlanBody>();
  if (!body.action || !isNextAction(body.action)) return c.json({ error: "Aktion fehlt" }, 400);
  const existing = body.uid
    ? db.select().from(calendarEvents).where(and(eq(calendarEvents.uid, body.uid), eq(calendarEvents.dealId, row.id))).get()
    : undefined;
  const trialError = trialScheduleError(row.stage, body.action, existing?.action);
  if (trialError) return c.json({ error: trialError }, 400);
  if (!save(row, body.action, body.date ?? "", body.time ?? "", body.uid)) return c.json({ error: "Zeitpunkt fehlt" }, 400);
  return c.json(present(row.id));
}
