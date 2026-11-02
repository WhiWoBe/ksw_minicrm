import { describe, expect, it } from "vitest";
import { placeLabel } from "./place.js";

describe("capture place", () => {
  it("names a venue and its town", () => {
    expect(placeLabel({ amenity: "Messe Beispiel", city: "Musterstadt" })).toBe("Messe Beispiel, Musterstadt");
  });

  it("uses the town when the photo has no venue", () => {
    expect(placeLabel({ town: "Musterstadt" })).toBe("Musterstadt");
  });

  it("falls back to the start of the display name", () => {
    expect(placeLabel({}, "Halle 1, Musterstadt, Deutschland")).toBe("Halle 1, Musterstadt");
  });
});
