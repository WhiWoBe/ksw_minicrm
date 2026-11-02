export type ParsedCard = {
  name: string;
  practice: string;
  city: string;
  street: string;
  phone: string;
  email: string;
  note: string;
};

const PRACTICE_RE = /\b(praxis|klinik|mvz|gmbh|zentrum|institut|hospital|gemeinschaftspraxis|medicum)\b/i;
const PERSON_RE = /^(?:(?:prof|dr|med|dent|dipl|rer|nat|phil|univ|herr|frau)\.?\s*)+/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(\+|0)\d[\d\s./()-]{6,}\d/;
const CITY_RE = /\b(\d{5})\s+([\p{L}][\p{L}.\-]*(?:\s+[\p{L}][\p{L}.\-]*){0,3})/u;

function linesOf(text: string): string[] {
  return text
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

function pullPhone(lines: string[]): string {
  const index = lines.findIndex((line) => {
    const match = line.match(PHONE_RE);
    if (!match) return false;
    const digits = match[0].replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 15;
  });
  if (index < 0) return "";
  const match = take(lines, index).match(PHONE_RE)?.[0] ?? "";
  return match.replace(/\s+/g, " ").trim();
}

function pullCity(lines: string[]): string {
  const index = lines.findIndex((line) => CITY_RE.test(line));
  if (index < 0) return "";
  const match = take(lines, index).match(CITY_RE);
  if (!match) return "";
  return `${match[1]} ${match[2]}`.trim();
}

function pullStreet(lines: string[]): string {
  const index = lines.findIndex((line) => /(?:straße|strasse|str\.)\b|\b(?:weg|platz|allee|ring|gasse)\b/i.test(line) && /\d/.test(line));
  if (index < 0) return "";
  return take(lines, index);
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
    if (PRACTICE_RE.test(line) || /\d/.test(line)) return false;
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
