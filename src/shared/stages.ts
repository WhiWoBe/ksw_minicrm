export const OPEN_STAGES = ["NEW", "QUAL", "PREP", "DECIDE"] as const;
export const CLOSED_STAGES = ["SALE", "NOSALE"] as const;
export const STAGES = [...OPEN_STAGES, ...CLOSED_STAGES] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  NEW: "Neu",
  QUAL: "Qualifiziert",
  PREP: "Angebot & Probestellung",
  DECIDE: "Abschluss",
  SALE: "Verkauf",
  NOSALE: "Absage",
};

export const LEGACY_STAGE_LABEL: Record<string, string> = {
  ...STAGE_LABEL,
  OFFER: "Angebot versendet",
  PROBE: "Probestellung",
  INFO: "Info",
  PROC: "In Bearbeitung",
  TRIAL: "Probestellung",
};

export function stageLabel(stage: string) {
  return LEGACY_STAGE_LABEL[stage] ?? stage;
}

export function stageHistoryText(body: string) {
  return body.split(" → ").map((code) => stageLabel(code.trim())).join(" → ");
}

export const NEXT_ACTIONS = ["CONTACT", "OFFER", "WAIT", "TRIAL"] as const;
export type NextAction = (typeof NEXT_ACTIONS)[number];

export const NEXT_ACTION_LABEL: Record<NextAction, string> = {
  CONTACT: "Kontakt",
  OFFER: "Angebot",
  WAIT: "Warten",
  TRIAL: "Probestellung vereinbaren",
};

export const CHANCES = [10, 25, 50, 75, 90] as const;

export const CLOSE_CHANCES = [
  { chance: 90, label: "mündl. Zusage · 90 %" },
  { chance: 10, label: "small · 10 %" },
  { chance: 50, label: "50/50" },
] as const;

export function chanceLabel(value: number) {
  return CLOSE_CHANCES.find((item) => item.chance === value)?.label ?? `${value} %`;
}

export const LOOKUP_KINDS = [
  "product",
  "source",
  "owner",
  "specialty",
  "competitor",
] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];

export const LOOKUP_LABEL: Record<LookupKind, string> = {
  product: "Produkt",
  source: "Quelle",
  owner: "Zuständig",
  specialty: "Fachgebiet",
  competitor: "Wettbewerb",
};

export function isStage(value: string): value is Stage {
  return (STAGES as readonly string[]).includes(value);
}
