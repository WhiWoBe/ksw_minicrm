import { MAX_CROP_EDGE } from "../shared/crop";
import { DECODE_TIMEOUT, PREPARE_TIMEOUT, noteCardBoundary, traceCard, withTimeout } from "./card-read";

const FORMAT_ERROR = "Das Bildformat konnte nicht vorbereitet werden. Bitte ein JPEG oder PNG verwenden.";
export const MAX_EDGE = MAX_CROP_EDGE;
const DECODE_MS = 15000;

export type DecodedImage = {
  width: number;
  height: number;
  source: CanvasImageSource;
  close: () => void;
};

function loadElement(source: Blob, ms: number): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(source);
    const image = new Image();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(DECODE_TIMEOUT));
    }, ms);
    function cleanup() {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      URL.revokeObjectURL(url);
    }
    image.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) {
        cleanup();
        reject(new Error(FORMAT_ERROR));
        return;
      }
      let closed = false;
      resolve({
        width,
        height,
        source: image,
        close: () => {
          if (closed) return;
          closed = true;
          image.onload = null;
          image.onerror = null;
          image.src = "";
          URL.revokeObjectURL(url);
        },
      });
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(FORMAT_ERROR));
    };
    image.src = url;
  });
}

export async function decodeImage(source: Blob, ms = DECODE_MS): Promise<DecodedImage> {
  const started = performance.now();
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await withTimeout(
        createImageBitmap(source, { imageOrientation: "from-image" }),
        ms,
        DECODE_TIMEOUT,
      );
      traceCard("decode", started, { width: bitmap.width, height: bitmap.height, ok: true });
      let closed = false;
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap,
        close: () => {
          if (closed) return;
          closed = true;
          bitmap.close();
        },
      };
    } catch (error) {
      traceCard("decode", started, { ok: false });
      if (error instanceof DOMException) throw new Error(FORMAT_ERROR);
    }
  }
  const image = await loadElement(source, ms);
  traceCard("decode-element", started, { width: image.width, height: image.height, ok: true });
  return image;
}

export function canvasToBlob(canvas: HTMLCanvasElement, ms: number, message: string) {
  const started = performance.now();
  const size = { width: canvas.width, height: canvas.height };
  return new Promise<Blob>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      noteCardBoundary("canvas-export-timeout", started, { ...size, ok: false });
      reject(new Error(message));
    }, ms);
    const finish = (error: Error | null, blob?: Blob) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error || !blob) reject(error ?? new Error("Bild konnte nicht vorbereitet werden."));
      else resolve(blob);
    };
    traceCard("before-canvas-export", started, { ...size, ok: true });
    try {
      canvas.toBlob((blob) => {
        traceCard("canvas-export-callback", started, { ...size, ok: Boolean(blob) });
        if (blob) finish(null, blob);
        else finish(new Error("Bild konnte nicht vorbereitet werden."));
      }, "image/jpeg", 0.9);
    } catch (error) {
      finish(error instanceof Error ? error : new Error(message));
    }
    traceCard("after-canvas-export-start", started, { ...size, ok: true });
  }).then((blob) => {
    noteCardBoundary("canvas-promise-resolved", started, { ...size, ok: true });
    return blob;
  });
}

export function releaseCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

export function contrastCanvas(canvas: HTMLCanvasElement) {
  const started = performance.now();
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Bild konnte nicht vorbereitet werden.");
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const histogram = new Uint32Array(256);
  for (let index = 0; index < image.data.length; index += 4) {
    const gray = Math.round(image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114);
    histogram[gray] += 1;
    image.data[index] = gray;
  }
  const pixels = canvas.width * canvas.height;
  const edge = Math.max(1, Math.floor(pixels * 0.01));
  let low = 0;
  let high = 255;
  let count = 0;
  while (low < 255 && count + histogram[low] < edge) count += histogram[low++];
  count = 0;
  while (high > 0 && count + histogram[high] < edge) count += histogram[high--];
  const stretch = high - low >= 24;
  for (let index = 0; index < image.data.length; index += 4) {
    const gray = image.data[index];
    const value = stretch ? Math.max(0, Math.min(255, Math.round(((gray - low) * 255) / (high - low)))) : gray;
    image.data[index] = value;
    image.data[index + 1] = value;
    image.data[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  traceCard("contrast", started, { width: canvas.width, height: canvas.height, ok: true });
}

export async function encodePreparedCanvas(canvas: HTMLCanvasElement) {
  const blob = await canvasToBlob(canvas, 15000, PREPARE_TIMEOUT);
  noteCardBoundary("prepared-export-resolved", performance.now(), { width: canvas.width, height: canvas.height, ok: true });
  return blob;
}
