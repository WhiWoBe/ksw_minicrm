export type MoneyLine = {
  purchaseNet: number;
  accessoryAmount: number;
  listGross: number;
  offerGross: number;
};

export type LeaseTerms = {
  months: number;
  residual: number;
  annualRate: number;
};

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function purchaseGross(line: Pick<MoneyLine, "purchaseNet" | "accessoryAmount">, vatRate: number): number {
  return roundMoney((line.purchaseNet + line.accessoryAmount) * (1 + vatRate));
}

export function offerNet(offerGross: number, vatRate: number): number {
  if (vatRate <= -1) return 0;
  return roundMoney(offerGross / (1 + vatRate));
}

export function margin(line: Pick<MoneyLine, "purchaseNet" | "accessoryAmount" | "offerGross">, vatRate: number): number | null {
  const net = offerNet(line.offerGross, vatRate);
  if (net === 0) return null;
  return (net - line.purchaseNet - line.accessoryAmount) / net;
}

export function sumLines(lines: MoneyLine[]): MoneyLine {
  return lines.reduce(
    (sum, line) => ({
      purchaseNet: sum.purchaseNet + line.purchaseNet,
      accessoryAmount: sum.accessoryAmount + line.accessoryAmount,
      listGross: sum.listGross + line.listGross,
      offerGross: sum.offerGross + line.offerGross,
    }),
    { purchaseNet: 0, accessoryAmount: 0, listGross: 0, offerGross: 0 },
  );
}

export type ResidualMode = "rate" | "amount";

/** Residual as a share of offer net. An amount is euros still open at the end. */
export function residualShare(value: number, mode: ResidualMode, offerNetValue: number): number {
  if (mode === "amount") {
    if (offerNetValue <= 0) return 0;
    return value / offerNetValue;
  }
  return value;
}

export function rateToPercent(rate: number): number {
  return Math.round(rate * 10000) / 100;
}

export function percentToRate(percent: number): number {
  return percent / 100;
}

/** Standard annuity. Residual is the share of net still open after the term. */
export function leasePayment(offerNetValue: number, terms: LeaseTerms): number | null {
  const { months, residual, annualRate } = terms;
  if (months < 1 || offerNetValue <= 0) return null;
  const pv = offerNetValue;
  const fv = -offerNetValue * residual;
  const r = annualRate / 12;
  if (r === 0) return roundMoney((pv + fv) / months);
  const growth = (1 + r) ** months;
  return roundMoney((pv * r * growth + fv * r) / (growth - 1));
}

export function parseAmount(raw: string): number | null {
  const trimmed = raw.trim().replace(/[\s\u00a0]/g, "");
  if (!trimmed) return null;
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(trimmed)
      ? trimmed.replace(/\./g, "")
      : trimmed;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return value;
}
