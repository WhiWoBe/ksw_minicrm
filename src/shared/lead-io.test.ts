import { describe, expect, it } from "vitest";
import { CARD_SAMPLE, parseCard } from "./card.js";
import { wearCost, yearlyCosts, yearlyEarnings, yearlyLeft } from "./economics.js";
import { leadListText, type ExportLead } from "./export.js";

describe("business card", () => {
  it("reads a fictional card", () => {
    const card = parseCard(CARD_SAMPLE);
    expect(card?.name).toBe("Dr. med. Ada Beispiel");
    expect(card?.practice).toBe("Praxis Beispiel");
    expect(card?.street).toBe("Beispielstraße 12");
    expect(card?.city).toBe("12345 Musterstadt");
    expect(card?.phone).toBe("+49 170 0000000");
    expect(card?.email).toBe("ada@example.com");
    expect(card?.note).not.toContain("Beispielstraße 12");
    expect(card?.note).toContain("Orthopädie");
  });

  it("reads a phone number with slashes", () => {
    const card = parseCard("Ada Beispiel\nPraxis Nord\nTel.: +49 170 / 0000000\n10115 Berlin");
    expect(card?.name).toBe("Ada Beispiel");
    expect(card?.phone).toBe("+49 170 / 0000000");
    expect(card?.city).toBe("10115 Berlin");
  });

  it("rejects text that is not a card", () => {
    expect(parseCard("Hallo Thomas\nBis morgen")).toBeNull();
  });
});

describe("practice economics", () => {
  it("uses the fictional example", () => {
    const earnings = yearlyEarnings(15, 50, 40);
    const costs = yearlyCosts([{ name: "Wartung", yearly: 1000 }, { name: "Service", yearly: 500 }]);
    expect(earnings).toBe(30000);
    expect(yearlyLeft(earnings, costs)).toBe(28500);
  });

  it("spreads a handpiece revision across the treatments that use it up", () => {
    expect(wearCost(600, 2000, 1, 1000)).toBe(1200);
    expect(wearCost(600, 0, 1, 1000)).toBe(0);
  });
});

describe("lead list", () => {
  it("writes one readable contact", () => {
    const lead: ExportLead = {
      name: "Ada Beispiel",
      practice: "Praxis Beispiel",
      city: "Musterstadt",
      street: "Beispielweg 1",
      phone: "+49 170 0000000",
      email: "ada@example.com",
      product: "Gerät Beispiel",
      specialty: "",
      source: "Messe",
      stage: "NEW",
      nextDate: "2020-01-01",
      leadDate: "2026-10-30",
      note: "Bitte um Rückruf.",
    };
    const text = leadListText([lead], "29.10.2026");
    expect(text).toContain("Leads für MyFactory");
    expect(text).toContain("1 Kontakt");
    expect(text).toContain("1. Ada Beispiel");
    expect(text).toContain("Praxis: Praxis Beispiel");
    expect(text).toContain("Straße: Beispielweg 1");
    expect(text).toContain("Telefon: +49 170 0000000");
    expect(text).toContain("Stufe: Neu");
    expect(text).toContain("Eingang: 30.10.2026");
    expect(text).toContain("Nächster Termin: 01.01.2020");
    expect(text).toContain("Notiz:\nBitte um Rückruf.");
    expect(text).not.toContain("Fachgebiet");
  });
});
