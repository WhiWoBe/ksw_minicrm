export type ParsedCard = {
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  website: string;
  note: string;
};

export const CARD_FIELDS = ["name", "practice", "street", "city", "phone", "email", "website", "note"] as const;
export type CardField = (typeof CARD_FIELDS)[number];
export type CardFields = Record<CardField, string>;
export type CardProposal = Record<CardField, string | null> & { uncertainFields: CardField[] };

export const CARD_FIELD_LABEL: Record<CardField, string> = {
  name: "Name",
  practice: "Praxis",
  street: "Straße",
  city: "Ort",
  phone: "Telefon",
  email: "E-Mail",
  website: "Website",
  note: "Notiz",
};

export function cardFieldsFromReading(current: CardFields, parsed: ParsedCard | null, proposal: CardProposal | null): CardFields {
  const next = { ...current };
  for (const field of CARD_FIELDS) {
    const suggested = proposal?.[field];
    if (typeof suggested === "string" && suggested.trim()) {
      next[field] = suggested.trim();
      continue;
    }
    const recognized = parsed?.[field]?.trim() ?? "";
    if (recognized) next[field] = recognized;
  }
  return next;
}

const PRACTICE_RE = /\b(praxis|klinik|mvz|gmbh|zentrum|institut|hospital|gemeinschaftspraxis|medicum)\b/i;
const PERSON_RE = /^(?:(?:prof|dr|med|dent|dipl|rer|nat|phil|univ|herr|frau)\.?\s*)+/i;
const ROLE_RE = /(?<![\p{L}\p{N}])(?:fachärztin|facharzt|zahnärztin|zahnarzt|ärztin|arzt|für)(?![\p{L}\p{N}])/iu;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const WEBSITE_RE = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9äöüß][a-z0-9äöüß.-]*\.[a-z]{2,}(?:\/[^\s]*)?\b/i;
const PHONE_RE = /(\+|0)\s*\d[\d\s./()\-—]{6,}\d/g;
const DATE_RE = /^\d{1,2}\.\d{1,2}\.\d{2,4}$/;
const CITY_RE = /\b([\dOIl]{5})\s+([\p{L}][\p{L}.\-]*(?:\s+[\p{L}][\p{L}.\-]*){0,3})/u;
const STREET_RE = /(?:straße|strasse|str\.?|weg|platz|allee|ring|gasse)\b/i;
const HOUSE_RE = /^\d{1,4}[a-z]?$/i;
const LABEL_RE = /\b(?:E[- ]?Mail|Mail|Telefon|Tel|Fon|Phone|Mobile|Mobil)\b\s*[:|]?\s*/gi;

function cleanOcr(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s*([@])\s*/g, "$1")
    .replace(/\s+([.])\s+(?=[a-z]{2,}\b)/gi, "$1")
    .replace(LABEL_RE, "");
}

function linesOf(text: string): string[] {
  return cleanOcr(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function take(lines: string[], index: number): string {
  return lines.splice(index, 1)[0] ?? "";
}

function pullEmail(lines: string[]): string {
  const index = lines.findIndex((line) => EMAIL_RE.test(line));
  if (index < 0) return "";
  return take(lines, index).match(EMAIL_RE)?.[0] ?? "";
}

function pullWebsite(lines: string[]): string {
  const index = lines.findIndex((line) => {
    if (line.includes("@")) return false;
    return WEBSITE_RE.test(line);
  });
  if (index < 0) return "";
  return take(lines, index).match(WEBSITE_RE)?.[0] ?? "";
}

function isDateShaped(value: string): boolean {
  return DATE_RE.test(value.replace(/\s+/g, ""));
}

function phoneIn(line: string): string {
  PHONE_RE.lastIndex = 0;
  for (const match of line.matchAll(PHONE_RE)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || isDateShaped(match[0])) continue;
    return match[0].replace(/\s+/g, " ").trim();
  }
  return "";
}

function pullPhone(lines: string[]): string {
  const index = lines.findIndex((line) => phoneIn(line));
  if (index < 0) return "";
  return phoneIn(take(lines, index));
}

function pullCity(lines: string[]): string {
  const index = lines.findIndex((line) => CITY_RE.test(line));
  if (index < 0) return "";
  const match = take(lines, index).match(CITY_RE);
  if (!match) return "";
  const postCode = match[1].replace(/[OIl]/g, (char) => char === "O" ? "0" : "1");
  return `${postCode} ${match[2]}`.trim();
}

function pullStreet(lines: string[]): string {
  const numbered = lines.findIndex((line) => STREET_RE.test(line) && /\d/.test(line));
  if (numbered >= 0) return take(lines, numbered);
  const named = lines.findIndex((line, index) => STREET_RE.test(line) && HOUSE_RE.test(lines[index + 1] ?? ""));
  if (named < 0) return "";
  const street = `${lines[named]} ${lines[named + 1]}`;
  lines.splice(named, 2);
  return street;
}

function pullPractice(lines: string[]): string {
  const index = lines.findIndex((line) => PRACTICE_RE.test(line) && !PERSON_RE.test(line));
  if (index < 0) return "";
  return take(lines, index);
}

function pullName(lines: string[]): string {
  const titled = lines.findIndex((line) => {
    if (!PERSON_RE.test(line) || PRACTICE_RE.test(line)) return false;
    return line.replace(PERSON_RE, "").trim().includes(" ");
  });
  if (titled >= 0) return take(lines, titled);
  const person = lines.findIndex((line) => {
    if (PRACTICE_RE.test(line) || ROLE_RE.test(line) || /\d/.test(line)) return false;
    const words = line.split(" ");
    return words.length >= 2 && words.length <= 4 && words.every((word) => /^[\p{L}.\-]+$/u.test(word));
  });
  if (person >= 0) return take(lines, person);
  return "";
}

export function parseCard(text: string): ParsedCard | null {
  const lines = linesOf(text);
  if (lines.length === 0) return null;
  const email = pullEmail(lines);
  const website = pullWebsite(lines);
  const phone = pullPhone(lines);
  const city = pullCity(lines);
  const street = pullStreet(lines);
  const practice = pullPractice(lines);
  const name = pullName(lines);
  if (!email && !phone && !practice && !city) return null;
  return {
    name,
    practice,
    city,
    street,
    phone,
    email,
    website,
    note: lines.join("\n"),
  };
}

export const CARD_SAMPLE = `Dr. med. Ada Beispiel
Fachärztin für Orthopädie
Praxis Beispiel
Beispielstraße 12
12345 Musterstadt
Tel. +49 170 0000000
ada@example.com`;
