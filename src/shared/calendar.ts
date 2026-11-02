import { NEXT_ACTION_LABEL, NEXT_ACTIONS, type NextAction } from "./stages";

export type CalendarStatus = "CONFIRMED" | "CANCELLED";

export type CalendarEvent = {
  uid: string;
  dealId: string;
  action: NextAction;
  summary: string;
  description: string;
  dtstart: string;
  dtend: string;
  status: CalendarStatus;
  sequence: number;
};

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})$/;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function stamp(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

export function isNextAction(value: string): value is NextAction {
  return (NEXT_ACTIONS as readonly string[]).includes(value);
}

export function eventTimes(date: string, time: string) {
  const day = DATE.exec(date);
  const clock = TIME.exec(time);
  if (!day || !clock) return null;
  const year = Number(day[1]);
  const month = Number(day[2]);
  const dateNum = Number(day[3]);
  const hour = Number(clock[1]);
  const minute = Number(clock[2]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return null;
  const start = new Date(year, month - 1, dateNum, hour, minute, 0, 0);
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== dateNum) return null;
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  return { dtstart: stamp(start), dtend: stamp(end) };
}

export function planSummary(action: NextAction, name: string) {
  return `${NEXT_ACTION_LABEL[action]}: ${name}`;
}

export function planDescription(deal: { practice?: string | null; street?: string | null; city?: string | null; phone?: string | null; email?: string | null }) {
  return [deal.practice, deal.street, deal.city, deal.phone, deal.email].map((value) => (value ?? "").trim()).filter(Boolean).join("\n");
}

function icsText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function icsWhen(local: string) {
  return local.replace(/[-:]/g, "").slice(0, 15);
}

export function toIcs(events: CalendarEvent[]) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ksw-minicrm//DE",
    "CALSCALE:GREGORIAN",
  ];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${icsText(event.uid)}`,
      `DTSTART:${icsWhen(event.dtstart)}`,
      `DTEND:${icsWhen(event.dtend)}`,
      `SUMMARY:${icsText(event.summary)}`,
      `DESCRIPTION:${icsText(event.description)}`,
      `STATUS:${event.status}`,
      `SEQUENCE:${event.sequence}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
