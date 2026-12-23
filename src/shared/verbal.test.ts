import { describe, expect, it } from "vitest";
import { verbalCommitmentFromLogs } from "./verbal.js";

describe("verbal commitment", () => {
  it("uses the saved history entry, not a bare chance", () => {
    expect(verbalCommitmentFromLogs([])).toEqual({ verbalCommitment: false, verbalCommitmentAt: null });
    expect(verbalCommitmentFromLogs([
      { body: "Mündliche Zusage", createdAt: "2026-11-02T09:00:00.000Z" },
      { body: "Mündliche Zusage. Folgetermin 20.11.2026", createdAt: "2026-11-03T09:00:00.000Z" },
    ])).toEqual({ verbalCommitment: true, verbalCommitmentAt: "2026-11-02T09:00:00.000Z" });
    expect(verbalCommitmentFromLogs([{ body: "Mündliche Zusage fehlt", createdAt: "2026-11-02T09:00:00.000Z" }]).verbalCommitment).toBe(false);
  });
});
