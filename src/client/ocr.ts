import { createWorker, PSM, type Worker } from "tesseract.js";

let workerPromise: Promise<Worker> | null = null;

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
  if (!workerPromise) {
    workerPromise = createWorker("deu", 1, {
      workerPath: asset("/tesseract/worker.min.js"),
      corePath: asset("/tesseract/tesseract-core-simd-lstm.wasm.js"),
      langPath: asset("/tessdata"),
      gzip: false,
    }).then(async (worker) => {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      return worker;
    }).catch((error: unknown) => {
      workerPromise = null;
      throw new Error(describe(error));
    });
  }
  return workerPromise;
}

export async function readCard(file: Blob): Promise<string> {
  try {
    const worker = await getWorker();
    const result = await worker.recognize(file);
    return (result.data.text || "").trim();
  } catch (error) {
    workerPromise = null;
    throw new Error(describe(error));
  }
}
