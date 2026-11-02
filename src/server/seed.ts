import { eq } from "drizzle-orm";
import type { AppDatabase } from "./db.js";
import { devicePresets, leaseOffers, lookups, priceItems, settings } from "./schema.js";

function id(prefix: string, n: number) {
  return `${prefix}-${n}`;
}

export function seedIfEmpty(db: AppDatabase) {
  const existing = db.select().from(settings).get();
  if (existing) return;

  const rows: { id: string; kind: string; name: string; sort: number }[] = [
    { id: id("owner", 1), kind: "owner", name: "ME", sort: 1 },
    { id: id("source", 1), kind: "source", name: "Web", sort: 1 },
    { id: id("source", 2), kind: "source", name: "Messe", sort: 2 },
    { id: id("source", 3), kind: "source", name: "Empfehlung", sort: 3 },
    { id: id("source", 4), kind: "source", name: "Akquise", sort: 4 },
    { id: id("product", 1), kind: "product", name: "Gerät Beispiel", sort: 1 },
    { id: id("product", 2), kind: "product", name: "Wagen Beispiel", sort: 2 },
    { id: id("product", 3), kind: "product", name: "Handstück Beispiel", sort: 3 },
    { id: id("spec", 1), kind: "specialty", name: "Orthopädie", sort: 1 },
    { id: id("spec", 2), kind: "specialty", name: "Allgemeinmedizin", sort: 2 },
    { id: id("spec", 3), kind: "specialty", name: "Urologie", sort: 3 },
    { id: id("spec", 4), kind: "specialty", name: "Physiotherapie", sort: 4 },
    { id: id("spec", 5), kind: "specialty", name: "Heilpraktiker", sort: 5 },
    { id: id("spec", 6), kind: "specialty", name: "Veterinär", sort: 6 },
    { id: id("spec", 7), kind: "specialty", name: "Kardiologie", sort: 7 },
    { id: id("spec", 8), kind: "specialty", name: "Neurologie", sort: 8 },
    { id: id("spec", 9), kind: "specialty", name: "Sonstige", sort: 9 },
    { id: id("comp", 1), kind: "competitor", name: "Wettbewerber A", sort: 1 },
  ];
  db.insert(lookups).values(rows).run();

  db.insert(priceItems)
    .values([
      {
        id: "price-1",
        kind: "device",
        name: "Gerät Beispiel",
        purchaseNet: 6000,
        accessoryAmount: 0,
        listGross: 10000,
        sort: 1,
      },
      {
        id: "price-2",
        kind: "accessory",
        name: "Wagen Beispiel",
        purchaseNet: 400,
        accessoryAmount: 0,
        listGross: 800,
        sort: 2,
      },
      {
        id: "price-3",
        kind: "accessory",
        name: "Handstück Beispiel",
        purchaseNet: 300,
        accessoryAmount: 0,
        listGross: 500,
        sort: 3,
      },
    ])
    .run();

  db.insert(settings)
    .values({
      id: 1,
      vatRate: 0.19,
      leaseMonths: 60,
      leaseResidual: 0.2,
      leaseResidualMode: "rate",
      leaseRate: 0.08,
      followUpDays: 7,
      mailBody: "Guten Tag {name},\n\nanbei die Unterlagen.",
      offerRequestTo: "",
      defaultLineId: null,
      defaultOwnerId: id("owner", 1),
    })
    .run();
}

export function seedDevicePresets(db: AppDatabase) {
  const count = db.select().from(devicePresets).all().length;
  if (count > 0) return;
  db.insert(devicePresets)
    .values({
      id: "device-1",
      name: "Gerät Beispiel",
      listPrice: 20000,
      purchaseNet: 6000,
      serviceYearly: 500,
      revisionCost: 1000,
      revisionMillion: 1,
      impulses: 2000,
      leaseMonthly: 400,
      sort: 1,
    })
    .run();
}

export function linkPricePresets(db: AppDatabase) {
  const presets = db.select().from(devicePresets).all();
  const items = db.select().from(priceItems).all();
  for (const item of items) {
    if (item.devicePresetId) continue;
    const preset = presets.find((row) => row.name === item.name);
    if (!preset) continue;
    db.update(priceItems)
      .set({ devicePresetId: preset.id, name: preset.name, listGross: preset.listPrice })
      .where(eq(priceItems.id, item.id))
      .run();
  }
}

export function seedLeaseOffers(db: AppDatabase) {
  const count = db.select().from(leaseOffers).all().length;
  if (count > 0) return;
  const current = loadSettings(db);
  db.insert(leaseOffers)
    .values({ id: "lease-1", months: current.leaseMonths, residual: current.leaseResidual, sort: 1 })
    .run();
}

export function loadSettings(db: AppDatabase) {
  const row = db.select().from(settings).where(eq(settings.id, 1)).get();
  if (!row) throw new Error("settings missing");
  return row;
}
