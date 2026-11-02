import { describe, expect, it } from "vitest";
import { boundedFactor, goaeBand, goaeFee, searchGoae } from "./goae.js";
import { buyRoi, buySeries, buyTracks, leaseSeries, monthlyParts, paybackMonth, trackCash } from "./roi.js";

describe("GOÄ", () => {
  it("prices the focused shockwave analog at the published 2,3-fach amount", () => {
    expect(goaeFee(1480, 2.3)).toBe(198.42);
  });

  it("finds a ziffer from a partial or fuzzy query", () => {
    expect(searchGoae("1800 analog")[0]?.title).toMatch(/Fokussierte/);
    expect(searchGoae("eswt")[0]?.ziffer).toBe("1800 analog");
    expect(searchGoae("stosswelle").map((code) => code.ziffer)).toEqual(["1800 analog", "302 analog", "1860"]);
    expect(searchGoae("302")[0]?.ziffer).toBe("302 analog");
    expect(searchGoae("beratung")[0]?.ziffer).toBe("1");
    expect(searchGoae("ultraschall").some((code) => code.ziffer === "410")).toBe(true);
    expect(searchGoae("3500")[0]?.ziffer).toBe("3500");
  });

  it("caps each ziffer at its own Höchstsatz", () => {
    expect(goaeBand("1800 analog")).toEqual({ standard: 2.3, max: 3.5 });
    expect(goaeBand("410")).toEqual({ standard: 1.8, max: 2.5 });
    expect(goaeBand("5370")).toEqual({ standard: 1.8, max: 2.5 });
    expect(goaeBand("3500")).toEqual({ standard: 1.15, max: 1.3 });
    expect(goaeBand("651")).toEqual({ standard: 2.3, max: 2.5 });
    expect(goaeBand("A")).toEqual({ standard: 1, max: 1 });
    expect(boundedFactor("3500", 3.5)).toBe(1.3);
    expect(boundedFactor("1", 2.3)).toBe(2.3);
  });
});

describe("ROI", () => {
  it("crosses the purchase price and stays on the rate", () => {
    const bought = buySeries(10000, 28500, 1);
    expect(bought[0]?.cash).toBe(-10000);
    expect(paybackMonth(bought)).toBe(5);
    const leased = leaseSeries(400, 60, 28500);
    expect(leased[60]?.cash).toBeGreaterThan(0);
    expect(paybackMonth(leased)).toBe(1);
  });

  it("keeps income and costs apart, including a monthly rate", () => {
    const tracks = buyTracks(10000, 30000, 1500, 1);
    expect(tracks[0]).toEqual({ month: 0, income: 0, costs: 10000 });
    expect(tracks[12]).toEqual({ month: 12, income: 30000, costs: 11500 });
    expect(buyRoi(10000, 30000, 1500, 1)).toBe(1.85);
    expect(paybackMonth(trackCash(tracks))).toBe(5);
    expect(monthlyParts([{ name: "Verschleiß", yearly: 1200 }, { name: "Wartung", yearly: 0 }], 400)).toEqual([
      { name: "Rate", amount: 400 },
      { name: "Verschleiß", amount: 100 },
    ]);
  });
});
