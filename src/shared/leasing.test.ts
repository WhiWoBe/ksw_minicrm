import { describe, expect, it } from "vitest";
import { calculateLease, calculateProviderLease, type LeaseDraft } from "./leasing.js";

const providerCases = [
  { term: 36, residual: 0, down: 0, expected: 1618.83 },
  { term: 36, residual: 10, down: 0, expected: 1491.75 },
  { term: 36, residual: 20, down: 0, expected: 1364.68 },
  { term: 48, residual: 10, down: 0, expected: 1163.08 },
  { term: 48, residual: 20, down: 0, expected: 1070.53 },
  { term: 48, residual: 20, down: 10, expected: 944.97 },
  { term: 60, residual: 0, down: 0, expected: 1038.53 },
  { term: 60, residual: 0, down: 10, expected: 934.67 },
  { term: 60, residual: 10, down: 0, expected: 966.65 },
  { term: 60, residual: 20, down: 0, expected: 894.77 },
  { term: 60, residual: 20, down: 10, expected: 790.92 },
] as const;

function draft(term: number, residual: number, down: number, estimate = false): LeaseDraft {
  return {
    acquisition: 50000,
    lifeMonths: 72,
    amortisation: residual === 0 ? "full" : "partial",
    downMode: "percent",
    down,
    termMonths: term,
    residualMode: "percent",
    residual,
    estimate,
  };
}

describe("provider leasing model", () => {
  it.each(providerCases)("$term Monate, Restwert $residual %, Sonderzahlung $down %", (row) => {
    const result = calculateLease(draft(row.term, row.residual, row.down));
    expect(result.ok).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.monthly).not.toBeNull();
    expect(Math.abs(result.monthly! - row.expected)).toBeLessThanOrEqual(0.01);
  });

  it("keeps the residual on the original acquisition value when a down payment is entered", () => {
    const result = calculateLease(draft(48, 20, 10));
    expect(result.residualValue).toBe(10000);
    expect(result.financed).toBe(45000);
    expect(result.monthly).toBe(944.97);
  });

  it("changes the leasing factor when the residual or the down payment changes", () => {
    const plain = calculateLease(draft(60, 20, 0));
    const reduced = calculateLease(draft(60, 0, 0));
    const prepaid = calculateLease(draft(60, 20, 10));
    expect(plain.factorPercent).toBeCloseTo(1.79, 2);
    expect(reduced.factorPercent).not.toBeCloseTo(plain.factorPercent!, 2);
    expect(prepaid.factorPercent).toBeCloseTo(1.76, 2);
  });

  it("sets a zero residual for full amortisation", () => {
    const result = calculateLease({ ...draft(36, 20, 0), amortisation: "full" });
    expect(result.residualValue).toBe(0);
    expect(result.monthly).toBe(1618.82);
  });

  it("refuses an unverified term until estimation is enabled", () => {
    const blocked = calculateLease(draft(42, 10, 0));
    expect(blocked.ok).toBe(false);
    expect(blocked.errors).toContain("Keine verifizierten Leasingkoeffizienten für diese Laufzeit.");
    const estimated = calculateLease(draft(42, 10, 0, true));
    expect(estimated.ok).toBe(true);
    expect(estimated.verified).toBe(false);
    expect(estimated.warnings.some((line) => line.startsWith("Schätzung"))).toBe(true);
  });

  it("does not invent coefficients outside the verified range", () => {
    expect(() => calculateProviderLease({
      acquisitionValue: 50000,
      downPayment: 0,
      residualPercentage: 10,
      duration: 24,
      estimate: true,
    })).toThrow("Keine verifizierten Leasingkoeffizienten für diese Laufzeit.");
  });
});
