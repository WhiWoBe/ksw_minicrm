import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { and, asc, eq, like, or } from "drizzle-orm";
import { Hono } from "hono";
import { eventTimes, isNextAction, planDescription, planSummary, toIcs, type CalendarEvent } from "../shared/calendar.js";
import { placeLabel, type PlaceAddress } from "../shared/place.js";
import { parseLead } from "../shared/paste.js";
import { isStage, type NextAction, OPEN_STAGES, STAGE_LABEL, STAGES } from "../shared/stages.js";
import { clearSession, passwordMatches, requireAuth, writeSession } from "./auth.js";
import { installProcessDiagnostics, noteRoute } from "./diagnostics.js";
import { openDatabase } from "./db.js";
import { calendarEvents, dealItems, dealLeases, dealProducts, deals, devicePresets, documents, leaseOffers, logEntries, lookups, practiceCosts, priceItems, salesProcesses, settings } from "./schema.js";
import { pushPresetToDeals, registerDevicePresetRoutes } from "./routes/device-presets.js";
import { registerContactRoutes } from "./contact.js";
import { saleTransitionError } from "./deal-stage.js";
import { assignProductDevice, deleteStoredDocument, ownedDocuments as ownedDocumentRows, prefillSlot as prefillProductSlot, syncDealDocuments as syncProductDocuments } from "./product-sync.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { linkPricePresets, loadSettings, seedDevicePresets, seedIfEmpty, seedLeaseOffers } from "./seed.js";

installProcessDiagnostics();

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), "data");
const db = openDatabase(dataDir);
seedIfEmpty(db);
seedDevicePresets(db);
linkPricePresets(db);
seedLeaseOffers(db);

const app = new Hono();
app.use("*", async (c, next) => {
  noteRoute(c.req.method, c.req.path);
  await next();
});
app.use("*", requireAuth);

function now() {
  return new Date().toISOString();
}

function leadDay(value: unknown, fallback: string | null) {
  if (typeof value !== "string") return fallback;
  const raw = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return fallback;
}

function uid() {
  return crypto.randomUUID();
}

function dealById(id: string) {
  return db.select().from(deals).where(eq(deals.id, id)).get();
}

function itemsFor(dealId: string) {
  return db.select().from(dealItems).where(eq(dealItems.dealId, dealId)).orderBy(asc(dealItems.sort)).all();
}

function logsFor(dealId: string) {
  return db.select().from(logEntries).where(eq(logEntries.dealId, dealId)).orderBy(asc(logEntries.createdAt)).all();
}

function stageBeforeLoss(dealId: string) {
  const hit = [...logsFor(dealId)].reverse().find((entry) => entry.kind === "stage" && entry.body.endsWith("→ NOSALE"));
  const from = hit?.body.split(" → ")[0] ?? "";
  if (from === "INFO") return "QUAL";
  if (from === "PROC" || from === "TRIAL") return "DECIDE";
  if (from === "NEW" || from === "QUAL" || from === "OFFER" || from === "PROBE" || from === "DECIDE" || from === "SALE") return from;
  return "QUAL";
}

function processesFor(dealId: string) {
  return db.select().from(salesProcesses).where(eq(salesProcesses.dealId, dealId)).orderBy(asc(salesProcesses.openedAt)).all();
}

function openProcess(dealId: string) {
  const existing = processesFor(dealId).find((row) => row.status === "open");
  if (existing) return existing;
  const stamp = now();
  const id = uid();
  db.insert(salesProcesses).values({ id, dealId, status: "open", openedAt: stamp, closedAt: null }).run();
  return db.select().from(salesProcesses).where(eq(salesProcesses.id, id)).get()!;
}

function closeProcess(processId: string, status: "sale" | "loss") {
  db.update(salesProcesses).set({ status, closedAt: now() }).where(eq(salesProcesses.id, processId)).run();
}

function addLog(dealId: string, kind: string, body: string, audioPath: string | null = null, filePath: string | null = null) {
  const process = openProcess(dealId);
  db.insert(logEntries)
    .values({ id: uid(), dealId, processId: process.id, kind, body, audioPath, filePath, createdAt: now() })
    .run();
  if (kind === "stage" && body.endsWith("→ SALE")) closeProcess(process.id, "sale");
  if (kind === "loss") closeProcess(process.id, "loss");
}

function deviceName(id: string | null) {
  if (!id) return null;
  return db.select().from(devicePresets).where(eq(devicePresets.id, id)).get()?.name ?? null;
}

function lookupName(id: string | null) {
  if (!id) return null;
  return db.select().from(lookups).where(eq(lookups.id, id)).get()?.name ?? null;
}

function productsFor(dealId: string) {
  return db.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).orderBy(asc(dealProducts.sort)).all();
}

function ensureProducts(row: { id: string; devicePresetId: string | null }) {
  if (productsFor(row.id).length > 0) return;
  db.insert(dealProducts).values({
    id: uid(),
    dealId: row.id,
    devicePresetId: row.devicePresetId,
    sort: 1,
  }).run();
}

function devicesChosen(dealId: string) {
  const products = productsFor(dealId);
  return products.length > 0 && products.every((product) => Boolean(product.devicePresetId));
}

function productLabel(row: { id: string; productId: string | null; devicePresetId: string | null }) {
  ensureProducts(row);
  const names = productsFor(row.id).map((product) => deviceName(product.devicePresetId)).filter((name): name is string => Boolean(name));
  if (names.length) return names.join(" · ");
  return deviceName(row.devicePresetId) ?? lookupName(row.productId);
}

function costsFor(dealId: string) {
  return db.select().from(practiceCosts).where(eq(practiceCosts.dealId, dealId)).orderBy(asc(practiceCosts.sort)).all();
}

function leasesFor(dealId: string) {
  return db.select().from(dealLeases).where(eq(dealLeases.dealId, dealId)).orderBy(asc(dealLeases.sort)).all();
}

function ensureLeaseRow(row: typeof deals.$inferSelect) {
  if (!row.qualified || leasesFor(row.id).length > 0) return;
  const prefs = loadSettings(db);
  db.insert(dealLeases).values({
    id: uid(),
    dealId: row.id,
    months: row.leaseMonths ?? prefs.leaseMonths,
    residual: row.leaseResidual ?? prefs.leaseResidual,
    downPayment: row.leaseDown ?? 0,
    sort: 1,
  }).run();
}

function plansFor(dealId: string) {
  return db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.dealId, dealId))
    .all()
    .sort((a, b) => a.dtstart.localeCompare(b.dtstart) || a.uid.localeCompare(b.uid));
}

function confirmedPlans(dealId: string) {
  return plansFor(dealId).filter((event) => event.status === "CONFIRMED");
}

function publicPlan(event: typeof calendarEvents.$inferSelect | null): CalendarEvent | null {
  if (!event || !isNextAction(event.action) || (event.status !== "CONFIRMED" && event.status !== "CANCELLED")) return null;
  return {
    uid: event.uid,
    dealId: event.dealId,
    action: event.action,
    summary: event.summary,
    description: event.description,
    dtstart: event.dtstart,
    dtend: event.dtend,
    status: event.status,
    sequence: event.sequence,
  };
}

function mirrorNext(dealId: string) {
  const next = confirmedPlans(dealId)[0];
  db.update(deals)
    .set({
      ...(next && isNextAction(next.action) ? { nextAction: next.action } : {}),
      nextDate: next ? next.dtstart.slice(0, 10) : null,
      updatedAt: now(),
    })
    .where(eq(deals.id, dealId))
    .run();
}

function plusDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function savePlan(deal: typeof deals.$inferSelect, action: NextAction, date: string, time: string, eventUid?: string | null, summary?: string) {
  const times = eventTimes(date, time);
  if (!times) return null;
  const existing = eventUid ? plansFor(deal.id).find((event) => event.uid === eventUid) : undefined;
  const stamp = now();
  const summaryText = summary || planSummary(action, deal.name);
  const description = planDescription(deal);
  if (existing) {
    db.update(calendarEvents)
      .set({
        action,
        summary: summaryText,
        description,
        dtstart: times.dtstart,
        dtend: times.dtend,
        status: "CONFIRMED",
        sequence: existing.sequence + 1,
        updatedAt: stamp,
      })
      .where(eq(calendarEvents.uid, existing.uid))
      .run();
  } else {
    db.insert(calendarEvents)
      .values({
        uid: eventUid || `plan:${deal.id}:${uid()}`,
        dealId: deal.id,
        action,
        summary: summaryText,
        description,
        dtstart: times.dtstart,
        dtend: times.dtend,
        status: "CONFIRMED",
        sequence: 0,
        createdAt: stamp,
        updatedAt: stamp,
      })
      .run();
  }
  mirrorNext(deal.id);
  return confirmedPlans(deal.id);
}

function offerTotal(dealId: string) {
  const quoted = itemsFor(dealId).flatMap((item) => {
    if (item.saleGross != null) return [item.saleGross];
    if (item.offerGross !== item.listGross) return [item.offerGross];
    return [];
  });
  if (!quoted.length) return null;
  return Math.round(quoted.reduce((sum, value) => sum + value, 0) * 100) / 100;
}

function phoneDigits(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("0049")) digits = digits.slice(4);
  else if (digits.startsWith("49") && digits.length > 10) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

function duplicateLeads(phone: string, email: string, exceptId?: string) {
  const needlePhone = phoneDigits(phone);
  const needleMail = email.trim().toLowerCase();
  const usePhone = needlePhone.length >= 6;
  const useMail = needleMail.includes("@");
  if (!usePhone && !useMail) return [];
  return db.select().from(deals).all().flatMap((row) => {
    if (row.id === exceptId) return [];
    const samePhone = usePhone && phoneDigits(row.phone) === needlePhone;
    const sameMail = useMail && row.email.trim().toLowerCase() === needleMail;
    if (!samePhone && !sameMail) return [];
    const where = row.binnedAt ? "Papierkorb" : row.offPipelineAt ? "Kunden" : (STAGE_LABEL[row.stage as keyof typeof STAGE_LABEL] ?? row.stage);
    return [{ id: row.id, name: row.name, where }];
  });
}

function clearPlan(dealId: string, eventUid: string) {
  const existing = plansFor(dealId).find((event) => event.uid === eventUid);
  if (!existing) return false;
  if (existing.status !== "CANCELLED") {
    db.update(calendarEvents)
      .set({ status: "CANCELLED", sequence: existing.sequence + 1, updatedAt: now() })
      .where(eq(calendarEvents.uid, existing.uid))
      .run();
  }
  mirrorNext(dealId);
  return true;
}

function relabelPlan(deal: typeof deals.$inferSelect) {
  for (const existing of confirmedPlans(deal.id)) {
    const summary = existing.uid.endsWith(":probe")
      ? `Probestellung: ${deal.name}`
      : existing.uid.endsWith(":probe-end")
        ? `Abschluss: ${deal.name}`
        : existing.uid.endsWith(":pickup")
          ? `Abholung: ${deal.name}`
          : planSummary(isNextAction(existing.action) ? existing.action : "CONTACT", deal.name);
    const description = planDescription(deal);
    if (summary === existing.summary && description === existing.description) continue;
    db.update(calendarEvents)
      .set({ summary, description, sequence: existing.sequence + 1, updatedAt: now() })
      .where(eq(calendarEvents.uid, existing.uid))
      .run();
  }
}

function presentDeal(row: typeof deals.$inferSelect) {
  ensureProducts(row);
  for (const product of productsFor(row.id)) {
    if (product.devicePresetId) prefillProductSlot(db, row.id, product.id, product.devicePresetId, product.devicePresetId);
  }
  ensureLeaseRow(row);
  return {
    ...row,
    plans: confirmedPlans(row.id).map((event) => publicPlan(event)!),
    plan: publicPlan(confirmedPlans(row.id)[0] ?? null),
    productName: productLabel(row),
    lineName: lookupName(row.lineId),
    sourceName: lookupName(row.sourceId),
    ownerName: lookupName(row.ownerId),
    specialtyName: lookupName(row.specialtyId),
    competitorName: lookupName(row.competitorId),
    items: itemsFor(row.id),
    products: productsFor(row.id),
    leases: leasesFor(row.id),
    processes: processesFor(row.id),
    logs: logsFor(row.id),
    costs: costsFor(row.id),
  };
}

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/place", async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return c.json({ error: "Ort fehlt" }, 400);
  }
  const coordinates = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lon));
    url.searchParams.set("zoom", "16");
    url.searchParams.set("addressdetails", "1");
    const response = await fetch(url, {
      headers: { "User-Agent": "ksw-minicrm/1.0 (local)", "Accept-Language": "de" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return c.json({ place: coordinates });
    const data = await response.json() as { address?: PlaceAddress; display_name?: string };
    return c.json({ place: placeLabel(data.address ?? {}, data.display_name ?? "") || coordinates });
  } catch {
    return c.json({ place: coordinates });
  }
});

app.post("/api/login", async (c) => {
  const body = await c.req.json<{ password?: string }>();
  if (!body.password || !passwordMatches(body.password)) {
    return c.json({ error: "Passwort stimmt nicht" }, 401);
  }
  writeSession(c);
  return c.json({ ok: true });
});

app.post("/api/logout", (c) => {
  clearSession(c);
  return c.json({ ok: true });
});

app.get("/api/session", (c) => c.json({ ok: true }));

registerSettingsRoutes(app, db);

app.get("/api/prices", (c) => {
  return c.json(db.select().from(priceItems).orderBy(asc(priceItems.sort)).all());
});

app.post("/api/prices", async (c) => {
  const body = await c.req.json<{
    kind?: string;
    name?: string;
    purchaseNet?: number;
    accessoryAmount?: number;
    listGross?: number;
  }>();
  if (body.kind !== "device" && body.kind !== "accessory") return c.json({ error: "Art fehlt" }, 400);
  if (!body.name?.trim()) return c.json({ error: "Name fehlt" }, 400);
  const count = db.select().from(priceItems).all().length;
  const row = {
    id: uid(),
    kind: body.kind,
    name: body.name.trim(),
    purchaseNet: Number(body.purchaseNet) || 0,
    accessoryAmount: Number(body.accessoryAmount) || 0,
    listGross: Number(body.listGross) || 0,
    saleGross: null,
    devicePresetId: null,
    sort: count + 1,
  };
  db.insert(priceItems).values(row).run();
  return c.json(row);
});

app.patch("/api/prices/:id", async (c) => {
  const current = db.select().from(priceItems).where(eq(priceItems.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<Partial<typeof current>>();
  const presetId = body.devicePresetId === undefined ? current.devicePresetId : body.devicePresetId || null;
  const linked = presetId ? db.select().from(devicePresets).where(eq(devicePresets.id, presetId)).get() : undefined;
  const selecting = body.devicePresetId !== undefined && (body.devicePresetId || null) !== current.devicePresetId;
  let name = body.name?.trim() || current.name;
  let listGross = body.listGross ?? current.listGross;
  let purchaseNet = body.purchaseNet ?? current.purchaseNet;
  let saleGross = current.saleGross;
  if ("saleGross" in body) saleGross = body.saleGross == null ? null : finite(body.saleGross, current.saleGross ?? 0);
  if (selecting && linked) {
    name = linked.name;
    listGross = linked.listPrice;
    purchaseNet = linked.purchaseNet;
  } else if (linked) {
    const presetPatch: { name?: string; listPrice?: number; purchaseNet?: number } = {};
    if (body.name?.trim() && body.name.trim() !== linked.name) presetPatch.name = body.name.trim();
    if (body.listGross != null && body.listGross !== linked.listPrice) presetPatch.listPrice = body.listGross;
    if (body.purchaseNet != null && body.purchaseNet !== linked.purchaseNet) presetPatch.purchaseNet = body.purchaseNet;
    if (presetPatch.name || presetPatch.listPrice != null || presetPatch.purchaseNet != null) {
      db.update(devicePresets).set(presetPatch).where(eq(devicePresets.id, linked.id)).run();
      const savedPreset = db.select().from(devicePresets).where(eq(devicePresets.id, linked.id)).get();
      if (savedPreset) pushPresetToDeals(db, savedPreset);
    }
  }
  db.update(priceItems)
    .set({
      name,
      kind: selecting ? "device" : body.kind === "device" || body.kind === "accessory" ? body.kind : current.kind,
      purchaseNet,
      accessoryAmount: body.accessoryAmount ?? current.accessoryAmount,
      listGross,
      saleGross,
      devicePresetId: presetId,
    })
    .where(eq(priceItems.id, current.id))
    .run();
  return c.json(db.select().from(priceItems).where(eq(priceItems.id, current.id)).get());
});

app.delete("/api/prices/:id", (c) => {
  db.delete(priceItems).where(eq(priceItems.id, c.req.param("id"))).run();
  return c.json({ ok: true });
});

function rememberFirstLease() {
  const first = db.select().from(leaseOffers).orderBy(asc(leaseOffers.sort)).get();
  if (!first) return;
  db.update(settings)
    .set({ leaseMonths: first.months, leaseResidual: first.residual, leaseResidualMode: "rate" })
    .where(eq(settings.id, 1))
    .run();
}

app.get("/api/lease-offers", (c) => {
  return c.json(db.select().from(leaseOffers).orderBy(asc(leaseOffers.sort)).all());
});

app.post("/api/lease-offers", async (c) => {
  const body = await c.req.json<{ months?: number; residual?: number }>();
  const count = db.select().from(leaseOffers).all().length;
  const row = {
    id: uid(),
    months: Math.round(Number(body.months) || 0),
    residual: Number(body.residual) || 0,
    sort: count + 1,
  };
  db.insert(leaseOffers).values(row).run();
  rememberFirstLease();
  return c.json(row);
});

app.patch("/api/lease-offers/:id", async (c) => {
  const current = db.select().from(leaseOffers).where(eq(leaseOffers.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ months?: number; residual?: number }>();
  db.update(leaseOffers)
    .set({
      months: body.months == null ? current.months : Math.round(Number(body.months) || 0),
      residual: body.residual == null ? current.residual : Number(body.residual) || 0,
    })
    .where(eq(leaseOffers.id, current.id))
    .run();
  rememberFirstLease();
  return c.json(db.select().from(leaseOffers).where(eq(leaseOffers.id, current.id)).get());
});

app.delete("/api/lease-offers/:id", (c) => {
  db.delete(leaseOffers).where(eq(leaseOffers.id, c.req.param("id"))).run();
  rememberFirstLease();
  return c.json({ ok: true });
});

function finite(value: unknown, fallback: number) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

registerDevicePresetRoutes(app, db, {
  removePresetDocuments(id) {
    for (const row of ownedDocuments("preset", id)) deleteDocument(row.id, false);
  },
});

function filesDir() {
  const dir = path.join(dataDir, "files");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function ownedDocuments(ownerKind: string, ownerId: string) {
  return ownedDocumentRows(db, ownerKind, ownerId);
}

function deleteDocument(id: string, rememberSkip: boolean) {
  deleteStoredDocument(db, filesDir(), id, rememberSkip);
}

const STANDARD_DOCS = "standard";

async function storeUpload(ownerKind: "preset" | "deal" | "standard" | "card", ownerId: string, file: File, sourceId: string | null = null) {
  if (file.size > 25 * 1024 * 1024) throw new Error("Die Datei ist größer als 25 MB.");
  const id = uid();
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(filesDir(), id), bytes);
  const sort = ownedDocuments(ownerKind, ownerId).length + 1;
  const row = {
    id,
    ownerKind,
    ownerId,
    name: file.name || "Dokument",
    mime: file.type || "application/octet-stream",
    sourceId,
    sort,
  };
  db.insert(documents).values(row).run();
  return row;
}

function takenFiles(body: Record<string, unknown>) {
  const value = body.file;
  const list = Array.isArray(value) ? value : [value];
  return list.filter((item): item is File => item instanceof File);
}

function syncDealDocuments(dealId: string) {
  if (!dealById(dealId)) return;
  syncProductDocuments(db, filesDir(), dealId);
}

app.get("/api/standard-documents", (c) => {
  return c.json(ownedDocuments("standard", STANDARD_DOCS));
});

app.post("/api/standard-documents", async (c) => {
  const files = takenFiles(await c.req.parseBody());
  if (files.length === 0) return c.json({ error: "Datei fehlt" }, 400);
  try {
    const saved = [];
    for (const file of files) saved.push(await storeUpload("standard", STANDARD_DOCS, file));
    return c.json(saved);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Fehler" }, 400);
  }
});

app.get("/api/device-presets/:id/documents", (c) => {
  return c.json(ownedDocuments("preset", c.req.param("id")));
});

app.post("/api/device-presets/:id/documents", async (c) => {
  const preset = db.select().from(devicePresets).where(eq(devicePresets.id, c.req.param("id"))).get();
  if (!preset) return c.json({ error: "Nicht gefunden" }, 404);
  const files = takenFiles(await c.req.parseBody());
  if (files.length === 0) return c.json({ error: "Datei fehlt" }, 400);
  try {
    const saved = [];
    for (const file of files) saved.push(await storeUpload("preset", preset.id, file));
    return c.json(saved);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Fehler" }, 400);
  }
});

app.get("/api/deals/:id/documents", (c) => {
  const deal = dealById(c.req.param("id"));
  if (!deal) return c.json({ error: "Nicht gefunden" }, 404);
  syncDealDocuments(deal.id);
  return c.json(ownedDocuments("deal", deal.id));
});

app.post("/api/deals/:id/documents", async (c) => {
  const deal = dealById(c.req.param("id"));
  if (!deal) return c.json({ error: "Nicht gefunden" }, 404);
  const files = takenFiles(await c.req.parseBody());
  if (files.length === 0) return c.json({ error: "Datei fehlt" }, 400);
  try {
    const saved = [];
    for (const file of files) saved.push(await storeUpload("deal", deal.id, file));
    return c.json(saved);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Fehler" }, 400);
  }
});

app.get("/api/deals/:id/card", (c) => {
  const deal = dealById(c.req.param("id"));
  if (!deal) return c.json({ error: "Nicht gefunden" }, 404);
  return c.json(ownedDocuments("card", deal.id)[0] ?? null);
});

app.post("/api/deals/:id/card", async (c) => {
  const deal = dealById(c.req.param("id"));
  if (!deal) return c.json({ error: "Nicht gefunden" }, 404);
  const file = takenFiles(await c.req.parseBody())[0];
  if (!file) return c.json({ error: "Bild fehlt" }, 400);
  for (const row of ownedDocuments("card", deal.id)) deleteDocument(row.id, false);
  try {
    const saved = await storeUpload("card", deal.id, file);
    const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || file.type.split("/")[1] || "jpg").toLowerCase();
    const name = `Visitenkarte.${ext === "jpeg" ? "jpg" : ext}`;
    db.update(documents).set({ name }).where(eq(documents.id, saved.id)).run();
    addLog(deal.id, "card", "", null, saved.id);
    return c.json(presentDeal(dealById(deal.id)!));
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Fehler" }, 400);
  }
});

function headerWord(value: string) {
  if (/^[\t\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function recipientHeader(name: string, email: string) {
  const raw = email.trim().replace(/[\r\n]/g, "");
  if (!raw) return "To:";
  if (raw.includes("<") && raw.includes(">")) return `To: ${raw}`;
  const address = raw.replace(/[<>]/g, "");
  const display = name.trim();
  if (!display) return `To: <${address}>`;
  if (/^[\t\x20-\x7E]*$/.test(display)) return `To: "${display.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" <${address}>`;
  return `To: ${headerWord(display)} <${address}>`;
}

function wrapBase64(value: Buffer) {
  return value.toString("base64").replace(/(.{76})/g, "$1\r\n");
}

function outboxDraft(deal: typeof deals.$inferSelect) {
  syncDealDocuments(deal.id);
  const boundary = `crm_${uid()}`;
  const template = loadSettings(db).mailBody || "Guten Tag {name},\n\nanbei die Unterlagen.";
  const text = `${template.replaceAll("{name}", deal.name).replace(/\r?\n/g, "\r\n").replace(/\s*$/, "")}\r\n`;
  const parts = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(text, "utf8")),
  ];
  const names: string[] = [];
  for (const row of ownedDocuments("deal", deal.id)) {
    const full = path.join(filesDir(), row.id);
    if (!fs.existsSync(full)) continue;
    names.push(row.name);
    const filename = row.name.replace(/["\r\n]/g, "");
    parts.push(
      `--${boundary}`,
      `Content-Type: ${row.mime || "application/octet-stream"}`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      "",
      wrapBase64(fs.readFileSync(full)),
    );
  }
  parts.push(`--${boundary}--`, "");
  const message = [
    "X-Unsent: 1",
    recipientHeader(deal.name, deal.email),
    `Subject: ${headerWord(`Angebot ${deal.name}`)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    parts.join("\r\n"),
  ].join("\r\n");
  const download = `Angebot ${deal.name}.eml`.replace(/[\\/:*?"<>|]/g, "");
  return { message, download, names };
}

function storeOutbox(deal: typeof deals.$inferSelect) {
  const draft = outboxDraft(deal);
  const filename = `${uid()}.eml`;
  const dir = path.join(dataDir, "sent");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), draft.message);
  return { filename, download: draft.download, names: draft.names };
}

function keepCardLogs() {
  const cards = db.select().from(documents).where(eq(documents.ownerKind, "card")).all();
  for (const card of cards) {
    const listed = db.select().from(logEntries).where(and(eq(logEntries.kind, "card"), eq(logEntries.filePath, card.id))).get();
    if (listed) continue;
    const deal = dealById(card.ownerId);
    const process = openProcess(card.ownerId);
    db.insert(logEntries).values({
      id: uid(),
      dealId: card.ownerId,
      processId: process.id,
      kind: "card",
      body: "",
      audioPath: null,
      filePath: card.id,
      createdAt: deal?.createdAt ?? now(),
    }).run();
  }
}

function keepEarlierSentMail() {
  const missing = db.select().from(logEntries).all().filter((entry) => entry.kind === "mail" && !entry.filePath);
  for (const entry of missing) {
    const deal = dealById(entry.dealId);
    if (!deal) continue;
    const sent = storeOutbox(deal);
    const extra = sent.names.length ? `Dateien: ${sent.names.join(", ")}.` : "Keine Dateien im Postausgang.";
    const body = entry.body.includes("Dateien:") || entry.body.includes("Keine Dateien") ? entry.body : `${entry.body} ${extra}`;
    db.update(logEntries).set({ filePath: sent.filename, body }).where(eq(logEntries.id, entry.id)).run();
  }
}

function sentNote(nextDate: string | null, names: string[]) {
  const when = nextDate ? nextDate.slice(8, 10) + "." + nextDate.slice(5, 7) + "." + nextDate.slice(0, 4) : "";
  const lead = when ? `Angebot gesendet. Nächster Termin ${when}.` : "Angebot gesendet.";
  const files = names.length ? `Dateien: ${names.join(", ")}.` : "Keine Dateien im Postausgang.";
  return `${lead} ${files}`;
}

app.get("/api/deals/:id/outbox.eml", (c) => {
  const deal = dealById(c.req.param("id"));
  if (!deal) return c.json({ error: "Nicht gefunden" }, 404);
  if (!devicesChosen(deal.id)) return c.json({ error: "Kein Gerät ausgewählt" }, 400);
  const draft = outboxDraft(deal);
  return c.body(draft.message, 200, {
    "Content-Type": "message/rfc822; charset=utf-8",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(draft.download)}`,
  });
});

app.get("/api/logs/:id/mail.eml", (c) => {
  const entry = db.select().from(logEntries).where(eq(logEntries.id, c.req.param("id"))).get();
  const filename = entry?.filePath ? path.basename(entry.filePath) : "";
  const full = filename ? path.join(dataDir, "sent", filename) : "";
  if (!entry || entry.kind !== "mail" || !full || !fs.existsSync(full)) return c.json({ error: "Nicht gefunden" }, 404);
  const deal = dealById(entry.dealId);
  const download = `Angebot ${deal?.name ?? "Gesendet"}.eml`.replace(/[\\/:*?"<>|]/g, "");
  return c.body(fs.readFileSync(full), 200, {
    "Content-Type": "message/rfc822; charset=utf-8",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(download)}`,
  });
});

app.get("/api/documents/:id", (c) => {
  const row = db.select().from(documents).where(eq(documents.id, c.req.param("id"))).get();
  const file = row ? path.join(filesDir(), row.id) : "";
  if (!row || !fs.existsSync(file)) return c.json({ error: "Nicht gefunden" }, 404);
  const data = fs.readFileSync(file);
  return c.body(new Uint8Array(data), 200, {
    "Content-Type": row.mime || "application/octet-stream",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`,
  });
});

app.delete("/api/documents/:id", (c) => {
  deleteDocument(c.req.param("id"), true);
  return c.json({ ok: true });
});

app.get("/api/deals", (c) => {
  const all = c.req.query("all") === "1";
  const closed = c.req.query("closed") === "1";
  const stages = closed ? ["SALE", "NOSALE"] : [...OPEN_STAGES];
  const rows = db.select().from(deals).all().filter((row) => !row.binnedAt && (all || (!row.offPipelineAt && stages.includes(row.stage as (typeof stages)[number]))));
  return c.json(rows.map((row) => ({ ...row, productName: productLabel(row), offerTotal: offerTotal(row.id), plan: publicPlan(confirmedPlans(row.id)[0] ?? null) })));
});

function calendarRows() {
  return db
    .select()
    .from(calendarEvents)
    .all()
    .flatMap((event) => {
      const plan = publicPlan(event);
      if (!plan || plan.status !== "CONFIRMED") return [];
      const deal = dealById(plan.dealId);
      if (!deal || deal.binnedAt || deal.offPipelineAt || !OPEN_STAGES.includes(deal.stage as (typeof OPEN_STAGES)[number])) return [];
      return [{ ...plan, dealName: deal.name, practice: deal.practice, city: deal.city, stage: deal.stage }];
    })
    .sort((a, b) => a.dtstart.localeCompare(b.dtstart));
}

app.get("/api/calendar", (c) => c.json(calendarRows()));

app.get("/api/calendar.ics", (c) => c.text(toIcs(calendarRows()), 200, {
  "Content-Type": "text/calendar; charset=utf-8",
}));

app.delete("/api/deals/:id/plan", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const eventUid = c.req.query("uid") ?? "";
  if (!eventUid || !clearPlan(row.id, eventUid)) return c.json({ error: "Nicht gefunden" }, 404);
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/plan", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ action?: string; date?: string; time?: string; uid?: string }>();
  if (!body.action || !isNextAction(body.action)) return c.json({ error: "Aktion fehlt" }, 400);
  if (!savePlan(row, body.action, body.date ?? "", body.time ?? "", body.uid)) return c.json({ error: "Zeitpunkt fehlt" }, 400);
  return c.json(presentDeal(dealById(row.id)!));
});

registerContactRoutes(app, db, (id) => presentDeal(dealById(id)!), filesDir());

app.get("/api/today", (c) => {
  const rows = db
    .select()
    .from(deals)
    .all()
    .filter((row) => !row.binnedAt && !row.offPipelineAt && row.nextDate && OPEN_STAGES.includes(row.stage as (typeof OPEN_STAGES)[number]))
    .sort((a, b) => (a.nextDate ?? "").localeCompare(b.nextDate ?? ""));
  return c.json(rows.map((row) => ({ ...row, productName: productLabel(row), plan: publicPlan(confirmedPlans(row.id)[0] ?? null) })));
});

app.get("/api/duplicates", (c) => {
  return c.json(duplicateLeads(c.req.query("phone") ?? "", c.req.query("email") ?? "", c.req.query("except") || undefined));
});

app.get("/api/search", (c) => {
  const q = (c.req.query("q") ?? "").trim();
  if (!q) return c.json([]);
  const needle = `%${q}%`;
  const direct = db
    .select()
    .from(deals)
    .where(
      or(
        like(deals.name, needle),
        like(deals.practice, needle),
        like(deals.city, needle),
        like(deals.street, needle),
        like(deals.phone, needle),
        like(deals.email, needle),
      ),
    )
    .all();
  const fromNotes = db
    .select({ dealId: logEntries.dealId })
    .from(logEntries)
    .where(like(logEntries.body, needle))
    .all()
    .map((row) => row.dealId);
  const ids = new Set([...direct.map((row) => row.id), ...fromNotes]);
  const rows = [...ids]
    .map((id) => dealById(id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row && !row.binnedAt))
    .slice(0, 20);
  return c.json(rows.map((row) => ({ id: row.id, name: row.name, practice: row.practice, city: row.city, stage: row.stage })));
});

function attachPrice(dealId: string, priceId: string | undefined) {
  if (!priceId) return;
  const price = db.select().from(priceItems).where(eq(priceItems.id, priceId)).get();
  if (!price) return;
  const sort = itemsFor(dealId).length + 1;
  db.insert(dealItems)
    .values({
      id: uid(),
      dealId,
      priceItemId: price.id,
      kind: price.kind,
      name: price.name,
      purchaseNet: price.purchaseNet,
      accessoryAmount: price.accessoryAmount,
      listGross: price.listGross,
      saleGross: price.saleGross,
      devicePresetId: price.devicePresetId,
      offerGross: price.saleGross ?? price.listGross,
      sort,
    })
    .run();
}

app.post("/api/deals", async (c) => {
  const body = await c.req.json<{
    name?: string;
    practice?: string;
    city?: string;
    street?: string;
    phone?: string;
    email?: string;
    productId?: string | null;
    devicePresetId?: string | null;
    lineId?: string | null;
    sourceId?: string | null;
    ownerId?: string | null;
    specialtyId?: string | null;
    nextAction?: string;
    nextDate?: string | null;
    leadDate?: string | null;
    capturedPlace?: string | null;
    chance?: number | null;
    note?: string;
    priceItemId?: string | null;
  }>();
  const name = body.name?.trim();
  if (!name) return c.json({ error: "Name fehlt" }, 400);
  const prefs = loadSettings(db);
  const id = uid();
  const stamp = now();
  db.insert(deals)
    .values({
      id,
      name,
      practice: body.practice?.trim() ?? "",
      city: body.city?.trim() ?? "",
      street: body.street?.trim() ?? "",
      phone: body.phone?.trim() ?? "",
      email: body.email?.trim() ?? "",
      stage: "NEW",
      productId: body.productId ?? null,
      devicePresetId: body.devicePresetId ?? null,
      lineId: null,
      sourceId: body.sourceId ?? null,
      ownerId: body.ownerId ?? prefs.defaultOwnerId,
      specialtyId: body.specialtyId ?? null,
      competitorId: null,
      chance: body.chance ?? 25,
      nextAction: body.nextAction || "CONTACT",
      nextDate: body.nextDate || null,
      leadDate: leadDay(body.leadDate, stamp.slice(0, 10)),
      capturedPlace: body.capturedPlace?.trim() || "",
      leaseMonths: null,
      leaseResidual: null,
      leaseRate: null,
      createdAt: stamp,
      updatedAt: stamp,
    })
    .run();
  if (body.note?.trim()) addLog(id, "note", body.note.trim());
  attachPrice(id, body.priceItemId ?? undefined);
  const created = dealById(id)!;
  if (created.nextDate) savePlan(created, isNextAction(created.nextAction) ? created.nextAction : "CONTACT", created.nextDate, "09:00");
  const presented = presentDeal(dealById(id)!);
  syncDealDocuments(id);
  return c.json(presented);
});

app.get("/api/bin", (c) => {
  const rows = db.select().from(deals).all().filter((row) => row.binnedAt).sort((a, b) => (b.binnedAt ?? "").localeCompare(a.binnedAt ?? ""));
  return c.json(rows.map((row) => ({ ...row, productName: productLabel(row) })));
});

app.post("/api/deals/:id/bin", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  if (!row.binnedAt) {
    db.update(deals).set({ binnedAt: now(), updatedAt: now() }).where(eq(deals.id, row.id)).run();
  }
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/restore", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  db.update(deals).set({ binnedAt: null, updatedAt: now() }).where(eq(deals.id, row.id)).run();
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/pipeline", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json().catch(() => ({} as { active?: boolean }));
  if (body.active && row.offPipelineAt) {
    db.update(deals).set({ offPipelineAt: null, updatedAt: now() }).where(eq(deals.id, row.id)).run();
    addLog(row.id, "state", "In die Pipeline");
  } else if (!body.active && !row.offPipelineAt) {
    db.update(deals).set({ offPipelineAt: now(), updatedAt: now() }).where(eq(deals.id, row.id)).run();
    addLog(row.id, "state", "Aus der Pipeline");
  }
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/office-mail", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ kind?: string; date?: string }>().catch(() => ({} as { kind?: string; date?: string }));
  const note: Record<string, string> = {
    keep: "Zusage an Backoffice. Gerät bleibt.",
    "exchange-stock": "Zusage an Backoffice. Werksneues Gerät aus eigenem Lager.",
    "exchange-delivery": "Zusage an Backoffice. Werksneues Gerät zur Lieferung.",
    "pickup-us": "Angebot abgelehnt. Abholung durch uns.",
    "pickup-office": "Angebot abgelehnt. Abholung durch Backoffice.",
    declined: "Angebot abgelehnt.",
    invoice: "Rechnung an Backoffice. Gerät vor Ort.",
    "lease-contract": "Leasingvertrag an Backoffice.",
  };
  const kind = body.kind ?? "";
  const text = note[kind];
  if (!text) return c.json({ error: "Art fehlt" }, 400);
  if (kind === "invoice" && !row.onSite) return c.json({ error: "Gerät ist nicht vor Ort" }, 400);
  if (kind === "keep") {
    db.update(deals).set({ closeKind: "keep", updatedAt: now() }).where(eq(deals.id, row.id)).run();
  } else if (kind === "exchange-stock" || kind === "exchange-delivery") {
    db.update(deals).set({ closeKind: "exchange", exchangeSource: kind === "exchange-stock" ? "stock" : "delivery", onSite: 0, updatedAt: now() }).where(eq(deals.id, row.id)).run();
  } else if (kind === "pickup-us" || kind === "pickup-office") {
    const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : plusDays(0);
    savePlan(dealById(row.id)!, "CONTACT", date, "09:00", `plan:${row.id}:pickup`, `Abholung: ${row.name}`);
  }
  addLog(row.id, "mail", text);
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/probe-papers", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  if (row.stage !== "PROBE") return c.json({ error: "Keine Probestellung" }, 400);
  savePlan(row, "CONTACT", plusDays(21), "09:00", `plan:${row.id}:probe-end`, `Abschluss: ${row.name}`);
  addLog(row.id, "mail", "Mietvertrag und Einweisungsunterlagen an Backoffice.");
  return c.json(presentDeal(dealById(row.id)!));
});

app.get("/api/deals/:id", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  return c.json(presentDeal(row));
});

app.patch("/api/deals/:id", async (c) => {
  const current = dealById(c.req.param("id"));
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<Record<string, unknown>>();
  let nextStage = typeof body.stage === "string" ? body.stage : current.stage;
  if (!isStage(nextStage)) return c.json({ error: "Unbekannte Stufe" }, 400);
  const lossReason = typeof body.lossReason === "string" ? body.lossReason.trim() : "";
  if (nextStage === "NOSALE" && current.stage !== "NOSALE" && !lossReason) {
    return c.json({ error: "Grund fehlt" }, 400);
  }
  if ((nextStage === "OFFER" || nextStage === "PROBE") && current.stage !== nextStage && !devicesChosen(current.id)) {
    return c.json({ error: "Kein Gerät ausgewählt" }, 400);
  }
  if (nextStage === "PROBE" && current.stage !== "PROBE" && !current.probeAt) {
    return c.json({ error: "Termin fehlt" }, 400);
  }
  if (nextStage === "PROBE" && current.stage !== "PROBE" && current.deviceSource !== "stock" && current.deviceSource !== "delivery") {
    return c.json({ error: "Geräteherkunft fehlt" }, 400);
  }
  const saleError = saleTransitionError(current.stage, nextStage, body.signed);
  if (saleError) return c.json({ error: saleError }, 400);
  if (typeof body.devicePresetId === "string" && body.devicePresetId && !db.select().from(devicePresets).where(eq(devicePresets.id, body.devicePresetId)).get()) {
    return c.json({ error: "Gerät nicht gefunden" }, 400);
  }
  if (current.stage === "NOSALE" && nextStage !== "NOSALE") {
    if (body.nosaleChoice !== "new" && body.nosaleChoice !== "revert") {
      return c.json({ error: "Absage bleibt, bis sie zurückgenommen oder als neuer Lead geführt wird." }, 400);
    }
    nextStage = body.nosaleChoice === "new" ? "NEW" : stageBeforeLoss(current.id);
  }
  db.update(deals)
    .set({
      name: typeof body.name === "string" ? body.name.trim() || current.name : current.name,
      practice: typeof body.practice === "string" ? body.practice : current.practice,
      city: typeof body.city === "string" ? body.city : current.city,
      street: typeof body.street === "string" ? body.street : current.street,
      phone: typeof body.phone === "string" ? body.phone : current.phone,
      email: typeof body.email === "string" ? body.email : current.email,
      stage: nextStage,
      qualified: nextStage === "NEW" ? 0 : current.qualified ? 1 : body.qualified ? 1 : 0,
      productId: body.productId === undefined ? current.productId : (body.productId as string | null),
      devicePresetId: body.devicePresetId === undefined ? current.devicePresetId : (body.devicePresetId as string | null),
      lineId: body.lineId === undefined ? current.lineId : (body.lineId as string | null),
      sourceId: body.sourceId === undefined ? current.sourceId : (body.sourceId as string | null),
      ownerId: body.ownerId === undefined ? current.ownerId : (body.ownerId as string | null),
      specialtyId: body.specialtyId === undefined ? current.specialtyId : (body.specialtyId as string | null),
      competitorId: body.competitorId === undefined ? current.competitorId : (body.competitorId as string | null),
      chance: body.verbal === true ? 90 : body.chance === undefined ? current.chance : (body.chance as number | null),
      nextAction: typeof body.nextAction === "string" ? body.nextAction : current.nextAction,
      nextDate: body.nextDate === undefined ? current.nextDate : (body.nextDate as string | null),
      leadDate: body.leadDate === undefined ? current.leadDate : leadDay(body.leadDate, null),
      capturedPlace: body.capturedPlace === undefined ? current.capturedPlace : String(body.capturedPlace ?? "").trim(),
      probeAt: body.probeAt === undefined ? current.probeAt : (typeof body.probeAt === "string" && body.probeAt.includes("T") ? body.probeAt : null),
      deviceSource: body.deviceSource === undefined ? current.deviceSource : (body.deviceSource === "stock" || body.deviceSource === "delivery" ? body.deviceSource : null),
      onSite: body.onSite === undefined ? current.onSite : body.onSite ? 1 : 0,
      closeKind: body.closeKind === undefined ? current.closeKind : (body.closeKind === "keep" || body.closeKind === "exchange" ? body.closeKind : null),
      exchangeSource: body.exchangeSource === undefined ? current.exchangeSource : (body.exchangeSource === "stock" || body.exchangeSource === "delivery" ? body.exchangeSource : null),
      docBriefing: body.docBriefing === undefined ? current.docBriefing : body.docBriefing ? 1 : 0,
      docOffer: nextStage === "SALE" && current.stage !== "SALE" ? 1 : body.docOffer === undefined ? current.docOffer : body.docOffer ? 1 : 0,
      docLease: body.docLease === undefined ? current.docLease : body.docLease ? 1 : 0,
      leaseMonths: body.leaseMonths === undefined ? current.leaseMonths : (body.leaseMonths as number | null),
      leaseResidual: body.leaseResidual === undefined ? current.leaseResidual : (body.leaseResidual as number | null),
      leaseDown: body.leaseDown === undefined ? current.leaseDown : (body.leaseDown as number | null),
      leaseRate: body.leaseRate === undefined ? current.leaseRate : (body.leaseRate as number | null),
      leaseResidualMode: body.leaseResidualMode === "amount" || body.leaseResidualMode === "rate" ? body.leaseResidualMode : current.leaseResidualMode,
      earnVisits: body.earnVisits === undefined ? current.earnVisits : (body.earnVisits as number | null),
      earnFee: body.earnFee === undefined ? current.earnFee : (body.earnFee as number | null),
      earnWeeks: body.earnWeeks === undefined ? current.earnWeeks : (body.earnWeeks as number | null),
      updatedAt: now(),
    })
    .where(eq(deals.id, current.id))
    .run();
  if (nextStage !== current.stage) addLog(current.id, "stage", `${current.stage} → ${nextStage}`);
  if (nextStage === "NOSALE" && current.stage !== "NOSALE") addLog(current.id, "loss", lossReason);
  const saved = dealById(current.id)!;
  if (typeof body.probeAt === "string" && saved.probeAt) {
    const [probeDate, probeClock] = saved.probeAt.split("T");
    savePlan(saved, "CONTACT", probeDate, probeClock.slice(0, 5), `plan:${saved.id}:probe`, `Probestellung: ${saved.name}`);
  }
  if (body.verbal === true && !db.select().from(logEntries).where(and(eq(logEntries.dealId, current.id), eq(logEntries.body, "Mündliche Zusage"))).get()) {
    addLog(current.id, "state", "Mündliche Zusage");
  }
  relabelPlan(saved);
  if (body.nextDate !== undefined || typeof body.nextAction === "string") {
    const action = isNextAction(saved.nextAction) ? saved.nextAction : "CONTACT";
    const currentPlan = confirmedPlans(saved.id)[0];
    if (saved.nextDate) savePlan(saved, action, saved.nextDate, currentPlan?.dtstart.slice(11, 16) || "09:00", currentPlan?.uid);
  }
  if (body.devicePresetId !== undefined) {
    ensureProducts(current);
    const first = productsFor(current.id)[0];
    const next = (body.devicePresetId as string | null) || null;
    if (first) {
      const deviceError = assignProductDevice(db, filesDir(), current.id, first.id, next);
      if (deviceError) return c.json({ error: deviceError }, 400);
    } else syncDealDocuments(current.id);
  }
  return c.json(presentDeal(dealById(current.id)!));
});

app.patch("/api/logs/:id", async (c) => {
  const current = db.select().from(logEntries).where(eq(logEntries.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  if (current.kind === "note") return c.json({ error: "Notizen bleiben nach dem Speichern." }, 400);
  const body = await c.req.json<{ body?: string }>();
  db.update(logEntries).set({ body: body.body ?? "" }).where(eq(logEntries.id, current.id)).run();
  const row = dealById(current.dealId);
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  return c.json(presentDeal(row));
});

app.delete("/api/logs/:id", (c) => {
  const current = db.select().from(logEntries).where(eq(logEntries.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  if (current.kind !== "note" && current.kind !== "voice" && current.kind !== "card") return c.json({ error: "Dieser Eintrag bleibt." }, 400);
  if (current.audioPath) {
    const full = path.join(dataDir, "audio", path.basename(current.audioPath));
    if (fs.existsSync(full)) fs.unlinkSync(full);
  }
  if (current.kind === "card" && current.filePath) deleteDocument(current.filePath, false);
  db.delete(logEntries).where(eq(logEntries.id, current.id)).run();
  const row = dealById(current.dealId);
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  return c.json(presentDeal(row));
});

app.post("/api/deals/:id/costs", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ name?: string; yearly?: number }>();
  const name = body.name?.trim();
  if (!name) return c.json({ error: "Name fehlt" }, 400);
  const sort = costsFor(row.id).length + 1;
  db.insert(practiceCosts)
    .values({ id: uid(), dealId: row.id, name, yearly: Number(body.yearly) || 0, sort })
    .run();
  return c.json(presentDeal(dealById(row.id)!));
});

app.patch("/api/costs/:id", async (c) => {
  const current = db.select().from(practiceCosts).where(eq(practiceCosts.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ name?: string; yearly?: number }>();
  db.update(practiceCosts)
    .set({
      name: body.name?.trim() || current.name,
      yearly: body.yearly === undefined ? current.yearly : Number(body.yearly) || 0,
    })
    .where(eq(practiceCosts.id, current.id))
    .run();
  return c.json(presentDeal(dealById(current.dealId)!));
});

app.delete("/api/costs/:id", (c) => {
  const current = db.select().from(practiceCosts).where(eq(practiceCosts.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  db.delete(practiceCosts).where(eq(practiceCosts.id, current.id)).run();
  return c.json(presentDeal(dealById(current.dealId)!));
});

app.post("/api/deals/:id/offer-request", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  if (!devicesChosen(row.id)) return c.json({ error: "Kein Gerät ausgewählt" }, 400);
  addLog(row.id, "mail", "Angebotsanfrage versendet.");
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/offer-sent", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  if (!devicesChosen(row.id)) return c.json({ error: "Kein Gerät ausgewählt" }, 400);
  const body = await c.req.json<{ nextDate?: string | null }>();
  const nextDate = typeof body.nextDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.nextDate) ? body.nextDate : null;
  const nextStage = row.stage === "NEW" || row.stage === "QUAL" ? "OFFER" : row.stage;
  db.update(deals)
    .set({ stage: nextStage, nextDate, updatedAt: now() })
    .where(eq(deals.id, row.id))
    .run();
  const moved = dealById(row.id)!;
  if (nextDate) savePlan(moved, isNextAction(moved.nextAction) ? moved.nextAction : "CONTACT", nextDate, "09:00");
  if (nextStage !== row.stage) addLog(row.id, "stage", `${row.stage} → ${nextStage}`);
  const sent = storeOutbox(row);
  addLog(row.id, "mail", sentNote(nextDate, sent.names), null, sent.filename);
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/notes", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ body?: string }>();
  const text = body.body?.trim();
  if (!text) return c.json({ error: "Notiz fehlt" }, 400);
  addLog(row.id, "note", text);
  return c.json(presentDeal(dealById(row.id)!));
});

app.post("/api/deals/:id/items", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ priceItemId?: string }>();
  if (body.priceItemId) attachPrice(row.id, body.priceItemId);
  else {
    db.insert(dealItems).values({
      id: uid(),
      dealId: row.id,
      priceItemId: null,
      kind: "device",
      name: "Neue Position",
      purchaseNet: 0,
      accessoryAmount: 0,
      listGross: 0,
      saleGross: null,
      devicePresetId: null,
      offerGross: 0,
      sort: itemsFor(row.id).length + 1,
    }).run();
  }
  return c.json(presentDeal(dealById(row.id)!));
});

app.patch("/api/deal-items/:id", async (c) => {
  const current = db.select().from(dealItems).where(eq(dealItems.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<Partial<typeof current>>();
  const presetId = body.devicePresetId === undefined ? current.devicePresetId : body.devicePresetId || null;
  const linked = presetId ? db.select().from(devicePresets).where(eq(devicePresets.id, presetId)).get() : undefined;
  const selecting = body.devicePresetId !== undefined && (body.devicePresetId || null) !== current.devicePresetId;
  let name = body.name?.trim() || current.name;
  let listGross = current.listGross;
  let purchaseNet = current.purchaseNet;
  let saleGross = current.saleGross;
  let kind = body.kind === "device" || body.kind === "accessory" ? body.kind : current.kind;
  if ("saleGross" in body) saleGross = body.saleGross == null ? null : finite(body.saleGross, current.saleGross ?? 0);
  if (selecting && linked) {
    name = linked.name;
    listGross = linked.listPrice;
    purchaseNet = linked.purchaseNet;
    kind = "device";
    saleGross = null;
  }
  db.update(dealItems)
    .set({
      name,
      kind,
      purchaseNet,
      accessoryAmount: body.accessoryAmount ?? current.accessoryAmount,
      listGross,
      saleGross,
      devicePresetId: presetId,
      offerGross: saleGross ?? listGross,
    })
    .where(eq(dealItems.id, current.id))
    .run();
  if (body.devicePresetId !== undefined) linkOfferDevice(current.dealId, current.id, presetId, current.productSlotId);
  return c.json(presentDeal(dealById(current.dealId)!));
});

function mirrorFirstProduct(dealId: string) {
  const first = productsFor(dealId)[0];
  db.update(deals).set({ devicePresetId: first?.devicePresetId ?? null, updatedAt: now() }).where(eq(deals.id, dealId)).run();
}

function linkOfferDevice(dealId: string, itemId: string, presetId: string | null, previousSlotId: string | null) {
  const slots = productsFor(dealId);
  if (presetId) {
    const linked = previousSlotId ? slots.find((slot) => slot.id === previousSlotId) : undefined;
    const empty = slots.find((slot) => !slot.devicePresetId);
    const slotId = linked?.id ?? empty?.id;
    if (slotId) {
      db.update(dealProducts).set({ devicePresetId: presetId }).where(eq(dealProducts.id, slotId)).run();
      if (previousSlotId !== slotId) db.update(dealItems).set({ productSlotId: slotId }).where(eq(dealItems.id, itemId)).run();
    } else {
      const id = uid();
      db.insert(dealProducts).values({ id, dealId, devicePresetId: presetId, sort: slots.length + 1 }).run();
      db.update(dealItems).set({ productSlotId: id }).where(eq(dealItems.id, itemId)).run();
    }
  } else if (previousSlotId && slots.some((slot) => slot.id === previousSlotId)) {
    if (slots.length > 1) {
      db.delete(dealProducts).where(eq(dealProducts.id, previousSlotId)).run();
      db.update(dealItems).set({ productSlotId: null }).where(eq(dealItems.id, itemId)).run();
    } else {
      db.update(dealProducts).set({ devicePresetId: null }).where(eq(dealProducts.id, previousSlotId)).run();
    }
  }
  mirrorFirstProduct(dealId);
  syncDealDocuments(dealId);
}

app.delete("/api/deal-items/:id", (c) => {
  const current = db.select().from(dealItems).where(eq(dealItems.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  db.delete(dealItems).where(eq(dealItems.id, current.id)).run();
  if (current.productSlotId && productsFor(current.dealId).some((slot) => slot.id === current.productSlotId)) {
    if (productsFor(current.dealId).length > 1) db.delete(dealProducts).where(eq(dealProducts.id, current.productSlotId)).run();
    else db.update(dealProducts).set({ devicePresetId: null }).where(eq(dealProducts.id, current.productSlotId)).run();
    mirrorFirstProduct(current.dealId);
    syncDealDocuments(current.dealId);
  }
  return c.json(presentDeal(dealById(current.dealId)!));
});

function rememberLeadLease(dealId: string) {
  const first = leasesFor(dealId)[0];
  db.update(deals)
    .set({
      leaseMonths: first?.months ?? null,
      leaseResidual: first?.residual ?? null,
      leaseDown: first?.downPayment ?? null,
      leaseResidualMode: first ? "rate" : null,
      updatedAt: now(),
    })
    .where(eq(deals.id, dealId))
    .run();
}

app.post("/api/deals/:id/leases", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const prefs = loadSettings(db);
  const body = await c.req.json<{ months?: number; residual?: number; downPayment?: number }>();
  const sort = leasesFor(row.id).length + 1;
  db.insert(dealLeases).values({
    id: uid(),
    dealId: row.id,
    months: Math.round(Number(body.months) || prefs.leaseMonths),
    residual: Number.isFinite(Number(body.residual)) ? Number(body.residual) : prefs.leaseResidual,
    downPayment: Number(body.downPayment) || 0,
    sort,
  }).run();
  rememberLeadLease(row.id);
  return c.json(presentDeal(dealById(row.id)!));
});

app.patch("/api/deal-leases/:id", async (c) => {
  const current = db.select().from(dealLeases).where(eq(dealLeases.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ months?: number; residual?: number; downPayment?: number }>();
  db.update(dealLeases)
    .set({
      months: body.months === undefined ? current.months : Math.round(Number(body.months) || 0),
      residual: body.residual === undefined ? current.residual : Number(body.residual) || 0,
      downPayment: body.downPayment === undefined ? current.downPayment : Number(body.downPayment) || 0,
    })
    .where(eq(dealLeases.id, current.id))
    .run();
  rememberLeadLease(current.dealId);
  return c.json(presentDeal(dealById(current.dealId)!));
});

app.delete("/api/deal-leases/:id", (c) => {
  const current = db.select().from(dealLeases).where(eq(dealLeases.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  if (leasesFor(current.dealId).length <= 1) return c.json({ error: "Die letzte Laufzeit bleibt." }, 400);
  db.delete(dealLeases).where(eq(dealLeases.id, current.id)).run();
  rememberLeadLease(current.dealId);
  return c.json(presentDeal(dealById(current.dealId)!));
});

app.post("/api/deals/:id/products", (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  ensureProducts(row);
  const slots = productsFor(row.id);
  db.insert(dealProducts).values({
    id: uid(),
    dealId: row.id,
    devicePresetId: null,
    sort: slots.length + 1,
  }).run();
  return c.json(presentDeal(dealById(row.id)!));
});

app.patch("/api/deal-products/:id", async (c) => {
  const current = db.select().from(dealProducts).where(eq(dealProducts.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  const body = await c.req.json<{ devicePresetId?: string | null }>();
  const next = body.devicePresetId === undefined ? current.devicePresetId : body.devicePresetId || null;
  const deviceError = assignProductDevice(db, filesDir(), current.dealId, current.id, next);
  if (deviceError) return c.json({ error: deviceError }, 400);
  if (productsFor(current.dealId)[0]?.id === current.id) {
    db.update(deals).set({ updatedAt: now() }).where(eq(deals.id, current.dealId)).run();
  }
  return c.json(presentDeal(dealById(current.dealId)!));
});

app.delete("/api/deal-products/:id", (c) => {
  const current = db.select().from(dealProducts).where(eq(dealProducts.id, c.req.param("id"))).get();
  if (!current) return c.json({ error: "Nicht gefunden" }, 404);
  if (productsFor(current.dealId).length <= 1) return c.json({ error: "Das letzte Produkt bleibt." }, 400);
  const line = itemsFor(current.dealId).find((item) => item.productSlotId === current.id && item.saleGross == null);
  if (line) db.delete(dealItems).where(eq(dealItems.id, line.id)).run();
  db.delete(dealProducts).where(eq(dealProducts.id, current.id)).run();
  const first = productsFor(current.dealId)[0];
  db.update(deals).set({ devicePresetId: first?.devicePresetId ?? null, updatedAt: now() }).where(eq(deals.id, current.dealId)).run();
  syncDealDocuments(current.dealId);
  return c.json(presentDeal(dealById(current.dealId)!));
});

app.post("/api/deals/:id/voice", async (c) => {
  const row = dealById(c.req.param("id"));
  if (!row) return c.json({ error: "Nicht gefunden" }, 404);
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File)) return c.json({ error: "Aufnahme fehlt" }, 400);
  const entryId = uid();
  const mime = file.type || "audio/webm";
  const ext = mime.includes("mp4") || mime.includes("m4a") ? "m4a" : "webm";
  const filename = `${entryId}.${ext}`;
  const full = path.join(dataDir, "audio", filename);
  fs.writeFileSync(full, Buffer.from(await file.arrayBuffer()));
  addLog(row.id, "voice", "", filename);
  return c.json(presentDeal(dealById(row.id)!));
});

app.get("/api/audio/:file", (c) => {
  const filename = path.basename(c.req.param("file"));
  const full = path.join(dataDir, "audio", filename);
  if (!fs.existsSync(full)) return c.json({ error: "Nicht gefunden" }, 404);
  const type = full.endsWith(".m4a") ? "audio/mp4" : "audio/webm";
  return c.body(fs.readFileSync(full), 200, { "Content-Type": type });
});

app.get("/api/export", (c) => {
  const includeClosed = c.req.query("closed") === "1";
  const stages = includeClosed ? [...STAGES] : [...OPEN_STAGES];
  const rows = db
    .select()
    .from(deals)
    .all()
    .filter((row) => !row.binnedAt && !row.offPipelineAt && stages.includes(row.stage as (typeof stages)[number]))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  return c.json(rows.map((row) => ({
    name: row.name,
    practice: row.practice,
    city: row.city,
    street: row.street,
    phone: row.phone,
    email: row.email,
    product: productLabel(row) ?? "",
    specialty: lookupName(row.specialtyId) ?? "",
    source: lookupName(row.sourceId) ?? "",
    stage: row.stage,
    nextDate: row.nextDate ?? "",
    leadDate: row.leadDate ?? "",
    note: logsFor(row.id)
      .filter((entry) => entry.kind === "note")
      .map((entry) => entry.body.trim())
      .filter(Boolean)
      .join("\n"),
  })));
});

app.post("/api/paste", async (c) => {
  const body = await c.req.json<{ text?: string }>();
  const parsed = parseLead(body.text ?? "");
  if (!parsed) return c.json({ error: "Keine Felder erkannt" }, 400);
  const catalog = db.select().from(priceItems).all();
  const match = catalog.find((item) => item.name.toLowerCase() === parsed.product.toLowerCase());
  const product = db.select().from(lookups).where(and(eq(lookups.kind, "product"), eq(lookups.name, parsed.product))).get();
  return c.json({ ...parsed, priceItemId: match?.id ?? null, productId: product?.id ?? null });
});

app.get("/api/backup-hint", (c) => {
  const file = path.join(dataDir, "crm.sqlite");
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  return c.json({ dataDir, bytes: size });
});

if (process.env.NODE_ENV === "production") {
  app.use("/*", serveStatic({ root: "./dist/client" }));
  app.get("*", (c) => c.html(fs.readFileSync("./dist/client/index.html", "utf8")));
}

const port = Number(process.env.PORT || 8797);
keepEarlierSentMail();
keepCardLogs();
serve({ fetch: app.fetch, port }, () => {
  console.log(`mini crm on ${port}`);
});
