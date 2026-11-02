import fs from "node:fs";
import path from "node:path";
import { and, asc, eq } from "drizzle-orm";
import type { AppDatabase } from "./db.js";
import { dealItems, dealProducts, deals, devicePresets, documentSkips, documents } from "./schema.js";

export type Sql = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

export type SyncEffects = { deleteFiles: string[] };

const STANDARD_DOCS = "standard";

export function ownedDocuments(sql: Sql, ownerKind: string, ownerId: string) {
  return sql.select().from(documents).where(and(eq(documents.ownerKind, ownerKind), eq(documents.ownerId, ownerId))).orderBy(asc(documents.sort)).all();
}

function productsFor(sql: Sql, dealId: string) {
  return sql.select().from(dealProducts).where(eq(dealProducts.dealId, dealId)).orderBy(asc(dealProducts.sort)).all();
}

function itemsFor(sql: Sql, dealId: string) {
  return sql.select().from(dealItems).where(eq(dealItems.dealId, dealId)).orderBy(asc(dealItems.sort)).all();
}

function presetIdsFor(sql: Sql, dealId: string) {
  return new Set(productsFor(sql, dealId).map((product) => product.devicePresetId).filter((id): id is string => Boolean(id)));
}

function removeStoredFile(fileDirectory: string, id: string, effects?: SyncEffects) {
  if (effects) {
    effects.deleteFiles.push(id);
    return;
  }
  fs.rmSync(path.join(fileDirectory, id), { force: true });
}

export function deleteStoredDocument(sql: Sql, fileDirectory: string, id: string, rememberSkip: boolean, effects?: SyncEffects) {
  const row = sql.select().from(documents).where(eq(documents.id, id)).get();
  if (!row) return;
  if (row.ownerKind === "preset" || row.ownerKind === "standard") {
    const copies = sql.select().from(documents).where(eq(documents.sourceId, row.id)).all();
    for (const copy of copies) {
      removeStoredFile(fileDirectory, copy.id, effects);
      sql.delete(documents).where(eq(documents.id, copy.id)).run();
    }
  }
  if (rememberSkip && row.ownerKind === "deal" && row.sourceId) {
    const already = sql.select().from(documentSkips).where(and(eq(documentSkips.dealId, row.ownerId), eq(documentSkips.sourceId, row.sourceId))).get();
    if (!already) sql.insert(documentSkips).values({ id: crypto.randomUUID(), dealId: row.ownerId, sourceId: row.sourceId }).run();
  }
  removeStoredFile(fileDirectory, row.id, effects);
  sql.delete(documents).where(eq(documents.id, row.id)).run();
}

function copyDocumentToDeal(sql: Sql, fileDirectory: string, dealId: string, source: { id: string; name: string; mime: string }, skipped: Set<string>) {
  const present = new Set(ownedDocuments(sql, "deal", dealId).map((row) => row.sourceId).filter(Boolean));
  if (present.has(source.id) || skipped.has(source.id)) return;
  const sourcePath = path.join(fileDirectory, source.id);
  if (!fs.existsSync(sourcePath)) return;
  const id = crypto.randomUUID();
  fs.copyFileSync(sourcePath, path.join(fileDirectory, id));
  sql.insert(documents).values({
    id,
    ownerKind: "deal",
    ownerId: dealId,
    name: source.name,
    mime: source.mime,
    sourceId: source.id,
    sort: ownedDocuments(sql, "deal", dealId).length + 1,
  }).run();
}

export function syncDealDocuments(sql: Sql, fileDirectory: string, dealId: string, effects?: SyncEffects) {
  fs.mkdirSync(fileDirectory, { recursive: true });
  for (const row of ownedDocuments(sql, "deal", dealId)) {
    if (!row.sourceId) continue;
    const source = sql.select().from(documents).where(eq(documents.id, row.sourceId)).get();
    if (!source) {
      deleteStoredDocument(sql, fileDirectory, row.id, false, effects);
      continue;
    }
    if (source.ownerKind === "preset" && !presetIdsFor(sql, dealId).has(source.ownerId)) {
      deleteStoredDocument(sql, fileDirectory, row.id, false, effects);
    }
  }
  const skipped = new Set(
    sql.select().from(documentSkips).where(eq(documentSkips.dealId, dealId)).all().map((row) => row.sourceId),
  );
  for (const source of ownedDocuments(sql, "standard", STANDARD_DOCS)) copyDocumentToDeal(sql, fileDirectory, dealId, source, skipped);
  for (const presetId of presetIdsFor(sql, dealId)) {
    for (const source of ownedDocuments(sql, "preset", presetId)) copyDocumentToDeal(sql, fileDirectory, dealId, source, skipped);
  }
}

export function prefillSlot(sql: Sql, dealId: string, slotId: string, previousPresetId: string | null, nextPresetId: string | null) {
  if (!nextPresetId) return;
  const preset = sql.select().from(devicePresets).where(eq(devicePresets.id, nextPresetId)).get();
  if (!preset) return;
  const items = itemsFor(sql, dealId);
  const owned = items.find((item) => item.productSlotId === slotId && item.saleGross == null);
  const orphan = items.find((item) => !item.productSlotId && item.saleGross == null && item.devicePresetId === (previousPresetId || nextPresetId));
  const target = owned ?? orphan;
  if (target) {
    sql.update(dealItems).set({
      productSlotId: slotId,
      devicePresetId: preset.id,
      kind: "device",
      name: preset.name,
      purchaseNet: preset.purchaseNet,
      listGross: preset.listPrice,
      saleGross: null,
      offerGross: preset.listPrice,
    }).where(eq(dealItems.id, target.id)).run();
    return;
  }
  if (items.some((item) => item.productSlotId === slotId)) return;
  sql.insert(dealItems).values({
    id: crypto.randomUUID(),
    dealId,
    priceItemId: null,
    kind: "device",
    name: preset.name,
    purchaseNet: preset.purchaseNet,
    accessoryAmount: 0,
    listGross: preset.listPrice,
    saleGross: null,
    devicePresetId: preset.id,
    productSlotId: slotId,
    offerGross: preset.listPrice,
    sort: items.length + 1,
  }).run();
}

export function assignProductDevice(sql: Sql, fileDirectory: string, dealId: string, slotId: string, nextPresetId: string | null, effects?: SyncEffects) {
  if (nextPresetId && !sql.select().from(devicePresets).where(eq(devicePresets.id, nextPresetId)).get()) {
    return "Gerät nicht gefunden";
  }
  const current = sql.select().from(dealProducts).where(eq(dealProducts.id, slotId)).get();
  if (!current || current.dealId !== dealId) return "Nicht gefunden";
  prefillSlot(sql, dealId, slotId, current.devicePresetId, nextPresetId);
  sql.update(dealProducts).set({ devicePresetId: nextPresetId }).where(eq(dealProducts.id, slotId)).run();
  if (productsFor(sql, dealId)[0]?.id === slotId) {
    sql.update(deals).set({ devicePresetId: nextPresetId }).where(eq(deals.id, dealId)).run();
  }
  syncDealDocuments(sql, fileDirectory, dealId, effects);
  return null;
}
