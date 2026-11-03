import { type NextAction } from "./stages";

const REMINDERS = ["CONTACT", "WAIT"] as const satisfies readonly NextAction[];

export function planActionChoices(existingAction?: string | null): NextAction[] {
  if (existingAction === "OFFER" || existingAction === "TRIAL") return [existingAction, ...REMINDERS];
  return [...REMINDERS];
}

export function followUpActionChoices(): NextAction[] {
  return [...REMINDERS];
}

export function planScheduleError(action: string, existingAction?: string | null) {
  if (action === "CONTACT" || action === "WAIT") return null;
  if ((action === "OFFER" || action === "TRIAL") && existingAction === action) return null;
  if (action === "OFFER" || action === "TRIAL") return "Nur Kontakt oder Warten";
  return null;
}

export function hasFutureAction(plans: { status?: string | null; dtstart?: string | null }[], today: string) {
  return plans.some((plan) => plan.status === "CONFIRMED" && (plan.dtstart ?? "").slice(0, 10) >= today);
}

export function saleVisible(stage: string) {
  return stage === "DECIDE" || stage === "SALE";
}

export function trialDetailsReady(input: { probeAt?: string | null; deviceSource?: string | null; hasDevice: boolean }) {
  return Boolean(input.probeAt?.includes("T"))
    && (input.deviceSource === "stock" || input.deviceSource === "delivery")
    && input.hasDevice;
}

export function trialOfficeDraft(input: {
  address: string;
  name: string;
  practice?: string | null;
  street?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  device: string;
  probeAt: string;
  source: string;
}): { error: string } | { subject: string; body: string } {
  const address = input.address.trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(address)) return { error: "Anfrage an fehlt in den Einstellungen." };
  const [date, time = ""] = input.probeAt.split("T");
  const [year, month, day] = date.split("-");
  const when = year && month && day ? `${day}.${month}.${year}${time ? ` ${time.slice(0, 5)}` : ""}` : input.probeAt;
  const origin = input.source === "stock"
    ? "Eigenes Lager, bitte buchen."
    : input.source === "delivery"
      ? "Lieferung, bitte liefern."
      : "Geräteherkunft noch offen.";
  return {
    subject: `Probestellung ${input.name}`,
    body: [
      `Probestellung für ${input.name}.`,
      input.practice,
      input.street,
      input.city,
      input.phone,
      input.email,
      `Termin: ${when}`,
      `Gerät: ${input.device || "Kein Gerät ausgewählt"}`,
      origin,
    ].map((line) => (line ?? "").trim()).filter(Boolean).join("\n"),
  };
}
