import { OPEN_STAGES, STAGE_LABEL, type Stage } from "./stages";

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

export function advanceStage(lead: ContactLead): Stage | null {
  if (lead.stage === "NEW") return "QUAL";
  if (lead.stage === "QUAL" && lead.hasDevice) return "OFFER";
  if (lead.stage === "OFFER" && lead.hasDevice && lead.probeReady) return "PROBE";
  if (lead.stage === "PROBE") return "DECIDE";
  return null;
}

export function saleAllowed(lead: ContactLead) {
  return lead.stage === "DECIDE";
}

function openLead(lead: ContactLead) {
  return (OPEN_STAGES as readonly string[]).includes(lead.stage);
}

export function contactOptions(outcome: ContactOutcome, lead: ContactLead): ContactOption[] {
  if (!openLead(lead)) return [];
  if (outcome === "mailbox" || outcome === "callback") {
    return [{ next: "stay", label: "In der Stufe bleiben und nachfassen", stage: null }];
  }
  if (outcome === "declined") {
    return [{ next: "lost", label: "Als Absage führen", stage: "NOSALE" }];
  }
  if (outcome === "accepted") {
    if (lead.stage !== "OFFER" && lead.stage !== "PROBE") return [];
    return [{ next: "advance", label: `${STAGE_LABEL.DECIDE}, Chance 90 %`, stage: "DECIDE" }];
  }
  if (outcome === "trial") {
    if (lead.stage !== "OFFER") return [];
    return [{ next: "trial", label: `Weiter zu ${STAGE_LABEL.PROBE}`, stage: "PROBE" }];
  }
  const options: ContactOption[] = [
    { next: "stay", label: "In der Stufe bleiben und nachfassen", stage: null },
  ];
  const next = advanceStage(lead);
  if (next) options.push({ next: "advance", label: `Weiter zu ${STAGE_LABEL[next]}`, stage: next });
  options.push({ next: "lost", label: "Als Absage führen", stage: "NOSALE" });
  if (saleAllowed(lead)) options.push({ next: "sold", label: "Als verkauft markieren", stage: "SALE" });
  return options;
}
