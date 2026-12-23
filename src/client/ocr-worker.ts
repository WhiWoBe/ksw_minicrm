import { OCR_TIMEOUT, withTimeout } from "./card-read";

export const WORKER_INIT_MS = 20000;
export const OCR_DEADLINE_MS = 45000;
export const WORKER_INIT_TIMEOUT = "Die Texterkennung startet nicht rechtzeitig.";
export const WORKER_INIT_FAILED = "Die Texterkennung konnte nicht gestartet werden.";

export type WorkerBoundary = "tesseract-worker-start" | "tesseract-worker-ready" | "tesseract-worker-timeout";

export type Terminable = { terminate: () => unknown };

export type WorkerSession<W extends Terminable> = { current: Promise<W> | null };

function initFailure(error: unknown) {
  if (error instanceof Error && (error.message === WORKER_INIT_TIMEOUT || error.message === WORKER_INIT_FAILED)) return error;
  return new Error(WORKER_INIT_FAILED);
}

function terminateQuietly(worker: Terminable) {
  try {
    void Promise.resolve(worker.terminate()).catch(() => undefined);
  } catch {
    // A failed worker cleanup must not hide the original startup error.
  }
}

export function loadOcrWorker<W extends Terminable>(
  create: () => Promise<W>,
  timeoutMs: number,
  note: (phase: WorkerBoundary) => void,
): Promise<W> {
  note("tesseract-worker-start");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = Promise.resolve().then(create);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      note("tesseract-worker-timeout");
      reject(new Error(WORKER_INIT_TIMEOUT));
    }, timeoutMs);
  });
  return Promise.race([pending, timeout]).then(
    (worker) => {
      if (timer) clearTimeout(timer);
      note("tesseract-worker-ready");
      return worker;
    },
    (error: unknown) => {
      if (timer) clearTimeout(timer);
      void pending.then((worker) => terminateQuietly(worker)).catch(() => undefined);
      throw initFailure(error);
    },
  );
}

export type OcrPassBoundary = "ocr-pass-start" | "ocr-recognize-returned" | "ocr-pass-complete" | "ocr-pass-timeout";

export function recognizeWithin<W extends Terminable>(input: {
  worker: W;
  image: Blob;
  recognize: (worker: W, image: Blob) => Promise<string>;
  timeoutMs: number;
  session: WorkerSession<W>;
  note: (phase: OcrPassBoundary) => void;
}) {
  input.note("ocr-pass-start");
  const pending = input.recognize(input.worker, input.image);
  input.note("ocr-recognize-returned");
  return withTimeout(pending, input.timeoutMs, OCR_TIMEOUT).then(
    (text) => {
      input.note("ocr-pass-complete");
      return text;
    },
    (error: unknown) => {
      input.session.current = null;
      terminateQuietly(input.worker);
      if (error instanceof Error && error.message === OCR_TIMEOUT) input.note("ocr-pass-timeout");
      throw error instanceof Error ? error : new Error(OCR_TIMEOUT);
    },
  );
}

export function obtainWorker<W extends Terminable>(
  session: WorkerSession<W>,
  create: () => Promise<W>,
  timeoutMs: number,
  note: (phase: WorkerBoundary) => void,
) {
  if (!session.current) {
    const attempt = loadOcrWorker(create, timeoutMs, note);
    session.current = attempt;
    void attempt.catch(() => {
      if (session.current === attempt) session.current = null;
    });
  }
  return session.current;
}
