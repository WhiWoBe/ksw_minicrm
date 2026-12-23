import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const lookups = sqliteTable("lookups", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  sort: integer("sort").notNull(),
});

export const deals = sqliteTable("deals", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  practice: text("practice").notNull().default(""),
  city: text("city").notNull().default(""),
  street: text("street").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  website: text("website").notNull().default(""),
  stage: text("stage").notNull().default("NEW"),
  qualified: integer("qualified").notNull().default(0),
  productId: text("product_id"),
  lineId: text("line_id"),
  sourceId: text("source_id"),
  ownerId: text("owner_id"),
  chance: integer("chance"),
  specialtyId: text("specialty_id"),
  competitorId: text("competitor_id"),
  nextAction: text("next_action").notNull().default("CONTACT"),
  nextDate: text("next_date"),
  leadDate: text("lead_date"),
  capturedPlace: text("captured_place"),
  binnedAt: text("binned_at"),
  offPipelineAt: text("off_pipeline_at"),
  probeAt: text("probe_at"),
  offerSentAt: text("offer_sent_at"),
  trialStatus: text("trial_status").notNull().default("none"),
  trialResolvedAt: text("trial_resolved_at"),
  offerRevision: integer("offer_revision").notNull().default(0),
  pickupPending: integer("pickup_pending").notNull().default(0),
  deviceSource: text("device_source"),
  onSite: integer("on_site").notNull().default(0),
  closeKind: text("close_kind"),
  exchangeSource: text("exchange_source"),
  docBriefing: integer("doc_briefing").notNull().default(0),
  docOffer: integer("doc_offer").notNull().default(0),
  docLease: integer("doc_lease").notNull().default(0),
  devicePresetId: text("device_preset_id"),
  leaseMonths: integer("lease_months"),
  leaseResidual: real("lease_residual"),
  leaseDown: real("lease_down"),
  leaseRate: real("lease_rate"),
  leaseResidualMode: text("lease_residual_mode"),
  earnVisits: integer("earn_visits"),
  earnFee: real("earn_fee"),
  earnWeeks: integer("earn_weeks"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const salesProcesses = sqliteTable("sales_processes", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  status: text("status").notNull().default("open"),
  openedAt: text("opened_at").notNull(),
  closedAt: text("closed_at"),
});

export const logEntries = sqliteTable("log_entries", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  processId: text("process_id").notNull(),
  kind: text("kind").notNull(),
  body: text("body").notNull().default(""),
  audioPath: text("audio_path"),
  filePath: text("file_path"),
  createdAt: text("created_at").notNull(),
});

export const priceItems = sqliteTable("price_items", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  purchaseNet: real("purchase_net").notNull(),
  accessoryAmount: real("accessory_amount").notNull().default(0),
  listGross: real("list_gross").notNull(),
  saleGross: real("sale_gross"),
  devicePresetId: text("device_preset_id"),
  sort: integer("sort").notNull(),
});

export const dealItems = sqliteTable("deal_items", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  priceItemId: text("price_item_id"),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  purchaseNet: real("purchase_net").notNull(),
  accessoryAmount: real("accessory_amount").notNull(),
  listGross: real("list_gross").notNull(),
  saleGross: real("sale_gross"),
  devicePresetId: text("device_preset_id"),
  productSlotId: text("product_slot_id"),
  offerGross: real("offer_gross").notNull(),
  sort: integer("sort").notNull(),
});

export const dealProducts = sqliteTable("deal_products", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  devicePresetId: text("device_preset_id"),
  sort: integer("sort").notNull(),
});

export const practiceCosts = sqliteTable("practice_costs", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  name: text("name").notNull(),
  yearly: real("yearly").notNull(),
  sort: integer("sort").notNull(),
});

export const devicePresets = sqliteTable("device_presets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  listPrice: real("list_price").notNull().default(0),
  purchaseNet: real("purchase_net").notNull().default(0),
  serviceYearly: real("service_yearly").notNull().default(0),
  revisionCost: real("revision_cost").notNull().default(0),
  revisionMillion: real("revision_million").notNull().default(1),
  impulses: real("impulses").notNull().default(2000),
  leaseMonthly: real("lease_monthly").notNull().default(400),
  sort: integer("sort").notNull(),
});

export const documents = sqliteTable("documents", {
  id: text("id").primaryKey(),
  ownerKind: text("owner_kind").notNull(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  mime: text("mime").notNull().default("application/octet-stream"),
  sourceId: text("source_id"),
  sort: integer("sort").notNull(),
});

export const documentSkips = sqliteTable("document_skips", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  sourceId: text("source_id").notNull(),
});

export const dealLeases = sqliteTable("deal_leases", {
  id: text("id").primaryKey(),
  dealId: text("deal_id").notNull(),
  months: integer("months").notNull(),
  residual: real("residual").notNull(),
  downPayment: real("down_payment").notNull().default(0),
  sort: integer("sort").notNull(),
});

export const leaseOffers = sqliteTable("lease_offers", {
  id: text("id").primaryKey(),
  months: integer("months").notNull(),
  residual: real("residual").notNull(),
  sort: integer("sort").notNull(),
});

export const calendarEvents = sqliteTable("calendar_events", {
  uid: text("uid").primaryKey(),
  dealId: text("deal_id").notNull(),
  action: text("action").notNull(),
  summary: text("summary").notNull(),
  description: text("description").notNull().default(""),
  dtstart: text("dtstart").notNull(),
  dtend: text("dtend").notNull(),
  status: text("status").notNull().default("CONFIRMED"),
  sequence: integer("sequence").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  vatRate: real("vat_rate").notNull(),
  leaseMonths: integer("lease_months").notNull(),
  leaseResidual: real("lease_residual").notNull(),
  leaseResidualMode: text("lease_residual_mode").notNull().default("rate"),
  leaseRate: real("lease_rate").notNull(),
  followUpDays: integer("follow_up_days").notNull().default(7),
  mailBody: text("mail_body").notNull().default("Guten Tag {name},\n\nanbei die Unterlagen."),
  offerRequestTo: text("offer_request_to").notNull().default(""),
  defaultLineId: text("default_line_id"),
  defaultOwnerId: text("default_owner_id"),
});
