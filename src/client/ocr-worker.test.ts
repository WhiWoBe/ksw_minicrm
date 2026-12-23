import { afterEach, describe, expect, it, vi } from "vitest";
import { OCR_TIMEOUT, withTimeout } from "./card-read";
import {
  OCR_DEADLINE_MS,
  WORKER_INIT_FAILED,
  WORKER_INIT_TIMEOUT,
  loadOcrWorker,
  obtainWorker,
  recognizeWithin,
  type OcrPassBoundary,
  type Terminable,
  type WorkerBoundary,
  type WorkerSession,
} from "./ocr-worker";

function worker(): Terminable & { id: number } {
  return { id: 0, terminate: vi.fn() };
}

describe("tesseract worker startup", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a ready worker after initialization", async () => {
    const phases: WorkerBoundary[] = [];
    const created = worker();
    const result = await loadOcrWorker(async () => created, 20000, (phase) => phases.push(phase));
    expect(result).toBe(created);
    expect(phases).toEqual(["tesseract-worker-start", "tesseract-worker-ready"]);
    expect(created.terminate).not.toHaveBeenCalled();
  });

  it("resets the session when initialization rejects", async () => {
    const session: WorkerSession<Terminable> = { current: null };
    const attempt = obtainWorker(session, async () => {
      throw new Error("wasm");
    }, 20000, () => undefined);
    await expect(attempt).rejects.toThrow(WORKER_INIT_FAILED);
    expect(session.current).toBeNull();
  });

  it("times out initialization and terminates a worker that resolves afterwards", async () => {
    vi.useFakeTimers();
    const phases: WorkerBoundary[] = [];
    const session: WorkerSession<Terminable> = { current: null };
    let resolveCreate: ((value: Terminable) => void) | undefined;
    const attempt = obtainWorker(session, () => new Promise<Terminable>((resolve) => {
      resolveCreate = resolve;
    }), 20000, (phase) => phases.push(phase));
    const failed = expect(attempt).rejects.toThrow(WORKER_INIT_TIMEOUT);
    await vi.advanceTimersByTimeAsync(20000);
    await failed;
    expect(session.current).toBeNull();
    expect(phases).toContain("tesseract-worker-timeout");
    const late = worker();
    resolveCreate?.(late);
    await vi.waitFor(() => expect(late.terminate).toHaveBeenCalledOnce());
  });

  it("creates a fresh worker on retry", async () => {
    const session: WorkerSession<Terminable> = { current: null };
    const first = obtainWorker(session, async () => {
      throw new Error("start");
    }, 20000, () => undefined);
    await expect(first).rejects.toThrow(WORKER_INIT_FAILED);
    const created = worker();
    const second = await obtainWorker(session, async () => created, 20000, () => undefined);
    expect(second).toBe(created);
    expect(session.current).not.toBeNull();
  });

  it("keeps recognition timeout separate from worker startup", async () => {
    vi.useFakeTimers();
    const recognition = expect(withTimeout(new Promise(() => undefined), 45000, OCR_TIMEOUT)).rejects.toThrow(OCR_TIMEOUT);
    await vi.advanceTimersByTimeAsync(45000);
    await recognition;
    await expect(withTimeout(Promise.resolve("text"), 45000, OCR_TIMEOUT)).resolves.toBe("text");
    expect(OCR_TIMEOUT).not.toBe(WORKER_INIT_TIMEOUT);
  });

  it("recognizes once, then terminates and ignores a late result after timeout", async () => {
    vi.useFakeTimers();
    const phases: OcrPassBoundary[] = [];
    const session: WorkerSession<Terminable> = { current: Promise.resolve(worker()) };
    const current = worker();
    let resolveText: ((value: string) => void) | undefined;
    let calls = 0;
    let applied = "";
    const pending = recognizeWithin({
      worker: current,
      image: new Blob(["jpeg"]),
      timeoutMs: OCR_DEADLINE_MS,
      session,
      note: (phase) => phases.push(phase),
      recognize: () => {
        calls += 1;
        return new Promise<string>((resolve) => { resolveText = resolve; });
      },
    });
    pending.then((text) => { applied = text; }).catch(() => undefined);
    expect(phases).toEqual(["ocr-pass-start", "ocr-recognize-returned"]);
    expect(calls).toBe(1);
    const failed = expect(pending).rejects.toThrow(OCR_TIMEOUT);
    await vi.advanceTimersByTimeAsync(OCR_DEADLINE_MS);
    await failed;
    expect(phases).toContain("ocr-pass-timeout");
    expect(current.terminate).toHaveBeenCalledOnce();
    expect(session.current).toBeNull();
    resolveText?.("verspätet");
    await Promise.resolve();
    expect(applied).toBe("");
    const retry = worker();
    const created = await obtainWorker(session, async () => retry, 20000, () => undefined);
    expect(created).toBe(retry);
    expect(calls).toBe(1);
  });
});
