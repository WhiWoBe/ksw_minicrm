import { asc, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { NEXT_ACTION_LABEL, stageLabel } from "../shared/stages.js";
import type { AppDatabase } from "./db.js";
import { calendarEvents, dealProducts, deals, devicePresets, logEntries } from "./schema.js";
import { CARD_FIELDS, type CardField, type CardProposal } from "../shared/card.js";
import { aiPrompt, ocrData, promptData } from "./ai/prompts.js";

const MAX_LOGS = 40;
const MAX_LOG_CHARS = 500;
const MAX_HISTORY_CHARS = 8000;

const LOG_LABEL: Record<string, string> = {
  note: "Notiz",
  outcome: "Ergebnis",
  stage: "Stufe",
  loss: "Absagegrund",
  mail: "Mitteilung",
  state: "Status",
  contact: "Kontakt",
};

const TRIAL_LABEL: Record<string, string> = {
  none: "keine",
  scheduled: "vereinbart",
  completed: "abgeschlossen",
  cancelled: "abgebrochen",
};

type SummaryFailure = { ok: false; status: 404 | 502 | 503 | 504; error: string };
type SummarySuccess = { ok: true; summary: string };

export function aiConfig(env: NodeJS.ProcessEnv) {
  const baseUrl = env.AI_BASE_URL?.trim().replace(/\/+$/, "") ?? "";
  const model = env.AI_MODEL?.trim() ?? "";
  if (!baseUrl || !model) return null;
  const parsed = Number(env.AI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(parsed) && parsed > 0 ? parsed : 60000;
  return { baseUrl, model, timeoutMs };
}

function clip(text: string, max: number) {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function redact(text: string, secrets: string[]) {
  return secrets.reduce((current, secret) => {
    const value = secret.trim();
    if (value.length < 3) return current;
    return current.split(value).join("[entfernt]");
  }, text);
}

function actionLabel(action: string) {
  return action in NEXT_ACTION_LABEL ? NEXT_ACTION_LABEL[action as keyof typeof NEXT_ACTION_LABEL] : action;
}

export function dealHistory(db: AppDatabase, dealId: string) {
  const row = db.select().from(deals).where(eq(deals.id, dealId)).get();
  if (!row) return null;
  const secrets = [row.phone, row.email, row.street];
  const products = db.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).orderBy(asc(dealProducts.sort)).all();
  const names = products.flatMap((product) => {
    if (!product.devicePresetId) return [];
    const preset = db.select().from(devicePresets).where(eq(devicePresets.id, product.devicePresetId)).get();
    return preset ? [preset.name] : [];
  });
  if (!names.length && row.devicePresetId) {
    const preset = db.select().from(devicePresets).where(eq(devicePresets.id, row.devicePresetId)).get();
    if (preset) names.push(preset.name);
  }
  const logs = db.select().from(logEntries).where(eq(logEntries.dealId, dealId)).orderBy(asc(logEntries.createdAt)).all();
  const kept = logs.slice(-MAX_LOGS);
  const plans = db.select().from(calendarEvents).where(eq(calendarEvents.dealId, dealId)).all()
    .filter((event) => event.status === "CONFIRMED")
    .sort((left, right) => left.dtstart.localeCompare(right.dtstart) || left.uid.localeCompare(right.uid));
  const lines = [
    `Kunde: ${row.name}`,
    `Praxis: ${row.practice || "keine Angabe"}`,
    `Ort: ${row.city || "keine Angabe"}`,
    `Stufe: ${stageLabel(row.stage)}`,
    `Produkt: ${names.join(" · ") || "keines"}`,
    `Chance: ${row.chance ?? "keine Angabe"}`,
    `Eingang: ${row.leadDate || "keine Angabe"}`,
    `Erfasst in: ${row.capturedPlace || "keine Angabe"}`,
    `Angebot versendet: ${row.offerSentAt || "nein"}`,
    `Probestellung: ${TRIAL_LABEL[row.trialStatus] ?? row.trialStatus}${row.probeAt ? `, Termin ${row.probeAt}` : ""}`,
    row.offerRevision ? "Angebot muss aktualisiert werden." : "",
    row.pickupPending ? "Abholung ist noch offen." : "",
    `Nächste Aktion: ${actionLabel(row.nextAction)}${row.nextDate ? ` am ${row.nextDate}` : ", ohne Datum"}`,
    "",
    "Abgeschlossene Ereignisse:",
    ...(kept.length
      ? kept.map((entry) => `- ${entry.createdAt} [${LOG_LABEL[entry.kind] ?? entry.kind}] ${clip(entry.body, MAX_LOG_CHARS)}`)
      : ["keine"]),
    "",
    "Geplante Aktionen:",
    ...(plans.length
      ? plans.map((event) => `- ${event.dtstart} ${actionLabel(event.action)}: ${clip(event.summary, 200)}`)
      : ["keine"]),
  ].filter((line) => line !== "");
  let history = redact(lines.join("\n"), secrets);
  if (history.length > MAX_HISTORY_CHARS) history = history.slice(history.length - MAX_HISTORY_CHARS);
  return history;
}

function failure(status: SummaryFailure["status"], error: string): SummaryFailure {
  return { ok: false, status, error };
}

export async function summarizeDeal(
  db: AppDatabase,
  dealId: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch,
): Promise<SummaryFailure | SummarySuccess> {
  const history = dealHistory(db, dealId);
  if (!history) return failure(404, "Nicht gefunden");
  const config = aiConfig(env);
  if (!config) return failure(503, "Die KI ist nicht konfiguriert.");
  const prompt = aiPrompt("dealSummary");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: promptData(history) },
        ],
        think: false,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return failure(502, "Die KI konnte keine Zusammenfassung erstellen.");
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return failure(502, "Die KI konnte keine Zusammenfassung erstellen.");
    }
    const content = payload && typeof payload === "object" && "message" in payload
      ? (payload as { message?: { content?: unknown } }).message?.content
      : undefined;
    if (typeof content !== "string" || !content.trim()) return failure(502, "Die KI konnte keine Zusammenfassung erstellen.");
    return { ok: true, summary: content.trim() };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return failure(aborted ? 504 : 502, aborted ? "Die KI antwortet nicht rechtzeitig." : "Die KI ist nicht erreichbar.");
  } finally {
    clearTimeout(timer);
  }
}

const MAX_CARD_CHARS = 8000;
const CARD_LIMITS: Record<CardField, number> = {
  name: 160,
  practice: 160,
  street: 160,
  city: 120,
  phone: 40,
  email: 160,
  website: 240,
  note: 1000,
};
const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

function plainText(value: string, max: number) {
  const clean = value.replace(/[<>]/g, "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  if (!clean || clean.length > max) return null;
  return clean;
}

function isCardField(value: string): value is CardField {
  return (CARD_FIELDS as readonly string[]).includes(value);
}

export function cardProposal(payload: unknown): CardProposal | null {
  let parsed: unknown = payload;
  if (typeof payload === "string") {
    try {
      parsed = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const proposal = {} as Record<CardField, string | null>;
  for (const field of CARD_FIELDS) {
    const value = record[field];
    proposal[field] = typeof value === "string" ? plainText(value, CARD_LIMITS[field]) : null;
  }
  if (proposal.email && !EMAIL_RE.test(proposal.email)) proposal.email = null;
  const uncertain: CardField[] = [];
  if (Array.isArray(record.uncertainFields)) {
    for (const item of record.uncertainFields) {
      if (typeof item === "string" && isCardField(item) && !uncertain.includes(item)) uncertain.push(item);
    }
  }
  if (typeof record.email === "string" && record.email.trim() && !proposal.email && !uncertain.includes("email")) uncertain.push("email");
  return { ...proposal, uncertainFields: uncertain };
}

type CardFailure = { ok: false; status: 400 | 413 | 502 | 503 | 504; error: string };
type CardSuccess = { ok: true; proposal: CardProposal };

export async function interpretBusinessCard(
  body: unknown,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch,
): Promise<CardFailure | CardSuccess> {
  const text = body && typeof body === "object" && "text" in body ? (body as { text?: unknown }).text : undefined;
  if (typeof text !== "string" || !text.trim()) return { ok: false, status: 400, error: "Text fehlt" };
  const source = text.trim();
  if (source.length > MAX_CARD_CHARS) return { ok: false, status: 413, error: "Der Text ist zu lang." };
  const config = aiConfig(env);
  if (!config) return { ok: false, status: 503, error: "Die KI ist nicht konfiguriert." };
  const prompt = aiPrompt("businessCardExtraction");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: ocrData(source) },
        ],
        think: false,
        stream: false,
        format: "json",
        options: { temperature: 0.1, num_predict: 500 },
      }),
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, status: 502, error: "Die KI konnte die Karte nicht lesen." };
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, status: 502, error: "Die KI konnte die Karte nicht lesen." };
    }
    const content = payload && typeof payload === "object" && "message" in payload
      ? (payload as { message?: { content?: unknown } }).message?.content
      : undefined;
    const proposal = typeof content === "string" ? cardProposal(content) : null;
    if (!proposal) return { ok: false, status: 502, error: "Die KI konnte die Karte nicht lesen." };
    return { ok: true, proposal };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return { ok: false, status: aborted ? 504 : 502, error: aborted ? "Die KI antwortet nicht rechtzeitig." : "Die KI ist nicht erreichbar." };
  } finally {
    clearTimeout(timer);
  }
}

export function registerAiRoutes(app: Hono, db: AppDatabase, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch) {
  app.post("/api/deals/:id/ai-summary", async (c) => {
    const result = await summarizeDeal(db, c.req.param("id") ?? "", env, fetchImpl);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ summary: result.summary });
  });
  app.post("/api/ai/business-card", async (c) => {
    const result = await interpretBusinessCard(await c.req.json().catch(() => null), env, fetchImpl);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json(result.proposal);
  });
}
