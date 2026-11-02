import { roundMoney } from "./pricing.js";

export type CashPoint = { month: number; cash: number };

/** Month 0 is the purchase. Each later month adds the practice surplus. */
export function buySeries(price: number, yearlyLeft: number, years: number): CashPoint[] {
  const months = Math.max(1, Math.round(Math.max(0, years) * 12)) || 1;
  const monthly = yearlyLeft / 12;
  const points: CashPoint[] = [{ month: 0, cash: roundMoney(-Math.max(0, price)) }];
  let cash = -Math.max(0, price);
  for (let month = 1; month <= months; month += 1) {
    cash += monthly;
    points.push({ month, cash: roundMoney(cash) });
  }
  return points;
}

/** Cumulative surplus after the monthly rate. Month 0 is the start of the contract. */
export function leaseSeries(rate: number, months: number, yearlyLeft: number): CashPoint[] {
  const term = Math.max(1, Math.round(months));
  const monthly = yearlyLeft / 12 - Math.max(0, rate);
  const points: CashPoint[] = [{ month: 0, cash: 0 }];
  let cash = 0;
  for (let month = 1; month <= term; month += 1) {
    cash += monthly;
    points.push({ month, cash: roundMoney(cash) });
  }
  return points;
}

/** First month the cumulative cash is no longer negative. */
export function paybackMonth(points: CashPoint[]): number | null {
  const crossed = points.find((point) => point.month > 0 && point.cash >= 0);
  if (!crossed) return null;
  const before = points[crossed.month - 1];
  if (!before || before.cash >= 0) return crossed.month;
  const span = crossed.cash - before.cash;
  if (span <= 0) return crossed.month;
  return Math.ceil(before.month + (-before.cash / span));
}

export type TrackPoint = { month: number; income: number; costs: number };

/** Cumulative income against the purchase plus running costs. */
export function buyTracks(price: number, yearlyIncome: number, yearlyOperating: number, years: number): TrackPoint[] {
  const months = Math.max(1, Math.round(Math.max(0, years) * 12)) || 1;
  const incomeStep = Math.max(0, yearlyIncome) / 12;
  const costStep = yearlyOperating / 12;
  const points: TrackPoint[] = [];
  for (let month = 0; month <= months; month += 1) {
    points.push({
      month,
      income: roundMoney(incomeStep * month),
      costs: roundMoney(Math.max(0, price) + costStep * month),
    });
  }
  return points;
}

export function trackCash(points: TrackPoint[]): CashPoint[] {
  return points.map((point) => ({ month: point.month, cash: roundMoney(point.income - point.costs) }));
}

/** Gain after running costs, divided by the purchase price. */
export function buyRoi(price: number, yearlyIncome: number, yearlyOperating: number, years: number): number | null {
  if (price <= 0) return null;
  return (yearlyIncome * years - yearlyOperating * years - price) / price;
}

export type CostPart = { name: string; amount: number };

/** One month: each yearly cost as a share, then the lease rate. */
export function monthlyParts(rows: { name: string; yearly: number }[], rate: number): CostPart[] {
  const parts: CostPart[] = [];
  if (rate > 0) parts.push({ name: "Rate", amount: roundMoney(rate) });
  for (const row of rows) {
    if (!row.name.trim() || row.yearly <= 0) continue;
    parts.push({ name: row.name, amount: roundMoney(row.yearly / 12) });
  }
  return parts;
}
