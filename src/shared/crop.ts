export type NormRect = { x: number; y: number; w: number; h: number };
export type Corner = "nw" | "ne" | "sw" | "se";

export const MIN_CROP_PX = 64;
export const MAX_CROP_EDGE = 1600;

export function quarterTurns(quarter: number) {
  return ((quarter % 4) + 4) % 4;
}

export function orientedSize(width: number, height: number, quarter: number) {
  return quarterTurns(quarter) % 2 === 1 ? { width: height, height: width } : { width, height };
}

export function initialCrop(): NormRect {
  return { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };
}

export function minimumCrop(width: number, height: number) {
  return {
    w: Math.min(1, MIN_CROP_PX / Math.max(1, width)),
    h: Math.min(1, MIN_CROP_PX / Math.max(1, height)),
  };
}

export function clampCrop(crop: NormRect, minW: number, minH: number): NormRect {
  const w = Math.min(1, Math.max(minW, crop.w));
  const h = Math.min(1, Math.max(minH, crop.h));
  const x = Math.min(Math.max(0, crop.x), 1 - w);
  const y = Math.min(Math.max(0, crop.y), 1 - h);
  return { x, y, w, h };
}

export function moveCrop(crop: NormRect, dx: number, dy: number, minW: number, minH: number) {
  return clampCrop({ ...crop, x: crop.x + dx, y: crop.y + dy }, minW, minH);
}

export function resizeCrop(crop: NormRect, corner: Corner, dx: number, dy: number, minW: number, minH: number) {
  const right = crop.x + crop.w;
  const bottom = crop.y + crop.h;
  let x = crop.x;
  let y = crop.y;
  let edgeX = right;
  let edgeY = bottom;
  if (corner === "nw" || corner === "sw") x += dx;
  else edgeX += dx;
  if (corner === "nw" || corner === "ne") y += dy;
  else edgeY += dy;
  if (edgeX - x < minW) {
    if (corner === "nw" || corner === "sw") x = edgeX - minW;
    else edgeX = x + minW;
  }
  if (edgeY - y < minH) {
    if (corner === "nw" || corner === "ne") y = edgeY - minH;
    else edgeY = y + minH;
  }
  return clampCrop({ x, y, w: edgeX - x, h: edgeY - y }, minW, minH);
}

export function rotateCropCW(crop: NormRect): NormRect {
  return { x: 1 - (crop.y + crop.h), y: crop.x, w: crop.h, h: crop.w };
}

export function rotateCropCCW(crop: NormRect): NormRect {
  return { x: crop.y, y: 1 - (crop.x + crop.w), w: crop.h, h: crop.w };
}

export function containedFrame(containerW: number, containerH: number, imageW: number, imageH: number) {
  const scale = Math.min(containerW / Math.max(1, imageW), containerH / Math.max(1, imageH));
  const width = imageW * scale;
  const height = imageH * scale;
  return { x: (containerW - width) / 2, y: (containerH - height) / 2, width, height };
}

export function normToPixels(crop: NormRect, width: number, height: number) {
  const x = Math.min(width - 1, Math.max(0, Math.round(crop.x * width)));
  const y = Math.min(height - 1, Math.max(0, Math.round(crop.y * height)));
  const w = Math.min(width - x, Math.max(1, Math.round(crop.w * width)));
  const h = Math.min(height - y, Math.max(1, Math.round(crop.h * height)));
  return { x, y, w, h };
}

export function outputSize(width: number, height: number, maxEdge = MAX_CROP_EDGE) {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function acceptedCardImage(cropped: Blob, sourceName: string) {
  const base = sourceName.replace(/\.[^.]+$/u, "") || "karte";
  const jpeg = cropped.type === "image/jpeg" || cropped.type === "image/jpg";
  const type = jpeg ? "image/jpeg" : "image/png";
  return new File([cropped], `${base}.${jpeg ? "jpg" : "png"}`, { type });
}

export function cardPhaseAfterRead(text: string, proposal: unknown) {
  if (!text.trim()) return "empty" as const;
  if (!proposal) return "standard" as const;
  return "review" as const;
}
