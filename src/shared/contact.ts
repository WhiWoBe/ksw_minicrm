import { OPEN_STAGES, type Stage } from "./stages";

export const CONTACT_OUTCOMES = ["reached", "mailbox", "callback", "declined", "accepted", "trial"] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

export const CONTACT_OUTCOME_LABEL: Record<ContactOutcome, string> = {
  reached: "Erreicht",
  mailbox: "Mailbox",
  callback: "Rückruf vereinbart",
  declined: "Kein Interesse",
  accepted: "Angebot angenommen",
  trial: "Probestellung vereinbart",
};

export type ContactNext = "stay" | "advance" | "lost" | "sold" | "trial";

export type ContactLead = {
  stage: string;
  hasDevice: boolean;
  probeReady: boolean;
};

export type ContactOption = {
  next: ContactNext;
  label: string;
  stage: Stage | null;
};

export function isContactOutcome(value: string): value is ContactOutcome {
  return (CONTACT_OUTCOMES as readonly string[]).includes(value);
}

function openLead(lead: ContactLead) {
  return (OPEN_STAGES as readonly string[]).includes(lead.stage);
}

const COMMUNICATION = ["reached", "mailbox", "callback"] as const;

export function contactOptions(outcome: ContactOutcome, lead: ContactLead): ContactOption[] {
  if (!openLead(lead) || !(COMMUNICATION as readonly string[]).includes(outcome)) return [];
  return [{ next: "stay", label: "In der Stufe bleiben und nachfassen", stage: null }];
}
