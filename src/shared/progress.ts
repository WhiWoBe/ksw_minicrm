import { OPEN_STAGES, type Stage } from "./stages";

export const PROGRESS_ACTIONS = [
  "qualify",
  "prepare",
  "offer",
  "trial",
  "completeTrial",
  "cancelTrial",
  "revise",
  "verbal",
  "pickup",
  "accept",
  "sale",
  "loss",
  "reopen",
  "restart",
] as const;
export type ProgressAction = (typeof PROGRESS_ACTIONS)[number];

export const PROGRESS_LABEL: Record<ProgressAction, string> = {
  qualify: "Qualifizieren",
  prepare: "Angebot & Probestellung",
  offer: "Angebot vorbereiten/versenden",
  trial: "Probestellung vereinbaren",
  completeTrial: "Probestellung abschließen",
  cancelTrial: "Probestellung abbrechen",
  revise: "Angebot aktualisieren",
  verbal: "Mündliche Zusage",
  pickup: "Abholung organisieren",
  accept: "Zum Abschluss",
  sale: "Verkauf abschließen",
  loss: "Absage",
  reopen: "Absage zurücknehmen",
  restart: "Neuer Lead",
};

export type ProgressLead = {
  stage: string;
  offerSentAt?: string | null;
  trialStatus?: string | null;
  probeAt?: string | null;
  offerRevision?: number | null;
  pickupPending?: number | null;
  docOffer?: number | null;
};

export type TrialStatus = "none" | "scheduled" | "completed" | "cancelled";

export function isProgressAction(value: string): value is ProgressAction {
  return (PROGRESS_ACTIONS as readonly string[]).includes(value);
}

export function asProgressLead(input: string | ProgressLead): ProgressLead {
  return typeof input === "string" ? { stage: input, offerSentAt: null, trialStatus: "none" } : input;
}

export function trialState(status?: string | null): TrialStatus {
  if (status === "scheduled" || status === "completed" || status === "cancelled") return status;
  return "none";
}

export function canClosePrep(input: string | ProgressLead) {
  const lead = asProgressLead(input);
  const status = trialState(lead.trialStatus);
  return Boolean(lead.offerSentAt) && status !== "scheduled";
}

export function trialDeviceOut(input: string | ProgressLead) {
  const lead = asProgressLead(input);
  return trialState(lead.trialStatus) === "scheduled" && Boolean(lead.probeAt);
}

export function progressChoices(input: string | ProgressLead): ProgressAction[] {
  const lead = asProgressLead(input);
  const status = trialState(lead.trialStatus);
  if (lead.pickupPending) return ["pickup"];
  if (lead.stage === "NEW") return ["qualify", "loss"];
  if (lead.stage === "QUAL") return ["prepare", "loss"];
  if (lead.stage === "PREP" && status === "scheduled") return ["revise", "verbal", "sale", "loss"];
  if (lead.stage === "PREP") {
    const actions: ProgressAction[] = [];
    if (!lead.offerSentAt) actions.push("offer");
    actions.push("trial");
    if (canClosePrep(lead)) actions.push("accept");
    actions.push("loss");
    return actions;
  }
  if (lead.stage === "DECIDE") {
    const actions: ProgressAction[] = [];
    if (lead.offerRevision) actions.push("offer");
    actions.push("sale", "loss");
    return actions;
  }
  if (lead.stage === "NOSALE") return ["reopen", "restart"];
  return [];
}

export function nextProgressLabel(input: string | ProgressLead) {
  const lead = asProgressLead(input);
  if (lead.pickupPending) return "Abholung organisieren";
  if (lead.stage === "DECIDE" && lead.offerRevision) return "Angebot erneut senden";
  if (lead.stage === "PREP" && trialState(lead.trialStatus) === "scheduled") return "Abschluss dokumentieren";
  return null;
}

export function progressTarget(input: string | ProgressLead, action: ProgressAction): Stage | "previous" | null {
  const lead = asProgressLead(input);
  if (!progressChoices(lead).includes(action)) return null;
  if (action === "qualify") return "QUAL";
  if (action === "offer" && lead.stage === "DECIDE") return "DECIDE";
  if (action === "prepare" || action === "offer" || action === "trial" || action === "completeTrial" || action === "cancelTrial") return "PREP";
  if (action === "revise" || action === "verbal" || action === "accept") return "DECIDE";
  if (action === "pickup") return "NOSALE";
  if (action === "sale") return "SALE";
  if (action === "loss") return trialDeviceOut(lead) ? "DECIDE" : "NOSALE";
  if (action === "restart") return "NEW";
  return "previous";
}

export function progressActionForTarget(input: string | ProgressLead, target: string): ProgressAction | null {
  const lead = asProgressLead(input);
  if (target === lead.stage) return null;
  return progressChoices(lead).find((action) => progressTarget(lead, action) === target) ?? null;
}

export function openStage(stage: string) {
  return (OPEN_STAGES as readonly string[]).includes(stage);
}

export function offerMilestone(offerSentAt?: string | null, offerRevision?: number | null) {
  if (offerRevision) return "○ Angebot aktualisieren";
  return offerSentAt ? "✓ Angebot versendet" : "○ Angebot offen";
}

export function trialMilestone(status?: string | null) {
  const trial = trialState(status);
  if (trial === "scheduled") return "✓ Probestellung vereinbart";
  if (trial === "completed") return "✓ Probestellung abgeschlossen";
  if (trial === "cancelled") return "○ Probestellung abgebrochen";
  return "○ Keine Probestellung";
}

export function milestoneLines(input: ProgressLead) {
  return [offerMilestone(input.offerSentAt, input.offerRevision), trialMilestone(input.trialStatus)];
}
