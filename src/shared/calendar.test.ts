import { describe, expect, it } from "vitest";
import { eventTimes, planSummary, toIcs, type CalendarEvent } from "./calendar";

describe("calendar events", () => {
  it("plans a 30 minute follow-up in local time", () => {
    expect(eventTimes("2026-11-03", "09:00")).toEqual({
      dtstart: "2026-11-03T09:00:00",
      dtend: "2026-11-03T09:30:00",
    });
  });

  it("rolls the end into the next day", () => {
    expect(eventTimes("2026-11-03", "23:45")?.dtend).toBe("2026-11-04T00:15:00");
  });

  it("rejects a date that does not exist", () => {
    expect(eventTimes("2026-02-31", "09:00")).toBeNull();
  });

  it("writes a VEVENT a later sync can read", () => {
    const event: CalendarEvent = {
      uid: "plan:example-ben",
      dealId: "example-ben",
      action: "CONTACT",
      summary: planSummary("CONTACT", "Ben Beispiel"),
      description: "Praxis Nord\nNordstadt",
      dtstart: "2026-11-03T09:00:00",
      dtend: "2026-11-03T09:30:00",
      status: "CONFIRMED",
      sequence: 1,
    };
    const ics = toIcs([event]);
    expect(ics).toContain("UID:plan:example-ben");
    expect(ics).toContain("DTSTART:20261103T090000");
    expect(ics).toContain("DTEND:20261103T093000");
    expect(ics).toContain("SUMMARY:Kontakt: Ben Beispiel");
    expect(planSummary("TRIAL", "Ben Beispiel")).toBe("Probestellung vereinbaren: Ben Beispiel");
    expect(toIcs([{ ...event, action: "TRIAL", summary: planSummary("TRIAL", "Ben Beispiel") }])).toContain("SUMMARY:Probestellung vereinbaren: Ben Beispiel");
    expect(ics).toContain("DESCRIPTION:Praxis Nord\\nNordstadt");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("SEQUENCE:1");
  });
});