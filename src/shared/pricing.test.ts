import { describe, expect, it } from "vitest";
import { leasePayment, margin, offerNet, parseAmount, percentToRate, purchaseGross, rateToPercent, residualShare, roundMoney, sumLines } from "./pricing.js";
import { FAIR_SAMPLE, parseLead, SUPPLIER_SAMPLE } from "./paste.js";

describe("pricing", () => {
  it("reads German thousands separators", () => {
    expect(parseAmount("12.000")).toBe(12000);
    expect(parseAmount("10.084,03")).toBe(10084.03);
    expect(parseAmount("12,5")).toBe(12.5);
    expect(parseAmount("12.50")).toBe(12.5);
  });

  it("matches the example row", () => {
    const line = { purchaseNet: 6000, accessoryAmount: 0, listGross: 10000, offerGross: 10000 };
    expect(purchaseGross(line, 0.19)).toBe(7140);
    expect(offerNet(10000, 0.19)).toBe(8403.36);
    const rate = margin(line, 0.19);
    expect(rate).not.toBeNull();
    expect(rate! * 100).toBeCloseTo(28.6, 1);
  });

  it("adds accessory amounts into margin", () => {
    const line = { purchaseNet: 6000, accessoryAmount: 400, offerGross: 11900 };
    expect(purchaseGross(line, 0.19)).toBe(7616);
    expect(margin(line, 0.19)).toBeCloseTo((10000 - 6400) / 10000, 5);
  });

  it("computes a 60 month lease with residual", () => {
    const payment = leasePayment(10000, { months: 60, residual: 0.2, annualRate: 0.08 });
    expect(payment).not.toBeNull();
    expect(payment!).toBeGreaterThan(150);
    expect(payment!).toBeLessThan(200);
    expect(roundMoney(payment!)).toBe(payment);
  });

  it("sums several lines", () => {
    const total = sumLines([
      { purchaseNet: 6000, accessoryAmount: 0, listGross: 10000, offerGross: 9000 },
      { purchaseNet: 400, accessoryAmount: 0, listGross: 800, offerGross: 800 },
    ]);
    expect(total.offerGross).toBe(9800);
    expect(total.purchaseNet).toBe(6400);
  });

  it("keeps a percent residual and an euro residual on the same share", () => {
    expect(rateToPercent(0.19)).toBe(19);
    expect(percentToRate(19)).toBeCloseTo(0.19, 5);
    expect(residualShare(0.2, "rate", 8403.36)).toBe(0.2);
    const euros = roundMoney(0.2 * 8403.36);
    expect(residualShare(euros, "amount", 8403.36)).toBeCloseTo(0.2, 5);
  });
});

describe("paste", () => {
  it("reads a fictional supplier mail", () => {
    const lead = parseLead(SUPPLIER_SAMPLE);
    expect(lead?.layout).toBe("supplier");
    expect(lead?.name).toBe("Ada Beispiel");
    expect(lead?.practice).toBe("Praxis Beispiel");
    expect(lead?.street).toBe("Beispielweg 1");
    expect(lead?.city).toBe("12345 Musterstadt");
    expect(lead?.email).toBe("ada@example.com");
    expect(lead?.product).toBe("Gerät Beispiel");
  });

  it("reads a fictional fair note", () => {
    const lead = parseLead(FAIR_SAMPLE);
    expect(lead?.layout).toBe("fair");
    expect(lead?.name).toBe("Ada Beispiel");
    expect(lead?.phone).toBe("+49 170 0000000");
    expect(lead?.note).toContain("Vorführung");
  });

  it("reads a supplier form whose values are on the next line", () => {
    const lead = parseLead(`ID
100
Medical practice / Institution:
Praxis Beispiel
Title:
Herr
First Name:
Max
Name:
Beispiel
Street / Town:
Beispielweg 1 / 12345 Musterstadt
e-mail:
max@example.com
Phone No.:
+49 170 0000002
Date:
30.10.2026
Device title:
Remarks:
Bitte um Infos.

Privacy policy accepted
ja`);
    expect(lead?.layout).toBe("supplier");
    expect(lead?.name).toBe("Herr Max Beispiel");
    expect(lead?.practice).toBe("Praxis Beispiel");
    expect(lead?.street).toBe("Beispielweg 1");
    expect(lead?.city).toBe("12345 Musterstadt");
    expect(lead?.email).toBe("max@example.com");
    expect(lead?.phone).toBe("+49 170 0000002");
    expect(lead?.leadDate).toBe("2026-10-30");
    expect(lead?.note).toBe("Bitte um Infos.");
  });

  it("rejects unrelated text", () => {
    expect(parseLead("Hallo,\nnur ein Satz.")).toBeNull();
  });
});
