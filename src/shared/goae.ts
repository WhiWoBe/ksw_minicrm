import { roundMoney } from "./pricing.js";
import { GOAE_CATALOG } from "./goae-catalog.js";

/** Punktwert since the euro conversion, in euro. 5,82873 Cent. */
export const GOAE_POINT_EUR = 5.82873 / 100;

export type GoaeCode = {
  ziffer: string;
  points: number;
  title: string;
};

/** Regelsatz and Höchstsatz from § 5 GOÄ. */
export type GoaeBand = { standard: number; max: number };

const PERSONAL: GoaeBand = { standard: 2.3, max: 3.5 };
const TECHNICAL: GoaeBand = { standard: 1.8, max: 2.5 };
const LAB: GoaeBand = { standard: 1.15, max: 1.3 };
const CAPPED: GoaeBand = { standard: 2.3, max: 2.5 };
const FIXED: GoaeBand = { standard: 1, max: 1 };

/** § 5 Abs. 1: these personal services stop at 2,5 instead of 3,5. */
const CAPPED_EXACT = new Set(["2", "56", "250", "250a", "650", "651", "653", "654", "725", "726"]);
const CAPPED_RANGES: readonly (readonly [number, number])[] = [
  [605, 617],
  [620, 624],
  [635, 647],
  [657, 661],
  [665, 666],
  [759, 761],
  [855, 857],
  [1001, 1002],
  [1255, 1257],
  [1259, 1260],
  [1262, 1263],
  [1268, 1270],
  [1401, 1401],
  [1403, 1406],
  [1558, 1560],
  [4850, 4873],
];

function zifferNumber(ziffer: string): number | null {
  const match = /^(\d+)/.exec(ziffer.trim());
  return match ? Number(match[1]) : null;
}

function inRange(value: number, ranges: readonly (readonly [number, number])[]): boolean {
  return ranges.some(([from, to]) => value >= from && value <= to);
}

/** Personal 2,3/3,5, technical 1,8/2,5, laboratory 1,15/1,3, Zuschläge at 1,0. */
export function goaeBand(ziffer: string): GoaeBand {
  if (/^[A-Za-z]/.test(ziffer.trim())) return FIXED;
  const number = zifferNumber(ziffer);
  if (number == null) return PERSONAL;
  if (number >= 3500 && number <= 4787) return LAB;
  if ((number >= 401 && number <= 424) || (number >= 5000 && number <= 5855)) return TECHNICAL;
  const compact = ziffer.trim().toLowerCase();
  if (CAPPED_EXACT.has(compact) || inRange(number, CAPPED_RANGES)) return CAPPED;
  return PERSONAL;
}

export function factorChoices(ziffer: string): number[] {
  const band = goaeBand(ziffer);
  return [...new Set([1, band.standard, band.max])];
}

export function formatFactor(value: number): string {
  return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(value);
}

/** The entered factor, never above the Höchstsatz of that Ziffer. */
export function boundedFactor(ziffer: string, factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return 0;
  return Math.min(factor, goaeBand(ziffer).max);
}

/**
 * Lines that are not their own row in the Anlage.
 * Analogbewertungen der Bundesärztekammer for shockwave.
 * Add another object here and it shows up in the Zeigen search.
 */
export const GOAE_EXTRA: GoaeCode[] = [
  {
    ziffer: "1800 analog",
    points: 1480,
    title: "Fokussierte extrakorporale Stoßwellentherapie (ESWT), je Sitzung, analog Nr. 1800",
  },
  {
    ziffer: "302 analog",
    points: 250,
    title: "Radiale Stoßwellentherapie, je Sitzung, analog Nr. 302",
  },
];

export const GOAE: GoaeCode[] = [
  ...GOAE_EXTRA,
  ...GOAE_CATALOG.map(([ziffer, points, title]) => ({ ziffer, points, title })),
];

/** 1,0-fach rounded to cents, then the Steigerungsfaktor. Matches 1 480 Punkte × 2,3 = 198,42 €. */
export function goaeFee(points: number, factor: number): number {
  if (points <= 0 || factor <= 0) return 0;
  const einfach = roundMoney(points * GOAE_POINT_EUR);
  return roundMoney(einfach * factor);
}

function fold(value: string): string {
  return value
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function fuzzyWindow(needle: string, hay: string): boolean {
  if (needle.length < 4) return false;
  const slack = 2;
  for (let start = 0; start < hay.length; start += 1) {
    if (hay[start] !== needle[0]) continue;
    let matched = 0;
    const end = Math.min(hay.length, start + needle.length + slack);
    for (let index = start; index < end; index += 1) {
      if (hay[index] === needle[matched]) matched += 1;
      if (matched === needle.length) return true;
    }
  }
  return false;
}

/** Higher is a closer match. Zero means hide. */
export function goaeScore(code: GoaeCode, query: string): number {
  const q = fold(query);
  if (!q) return 0;
  const ziffer = fold(code.ziffer);
  const compactZiffer = ziffer.replace(/ /g, "");
  const compactQuery = q.replace(/ /g, "");
  const title = fold(code.title);
  const hay = `${ziffer} ${title}`;
  const base = compactZiffer.replace(/analog$/, "");
  if (code.ziffer.includes("analog") && base === compactQuery) return 1100;
  if (compactZiffer === compactQuery) return 1000;
  if (compactZiffer.startsWith(compactQuery) || ziffer.startsWith(q)) return 800 + (code.ziffer.includes("analog") ? 20 : 0);
  const tokens = q.split(" ").filter(Boolean);
  if (tokens.every((token) => hay.includes(token))) return 500 + (code.ziffer.includes("analog") ? 40 : 0);
  const compactHay = hay.replace(/ /g, "");
  if (tokens.every((token) => fuzzyWindow(token.replace(/ /g, ""), compactHay))) return 200;
  return 0;
}

export function searchGoae(query: string, limit = 12): GoaeCode[] {
  const ranked = GOAE
    .map((code) => ({ code, score: goaeScore(code, query) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.code.ziffer.localeCompare(b.code.ziffer, "de"));
  const strong = ranked.filter((row) => row.score >= 500);
  return (strong.length > 0 ? strong : ranked).slice(0, limit).map((row) => row.code);
}
