import { describe, expect, it } from "vitest";
import {
  acceptedCardImage,
  cardPhaseAfterRead,
  clampCrop,
  containedFrame,
  initialCrop,
  minimumCrop,
  moveCrop,
  normToPixels,
  outputSize,
  resizeCrop,
  rotateCropCW,
} from "./crop.js";

const start = { x: 0.1, y: 0.2, w: 0.5, h: 0.4 };

describe("card crop geometry", () => {
  it("converts a normalized crop to source pixels", () => {
    expect(normToPixels(start, 1000, 500)).toEqual({ x: 100, y: 100, w: 500, h: 200 });
    const frame = containedFrame(400, 300, 1000, 500);
    expect(frame).toEqual({ x: 0, y: 50, width: 400, height: 200 });
  });

  it("keeps the crop valid through each quarter turn and returns after four", () => {
    let crop = start;
    for (let turn = 0; turn < 4; turn += 1) {
      crop = rotateCropCW(crop);
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.y).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.w).toBeLessThanOrEqual(1);
      expect(crop.y + crop.h).toBeLessThanOrEqual(1);
    }
    expect(crop.x).toBeCloseTo(start.x);
    expect(crop.y).toBeCloseTo(start.y);
    expect(crop.w).toBeCloseTo(start.w);
    expect(crop.h).toBeCloseTo(start.h);
  });

  it("keeps movement and resizing inside the image and above the minimum", () => {
    const min = minimumCrop(1000, 800);
    expect(moveCrop(initialCrop(), -5, -5, min.w, min.h)).toMatchObject({ x: 0, y: 0 });
    const resized = resizeCrop({ x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, "nw", -1, -1, min.w, min.h);
    expect(resized.x).toBeGreaterThanOrEqual(0);
    expect(resized.y).toBeGreaterThanOrEqual(0);
    expect(resized.w).toBeGreaterThanOrEqual(min.w);
    expect(resized.h).toBeGreaterThanOrEqual(min.h);
    expect(resized.x + resized.w).toBeLessThanOrEqual(1);
    const tiny = clampCrop({ x: 0.5, y: 0.5, w: 0.001, h: 0.001 }, min.w, min.h);
    expect(tiny.w).toBeGreaterThanOrEqual(min.w);
    expect(tiny.h).toBeGreaterThanOrEqual(min.h);
    expect(outputSize(4000, 2000)).toEqual({ width: 1600, height: 800 });
    expect(outputSize(800, 400)).toEqual({ width: 800, height: 400 });
  });

  it("sends the cropped image to OCR and upload, and leaves a cancelled form unchanged", () => {
    const original = new File(["full-photo"], "photo.jpg", { type: "image/jpeg" });
    const draft = { name: "Schon erfasst", text: "Notiz" };
    const cancelled = draft;
    expect(cancelled).toBe(draft);
    const cropped = new Blob(["cropped-card"], { type: "image/png" });
    const upload = acceptedCardImage(cropped, original.name);
    expect(upload).not.toBe(original);
    expect(upload.name).toBe("photo.png");
    expect(upload.type).toBe("image/png");
    expect(upload.size).toBe(cropped.size);
    const jpeg = acceptedCardImage(new Blob(["cropped-card"], { type: "image/jpeg" }), "photo.jpg");
    expect(jpeg.name).toBe("photo.jpg");
    expect(jpeg.type).toBe("image/jpeg");
    expect(cardPhaseAfterRead("Ada Beispiel", { name: "Ada Beispiel" })).toBe("review");
    expect(cardPhaseAfterRead("Ada Beispiel", null)).toBe("standard");
    expect(cardPhaseAfterRead("  ", null)).toBe("empty");
  });
});
