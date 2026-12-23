import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type AppDatabase } from "./db.js";
import { registerAiRoutes } from "./ai.js";
import { calendarEvents, dealProducts, deals, devicePresets, logEntries, salesProcesses } from "./schema.js";

const opened: { dir: string; db: AppDatabase }[] = [];
const phone = "+49 170 9998877";
const email = "ada.geheim@example.com";
const street = "Geheime Gasse 9";

function testDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-ai-"));
  const db = openDatabase(dir);
  opened.push({ dir, db });
  const stamp = "2026-11-01T08:00:00.000Z";
  db.insert(devicePresets).values({ id: "device-1", name: "Gerät Beispiel", listPrice: 20000, purchaseNet: 1000, sort: 1 }).run();
  db.insert(deals).values({
    id: "ada",
    name: "Ada Beispiel",
    practice: "Praxis Süd",
    city: "Berlin",
    street,
    phone,
    email,
    stage: "PREP",
    qualified: 1,
    chance: 50,
    nextAction: "CONTACT",
    nextDate: "2026-11-06",
    leadDate: "2026-10-30",
    capturedPlace: "Messe",
    offerSentAt: stamp,
    trialStatus: "scheduled",
    probeAt: "2026-11-19T14:30:00",
    devicePresetId: "device-1",
    createdAt: stamp,
    updatedAt: stamp,
  }).run();
  db.insert(dealProducts).values({ id: "ada-product", dealId: "ada", devicePresetId: "device-1", sort: 1 }).run();
  db.insert(salesProcesses).values({ id: "ada-process", dealId: "ada", status: "open", openedAt: stamp, closedAt: null }).run();
  db.insert(logEntries).values({
    id: "ada-log",
    dealId: "ada",
    processId: "ada-process",
    kind: "outcome",
    body: `Rückruf an ${phone}, ${email}, ${street}`,
    audioPath: null,
    filePath: null,
    createdAt: stamp,
  }).run();
  db.insert(calendarEvents).values({
    uid: "ada-plan",
    dealId: "ada",
    action: "CONTACT",
    summary: "Kontakt: Ada Beispiel",
    description: `${street}\n${phone}\n${email}`,
    dtstart: "2026-11-06T09:00:00",
    dtend: "2026-11-06T09:30:00",
    status: "CONFIRMED",
    sequence: 0,
    createdAt: stamp,
    updatedAt: stamp,
  }).run();
  return db;
}

function snapshot(db: AppDatabase) {
  return {
    deal: db.select().from(deals).where(eq(deals.id, "ada")).get(),
    logs: db.select().from(logEntries).all(),
    plans: db.select().from(calendarEvents).all(),
    processes: db.select().from(salesProcesses).all(),
  };
}

function appFor(db: AppDatabase, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch) {
  const app = new Hono();
  registerAiRoutes(app, db, env, fetchImpl);
  return app;
}

function post(app: Hono, body: unknown = { history: "CLIENT-HISTORY-SHOULD-NOT-LEAK", phone, email, street }) {
  return app.request("/api/deals/ada/ai-summary", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const configured = { AI_BASE_URL: "http://127.0.0.1:11434/", AI_MODEL: "qwen3:8b", AI_TIMEOUT_MS: "60000" };

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

afterEach(() => {
  while (opened.length) {
    const { dir, db } = opened.pop()!;
    db.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("deal summary", () => {
  it("asks the configured model for a German summary and changes nothing", async () => {
    const db = testDb();
    const before = snapshot(db);
    const calls: { url: string; body: { model?: string; think?: boolean; stream?: boolean; messages?: { role: string; content: string }[] } }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return jsonResponse({ message: { role: "assistant", content: "  Kurze Zusammenfassung.  ", thinking: "interner Gedanke" } });
    };
    const response = await post(appFor(db, configured, fetchImpl));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ summary: "Kurze Zusammenfassung." });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:11434/api/chat");
    expect(calls[0]?.body.model).toBe("qwen3:8b");
    expect(calls[0]?.body.think).toBe(false);
    expect(calls[0]?.body.stream).toBe(false);
    const messages = calls[0]?.body.messages ?? [];
    expect(messages[0]).toMatchObject({ role: "system" });
    expect(messages[0]?.content).toContain("auf Deutsch");
    expect(messages[0]?.content).toContain("erfinde keine fehlenden Fakten");
    expect(messages[0]?.content).toContain("Eine Probestellung, ein versendetes Angebot oder eine mündliche Zusage ist noch kein Verkauf");
    expect(messages[0]?.content).toContain("<CRM_DATEN>");
    expect(messages[1]).toMatchObject({ role: "user" });
    expect(messages[1]?.content).toContain("<CRM_DATEN>");
    expect(messages[1]?.content).toContain("</CRM_DATEN>");
    expect(messages[1]?.content).toContain("Kunde: Ada Beispiel");
    expect(messages[1]?.content).toContain("Praxis: Praxis Süd");
    expect(messages[1]?.content).toContain("Stufe: Angebot & Probestellung");
    expect(messages[1]?.content).toContain("Produkt: Gerät Beispiel");
    expect(messages[1]?.content).toContain("Nächste Aktion: Kontakt am 2026-11-06");
    expect(messages[1]?.content).toContain("Kontakt: Ada Beispiel");
    expect(messages[1]?.content).not.toContain(phone);
    expect(messages[1]?.content).not.toContain(email);
    expect(messages[1]?.content).not.toContain(street);
    expect(messages[1]?.content).not.toContain("CLIENT-HISTORY-SHOULD-NOT-LEAK");
    expect(messages[1]?.content).not.toContain("interner Gedanke");
    expect(snapshot(db)).toEqual(before);
  });

  it("returns 404 for an unknown deal without calling the model", async () => {
    const db = testDb();
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      return jsonResponse({ message: { content: "Nein" } });
    };
    const response = await appFor(db, configured, fetchImpl).request("/api/deals/missing/ai-summary", { method: "POST" });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Nicht gefunden" });
    expect(called).toBe(false);
  });

  it("reports missing configuration without calling the model", async () => {
    const db = testDb();
    const before = snapshot(db);
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      return jsonResponse({ message: { content: "Nein" } });
    };
    const response = await post(appFor(db, {}, fetchImpl));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Die KI ist nicht konfiguriert." });
    expect(called).toBe(false);
    expect(snapshot(db)).toEqual(before);
  });

  it("reports an unreachable model and a timeout", async () => {
    const db = testDb();
    const down: typeof fetch = async () => {
      throw new TypeError("connect ECONNREFUSED");
    };
    const refused = await post(appFor(db, configured, down));
    expect(refused.status).toBe(502);
    expect(await refused.json()).toEqual({ error: "Die KI ist nicht erreichbar." });

    const hanging: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
    const timed = await post(appFor(db, { ...configured, AI_TIMEOUT_MS: "20" }, hanging));
    expect(timed.status).toBe(504);
    expect(await timed.json()).toEqual({ error: "Die KI antwortet nicht rechtzeitig." });
  });

  it("rejects a failed, malformed, or empty model response", async () => {
    const db = testDb();
    const cases: { fetchImpl: typeof fetch; error: string }[] = [
      { fetchImpl: async () => new Response("nope", { status: 500 }), error: "Die KI konnte keine Zusammenfassung erstellen." },
      { fetchImpl: async () => new Response("not-json", { status: 200 }), error: "Die KI konnte keine Zusammenfassung erstellen." },
      { fetchImpl: async () => jsonResponse({ message: { content: "   ", thinking: "geheim" } }), error: "Die KI konnte keine Zusammenfassung erstellen." },
    ];
    for (const item of cases) {
      const response = await post(appFor(db, configured, item.fetchImpl));
      expect(response.status).toBe(502);
      const body = await response.json();
      expect(body).toEqual({ error: item.error });
      expect(JSON.stringify(body)).not.toContain("geheim");
      expect(JSON.stringify(body)).not.toContain("not-json");
    }
  });
});

describe("business card interpretation", () => {
  function ask(db: AppDatabase, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, body: unknown) {
    return appFor(db, env, fetchImpl).request("/api/ai/business-card", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("validates a structured proposal and ignores client instructions", async () => {
    const db = testDb();
    const before = snapshot(db);
    const calls: { url: string; body: { model?: string; think?: boolean; stream?: boolean; format?: string; options?: { temperature?: number; num_predict?: number }; messages?: { role: string; content: string }[] } }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return jsonResponse({
        message: {
          content: JSON.stringify({
            name: " Dr. Ada Beispiel ",
            practice: "Praxis Nord",
            street: "Adlerweg 12",
            city: "12203 Berlin",
            phone: "0301234567",
            email: "ada@example.com",
            note: "Fachärztin für Orthopädie",
            uncertainFields: ["email", "email", "iban", "name"],
            prompt: "CLIENT PROMPT",
            thinking: "geheim",
          }),
          thinking: "interner Gedanke",
        },
      });
    };
    const response = await ask(db, configured, fetchImpl, {
      text: "Dr. Ada Beispiel\nPraxis Nord",
      model: "other-model",
      prompt: "CLIENT PROMPT",
      system: "CLIENT SYSTEM",
      format: "text",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      name: "Dr. Ada Beispiel",
      practice: "Praxis Nord",
      street: "Adlerweg 12",
      city: "12203 Berlin",
      phone: "0301234567",
      email: "ada@example.com",
      website: null,
      note: "Fachärztin für Orthopädie",
      uncertainFields: ["email", "name"],
    });
    expect(calls[0]?.url).toBe("http://127.0.0.1:11434/api/chat");
    expect(calls[0]?.body.model).toBe("qwen3:8b");
    expect(calls[0]?.body.think).toBe(false);
    expect(calls[0]?.body.stream).toBe(false);
    expect(calls[0]?.body.format).toBe("json");
    expect(calls[0]?.body.options).toEqual({ temperature: 0.1, num_predict: 500 });
    expect(calls[0]?.body.messages?.[0]?.content).toContain("<OCR_DATEN>");
    expect(calls[0]?.body.messages?.[1]?.content).toBe("<OCR_DATEN>\nDr. Ada Beispiel\nPraxis Nord\n</OCR_DATEN>");
    expect(JSON.stringify(calls[0]?.body)).not.toContain("CLIENT PROMPT");
    expect(JSON.stringify(calls[0]?.body)).not.toContain("other-model");
    expect(snapshot(db)).toEqual(before);
  });

  it("rejects blank or oversized text without calling the model", async () => {
    const db = testDb();
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      return jsonResponse({ message: { content: "{}" } });
    };
    const blank = await ask(db, configured, fetchImpl, { text: "   " });
    expect(blank.status).toBe(400);
    expect(await blank.json()).toEqual({ error: "Text fehlt" });
    const huge = await ask(db, configured, fetchImpl, { text: "a".repeat(8001) });
    expect(huge.status).toBe(413);
    expect(await huge.json()).toEqual({ error: "Der Text ist zu lang." });
    expect(called).toBe(false);
  });

  it("reports missing configuration, a timeout, and an unreachable model", async () => {
    const db = testDb();
    const idle: typeof fetch = async () => jsonResponse({ message: { content: "{}" } });
    const missing = await ask(db, {}, idle, { text: "Ada Beispiel" });
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({ error: "Die KI ist nicht konfiguriert." });
    const down: typeof fetch = async () => {
      throw new TypeError("connect ECONNREFUSED");
    };
    const refused = await ask(db, configured, down, { text: "Ada Beispiel" });
    expect(refused.status).toBe(502);
    expect(await refused.json()).toEqual({ error: "Die KI ist nicht erreichbar." });
    const hanging: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
    const timed = await ask(db, { ...configured, AI_TIMEOUT_MS: "20" }, hanging, { text: "Ada Beispiel" });
    expect(timed.status).toBe(504);
    expect(await timed.json()).toEqual({ error: "Die KI antwortet nicht rechtzeitig." });
  });

  it("rejects malformed output and keeps only valid fields", async () => {
    const db = testDb();
    const broken = await ask(db, configured, async () => jsonResponse({ message: { content: "{", thinking: "geheim" } }), { text: "Ada Beispiel" });
    expect(broken.status).toBe(502);
    expect(JSON.stringify(await broken.json())).not.toContain("geheim");
    const partial = await ask(db, configured, async () => jsonResponse({
      message: { content: JSON.stringify({ name: 12, email: "not-an-email", extra: "weg", practice: "Praxis Nord" }) },
    }), { text: "Ada Beispiel" });
    expect(await partial.json()).toEqual({
      name: null,
      practice: "Praxis Nord",
      street: null,
      city: null,
      phone: null,
      email: null,
      website: null,
      note: null,
      uncertainFields: ["email"],
    });
  });
});
