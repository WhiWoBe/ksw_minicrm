import { roundMoney } from "./pricing.js";

export type PracticeCost = { name: string; yearly: number };

/** Fictional round numbers for an empty deal. Not a real practice. */
export const EXAMPLE_VISITS = 15;
export const EXAMPLE_FEE = 50;
export const EXAMPLE_WEEKS = 40;
export const EXAMPLE_COSTS: PracticeCost[] = [
  { name: "Geräteservice", yearly: 500 },
];

/** Fictional round figures for a handpiece revision. Not a real device. */
export const EXAMPLE_REVISION_MILLION = 1;
export const EXAMPLE_REVISION_COST = 1000;
export const EXAMPLE_IMPULSES = 2000;

export function yearlyEarnings(visits: number, fee: number, weeks: number): number {
  return roundMoney(Math.max(0, visits) * Math.max(0, fee) * Math.max(0, weeks));
}

export function yearlyCosts(costs: PracticeCost[]): number {
  return roundMoney(costs.reduce((sum, cost) => sum + (Number.isFinite(cost.yearly) ? cost.yearly : 0), 0));
}

export function yearlyLeft(earnings: number, costs: number): number {
  return roundMoney(earnings - costs);
}

/** How many treatments fit into one revision interval. */
export function treatmentsPerRevision(impulsesPerTreatment: number, revisionMillion: number): number | null {
  const interval = revisionMillion * 1_000_000;
  if (impulsesPerTreatment <= 0 || interval <= 0) return null;
  return interval / impulsesPerTreatment;
}

/** Yearly revision cost from treatments, impulses per treatment, and the cost of one revision. */
export function wearCost(
  treatmentsPerYear: number,
  impulsesPerTreatment: number,
  revisionMillion: number,
  revisionCost: number,
): number {
  const perRevision = treatmentsPerRevision(impulsesPerTreatment, revisionMillion);
  if (perRevision == null || treatmentsPerYear <= 0 || revisionCost <= 0) return 0;
  return roundMoney((treatmentsPerYear / perRevision) * revisionCost);
}
