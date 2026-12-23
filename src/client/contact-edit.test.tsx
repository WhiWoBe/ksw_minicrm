/** @vitest-environment happy-dom */
import { act, createElement, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { progressChoices } from "../shared/progress";
import { DealView } from "./App";
import type { Deal, DevicePreset, Meta } from "./api";

const preset: DevicePreset = {
  id: "dev-1",
  name: "R-SW100",
  listPrice: 1000,
  purchaseNet: 400,
  serviceYearly: 0,
  revisionCost: 0,
  revisionMillion: 0,
  impulses: 0,
  leaseMonthly: 0,
  sort: 1,
};

function deal(patch: Partial<Deal> = {}): Deal {
  return {
    id: "deal-1",
    name: "Ada Beispiel",
    practice: "Praxis Süd",
    city: "Köln",
    street: "Hauptstraße 1",
    phone: "0221 1",
    email: "ada@example.com",
    stage: "QUAL",
    qualified: 0,
    productId: null,
    devicePresetId: null,
    lineId: null,
    sourceId: "src-1",
    ownerId: null,
    chance: 50,
    specialtyId: null,
    competitorId: null,
    nextAction: "CONTACT",
    nextDate: null,
    plans: [],
    leadDate: "2026-10-02",
    capturedPlace: "Messe",
    binnedAt: null,
    offPipelineAt: null,
    probeAt: null,
    offerSentAt: null,
    trialStatus: "none",
    trialResolvedAt: null,
    deviceSource: null,
    onSite: 0,
    closeKind: null,
    exchangeSource: null,
    docBriefing: 0,
    docOffer: 0,
    docLease: 0,
    leaseMonths: null,
    leaseResidual: null,
    leaseDown: null,
    leaseRate: null,
    leaseResidualMode: null,
    earnVisits: null,
    earnFee: null,
    earnWeeks: null,
    products: [{ id: "slot-1", dealId: "deal-1", devicePresetId: null, sort: 1 }],
    logs: [],
    processes: [],
    ...patch,
  };
}

const meta = {
  settings: {
    vatRate: 0.19,
    leaseMonths: 60,
    leaseResidual: 0.1,
    leaseResidualMode: "rate",
    leaseRate: 0,
    followUpDays: 7,
    mailBody: "",
    offerRequestTo: "office@example.com",
    defaultLineId: null,
    defaultOwnerId: null,
  },
  lookups: {
    source: [{ id: "src-1", kind: "source", name: "Messe", sort: 1 }],
    owner: [],
    specialty: [],
    competitor: [],
  },
  stages: [],
  openStages: [],
} satisfies Meta;

function button(label: string) {
  return [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
}

function labelled(label: string) {
  return [...document.querySelectorAll("label")].find((item) => item.textContent?.trim().startsWith(label));
}

function setValue(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = input instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : input instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

describe("contact metadata editing", () => {
  let root: Root;
  let host: HTMLDivElement;
  const onPatch = vi.fn<(body: Record<string, unknown>) => Promise<Deal>>();
  const onProgress = vi.fn();
  const onChange = vi.fn();
  const tryLeaveRef = { current: (action: () => void) => action() } as RefObject<(action: () => void) => void>;
  const noteRef = { current: null } as RefObject<HTMLTextAreaElement | null>;
  const planRef = { current: null } as RefObject<(() => void) | null>;

  async function render(current = deal()) {
    await act(async () => {
      root.render(createElement(DealView, {
        deal: current,
        meta,
        presets: [preset],
        noteRef,
        planRef,
        onChange,
        onPatch,
        onProgress,
        onClose: vi.fn(),
        onLeavePipeline: vi.fn(),
        onReturnPipeline: vi.fn(async () => undefined),
        onRestore: vi.fn(async () => undefined),
        tryLeaveRef,
      }));
    });
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    onPatch.mockReset();
    onProgress.mockReset();
    onChange.mockReset();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("shows metadata read-only and keeps product and note controls live", async () => {
    await render();
    expect(button("Kontakt bearbeiten")).toBeTruthy();
    expect(button("Speichern")).toBeUndefined();
    expect(button("Änderungen speichern")).toBeUndefined();
    expect(labelled("Name")).toBeUndefined();
    expect(document.querySelector(".meta-read")?.textContent).toContain("Ada Beispiel");
    expect(document.querySelector(".meta-read")?.textContent).toContain("02.10.2026");
    expect(document.body.textContent).toContain("Messe");
    expect(labelled("Produkt 1")?.querySelector("select")).toBeTruthy();
    expect(document.querySelector("textarea")).toBeTruthy();

    const select = labelled("Produkt 1")?.querySelector("select");
    await act(async () => setValue(select!, "dev-1"));
    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith({ devicePresetId: "dev-1" });

    const note = document.querySelector("textarea");
    await act(async () => setValue(note!, "Rückruf"));
    await act(async () => button("Notiz speichern")?.click());
    const calls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
    expect(calls.some((url) => url.includes("/notes"))).toBe(true);
    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(button("Kontakt bearbeiten")).toBeTruthy();
  });

  it("edits, saves through the metadata patch, and returns to read-only", async () => {
    onPatch.mockImplementation(async (body) => deal({ name: String(body.name), chance: body.chance as number | null }));
    await render();
    await act(async () => button("Kontakt bearbeiten")?.click());
    const name = labelled("Name")?.querySelector("input");
    expect(name?.value).toBe("Ada Beispiel");
    expect(labelled("Chance")?.querySelector("select")).toBeTruthy();
    expect(labelled("Quelle")?.querySelector("select")).toBeTruthy();
    expect(labelled("Produkt 1")?.querySelector("select")).toBeTruthy();
    await act(async () => setValue(name!, "Ada Neu"));
    await act(async () => button("Änderungen speichern")?.click());
    expect(onPatch).toHaveBeenCalledWith(expect.objectContaining({
      name: "Ada Neu",
      practice: "Praxis Süd",
      street: "Hauptstraße 1",
      city: "Köln",
      phone: "0221 1",
      email: "ada@example.com",
      leadDate: "2026-10-02",
      capturedPlace: "Messe",
      chance: 50,
      sourceId: "src-1",
      ownerId: null,
    }));
    expect(labelled("Name")).toBeUndefined();
    expect(document.querySelector("h1")?.textContent).toBe("Ada Neu");
    expect(button("Kontakt bearbeiten")).toBeTruthy();
  });

  it("stays in edit mode when saving fails", async () => {
    onPatch.mockRejectedValue(new Error("Die Änderungen konnten nicht gespeichert werden."));
    await render();
    await act(async () => button("Kontakt bearbeiten")?.click());
    await act(async () => setValue(labelled("Name")!.querySelector("input")!, "Ada Neu"));
    await act(async () => button("Änderungen speichern")?.click());
    expect(labelled("Name")?.querySelector("input")?.value).toBe("Ada Neu");
    expect(document.body.textContent).toContain("Die Änderungen konnten nicht gespeichert werden.");
  });

  it("cancels back to the last saved values without a request", async () => {
    await render();
    await act(async () => button("Kontakt bearbeiten")?.click());
    await act(async () => setValue(labelled("Praxis")!.querySelector("input")!, "Praxis Nord"));
    await act(async () => button("Abbrechen")?.click());
    expect(onPatch).not.toHaveBeenCalled();
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(labelled("Praxis")).toBeUndefined();
    expect(document.querySelector(".meta-read")?.textContent).toContain("Praxis Süd");
    expect(document.querySelector(".meta-read")?.textContent).not.toContain("Praxis Nord");
  });

  it("asks before leaving unsaved metadata edits and does not warn otherwise", async () => {
    await render();
    const idle = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);

    await act(async () => button("Kontakt bearbeiten")?.click());
    await act(async () => setValue(labelled("Ort")!.querySelector("input")!, "Bonn"));
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    const go = vi.fn();
    act(() => tryLeaveRef.current(go));
    expect(go).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Änderungen speichern?");

    await act(async () => button("Verwerfen")?.click());
    expect(go).toHaveBeenCalledOnce();
    expect(onPatch).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Änderungen speichern?");
  });

  it("launches Mündliche Zusage only when the shared progression rules allow it", async () => {
    const eligible = deal({
      stage: "PREP",
      qualified: 1,
      offerSentAt: "2026-11-02T09:00:00.000Z",
      trialStatus: "scheduled",
      probeAt: "2026-11-19T14:30:00",
      chance: 50,
    });
    expect(progressChoices(eligible)).toContain("verbal");
    await render(eligible);
    await act(async () => button("Mündliche Zusage")?.click());
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith("verbal");
    expect(onPatch).not.toHaveBeenCalled();

    const completed = deal({ stage: "PREP", qualified: 1, trialStatus: "completed", chance: 90 });
    const decided = deal({ stage: "DECIDE", qualified: 1, trialStatus: "scheduled", probeAt: "2026-11-19T14:30:00" });
    expect(progressChoices(completed)).not.toContain("verbal");
    expect(progressChoices(decided)).not.toContain("verbal");
    await render(completed);
    expect(button("Mündliche Zusage")).toBeUndefined();
    await render(decided);
    expect(button("Mündliche Zusage")).toBeUndefined();
  });
});
