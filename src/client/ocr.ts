import { createWorker, PSM, type Worker } from "tesseract.js";
import { noteCardBoundary } from "./card-read";
import { OCR_DEADLINE_MS, WORKER_INIT_MS, obtainWorker, recognizeWithin, type Terminable, type WorkerSession } from "./ocr-worker";
import { canvasToBlob, contrastCanvas, decodeImage, MAX_EDGE, releaseCanvas } from "./image-io";

const workerSession: WorkerSession<Worker & Terminable> = { current: null };

function describe(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return "Die Karte konnte nicht gelesen werden.";
  }
}

function asset(path: string) {
  return new URL(path, window.location.href).href;
}

function getWorker() {
  return obtainWorker(workerSession, async () => {
    const worker = await createWorker("deu", 1, {
      workerPath: asset("/tesseract/worker.min.js"),
      corePath: asset("/tesseract/tesseract-core-simd-lstm.wasm.js"),
      langPath: asset("/tessdata"),
      gzip: false,
    });
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: "1",
      });
      return worker;
    } catch (error) {
      await worker.terminate();
      throw error;
    }
  }, WORKER_INIT_MS, (phase) => {
    noteCardBoundary(phase, performance.now(), { ok: phase === "tesseract-worker-ready" || phase === "tesseract-worker-start" });
  });
}

const FORMAT_ERROR = "Das Bildformat konnte nicht vorbereitet werden. Bitte ein JPEG oder PNG verwenden.";

async function enhanceCard(file: Blob): Promise<Blob> {
  const decoded = await decodeImage(file);
  const canvas = document.createElement("canvas");
  try {
    const longest = Math.max(decoded.width, decoded.height) || 1;
    const scale = Math.min(1, MAX_EDGE / longest);
    canvas.width = Math.max(1, Math.round(decoded.width * scale));
    canvas.height = Math.max(1, Math.round(decoded.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Bild konnte nicht vorbereitet werden.");
    context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    decoded.close();
    contrastCanvas(canvas);
    return await canvasToBlob(canvas, 15000, "Die Bildvorbereitung dauert zu lange. Bitte erneut versuchen.");
  } catch (error) {
    if (error instanceof DOMException) throw new Error(FORMAT_ERROR);
    throw error;
  } finally {
    decoded.close();
    releaseCanvas(canvas);
  }
}

async function prepareCard(file: Blob): Promise<Blob> {
  return enhanceCard(file);
}

export async function readCard(file: Blob, onPhase?: (phase: "prepare" | "ocr") => void, options?: { prepared?: boolean }): Promise<string> {
  let prepared = file;
  if (!options?.prepared) {
    onPhase?.("prepare");
    prepared = await prepareCard(file);
  }
  onPhase?.("ocr");
  try {
    noteCardBoundary("worker-request-start", performance.now(), { ok: true });
    const worker = await getWorker();
    return await recognizeWithin({
      worker,
      image: prepared,
      timeoutMs: OCR_DEADLINE_MS,
      session: workerSession,
      note: (phase) => noteCardBoundary(phase, performance.now(), { ok: phase !== "ocr-pass-timeout" }),
      recognize: (current, image) => current.recognize(image).then((result) => (result.data.text || "").trim()),
    });
  } catch (error) {
    workerSession.current = null;
    throw new Error(describe(error));
  }
}
