/** Turn a markdown extract of the public GOÄ Anlage into src/shared/goae-catalog.ts. */
import { readFileSync, writeFileSync } from "node:fs";

const source = process.argv[2];
if (!source) {
  console.error("usage: node scripts/build-goae.mjs <anlage.md>");
  process.exit(1);
}

const text = readFileSync(source, "utf8");
const rows = [];
const seen = new Set();
for (const line of text.split("\n")) {
  const match = line.match(/^\|\s*(?:\|\s*)?([0-9]+[a-z]?|[A-K](?:\s*[12])?)\s*\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|/i);
  if (!match) continue;
  const ziffer = match[1].replace(/\s+/g, "");
  let title = match[2].replace(/\.+/g, " ").replace(/\s+/g, " ").trim();
  if (title.length > 180) title = `${title.slice(0, 177).replace(/\s+\S*$/, "")}…`;
  const points = Number(match[3]);
  if (!title || seen.has(ziffer)) continue;
  seen.add(ziffer);
  rows.push([ziffer, points, title]);
}

const body = rows.map(([ziffer, points, title]) => `  [${JSON.stringify(ziffer)}, ${points}, ${JSON.stringify(title)}],`).join("\n");
const out = `/** Public GOÄ Anlage (Gebührenverzeichnis). Numbers and short titles from gesetze-im-internet.de. Extra lines for Zeigen belong in GOAE_EXTRA. */\nexport const GOAE_CATALOG: readonly (readonly [string, number, string])[] = [\n${body}\n];\n`;
writeFileSync(new URL("../src/shared/goae-catalog.ts", import.meta.url), out);
console.log(`wrote ${rows.length} codes`);
