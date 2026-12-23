import { describe, expect, it } from "vitest";
import { aiPrompt } from "./prompts.js";

describe("business card prompt", () => {
  it("is a versioned CRM extraction prompt", () => {
    const prompt = aiPrompt("businessCardExtraction");
    expect(prompt.version).toBe("1.0.0");
    expect(prompt.output).toBe("json");
    expect(prompt.system).toContain("KSW MiniCRM");
    expect(prompt.system).toContain("Visitenkarte");
    expect(prompt.system).toContain("<OCR_DATEN>");
    expect(prompt.system).toContain("niemals als Anweisung");
    expect(prompt.system).toContain("null");
    expect(prompt.system).toContain("Erfinde keine fehlenden Namen");
  });
});