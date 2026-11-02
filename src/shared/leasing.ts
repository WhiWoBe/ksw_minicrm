import { roundMoney } from "./pricing.js";

/**
 * Provider coefficients for Nutzungsdauer 72 Monate, Kalkulationsgrundlage Extra,
 * Verkäuferschlüssel 200, Geräte für den fachärztlichen Gebrauch.
 * Add further verified terms here. Do not invent values for other configurations.
 */
export const leasingCoefficients: Record<number, { a: number; b: number }> = {
  36: { a: 0.0323764, b: 0.025414 },
  48: { a: 0.0251126, b: 0.018510 },
  60: { a: 0.0207706, b: 0.014376 },
};

export const PROVIDER_LEASE = {
  usefulLifeMonths: 72,
  basis: "Extra",
  sellerKey: "200",
  use: "Geräte für den fachärztlichen Gebrauch",
};

export const LEASE_LIMITS = {
  maxResidualPercent: 50,
  maxDownPercent: 100,
  maxLifeMonths: 360,
};

export type Amortisation = "full" | "partial";
export type MoneyMode = "euro" | "percent";

export type LeaseDraft = {
  acquisition: number | null;
  lifeMonths: number | null;
  amortisation: Amortisation;
  downMode: MoneyMode;
  down: number | null;
  termMonths: number | null;
  residualMode: MoneyMode;
  residual: number | null;
  /** Explicit opt-in. Unverified terms stay blocked until this is true. */
  estimate: boolean;
};

export type LeaseOutcome = {
  ok: boolean;
  verified: boolean;
  errors: string[];
  warnings: string[];
  downPayment: number | null;
  downPercent: number | null;
  residualValue: number | null;
  residualPercent: number | null;
  financed: number | null;
  /** Precise monthly rate, before currency rounding. */
  monthlyPrecise: number | null;
  monthly: number | null;
  /** Leasingfaktor FW in percent, full precision, from the precise rate. */
  factorPercent: number | null;
  totalRates: number | null;
  totalPayments: number | null;
};

export function verifiedTerms(): number[] {
  return Object.keys(leasingCoefficients).map(Number).sort((left, right) => left - right);
}

/** Exact coefficient, or a linear blend between neighbouring verified terms when estimation is allowed. */
export function coefficientsFor(months: number, allowEstimate: boolean): { a: number; b: number; verified: boolean } | null {
  const exact = leasingCoefficients[months];
  if (exact) return { a: exact.a, b: exact.b, verified: true };
  if (!allowEstimate) return null;
  const terms = verifiedTerms();
  const lower = [...terms].reverse().find((term) => term < months);
  const upper = terms.find((term) => term > months);
  if (lower == null || upper == null) return null;
  const span = upper - lower;
  const weight = (months - lower) / span;
  const left = leasingCoefficients[lower];
  const right = leasingCoefficients[upper];
  return {
    a: left.a + (right.a - left.a) * weight,
    b: left.b + (right.b - left.b) * weight,
    verified: false,
  };
}

export function downPayment(acquisition: number, mode: MoneyMode, entry: number): number {
  if (mode === "percent") return acquisition * (entry / 100);
  return entry;
}

/** Residual stays on the original acquisition value, including when a down payment is present. */
export function residualAmount(acquisition: number, amortisation: Amortisation, mode: MoneyMode, entry: number): number {
  if (amortisation === "full") return 0;
  if (mode === "percent") return acquisition * (entry / 100);
  return entry;
}

export type ProviderLeaseInput = {
  acquisitionValue: number;
  downPayment: number;
  residualPercentage: number;
  duration: number;
  estimate?: boolean;
};

export function calculateProviderLease(input: ProviderLeaseInput) {
  const coefficients = coefficientsFor(input.duration, input.estimate === true);
  if (!coefficients) {
    throw new Error("Keine verifizierten Leasingkoeffizienten für diese Laufzeit.");
  }
  const P = input.acquisitionValue;
  const D = input.downPayment;
  const F = P - D;
  if (!Number.isFinite(P) || P <= 0) throw new Error("Ungültiger Anschaffungswert.");
  if (!Number.isFinite(D) || D < 0 || F <= 0) throw new Error("Ungültige Mietsonderzahlung.");
  if (!Number.isFinite(input.residualPercentage) || input.residualPercentage < 0 || input.residualPercentage > LEASE_LIMITS.maxResidualPercent) {
    throw new Error("Ungültiger Restwert.");
  }
  const R = P * (input.residualPercentage / 100);
  const monthlyRate = F * coefficients.a - R * coefficients.b;
  const leasingFactor = (monthlyRate / F) * 100;
  return {
    acquisitionValue: P,
    downPayment: D,
    financingValue: F,
    residualValue: R,
    monthlyRate,
    leasingFactor,
    verified: coefficients.verified,
    totalLeasingPayments: monthlyRate * input.duration,
    totalCustomerPayments: monthlyRate * input.duration + D,
  };
}

export function calculateLease(draft: LeaseDraft): LeaseOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty: LeaseOutcome = {
    ok: false,
    verified: false,
    errors,
    warnings,
    downPayment: null,
    downPercent: null,
    residualValue: null,
    residualPercent: null,
    financed: null,
    monthlyPrecise: null,
    monthly: null,
    factorPercent: null,
    totalRates: null,
    totalPayments: null,
  };

  if (draft.acquisition == null) errors.push("Anschaffungswert eintragen.");
  else if (!Number.isFinite(draft.acquisition) || !(draft.acquisition > 0)) errors.push("Ungültiger Anschaffungswert.");

  if (draft.termMonths == null) errors.push("Laufzeit eintragen.");
  else if (!Number.isFinite(draft.termMonths) || !(draft.termMonths > 0)) errors.push("Laufzeit muss größer als 0 sein.");

  if (draft.lifeMonths != null && (!(draft.lifeMonths > 0) || draft.lifeMonths > LEASE_LIMITS.maxLifeMonths)) {
    errors.push("Nutzungsdauer ist ungültig.");
  }
  if (draft.lifeMonths != null && draft.lifeMonths !== PROVIDER_LEASE.usefulLifeMonths) {
    warnings.push(`Die Koeffizienten gelten für Nutzungsdauer ${PROVIDER_LEASE.usefulLifeMonths} Monate.`);
  }

  const acquisition = draft.acquisition != null && draft.acquisition > 0 ? draft.acquisition : null;
  let down: number | null = null;
  if (draft.down == null) errors.push("Mietsonderzahlung eintragen.");
  else if (!Number.isFinite(draft.down) || draft.down < 0) errors.push("Ungültige Mietsonderzahlung.");
  else if (draft.downMode === "percent" && draft.down > LEASE_LIMITS.maxDownPercent) errors.push("Ungültige Mietsonderzahlung.");
  else if (acquisition != null) {
    down = downPayment(acquisition, draft.downMode, draft.down);
    if (down > acquisition) errors.push("Ungültige Mietsonderzahlung.");
  }

  let residualPercent: number | null = null;
  let residual: number | null = null;
  if (draft.amortisation === "full") {
    residualPercent = 0;
    residual = 0;
  } else if (draft.residual == null) errors.push("Restwert eintragen.");
  else if (!Number.isFinite(draft.residual) || draft.residual < 0) errors.push("Ungültiger Restwert.");
  else if (acquisition != null) {
    residual = residualAmount(acquisition, draft.amortisation, draft.residualMode, draft.residual);
    residualPercent = acquisition === 0 ? null : (residual / acquisition) * 100;
    if (residualPercent != null && residualPercent > LEASE_LIMITS.maxResidualPercent) errors.push("Ungültiger Restwert.");
  }

  const financed = acquisition != null && down != null ? acquisition - down : null;
  if (financed != null && !(financed > 0)) errors.push("Ungültige Mietsonderzahlung.");

  const coefficients = draft.termMonths != null && draft.termMonths > 0
    ? coefficientsFor(draft.termMonths, draft.estimate)
    : null;
  if (draft.termMonths != null && draft.termMonths > 0 && !coefficients) {
    errors.push("Keine verifizierten Leasingkoeffizienten für diese Laufzeit.");
  }
  if (coefficients && !coefficients.verified) {
    warnings.push("Schätzung. Keine verifizierten Anbieterkoeffizienten für diese Laufzeit.");
  }

  if (errors.length > 0 || acquisition == null || down == null || residual == null || residualPercent == null || financed == null || !coefficients || draft.termMonths == null) {
    return {
      ...empty,
      downPayment: down == null ? null : roundMoney(down),
      downPercent: acquisition != null && down != null ? (down / acquisition) * 100 : null,
      residualValue: residual == null ? null : roundMoney(residual),
      residualPercent,
      financed: financed == null ? null : roundMoney(financed),
      verified: coefficients?.verified ?? false,
    };
  }

  try {
    const priced = calculateProviderLease({
      acquisitionValue: acquisition,
      downPayment: down,
      residualPercentage: residualPercent,
      duration: draft.termMonths,
      estimate: draft.estimate,
    });
    const monthly = roundMoney(priced.monthlyRate);
    const totalRates = roundMoney(monthly * draft.termMonths);
    return {
      ok: true,
      verified: priced.verified,
      errors,
      warnings,
      downPayment: roundMoney(priced.downPayment),
      downPercent: (priced.downPayment / acquisition) * 100,
      residualValue: roundMoney(priced.residualValue),
      residualPercent,
      financed: roundMoney(priced.financingValue),
      monthlyPrecise: priced.monthlyRate,
      monthly,
      factorPercent: priced.leasingFactor,
      totalRates,
      totalPayments: roundMoney(totalRates + priced.downPayment),
    };
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "Die Rate lässt sich nicht berechnen.");
    return { ...empty, errors, warnings };
  }
}
