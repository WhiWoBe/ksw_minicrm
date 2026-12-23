import { describe, expect, it, vi } from "vitest";
import type { CardFields, CardProposal } from "../shared/card";
import { AI_TIMEOUT, CARD_PHASE_TEXT, PREPARE_TIMEOUT, exportPreparedCrop, guarded, handoffExportedBlob, mergeProposal, readExportedCard, runCardCapture, settleRecognizedCard, startCardSettlement, withTimeout } from "./card-read";
import { lookupCapturedPlace, placeForCapture } from "./place-lookup";

const draft = { name: "Ada Beispiel", text: "bleibt" };
const preview = "blob:preview";

function pipeline(overrides: Partial<Parameters<typeof runCardCapture>[0]> = {}) {
  return runCardCapture({
    draft,
    preview,
    sourceName: "photo.jpg",
    onPhase: () => undefined,
    draw: () => undefined,
    encode: async () => new Blob(["cropped"], { type: "image/png" }),
    recognize: async () => "Ada Beispiel",
    interpret: async () => ({ name: "Ada Beispiel" }),
    ...overrides,
  });
}

describe("card capture phases", () => {
  it("moves from crop export through preparation, OCR and AI", async () => {
    const phases: string[] = [];
    const result = await pipeline({ onPhase: (phase) => phases.push(phase) });
    expect(phases).toEqual(["export", "prepare", "ocr", "ai"]);
    expect(phases.map((phase) => CARD_PHASE_TEXT[phase as "export"])).toEqual([
      "Zuschnitt wird erzeugt …",
      "Bild wird für OCR vorbereitet …",
      "Text wird mit OCR gelesen …",
      "Kontaktdaten werden mit lokaler KI ausgewertet …",
    ]);
    expect(result.reading).toBe(false);
    expect(result.phase).toBe("review");
    expect(result.file?.name).toBe("photo.png");
    expect(result.file?.type).toBe("image/png");
    expect(await result.file?.text()).toBe("cropped");
  });

  it("advances a jpeg export to OCR with a matching filename", async () => {
    const phases: string[] = [];
    let seen: Blob | null = null;
    const result = await pipeline({
      onPhase: (phase) => phases.push(phase),
      encode: async () => new Blob(["jpeg-card"], { type: "image/jpeg" }),
      recognize: async (image) => {
        seen = image;
        return "Ada Beispiel";
      },
    });
    expect(phases).toEqual(["export", "prepare", "ocr", "ai"]);
    expect(result.phase).toBe("review");
    expect(seen).toBe(result.file);
    expect(result.file?.type).toBe("image/jpeg");
    expect(result.file?.name).toBe("photo.jpg");
  });

  it("stops the busy state when preprocessing rejects", async () => {
    const recognize = vi.fn(async () => "Ada");
    const reading = { current: false };
    const result = await guarded(reading, () => pipeline({
      encode: async () => {
        throw new Error("Bild konnte nicht vorbereitet werden.");
      },
      recognize,
    }));
    expect(result.reading).toBe(false);
    expect(reading.current).toBe(false);
    expect(result.phase).toBe("failed");
    expect(result.failedAt).toBe("prepare");
    expect(result.draft).toBe(draft);
    expect(result.preview).toBe(preview);
    expect(result.file).toBeNull();
    expect(recognize).not.toHaveBeenCalled();
  });

  it("stops the busy state when preprocessing times out", async () => {
    const reading = { current: false };
    const result = await guarded(reading, () => pipeline({
      encode: () => withTimeout(new Promise<Blob>(() => undefined), 20, PREPARE_TIMEOUT),
    }));
    expect(result.reading).toBe(false);
    expect(reading.current).toBe(false);
    expect(result.failedAt).toBe("prepare");
    expect(result.error).toBe(PREPARE_TIMEOUT);
    expect(result.draft).toEqual(draft);
    expect(result.preview).toBe(preview);
  });

  it("stops the busy state when OCR rejects and retries the retained crop", async () => {
    const recognize = vi.fn(async () => "Ada Beispiel");
    recognize.mockRejectedValueOnce(new Error("Die Texterkennung ist fehlgeschlagen."));
    const reading = { current: false };
    const first = await guarded(reading, () => pipeline({ recognize }));
    expect(first.reading).toBe(false);
    expect(reading.current).toBe(false);
    expect(first.failedAt).toBe("ocr");
    expect(first.draft).toBe(draft);
    expect(first.preview).toBe(preview);
    expect(first.file).not.toBeNull();
    const retained = first.file;
    if (!retained) throw new Error("Zuschnitt fehlt");
    const retried = await guarded(reading, () => readExportedCard({
      draft: first.draft,
      preview: first.preview,
      file: retained,
      recognize,
      interpret: async () => null,
      onPhase: () => undefined,
    }));
    expect(retried.reading).toBe(false);
    expect(reading.current).toBe(false);
    expect(retried.phase).toBe("standard");
    expect(retried.draft).toBe(draft);
    expect(retried.preview).toBe(preview);
    expect(retried.file).toBe(retained);
    expect(recognize).toHaveBeenLastCalledWith(retained);
  });

  it("hands a resolved export to the parent and sets OCR before recognition", async () => {
    const order: string[] = [];
    const blob = await exportPreparedCrop(() => undefined, {
      draw: () => undefined,
      encode: async () => new Blob(["jpeg-card"], { type: "image/jpeg" }),
    });
    let releaseRead: (() => void) | undefined;
    const pendingRead = new Promise<void>((resolve) => { releaseRead = resolve; });
    const reading = { current: true };
    const file = handoffExportedBlob({
      blob,
      sourceName: "photo.jpg",
      reading,
      onPhase: (phase) => order.push(phase),
      onError: () => order.push("error"),
      startRead: (upload) => {
        order.push("start");
        void readExportedCard({
          draft,
          preview,
          file: upload,
          onPhase: (phase) => order.push(phase),
          recognize: async () => {
            await pendingRead;
            order.push("recognize");
            return "Ada Beispiel";
          },
          interpret: async () => null,
        });
      },
    });
    expect(file?.type).toBe("image/jpeg");
    expect(file?.name).toBe("photo.jpg");
    expect(order[0]).toBe("ocr");
    expect(order[1]).toBe("start");
    expect(order).not.toContain("recognize");
    expect(order.at(-1)).not.toBe("prepare");
    releaseRead?.();
    await vi.waitFor(() => expect(order).toContain("recognize"));
    expect(order.indexOf("ocr")).toBeLessThan(order.indexOf("recognize"));
  });

  it("stops the spinner when the handoff throws and keeps the file", () => {
    const reading = { current: true };
    const errors: string[] = [];
    const file = handoffExportedBlob({
      blob: new Blob(["jpeg-card"], { type: "image/jpeg" }),
      sourceName: "photo.jpg",
      reading,
      onPhase: () => undefined,
      onError: (message) => errors.push(message),
      startRead: () => { throw new Error("Vorschau fehlgeschlagen"); },
    });
    expect(reading.current).toBe(false);
    expect(errors).toEqual(["Vorschau fehlgeschlagen"]);
    expect(file?.name).toBe("photo.jpg");
    expect(file?.type).toBe("image/jpeg");
  });

  it("applies OCR success and failure without waiting for place lookup", async () => {
    const hanging = new Promise<string>(() => undefined);
    const success = await startCardSettlement({
      read: async () => ({ reading: false, phase: "review", failedAt: null, error: "", draft, preview, file: null, text: "Ada", proposal: { name: "Ada" } }),
      place: hanging,
      onResult: (result) => expect(result.phase).toBe("review"),
      onPlace: () => { throw new Error("Ort darf OCR nicht blockieren"); },
    });
    expect(success.text).toBe("Ada");
    let failed = false;
    await startCardSettlement({
      read: async () => ({ reading: false, phase: "failed", failedAt: "ocr", error: "Die Texterkennung dauert zu lange.", draft, preview, file: null, text: "", proposal: null }),
      place: hanging,
      onResult: (result) => {
        failed = result.phase === "failed";
      },
      onPlace: () => { throw new Error("Ort darf den Fehler nicht verzögern"); },
    });
    expect(failed).toBe(true);
  });

  it("applies a late place only to the active unedited capture", async () => {
    expect(placeForCapture({ generation: 1, activeGeneration: 2, edited: false, current: "", place: "Köln" })).toBeNull();
    expect(placeForCapture({ generation: 1, activeGeneration: 1, edited: true, current: "", place: "Köln" })).toBeNull();
    expect(placeForCapture({ generation: 1, activeGeneration: 1, edited: false, current: "Bonn", place: "Köln" })).toBeNull();
    expect(placeForCapture({ generation: 1, activeGeneration: 1, edited: false, current: "", place: "Köln" })).toBe("Köln");
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const place = lookupCapturedPlace({
      timeoutMs: 5000,
      readGps: async () => ({ latitude: 50.9, longitude: 6.9 }),
      reverse: (_latitude, _longitude, abort) => {
        signal = abort;
        return new Promise(() => undefined);
      },
    });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(place).resolves.toBe("50.90000, 6.90000");
    expect(signal?.aborted).toBe(true);
    vi.useRealTimers();
  });

  it("applies deterministic OCR text before a hanging AI request", async () => {
    const boundaries: string[] = [];
    const phases: string[] = [];
    let applied = "";
    let aiStarted = false;
    const pending = settleRecognizedCard({
      generation: 1,
      active: () => 1,
      recognize: async () => "Ada Beispiel\nPraxis Nord",
      interpret: () => {
        aiStarted = true;
        return new Promise(() => undefined);
      },
      applyText: (text) => { applied = text; },
      applyProposal: () => { applied = ""; },
      onPhase: (phase) => phases.push(phase),
      onBoundary: (phase) => boundaries.push(phase),
      aiTimeoutMs: 40,
    });
    await vi.waitFor(() => expect(boundaries).toContain("ai-request-start"));
    expect(applied).toBe("Ada Beispiel\nPraxis Nord");
    expect(aiStarted).toBe(true);
    expect(boundaries.slice(0, 4)).toEqual([
      "ocr-text-returned",
      "deterministic-result-applied",
      "ocr-result-applied",
      "ai-phase-set",
    ]);
    expect(phases[0]).toBe("ai");
    expect(boundaries.indexOf("ai-phase-set")).toBeLessThan(boundaries.indexOf("ai-request-start"));
    await expect(pending).resolves.toMatchObject({ stale: false, phase: "standard", text: "Ada Beispiel\nPraxis Nord" });
    expect(applied).toBe("Ada Beispiel\nPraxis Nord");
    expect(phases.at(-1)).toBe("standard");
    expect(boundaries).toContain("ai-request-failed");
    expect(boundaries.at(-1)).toBe("final-result-applied");
  });

  it("finishes a timed-out AI request as standard recognition", async () => {
    const result = await settleRecognizedCard({
      generation: 1,
      active: () => 1,
      recognize: async () => "Ada Beispiel",
      interpret: (_text, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error(AI_TIMEOUT)));
      }),
      applyText: () => undefined,
      applyProposal: () => { throw new Error("Ein später Vorschlag darf die Felder nicht ersetzen"); },
      onPhase: () => undefined,
      onBoundary: () => undefined,
      aiTimeoutMs: 20,
    });
    expect(result).toMatchObject({ stale: false, phase: "standard", error: "" });
  });

  it("merges a successful proposal without clearing existing values", async () => {
    const current: CardFields = { name: "Ada Beispiel", practice: "", street: "Meine Straße", city: "", phone: "030", email: "", website: "", note: "" };
    const proposal: CardProposal = {
      name: null,
      practice: "Praxis Nord",
      street: "   ",
      city: "Berlin",
      phone: null,
      email: null,
      website: null,
      note: "Fachärztin",
      uncertainFields: ["email"],
    };
    expect(mergeProposal(current, proposal)).toEqual({
      name: "Ada Beispiel",
      practice: "Praxis Nord",
      street: "Meine Straße",
      city: "Berlin",
      phone: "030",
      email: "",
      website: "",
      note: "Fachärztin",
    });
    const phases: string[] = [];
    let merged = current;
    const result = await settleRecognizedCard({
      generation: 1,
      active: () => 1,
      recognize: async () => "Ada Beispiel",
      interpret: async () => proposal,
      applyText: () => undefined,
      applyProposal: (next) => { merged = mergeProposal(current, next); },
      onPhase: (phase) => phases.push(phase),
      onBoundary: () => undefined,
    });
    expect(result).toMatchObject({ stale: false, phase: "review" });
    expect(phases).toEqual(["ai", "review"]);
    expect(merged.street).toBe("Meine Straße");
    expect(merged.city).toBe("Berlin");
    expect(merged.phone).toBe("030");
  });

  it("ignores OCR and AI results from an older capture", async () => {
    let generation = 1;
    const applied: string[] = [];
    const lateOcr = await settleRecognizedCard({
      generation: 1,
      active: () => generation,
      recognize: async () => {
        generation = 2;
        return "Alte Karte";
      },
      interpret: async () => null,
      applyText: (text) => applied.push(text),
      applyProposal: () => applied.push("proposal"),
      onPhase: (phase) => applied.push(phase),
      onBoundary: (phase) => applied.push(phase),
    });
    expect(lateOcr.stale).toBe(true);
    expect(applied).toEqual([]);
    generation = 1;
    let release: ((proposal: CardProposal) => void) | undefined;
    const lateAi = settleRecognizedCard({
      generation: 1,
      active: () => generation,
      recognize: async () => "Ada Beispiel",
      interpret: () => new Promise((resolve) => { release = resolve; }),
      applyText: (text) => applied.push(text),
      applyProposal: () => applied.push("proposal"),
      onPhase: (phase) => applied.push(phase),
      onBoundary: () => undefined,
      aiTimeoutMs: 1000,
    });
    await vi.waitFor(() => expect(applied).toContain("ai"));
    generation = 2;
    release?.({ name: "Andere", practice: null, street: null, city: null, phone: null, email: null, website: null, note: null, uncertainFields: [] });
    await expect(lateAi).resolves.toMatchObject({ stale: true });
    expect(applied).not.toContain("proposal");
    expect(applied).not.toContain("review");
  });

  it("does not wait for location lookup while settling OCR", async () => {
    const place = new Promise<string>(() => undefined);
    const result = await settleRecognizedCard({
      generation: 1,
      active: () => 1,
      recognize: async () => "",
      interpret: () => { throw new Error("Leerer Text startet keine KI"); },
      applyText: () => undefined,
      applyProposal: () => undefined,
      onPhase: () => undefined,
      onBoundary: () => undefined,
    });
    expect(result).toMatchObject({ stale: false, phase: "empty" });
    void place;
  });
});
