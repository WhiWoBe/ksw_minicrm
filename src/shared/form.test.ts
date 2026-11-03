import { describe, expect, it } from "vitest";
import { followUpActionChoices, hasFutureAction, planActionChoices, planScheduleError, saleVisible, trialDetailsReady, trialOfficeDraft } from "./form";

describe("customer form rules", () => {
  it("hides sale before decide", () => {
    expect(["NEW", "QUAL", "PREP"].every((stage) => !saleVisible(stage))).toBe(true);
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

  it("plans only a contact or wait reminder and keeps a legacy action editable", () => {
    expect(planActionChoices()).toEqual(["CONTACT", "WAIT"]);
    expect(followUpActionChoices()).toEqual(["CONTACT", "WAIT"]);
    expect(planActionChoices("TRIAL")).toEqual(["TRIAL", "CONTACT", "WAIT"]);
    expect(planActionChoices("OFFER")).toEqual(["OFFER", "CONTACT", "WAIT"]);
    expect(planScheduleError("TRIAL")).toBe("Nur Kontakt oder Warten");
    expect(planScheduleError("OFFER")).toBe("Nur Kontakt oder Warten");
    expect(planScheduleError("TRIAL", "CONTACT")).toBe("Nur Kontakt oder Warten");
    expect(planScheduleError("OFFER", "WAIT")).toBe("Nur Kontakt oder Warten");
    expect(planScheduleError("TRIAL", "TRIAL")).toBeNull();
    expect(planScheduleError("OFFER", "OFFER")).toBeNull();
    expect(planScheduleError("CONTACT")).toBeNull();
    expect(planScheduleError("WAIT")).toBeNull();
  });

  it("shows a reminder only when no confirmed action is still ahead", () => {
    const today = "2026-11-03";
    expect(hasFutureAction([], today)).toBe(false);
    expect(hasFutureAction([{ status: "CANCELLED", dtstart: "2026-11-20T09:00:00" }], today)).toBe(false);
    expect(hasFutureAction([{ status: "CONFIRMED", dtstart: "2026-11-02T09:00:00" }], today)).toBe(false);
    expect(hasFutureAction([{ status: "CONFIRMED", dtstart: "2026-11-03T09:00:00" }], today)).toBe(true);
    expect(hasFutureAction([{ status: "CONFIRMED", dtstart: "2026-11-20T09:00:00" }], today)).toBe(true);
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