/** @vitest-environment happy-dom */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Meta } from "./api";

const gps = vi.hoisted(() => vi.fn<(file: File) => Promise<{ latitude?: number; longitude?: number } | null>>(async () => ({ latitude: 50.9, longitude: 6.95 })));

vi.mock("exifr", () => ({ default: { gps } }));
vi.mock("./ocr", () => ({ readCard: vi.fn(async () => "Ada Beispiel") }));
vi.mock("./CardCrop", () => ({
  CardCrop: ({
    file,
    onConfirm,
    onCancel,
  }: {
    file: File;
    onConfirm: (blob: Blob) => void;
    onCancel: () => void;
  }) => createElement("div", null,
    createElement("p", { "data-testid": "crop" }, file.name),
    createElement("button", { type: "button", onClick: () => onConfirm(new Blob(["jpeg"], { type: "image/jpeg" })) }, "Zuschneiden und lesen"),
    createElement("button", { type: "button", onClick: onCancel }, "Abbrechen"),
  ),
}));

import { Capture } from "./App";
import { CardSourceLaunch } from "./card-source";

const meta = {
  settings: {
    vatRate: 0.19,
    leaseMonths: 60,
    leaseResidual: 0.1,
    leaseResidualMode: "rate",
    leaseRate: 0,
    followUpDays: 7,
    mailBody: "",
    offerRequestTo: "",
    defaultLineId: null,
    defaultOwnerId: null,
  },
  lookups: { source: [], owner: [], specialty: [], competitor: [] },
  stages: [],
  openStages: [],
} satisfies Meta;

function fileList(file: File): FileList {
  return { 0: file, length: 1, item: (index: number) => index === 0 ? file : null } as unknown as FileList;
}

function choose(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, "files", { configurable: true, value: fileList(file) });
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function inputByLabel(label: string) {
  return document.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
}

function button(label: string) {
  return [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
}

function placeInput() {
  const label = [...document.querySelectorAll("label")].find((item) => item.textContent?.trim().startsWith("Erfasst in"));
  return label?.querySelector("input") ?? null;
}

describe("card source launchers", () => {
  let root: Root;
  let host: HTMLDivElement;
  const onFile = vi.fn();

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    onFile.mockReset();
    gps.mockReset();
    gps.mockResolvedValue({ latitude: 50.9, longitude: 6.95 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "nein" }), { status: 500 })));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function renderLaunch() {
    await act(async () => {
      root.render(createElement(CardSourceLaunch, { disabled: false, onFile }));
    });
  }

  async function renderCapture() {
    await act(async () => {
      root.render(createElement(Capture, {
        meta,
        prices: [],
        presets: [],
        onClose: vi.fn(),
        onCreated: vi.fn(async () => undefined),
      }));
    });
  }

  it("sends camera and library files through the same handler", async () => {
    await renderLaunch();
    const camera = inputByLabel("Foto aufnehmen");
    const library = inputByLabel("Aus Mediathek wählen");
    expect(camera.getAttribute("capture")).toBe("environment");
    expect(camera.accept).toBe("image/*");
    expect(library.hasAttribute("capture")).toBe(false);
    expect(library.accept).toBe("image/*");
    const photo = new File(["camera"], "camera.jpg", { type: "image/jpeg" });
    const saved = new File(["library"], "library.jpg", { type: "image/jpeg" });
    await act(async () => {
      choose(camera, photo);
      choose(library, saved);
    });
    expect(onFile).toHaveBeenCalledTimes(2);
    expect(onFile).toHaveBeenNthCalledWith(1, photo);
    expect(onFile).toHaveBeenNthCalledWith(2, saved);
    expect(camera.value).toBe("");
    expect(library.value).toBe("");
  });

  it("accepts the same file again after resetting the input", async () => {
    await renderLaunch();
    const library = inputByLabel("Aus Mediathek wählen");
    const saved = new File(["library"], "library.jpg", { type: "image/jpeg" });
    await act(async () => choose(library, saved));
    expect(library.value).toBe("");
    await act(async () => choose(library, saved));
    expect(onFile).toHaveBeenCalledTimes(2);
    expect(onFile).toHaveBeenNthCalledWith(2, saved);
  });

  it("opens the same crop workflow for either source and ignores a second selection", async () => {
    await renderCapture();
    expect(document.body.textContent).not.toContain("karte-jpeg");
    expect(document.body.textContent).toContain("Fotos aus der Mediathek enthalten möglicherweise GPS-Aufnahmedaten.");
    const camera = inputByLabel("Foto aufnehmen");
    const library = inputByLabel("Aus Mediathek wählen");
    const photo = new File(["camera"], "camera.jpg", { type: "image/jpeg" });
    const saved = new File(["library"], "library.jpg", { type: "image/jpeg" });
    await act(async () => {
      choose(camera, photo);
      choose(library, saved);
    });
    expect(document.querySelector("[data-testid=crop]")?.textContent).toBe("camera.jpg");
    await act(async () => button("Abbrechen")?.click());
    await act(async () => choose(inputByLabel("Aus Mediathek wählen"), saved));
    expect(document.querySelector("[data-testid=crop]")?.textContent).toBe("library.jpg");
  });

  it("reads EXIF from the original file and keeps a coordinate fallback", async () => {
    await renderCapture();
    const original = new File(["library"], "library.jpg", { type: "image/jpeg" });
    await act(async () => choose(inputByLabel("Aus Mediathek wählen"), original));
    await act(async () => button("Zuschneiden und lesen")?.click());
    await vi.waitFor(() => expect(placeInput()?.value).toBe("50.90000, 6.95000"));
    expect(gps).toHaveBeenCalledWith(original);
    expect(document.body.textContent).toContain("Erfasst in 50.90000, 6.95000.");
  });

  it("shows an editable field when the photo has no GPS", async () => {
    gps.mockResolvedValue(null);
    await renderCapture();
    const original = new File(["camera"], "camera.jpg", { type: "image/jpeg" });
    await act(async () => choose(inputByLabel("Foto aufnehmen"), original));
    await act(async () => button("Zuschneiden und lesen")?.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Das Foto enthält keine auslesbaren GPS-Aufnahmedaten."));
    expect(placeInput()?.value).toBe("");
    expect(placeInput()?.disabled).toBe(false);
  });

  it("drops location metadata from the previous image", async () => {
    let release: (value: { latitude: number; longitude: number } | null) => void = () => undefined;
    gps.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    await renderCapture();
    const first = new File(["one"], "first.jpg", { type: "image/jpeg" });
    await act(async () => choose(inputByLabel("Aus Mediathek wählen"), first));
    await act(async () => button("Zuschneiden und lesen")?.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Standarderkennung abgeschlossen"));
    expect(gps).toHaveBeenCalledWith(first);
    const second = new File(["two"], "second.jpg", { type: "image/jpeg" });
    await act(async () => choose(inputByLabel("Foto aufnehmen"), second));
    expect(document.querySelector("[data-testid=crop]")?.textContent).toBe("second.jpg");
    await act(async () => {
      release({ latitude: 50.9, longitude: 6.95 });
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await act(async () => button("Abbrechen")?.click());
    expect(placeInput()?.value).toBe("");
    expect(document.body.textContent).not.toContain("Erfasst in 50.90000, 6.95000.");
  });

  it("does not let a late location replace a typed place or an older image", async () => {
    let release: (value: { latitude: number; longitude: number } | null) => void = () => undefined;
    gps.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    await renderCapture();
    const typed = placeInput();
    if (!typed) throw new Error("Erfasst in fehlt");
    const prototype = HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(typed, "Messe");
      typed.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const first = new File(["one"], "first.jpg", { type: "image/jpeg" });
    await act(async () => choose(inputByLabel("Aus Mediathek wählen"), first));
    await act(async () => button("Zuschneiden und lesen")?.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Standarderkennung abgeschlossen"));
    expect(gps).toHaveBeenCalledWith(first);
    await act(async () => {
      release({ latitude: 50.9, longitude: 6.95 });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await vi.waitFor(() => expect(placeInput()?.value).toBe("Messe"));

    let secondRelease: (value: { latitude: number; longitude: number } | null) => void = () => undefined;
    gps.mockImplementation(() => new Promise((resolve) => { secondRelease = resolve; }));
    const second = new File(["two"], "second.jpg", { type: "image/jpeg" });
    await act(async () => choose(inputByLabel("Foto aufnehmen"), second));
    await act(async () => button("Zuschneiden und lesen")?.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Standarderkennung abgeschlossen"));
    expect(gps).toHaveBeenCalledWith(second);
    await act(async () => {
      secondRelease({ latitude: 52.5, longitude: 13.4 });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(placeInput()?.value).toBe("Messe");
  });
});
