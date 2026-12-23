import { describe, expect, it } from "vitest";
import { CARD_SAMPLE, cardFieldsFromReading, parseCard, type CardFields, type CardProposal } from "./card.js";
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

  it("extracts a website without confusing an email domain", () => {
    const card = parseCard("Ada Beispiel\nada@example.com\nwww.example.de\n10115 Berlin");
    expect(card?.email).toBe("ada@example.com");
    expect(card?.website).toBe("www.example.de");
  });

  it("repairs common OCR spacing and postcode mistakes", () => {
    const card = parseCard(`Dr. med. Anna Muster\nOrthopädische Praxis am Park\nParkstr. 7\n1O115 Berlin\nTelefon: +49 (0) 30 — 123 45 67\nE-Mail: anna.muster @ praxis-park . de`);
    expect(card?.name).toBe("Dr. med. Anna Muster");
    expect(card?.practice).toBe("Orthopädische Praxis am Park");
    expect(card?.street).toBe("Parkstr. 7");
    expect(card?.city).toBe("10115 Berlin");
    expect(card?.phone).toBe("+49 (0) 30 - 123 45 67");
    expect(card?.email).toBe("anna.muster@praxis-park.de");
  });

  it("rejects text that is not a card", () => {
    expect(parseCard("Hallo Thomas\nBis morgen")).toBeNull();
  });

  it("does not strip letters from real words that start like labels", () => {
    const card = parseCard("Praxis Mailand\nFontanestraße 12\n12169 Teltow\n0301234567");
    expect(card?.practice).toBe("Praxis Mailand");
    expect(card?.street).toBe("Fontanestraße 12");
    expect(card?.city).toBe("12169 Teltow");
    expect(card?.phone).toBe("0301234567");
  });

  it("repairs O, I, and l inside a postcode", () => {
    expect(parseCard("Praxis Nord\n1O115 Berlin")?.city).toBe("10115 Berlin");
    expect(parseCard("Praxis Nord\nI0115 Berlin")?.city).toBe("10115 Berlin");
    expect(parseCard("Praxis Nord\n10I15 Berlin")?.city).toBe("10115 Berlin");
  });

  it("rejects a date without rejecting a compact phone number", () => {
    const card = parseCard("Ada Beispiel\nPraxis Nord\n01.11.2026\n0301234567\n10115 Berlin");
    expect(card?.phone).toBe("0301234567");
    expect(card?.note).toContain("01.11.2026");
  });

  it("joins a house number that sits on the following line", () => {
    expect(parseCard("Praxis Nord\nAdlerweg\n12\n12203 Berlin")?.street).toBe("Adlerweg 12");
    expect(parseCard("Praxis Nord\nKantallee\n12a\n12203 Berlin")?.street).toBe("Kantallee 12a");
    expect(parseCard("Praxis Nord\nKirschgasse\n12\n12203 Berlin")?.street).toBe("Kirschgasse 12");
  });

  it("fills from the proposal without erasing parser or typed values", () => {
    const current: CardFields = { name: "Schon erfasst", practice: "", street: "Meine Straße", city: "", phone: "", email: "", website: "", note: "" };
    const parsed = parseCard("Ada Beispiel\nPraxis Nord\n10115 Berlin\n0301234567");
    const proposal: CardProposal = {
      name: "Dr. Ada Beispiel",
      practice: null,
      street: null,
      city: null,
      phone: "0301234567",
      email: null,
      website: null,
      note: "Fachärztin",
      uncertainFields: ["email"],
    };
    expect(cardFieldsFromReading(current, parsed, proposal)).toMatchObject({
      name: "Dr. Ada Beispiel",
      practice: "Praxis Nord",
      street: "Meine Straße",
      city: "10115 Berlin",
      phone: "0301234567",
      note: "Fachärztin",
    });
    expect(cardFieldsFromReading(current, parsed, null)).toMatchObject({
      name: "Ada Beispiel",
      practice: "Praxis Nord",
      street: "Meine Straße",
      city: "10115 Berlin",
    });
  });

  it("does not use a professional title as the name", () => {
    const card = parseCard("Fachärztin für Orthopädie\nAda Beispiel\nPraxis Nord\n10115 Berlin");
    expect(card?.name).toBe("Ada Beispiel");
    expect(card?.practice).toBe("Praxis Nord");
    expect(card?.note).toContain("Fachärztin für Orthopädie");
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
