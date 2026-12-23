import { withTimeout } from "./card-read";

export const PLACE_TIMEOUT_MS = 10000;

export async function lookupCapturedPlace(input: {
  readGps: () => Promise<{ latitude?: number; longitude?: number } | null | undefined>;
  reverse: (latitude: number, longitude: number, signal: AbortSignal) => Promise<string>;
  timeoutMs?: number;
}) {
  const timeoutMs = input.timeoutMs ?? PLACE_TIMEOUT_MS;
  const controller = new AbortController();
  try {
    const gps = await withTimeout(input.readGps(), timeoutMs, "gps");
    if (!gps || gps.latitude == null || gps.longitude == null) return "";
    const fallback = `${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}`;
    try {
      return (await withTimeout(input.reverse(gps.latitude, gps.longitude, controller.signal), timeoutMs, "place")).trim() || fallback;
    } catch {
      return fallback;
    }
  } catch {
    return "";
  } finally {
    controller.abort();
  }
}

export function placeForCapture(input: {
  generation: number;
  activeGeneration: number;
  edited: boolean;
  current: string;
  place: string;
}) {
  if (input.generation !== input.activeGeneration) return null;
  if (input.edited) return null;
  if (!input.place.trim()) return null;
  if (input.current.trim()) return null;
  return input.place;
}
