import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), "data");
const source = path.join(dataDir, "crm.sqlite");
if (!fs.existsSync(source)) {
  console.error(`Keine Datenbank unter ${source}`);
  process.exit(1);
}
const backupDir = path.join(dataDir, "backups");
fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 10);
const destination = path.join(backupDir, `crm-${stamp}.sqlite`);
const db = new Database(source, { readonly: true });
await db.backup(destination);
db.close();
console.log(destination);
