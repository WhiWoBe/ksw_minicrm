import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const stress = `
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ksw-sqlite-gc-"));
const db = new Database(path.join(dir, "gc.sqlite"));
db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, body TEXT)");
const insert = db.prepare("INSERT INTO t (body) VALUES (?)");
for (let i = 0; i < 200; i += 1) insert.run("row");
for (let i = 0; i < 1500; i += 1) {
  db.prepare("SELECT id, body FROM t WHERE id = " + ((i % 200) + 1)).get();
  if (i % 20 === 0) globalThis.gc();
}
globalThis.gc();
db.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log("survived");
`;

describe("better-sqlite3 statement collection", () => {
  it("stays alive while prepared statements are garbage-collected", () => {
    const result = spawnSync(
      process.execPath,
      ["--expose-gc", "--input-type=module", "--eval", stress],
      { cwd: path.resolve("."), encoding: "utf8" },
    );
    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0);
    expect(result.stdout).toContain("survived");
  });
});