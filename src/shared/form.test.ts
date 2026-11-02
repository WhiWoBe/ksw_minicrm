import { describe, expect, it } from "vitest";
import { saleVisible, trialDetailsReady, trialOfficeDraft } from "./form";

describe("customer form rules", () => {
  it("hides sale before decide", () => {
    expect(["NEW", "QUAL", "OFFER", "PROBE"].every((stage) => !saleVisible(stage))).toBe(true);
    expect(saleVisible("DECIDE")).toBe(true);
    expect(saleVisible("SALE")).toBe(true);
  });

  it("shows the back-office draft only when the trial details are complete", () => {
    expect(trialDetailsReady({ probeAt: "2026-11-19T14:30:00", deviceSource: "stock", hasDevice: true })).toBe(true);
    expect(trialDetailsReady({ probeAt: "2026-11-19T14:30:00", deviceSource: "delivery", hasDevice: true })).toBe(true);
    expect(trialDetailsReady({ probeAt: null, deviceSource: "stock", hasDevice: true })).toBe(false);
    expect(trialDetailsReady({ probeAt: "2026-11-19T14:30:00", deviceSource: null, hasDevice: true })).toBe(false);
    expect(trialDetailsReady({ probeAt: "2026-11-19T14:30:00", deviceSource: "stock", hasDevice: false })).toBe(false);
  });

  it("requires a back-office address before preparing the trial draft", () => {
    expect(trialOfficeDraft({
      address: "  ",
      name: "Ada Beispiel",
      device: "Gerät Beispiel",
      probeAt: "2026-11-19T14:30:00",
      source: "stock",
    })).toEqual({ error: "Anfrage an fehlt in den Einstellungen." });
    const draft = trialOfficeDraft({
      address: "buero@example.com",
      name: "Ada Beispiel",
      practice: "Praxis Nord",
      city: "Haiterbach",
      device: "Gerät Beispiel",
      probeAt: "2026-11-19T14:30:00",
      source: "delivery",
    });
    expect(draft).toMatchObject({ subject: "Probestellung Ada Beispiel" });
    if ("body" in draft) {
      expect(draft.body).toContain("Praxis Nord");
      expect(draft.body).toContain("Termin: 19.11.2026 14:30");
      expect(draft.body).toContain("Gerät: Gerät Beispiel");
      expect(draft.body).toContain("Lieferung, bitte liefern.");
    }
  });
});