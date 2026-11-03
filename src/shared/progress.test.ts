import { describe, expect, it } from "vitest";
import { milestoneLines, nextProgressLabel, progressActionForTarget, progressChoices, progressTarget, type ProgressLead } from "./progress";
import { stageHistoryText } from "./stages";

const stageTargets: Record<string, string[]> = {
  NEW: ["QUAL", "NOSALE"],
  QUAL: ["PREP", "NOSALE"],
  DECIDE: ["SALE", "NOSALE"],
  NOSALE: ["NEW"],
};

describe("progression choices", () => {
  it("offers the same stage targets from the form and from a board drop", () => {
    for (const [stage, targets] of Object.entries(stageTargets)) {
      const choices = progressChoices(stage);
      const fromChoices = choices.map((action) => progressTarget(stage, action)).filter((target) => target && target !== "previous" && target !== stage);
      expect(fromChoices).toEqual(targets);
      for (const target of targets) {
        const action = progressActionForTarget(stage, target);
        expect(action).toBeTruthy();
        expect(choices).toContain(action);
      }
    }
    expect(progressChoices("NOSALE")).toEqual(["reopen", "restart"]);
    expect(progressTarget("NOSALE", "reopen")).toBe("previous");
  });

  it("keeps offer and trial inside preparation until the close is allowed", () => {
    const open: ProgressLead = { stage: "PREP", offerSentAt: null, trialStatus: "none" };
    expect(progressChoices(open)).toEqual(["offer", "trial", "loss"]);
    expect(progressActionForTarget(open, "DECIDE")).toBeNull();

    const sent: ProgressLead = { stage: "PREP", offerSentAt: "2026-11-03T09:00:00.000Z", trialStatus: "none" };
    expect(progressChoices(sent)).toEqual(["trial", "accept", "loss"]);
    expect(progressActionForTarget(sent, "DECIDE")).toBe("accept");

    const scheduled: ProgressLead = { ...sent, trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" };
    expect(progressChoices(scheduled)).toEqual(["revise", "verbal", "sale", "loss"]);
    expect(nextProgressLabel(scheduled)).toBe("Abschluss dokumentieren");
    expect(progressChoices(scheduled)).not.toContain("completeTrial");
    expect(progressActionForTarget(scheduled, "DECIDE")).toBe("revise");

    for (const trialStatus of ["completed", "cancelled"] as const) {
      const finished: ProgressLead = { ...sent, trialStatus };
      expect(progressChoices(finished)).toContain("accept");
      expect(progressChoices(finished)).toContain("trial");
      expect(progressActionForTarget(finished, "DECIDE")).toBe("accept");
    }
  });

  it("rejects a skipped stage", () => {
    expect(progressActionForTarget("NEW", "PREP")).toBeNull();
    expect(progressActionForTarget("NEW", "DECIDE")).toBeNull();
    expect(progressActionForTarget("QUAL", "DECIDE")).toBeNull();
    expect(progressActionForTarget("PREP", "SALE")).toBeNull();
    expect(progressActionForTarget("DECIDE", "PREP")).toBeNull();
    expect(progressActionForTarget("SALE", "NOSALE")).toBeNull();
    expect(progressChoices("SALE")).toEqual([]);
  });

  it("renders the offer and trial milestones", () => {
    expect(milestoneLines({ stage: "PREP", offerSentAt: "2026-11-03", trialStatus: "none" })).toEqual([
      "✓ Angebot versendet",
      "○ Keine Probestellung",
    ]);
    expect(milestoneLines({ stage: "PREP", offerSentAt: null, trialStatus: "scheduled" })).toEqual([
      "○ Angebot offen",
      "✓ Probestellung vereinbart",
    ]);
    expect(nextProgressLabel({ stage: "DECIDE", offerRevision: 1 })).toBe("Angebot erneut senden");
    expect(progressChoices({ stage: "DECIDE", offerRevision: 1 })[0]).toBe("offer");
    expect(nextProgressLabel({ stage: "DECIDE", pickupPending: 1, trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" })).toBe("Abholung organisieren");
    expect(progressChoices({ stage: "PREP", pickupPending: 1, trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" })).toEqual(["pickup"]);
    expect(progressTarget({ stage: "PREP", trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" }, "loss")).toBe("DECIDE");
    expect(progressTarget({ stage: "PREP", trialStatus: "none" }, "loss")).toBe("NOSALE");
    expect(milestoneLines({ stage: "PREP", offerSentAt: null, trialStatus: "completed" })[1]).toBe("✓ Probestellung abgeschlossen");
    expect(milestoneLines({ stage: "PREP", offerSentAt: null, trialStatus: "cancelled" })[1]).toBe("○ Probestellung abgebrochen");
  });

  it("keeps old offer and trial history readable", () => {
    expect(stageHistoryText("QUAL → OFFER")).toBe("Qualifiziert → Angebot versendet");
    expect(stageHistoryText("OFFER → PROBE")).toBe("Angebot versendet → Probestellung");
    expect(stageHistoryText("QUAL → PREP")).toBe("Qualifiziert → Angebot & Probestellung");
  });
});
