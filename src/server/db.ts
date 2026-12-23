import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eventTimes, isNextAction, planDescription, planSummary } from "../shared/calendar.js";
import * as schema from "./schema.js";

const MIGRATION = `
CREATE TABLE IF NOT EXISTS lookups (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  practice TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'NEW',
  qualified INTEGER NOT NULL DEFAULT 0,
  product_id TEXT,
  line_id TEXT,
  source_id TEXT,
  owner_id TEXT,
  chance INTEGER,
  specialty_id TEXT,
  competitor_id TEXT,
  next_action TEXT NOT NULL DEFAULT 'CONTACT',
  next_date TEXT,
  lead_date TEXT,
  captured_place TEXT,
  device_preset_id TEXT,
  lease_months INTEGER,
  lease_residual REAL,
  lease_down REAL,
  lease_rate REAL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deals_stage ON deals(stage);
CREATE INDEX IF NOT EXISTS deals_next_date ON deals(next_date);
CREATE TABLE IF NOT EXISTS calendar_events (
  uid TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  dtstart TEXT NOT NULL,
  dtend TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  sequence INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calendar_events_start ON calendar_events(dtstart);
CREATE INDEX IF NOT EXISTS calendar_events_deal ON calendar_events(deal_id);
CREATE TABLE IF NOT EXISTS sales_processes (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  opened_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS sales_processes_deal ON sales_processes(deal_id);
CREATE TABLE IF NOT EXISTS log_entries (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  process_id TEXT,
  kind TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  audio_path TEXT,
  file_path TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS log_deal ON log_entries(deal_id);
CREATE TABLE IF NOT EXISTS price_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  purchase_net REAL NOT NULL,
  accessory_amount REAL NOT NULL DEFAULT 0,
  list_gross REAL NOT NULL,
  sale_gross REAL,
  device_preset_id TEXT,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deal_items (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  price_item_id TEXT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  purchase_net REAL NOT NULL,
  accessory_amount REAL NOT NULL,
  list_gross REAL NOT NULL,
  sale_gross REAL,
  device_preset_id TEXT,
  product_slot_id TEXT,
  offer_gross REAL NOT NULL,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deal_products (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  device_preset_id TEXT,
  sort INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deal_products_deal ON deal_products(deal_id);
CREATE TABLE IF NOT EXISTS practice_costs (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  name TEXT NOT NULL,
  yearly REAL NOT NULL,
  sort INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS practice_costs_deal ON practice_costs(deal_id);
CREATE TABLE IF NOT EXISTS device_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  list_price REAL NOT NULL DEFAULT 0,
  purchase_net REAL NOT NULL DEFAULT 0,
  maintenance_yearly REAL NOT NULL DEFAULT 0,
  service_yearly REAL NOT NULL DEFAULT 0,
  revision_cost REAL NOT NULL DEFAULT 0,
  revision_million REAL NOT NULL DEFAULT 1,
  impulses REAL NOT NULL DEFAULT 2000,
  lease_monthly REAL NOT NULL DEFAULT 400,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  owner_kind TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  source_id TEXT,
  sort INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner_kind, owner_id);
CREATE TABLE IF NOT EXISTS document_skips (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  source_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deal_leases (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  months INTEGER NOT NULL,
  residual REAL NOT NULL,
  down_payment REAL NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deal_leases_deal ON deal_leases(deal_id);
CREATE TABLE IF NOT EXISTS lease_offers (
  id TEXT PRIMARY KEY,
  months INTEGER NOT NULL,
  residual REAL NOT NULL,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  vat_rate REAL NOT NULL,
  lease_months INTEGER NOT NULL,
  lease_residual REAL NOT NULL,
  lease_rate REAL NOT NULL,
  follow_up_days INTEGER NOT NULL DEFAULT 7,
  mail_body TEXT NOT NULL DEFAULT 'Guten Tag {name},

anbei die Unterlagen.',
  offer_request_to TEXT NOT NULL DEFAULT '',
  default_line_id TEXT,
  default_owner_id TEXT
);
`;

export function migratePrepStages(sqlite: Database.Database) {
  const columns = new Set(
    (sqlite.prepare("PRAGMA table_info(deals)").all() as { name: string }[]).map((row) => row.name),
  );
  if (!columns.has("offer_sent_at") || !columns.has("trial_status") || !columns.has("trial_resolved_at")) return;
  sqlite.exec(`
    UPDATE deals
    SET offer_sent_at = COALESCE(NULLIF(offer_sent_at, ''), updated_at),
        stage = 'PREP'
    WHERE stage = 'OFFER';
    UPDATE deals
    SET offer_sent_at = COALESCE(NULLIF(offer_sent_at, ''), updated_at),
        trial_status = CASE
          WHEN COALESCE(trial_status, 'none') IN ('', 'none') AND probe_at IS NOT NULL AND probe_at != '' THEN 'scheduled'
          WHEN COALESCE(trial_status, '') = '' THEN 'none'
          ELSE trial_status
        END,
        stage = 'PREP'
    WHERE stage = 'PROBE';
    UPDATE deals
    SET offer_sent_at = COALESCE(NULLIF(offer_sent_at, ''), updated_at)
    WHERE stage IN ('DECIDE', 'SALE') AND (offer_sent_at IS NULL OR offer_sent_at = '');
    UPDATE deals SET trial_status = 'none' WHERE trial_status IS NULL OR trial_status = '';
  `);
}

export function openDatabase(dataDir: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, "audio"), { recursive: true });
  const sqlite = new Database(path.join(dataDir, "crm.sqlite"));
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(MIGRATION);
  const dealColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(deals)").all() as { name: string }[]).map((row) => row.name),
  );
  const dealAdds: [string, string][] = [
    ["lease_residual_mode", "TEXT"],
    ["earn_visits", "INTEGER"],
    ["earn_fee", "REAL"],
    ["earn_weeks", "INTEGER"],
    ["device_preset_id", "TEXT"],
    ["lease_down", "REAL"],
    ["qualified", "INTEGER NOT NULL DEFAULT 0"],
    ["lead_date", "TEXT"],
    ["captured_place", "TEXT"],
    ["website", "TEXT NOT NULL DEFAULT ''"],
    ["binned_at", "TEXT"],
    ["off_pipeline_at", "TEXT"],
    ["probe_at", "TEXT"],
    ["street", "TEXT NOT NULL DEFAULT ''"],
    ["device_source", "TEXT"],
    ["on_site", "INTEGER NOT NULL DEFAULT 0"],
    ["close_kind", "TEXT"],
    ["exchange_source", "TEXT"],
    ["doc_briefing", "INTEGER NOT NULL DEFAULT 0"],
    ["doc_offer", "INTEGER NOT NULL DEFAULT 0"],
    ["doc_lease", "INTEGER NOT NULL DEFAULT 0"],
    ["offer_sent_at", "TEXT"],
    ["trial_status", "TEXT NOT NULL DEFAULT 'none'"],
    ["trial_resolved_at", "TEXT"],
    ["offer_revision", "INTEGER NOT NULL DEFAULT 0"],
    ["pickup_pending", "INTEGER NOT NULL DEFAULT 0"],
  ];
  for (const [name, type] of dealAdds) {
    if (!dealColumns.has(name)) sqlite.exec(`ALTER TABLE deals ADD COLUMN ${name} ${type}`);
  }
  migratePrepStages(sqlite);
  if (!dealColumns.has("qualified")) {
    sqlite.exec("UPDATE deals SET qualified = 1 WHERE stage != 'NEW'");
  }
  if (!dealColumns.has("lead_date")) {
    sqlite.exec("UPDATE deals SET lead_date = substr(created_at, 1, 10) WHERE lead_date IS NULL OR lead_date = ''");
  }
  const settingColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(settings)").all() as { name: string }[]).map((row) => row.name),
  );
  if (!settingColumns.has("lease_residual_mode")) {
    sqlite.exec("ALTER TABLE settings ADD COLUMN lease_residual_mode TEXT NOT NULL DEFAULT 'rate'");
  }
  if (!settingColumns.has("follow_up_days")) {
    sqlite.exec("ALTER TABLE settings ADD COLUMN follow_up_days INTEGER NOT NULL DEFAULT 7");
  }
  if (!settingColumns.has("mail_body")) {
    sqlite.exec(`ALTER TABLE settings ADD COLUMN mail_body TEXT NOT NULL DEFAULT 'Guten Tag {name},

anbei die Unterlagen.'`);
  }
  if (!settingColumns.has("offer_request_to")) {
    sqlite.exec("ALTER TABLE settings ADD COLUMN offer_request_to TEXT NOT NULL DEFAULT ''");
  }
  const logColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(log_entries)").all() as { name: string }[]).map((row) => row.name),
  );
  if (logColumns.size > 0 && !logColumns.has("file_path")) {
    sqlite.exec("ALTER TABLE log_entries ADD COLUMN file_path TEXT");
  }
  assignSalesProcesses(sqlite);
  sqlite.exec(`
    UPDATE device_presets
    SET service_yearly = COALESCE(service_yearly, 0) + COALESCE(maintenance_yearly, 0),
        maintenance_yearly = 0
    WHERE COALESCE(maintenance_yearly, 0) != 0
  `);
  sqlite.exec("UPDATE deals SET stage = 'PROC' WHERE stage = 'TRIAL'");
  sqlite.exec("CREATE TABLE IF NOT EXISTS schema_marks (id TEXT PRIMARY KEY)");
  const stagesMarked = sqlite.prepare("SELECT 1 AS ok FROM schema_marks WHERE id = 'stages-decide'").get();
  if (!stagesMarked) {
    sqlite.exec("UPDATE deals SET stage = 'QUAL' WHERE stage = 'INFO'");
    sqlite.exec("UPDATE deals SET stage = 'DECIDE' WHERE stage IN ('PROC', 'TRIAL')");
    sqlite.exec(`
      UPDATE deals SET stage = 'DECIDE'
      WHERE stage = 'OFFER'
        AND id IN (
          SELECT deal_id FROM log_entries
          WHERE kind = 'mail' AND body LIKE 'Angebot gesendet%'
        )
    `);
    sqlite.prepare("INSERT INTO schema_marks (id) VALUES ('stages-decide')").run();
  }
  const presetColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(device_presets)").all() as { name: string }[]).map((row) => row.name),
  );
  if (presetColumns.size > 0 && !presetColumns.has("impulses")) {
    sqlite.exec("ALTER TABLE device_presets ADD COLUMN impulses REAL NOT NULL DEFAULT 2000");
  }
  if (presetColumns.size > 0 && !presetColumns.has("lease_monthly")) {
    sqlite.exec("ALTER TABLE device_presets ADD COLUMN lease_monthly REAL NOT NULL DEFAULT 400");
  }
  if (presetColumns.size > 0 && !presetColumns.has("purchase_net")) {
    sqlite.exec("ALTER TABLE device_presets ADD COLUMN purchase_net REAL NOT NULL DEFAULT 0");
    sqlite.exec(`
      UPDATE device_presets
      SET purchase_net = (
        SELECT purchase_net FROM price_items
        WHERE price_items.device_preset_id = device_presets.id
        ORDER BY sort LIMIT 1
      )
      WHERE EXISTS (
        SELECT 1 FROM price_items WHERE price_items.device_preset_id = device_presets.id
      )
    `);
  }
  const priceColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(price_items)").all() as { name: string }[]).map((row) => row.name),
  );
  if (priceColumns.size > 0 && !priceColumns.has("device_preset_id")) {
    sqlite.exec("ALTER TABLE price_items ADD COLUMN device_preset_id TEXT");
  }
  if (priceColumns.size > 0 && !priceColumns.has("sale_gross")) {
    sqlite.exec("ALTER TABLE price_items ADD COLUMN sale_gross REAL");
  }
  const itemColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(deal_items)").all() as { name: string }[]).map((row) => row.name),
  );
  if (itemColumns.size > 0 && !itemColumns.has("sale_gross")) {
    sqlite.exec("ALTER TABLE deal_items ADD COLUMN sale_gross REAL");
  }
  if (itemColumns.size > 0 && !itemColumns.has("device_preset_id")) {
    sqlite.exec("ALTER TABLE deal_items ADD COLUMN device_preset_id TEXT");
  }
  if (itemColumns.size > 0 && !itemColumns.has("product_slot_id")) {
    sqlite.exec("ALTER TABLE deal_items ADD COLUMN product_slot_id TEXT");
  }
  const uniquePlan = (sqlite.prepare("PRAGMA index_list(calendar_events)").all() as { unique: number; origin: string }[])
    .some((row) => row.unique === 1 && row.origin === "u");
  if (uniquePlan) {
    sqlite.exec(`
      CREATE TABLE calendar_events_next (
        uid TEXT PRIMARY KEY,
        deal_id TEXT NOT NULL,
        action TEXT NOT NULL,
        summary TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        dtstart TEXT NOT NULL,
        dtend TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'CONFIRMED',
        sequence INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO calendar_events_next (
        uid, deal_id, action, summary, description, dtstart, dtend, status, sequence, created_at, updated_at
      )
      SELECT uid, deal_id, action, summary, description, dtstart, dtend, status, sequence, created_at, updated_at
      FROM calendar_events;
      DROP TABLE calendar_events;
      ALTER TABLE calendar_events_next RENAME TO calendar_events;
      CREATE INDEX IF NOT EXISTS calendar_events_start ON calendar_events(dtstart);
      CREATE INDEX IF NOT EXISTS calendar_events_deal ON calendar_events(deal_id);
    `);
  }
  const pendingPlans = sqlite.prepare(`
    SELECT id, name, practice, city, phone, email, next_action, next_date, created_at, updated_at
    FROM deals
    WHERE next_date IS NOT NULL AND next_date != ''
      AND NOT EXISTS (SELECT 1 FROM calendar_events WHERE calendar_events.deal_id = deals.id)
  `).all() as {
    id: string;
    name: string;
    practice: string;
    city: string;
    phone: string;
    email: string;
    next_action: string;
    next_date: string;
    created_at: string;
    updated_at: string;
  }[];
  const insertPlan = sqlite.prepare(`
    INSERT INTO calendar_events (
      uid, deal_id, action, summary, description, dtstart, dtend, status, sequence, created_at, updated_at
    ) VALUES (
      @uid, @dealId, @action, @summary, @description, @dtstart, @dtend, 'CONFIRMED', 0, @createdAt, @updatedAt
    )
  `);
  for (const row of pendingPlans) {
    const action = isNextAction(row.next_action) ? row.next_action : "CONTACT";
    const times = eventTimes(row.next_date.slice(0, 10), "09:00");
    if (!times) continue;
    insertPlan.run({
      uid: `plan:${row.id}`,
      dealId: row.id,
      action,
      summary: planSummary(action, row.name),
      description: planDescription(row),
      dtstart: times.dtstart,
      dtend: times.dtend,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }
  return drizzle(sqlite, { schema });
}

function assignSalesProcesses(sqlite: Database.Database) {
  const logColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(log_entries)").all() as { name: string }[]).map((row) => row.name),
  );
  if (logColumns.size > 0 && !logColumns.has("process_id")) {
    sqlite.exec("ALTER TABLE log_entries ADD COLUMN process_id TEXT");
  }
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS sales_processes (
      id TEXT PRIMARY KEY,
      deal_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      opened_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS sales_processes_deal ON sales_processes(deal_id);
    CREATE INDEX IF NOT EXISTS log_process ON log_entries(process_id);
  `);
  const deals = sqlite.prepare(`
    SELECT DISTINCT deal_id AS id FROM log_entries WHERE process_id IS NULL OR process_id = ''
  `).all() as { id: string }[];
  const logsFor = sqlite.prepare(`
    SELECT id, kind, body, created_at FROM log_entries WHERE deal_id = ? ORDER BY created_at, id
  `);
  const assigned = sqlite.prepare(`
    SELECT COUNT(*) AS n FROM log_entries
    WHERE deal_id = ? AND process_id IS NOT NULL AND process_id != ''
  `);
  const insertProcess = sqlite.prepare(`
    INSERT INTO sales_processes (id, deal_id, status, opened_at, closed_at) VALUES (?, ?, 'open', ?, NULL)
  `);
  const closeProcess = sqlite.prepare(`UPDATE sales_processes SET status = ?, closed_at = ? WHERE id = ?`);
  const setLog = sqlite.prepare(`UPDATE log_entries SET process_id = ? WHERE id = ?`);
  const run = sqlite.transaction(() => {
    for (const deal of deals) {
      if ((assigned.get(deal.id) as { n: number }).n > 0) continue;
      const logs = logsFor.all(deal.id) as { id: string; kind: string; body: string; created_at: string }[];
      let processId: string | null = null;
      const start = (at: string) => {
        processId = crypto.randomUUID();
        insertProcess.run(processId, deal.id, at);
      };
      const finish = (status: "sale" | "loss", at: string) => {
        closeProcess.run(status, at, processId);
        processId = null;
      };
      for (let index = 0; index < logs.length; index += 1) {
        const entry = logs[index];
        if (!processId) start(entry.created_at);
        setLog.run(processId, entry.id);
        const sale = entry.kind === "stage" && entry.body.endsWith("→ SALE");
        const loss = entry.kind === "stage" && entry.body.endsWith("→ NOSALE");
        if (sale) finish("sale", entry.created_at);
        else if (loss) {
          const next = logs[index + 1];
          if (next?.kind === "loss") {
            index += 1;
            setLog.run(processId, next.id);
            finish("loss", next.created_at);
          } else finish("loss", entry.created_at);
        }
      }
    }
  });
  run();
}

export type AppDatabase = ReturnType<typeof openDatabase>;
