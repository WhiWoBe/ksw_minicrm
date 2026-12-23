import { cardFieldsFromReading, type CardFields, type CardProposal } from "../shared/card";
import { acceptedCardImage, cardPhaseAfterRead } from "../shared/crop";

export type BusyPhase = "export" | "prepare" | "ocr" | "ai";
export type DonePhase = "review" | "standard" | "empty" | "failed";
export type CardStep = BusyPhase | DonePhase;

export const CARD_PHASE_TEXT: Record<CardStep, string> = {
  export: "Zuschnitt wird erzeugt …",
  prepare: "Bild wird für OCR vorbereitet …",
  ocr: "Text wird mit OCR gelesen …",
  ai: "Kontaktdaten werden mit lokaler KI ausgewertet …",
  review: "Auswertung abgeschlossen – bitte Felder prüfen.",
  standard: "Standarderkennung abgeschlossen – KI war nicht verfügbar.",
  empty: "Auf der Karte war kein Text zu lesen.",
  failed: "Die Karte konnte nicht gelesen werden. Das Foto bleibt zur Ansicht.",
};

export const CROP_TIMEOUT = "Das Zuschneiden dauert zu lange. Bitte einen kleineren Ausschnitt versuchen.";
export const PREPARE_TIMEOUT = "Die Bildvorbereitung dauert zu lange. Bitte erneut versuchen.";
export const DECODE_TIMEOUT = "Das Bild konnte nicht dekodiert werden.";
export const OCR_TIMEOUT = "Die Texterkennung dauert zu lange.";
export const HANDOFF_ERROR = "Die Übergabe an die Texterkennung ist fehlgeschlagen.";
export const AI_TIMEOUT_MS = 20000;
export const AI_TIMEOUT = "Die KI-Auswertung dauert zu lange.";

export class CardStepError extends Error {
  constructor(readonly step: "export" | "prepare" | "ocr", message: string) {
    super(message);
    this.name = "CardStepError";
  }
}

export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(message));
      },
    );
  });
}

const cardTraceHooks = new Set<(phase: string) => void>();

export function subscribeCardTrace(listener: (phase: string) => void) {
  cardTraceHooks.add(listener);
  return () => { cardTraceHooks.delete(listener); };
}

export function noteCardBoundary(phase: string, started: number, detail: { width?: number; height?: number; ok: boolean }) {
  traceCard(phase, started, detail);
  setTimeout(() => {
    for (const listener of cardTraceHooks) {
      try {
        listener(phase);
      } catch {
        // A diagnostic subscriber must not affect export or OCR.
      }
    }
  }, 0);
}

export function traceCard(phase: string, started: number, detail: { width?: number; height?: number; ok: boolean }) {
  const dev = typeof import.meta !== "undefined" && import.meta.env?.DEV === true && import.meta.env?.MODE !== "test";
  if (!dev) return;
  console.info("[card]", phase, Math.round(performance.now() - started), detail.width ?? 0, detail.height ?? 0, detail.ok ? "ok" : "fail");
}

function messageOf(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Die Karte konnte nicht gelesen werden.";
}

function paintTick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function exportPreparedCrop(onPhase: (phase: "export" | "prepare") => void, steps: {
  draw: () => void | Promise<void>;
  encode: () => Promise<Blob>;
}) {
  onPhase("export");
  await paintTick();
  try {
    await steps.draw();
  } catch (error) {
    throw new CardStepError("export", messageOf(error));
  }
  onPhase("prepare");
  await paintTick();
  try {
    return await steps.encode();
  } catch (error) {
    throw new CardStepError("prepare", messageOf(error));
  }
}

export type ReadResult<T> = {
  reading: false;
  phase: DonePhase;
  failedAt: "export" | "prepare" | "ocr" | null;
  error: string;
  draft: T;
  preview: string;
  file: File | null;
  text: string;
  proposal: unknown | null;
};

export async function readExportedCard<T>(input: {
  draft: T;
  preview: string;
  file: File;
  recognize: (image: Blob) => Promise<string>;
  interpret: (text: string) => Promise<unknown | null>;
  onPhase: (phase: "ocr" | "ai") => void;
}): Promise<ReadResult<T>> {
  const kept = { reading: false as const, draft: input.draft, preview: input.preview, file: input.file, proposal: null };
  noteCardBoundary("read-exported-card-start", performance.now(), { ok: true });
  input.onPhase("ocr");
  noteCardBoundary("ocr-phase-set", performance.now(), { ok: true });
  let text = "";
  try {
    text = await input.recognize(input.file);
  } catch (error) {
    return { ...kept, phase: "failed", failedAt: "ocr", error: messageOf(error), text: "" };
  }
  input.onPhase("ai");
  let proposal: unknown | null = null;
  if (text.trim()) {
    try {
      proposal = await input.interpret(text);
    } catch {
      proposal = null;
    }
  }
  return { ...kept, phase: cardPhaseAfterRead(text, proposal), failedAt: null, error: "", text, proposal };
}

export function mergeProposal(current: CardFields, proposal: CardProposal | null): CardFields {
  return cardFieldsFromReading(current, null, proposal);
}

export type CardSettlement = { stale: true } | { stale: false; phase: DonePhase; text: string; error: string };

export async function settleRecognizedCard(input: {
  generation: number;
  active: () => number;
  recognize: () => Promise<string>;
  interpret: (text: string, signal: AbortSignal) => Promise<CardProposal | null>;
  applyText: (text: string) => void;
  applyProposal: (proposal: CardProposal) => void;
  onPhase: (phase: "ai" | DonePhase) => void;
  onBoundary: (phase: string) => void;
  aiTimeoutMs?: number;
}): Promise<CardSettlement> {
  const live = () => input.active() === input.generation;
  let text = "";
  try {
    text = await input.recognize();
  } catch (error) {
    if (!live()) return { stale: true };
    input.onPhase("failed");
    input.onBoundary("final-result-applied");
    return { stale: false, phase: "failed", text: "", error: messageOf(error) };
  }
  if (!live()) return { stale: true };
  input.onBoundary("ocr-text-returned");
  input.applyText(text);
  input.onBoundary("deterministic-result-applied");
  input.onBoundary("ocr-result-applied");
  if (!text.trim()) {
    input.onPhase("empty");
    input.onBoundary("final-result-applied");
    return { stale: false, phase: "empty", text, error: "" };
  }
  input.onPhase("ai");
  input.onBoundary("ai-phase-set");
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (!live()) return { stale: true };
  input.onBoundary("ai-request-start");
  const controller = new AbortController();
  try {
    const proposal = await withTimeout(
      input.interpret(text, controller.signal),
      input.aiTimeoutMs ?? AI_TIMEOUT_MS,
      AI_TIMEOUT,
    );
    if (!live()) return { stale: true };
    if (!proposal) {
      input.onBoundary("ai-request-failed");
      input.onPhase("standard");
      input.onBoundary("final-result-applied");
      return { stale: false, phase: "standard", text, error: "" };
    }
    input.onBoundary("ai-request-complete");
    input.applyProposal(proposal);
    input.onPhase("review");
    input.onBoundary("final-result-applied");
    return { stale: false, phase: "review", text, error: "" };
  } catch {
    controller.abort();
    if (!live()) return { stale: true };
    input.onBoundary("ai-request-failed");
    input.onPhase("standard");
    input.onBoundary("final-result-applied");
    return { stale: false, phase: "standard", text, error: "" };
  }
}

export function startCardSettlement<T>(input: {
  read: () => Promise<ReadResult<T>>;
  place: Promise<string>;
  onResult: (result: ReadResult<T>) => void;
  onPlace: (place: string) => void;
}) {
  const readDone = input.read().then((result) => {
    input.onResult(result);
    return result;
  });
  void input.place.then((place) => input.onPlace(place)).catch(() => input.onPlace(""));
  return readDone;
}

export async function runCardCapture<T>(input: {
  draft: T;
  preview: string;
  sourceName: string;
  onPhase: (phase: BusyPhase) => void;
  draw: () => void | Promise<void>;
  encode: () => Promise<Blob>;
  recognize: (image: Blob) => Promise<string>;
  interpret: (text: string) => Promise<unknown | null>;
}): Promise<ReadResult<T>> {
  let blob: Blob;
  try {
    blob = await exportPreparedCrop(input.onPhase, { draw: input.draw, encode: input.encode });
  } catch (error) {
    const failedAt = error instanceof CardStepError ? error.step : "export";
    return {
      reading: false,
      phase: "failed",
      failedAt,
      error: messageOf(error),
      draft: input.draft,
      preview: input.preview,
      file: null,
      text: "",
      proposal: null,
    };
  }
  const file = acceptedCardImage(blob, input.sourceName);
  return readExportedCard({
    draft: input.draft,
    preview: input.preview,
    file,
    recognize: input.recognize,
    interpret: input.interpret,
    onPhase: input.onPhase,
  });
}

export function handoffExportedBlob(input: {
  blob: Blob;
  sourceName: string;
  reading: { current: boolean };
  onPhase: (phase: "ocr") => void;
  onError: (message: string) => void;
  startRead: (file: File) => void;
}) {
  noteCardBoundary("crop-confirm-callback-start", performance.now(), { ok: true });
  let file: File | null = null;
  try {
    file = acceptedCardImage(input.blob, input.sourceName);
    noteCardBoundary("accepted-file-created", performance.now(), { ok: true });
    input.onPhase("ocr");
    input.startRead(file);
    return file;
  } catch (error) {
    input.reading.current = false;
    input.onError(messageOf(error));
    return file;
  }
}

export async function guarded<T>(reading: { current: boolean }, work: () => Promise<T>): Promise<T> {
  if (reading.current) throw new Error("Die Auswertung läuft bereits.");
  reading.current = true;
  try {
    return await work();
  } finally {
    reading.current = false;
  }
}
