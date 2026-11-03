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
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: "1",
      });
      return worker;
    }).catch((error: unknown) => {
      workerPromise = null;
      throw new Error(describe(error));
    });
  }
  return workerPromise;
}

const FORMAT_ERROR = "Das Bildformat konnte nicht vorbereitet werden. Bitte ein JPEG oder PNG verwenden.";
const LOW_CONFIDENCE = 60;

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Bild konnte nicht vorbereitet werden.")), "image/png");
  });
}

function stretchLimits(histogram: Uint32Array, pixels: number): { low: number; high: number } | null {
  const edge = Math.max(1, Math.floor(pixels * 0.01));
  let low = 0;
  let high = 255;
  let count = 0;
  while (low < 255 && count + histogram[low] < edge) count += histogram[low++];
  count = 0;
  while (high > 0 && count + histogram[high] < edge) count += histogram[high--];
  if (high - low < 24) return null;
  return { low, high };
}

async function enhanceCard(file: Blob): Promise<Blob> {
  // The browser decodes the full photo here. There is no max-edge option that avoids that,
  // and a second bitmap used only to measure the file would decode it again.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const longest = Math.max(bitmap.width, bitmap.height) || 1;
  const scale = Math.min(3, 2600 / longest, Math.max(1, 1800 / longest));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    bitmap.close();
    throw new Error("Bild konnte nicht vorbereitet werden.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const image = context.getImageData(0, 0, width, height);
  const histogram = new Uint32Array(256);
  for (let index = 0; index < image.data.length; index += 4) {
    const gray = Math.round(image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114);
    histogram[gray] += 1;
  }
  const limits = stretchLimits(histogram, width * height);
  for (let index = 0; index < image.data.length; index += 4) {
    const gray = Math.round(image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114);
    const value = limits
      ? Math.max(0, Math.min(255, Math.round(((gray - limits.low) * 255) / (limits.high - limits.low))))
      : gray;
    image.data[index] = value;
    image.data[index + 1] = value;
    image.data[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return pngBlob(canvas);
}

async function prepareCard(file: Blob): Promise<Blob> {
  try {
    return await enhanceCard(file);
  } catch (error) {
    if (error instanceof DOMException) throw new Error(FORMAT_ERROR);
    throw error;
  }
}

async function rotateQuarter(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.height;
    canvas.height = bitmap.width;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Bild konnte nicht vorbereitet werden.");
    context.translate(canvas.width, 0);
    context.rotate(Math.PI / 2);
    context.drawImage(bitmap, 0, 0);
    return await pngBlob(canvas);
  } finally {
    bitmap.close();
  }
}

async function recognize(worker: Worker, image: Blob): Promise<{ text: string; confidence: number }> {
  const result = await worker.recognize(image);
  const confidence = result.data.confidence;
  return {
    text: (result.data.text || "").trim(),
    confidence: Number.isFinite(confidence) ? confidence : 0,
  };
}

export async function readCard(file: Blob): Promise<string> {
  const prepared = await prepareCard(file);
  try {
    const worker = await getWorker();
    const first = await recognize(worker, prepared);
    if (first.confidence >= LOW_CONFIDENCE) return first.text;
    const second = await recognize(worker, await rotateQuarter(prepared));
    return second.confidence > first.confidence ? second.text : first.text;
  } catch (error) {
    workerPromise = null;
    throw new Error(describe(error));
  }
}
