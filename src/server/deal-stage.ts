export function saleTransitionError(stage: string, nextStage: string, signed: unknown) {
  if (nextStage !== "SALE" || stage === "SALE") return null;
  if (stage !== "DECIDE") return "Verkauf erst im Abschluss";
  if (signed !== true) return "Unterschriebenes Angebot fehlt";
  return null;
}
