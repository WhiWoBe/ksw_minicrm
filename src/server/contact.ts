import { and, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { eventTimes, isNextAction, planDescription, planSummary } from "../shared/calendar.js";
import { contactOptions, CONTACT_OUTCOME_LABEL, isContactOutcome, type ContactNext, type ContactOutcome } from "../shared/contact.js";
import { planScheduleError } from "../shared/form.js";
import type { AppDatabase } from "./db.js";
import { calendarEvents, dealProducts, deals, logEntries, salesProcesses } from "./schema.js";

type ContactBody = {
  uid?: string;
  outcome?: string;
  note?: string;
  next?: string;
  followUp?: { action?: string; date?: string; time?: string };
};

type Failure = { ok: false; status: 400 | 404; error: string };
type Success = { ok: true };

function leadFacts(db: AppDatabase, dealId: string, stage: string) {
  const products = db.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).all();
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  return {
    stage,
    hasDevice: products.length > 0 && products.every((product) => Boolean(product.devicePresetId)),
    probeReady: Boolean(row?.probeAt) && (row?.deviceSource === "stock" || row?.deviceSource === "delivery"),
  };
}

export function documentContact(db: AppDatabase, dealId: string, body: ContactBody): Failure | Success {
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  if (!row) return { ok: false, status: 404, error: "Nicht gefunden" };
  if (!body.outcome || !isContactOutcome(body.outcome)) return { ok: false, status: 400, error: "Ausgang fehlt" };
  const outcome = body.outcome;
  const note = body.note?.trim() ?? "";
  if (!note) return { ok: false, status: 400, error: "Notiz fehlt" };
  const uid = body.uid?.trim() ?? "";
  const plan = uid
    ? db.select().from(calendarEvents).where(and(eq(calendarEvents.uid, uid), eq(calendarEvents.dealId, dealId))).get()
    : undefined;
  if (uid && (!plan || plan.status !== "CONFIRMED")) return { ok: false, status: 400, error: "Aktion fehlt" };

  const options = contactOptions(outcome, leadFacts(db, dealId, row.stage));
  const choice = options.find((option) => option.next === (body.next as ContactNext));
  if (!choice || choice.next !== "stay") return { ok: false, status: 400, error: "Dieser nächste Schritt passt nicht" };

  const followDate = body.followUp?.date?.trim() ?? "";
  const followTime = body.followUp?.time?.trim() || "09:00";
  const followAction = body.followUp?.action && isNextAction(body.followUp.action) ? body.followUp.action : "CONTACT";
  const scheduleError = planScheduleError(followAction);
  if (scheduleError) return { ok: false, status: 400, error: scheduleError };
  const followTimes = eventTimes(followDate, followTime);
  if (!followTimes) return { ok: false, status: 400, error: "Folgeaktion braucht ein Datum" };

  const stamp = new Date().toISOString();
  const label = CONTACT_OUTCOME_LABEL[outcome as ContactOutcome];

  db.transaction((tx) => {
    const open = tx.select().from(salesProcesses).where(and(eq(salesProcesses.dealId, dealId), eq(salesProcesses.status, "open"))).get();
    let processId = open?.id ?? "";
    if (!processId) {
      processId = crypto.randomUUID();
      tx.insert(salesProcesses).values({ id: processId, dealId, status: "open", openedAt: stamp, closedAt: null }).run();
    }
    tx.insert(logEntries).values({
      id: crypto.randomUUID(),
      dealId,
      processId,
      kind: "outcome",
      body: `${label}: ${note}`,
      audioPath: null,
      filePath: null,
      createdAt: stamp,
    }).run();
    if (plan) {
      tx.update(calendarEvents)
        .set({ status: "CANCELLED", sequence: plan.sequence + 1, updatedAt: stamp })
        .where(eq(calendarEvents.uid, plan.uid))
        .run();
    }
    tx.insert(calendarEvents).values({
      uid: `plan:${dealId}:${crypto.randomUUID()}`,
      dealId,
      action: followAction,
      summary: planSummary(followAction, row.name),
      description: planDescription(row),
      dtstart: followTimes.dtstart,
      dtend: followTimes.dtend,
      status: "CONFIRMED",
      sequence: 0,
      createdAt: stamp,
      updatedAt: stamp,
    }).run();
    const upcoming = tx.select().from(calendarEvents).where(and(eq(calendarEvents.dealId, dealId), eq(calendarEvents.status, "CONFIRMED"))).all()
      .sort((left, right) => left.dtstart.localeCompare(right.dtstart) || left.uid.localeCompare(right.uid))[0];
    tx.update(deals)
      .set({
        nextAction: upcoming && isNextAction(upcoming.action) ? upcoming.action : row.nextAction,
        nextDate: upcoming ? upcoming.dtstart.slice(0, 10) : null,
        updatedAt: stamp,
      })
      .where(eq(deals.id, dealId))
      .run();
  });
  return { ok: true };
}

export function registerContactRoutes(app: Hono, db: AppDatabase, present: (dealId: string) => unknown) {
  app.post("/api/deals/:id/plan/done", async (c) => {
    const result = documentContact(db, c.req.param("id"), await c.req.json<ContactBody>());
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json(present(c.req.param("id")));
  });
}
