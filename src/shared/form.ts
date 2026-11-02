import { NEXT_ACTIONS } from "./stages";

export function planActionChoices(stage: string, existingAction?: string | null) {
  return NEXT_ACTIONS.filter((action) => action !== "TRIAL" || stage === "OFFER" || existingAction === "TRIAL");
}

export function followUpActionChoices(stage: string) {
  return NEXT_ACTIONS.filter((action) => action !== "TRIAL" || stage === "OFFER");
}

export function trialScheduleError(stage: string, action: string, existingAction?: string | null) {
  if (action !== "TRIAL" || stage === "OFFER" || existingAction === "TRIAL") return null;
  return "Probestellung erst im Angebot";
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
