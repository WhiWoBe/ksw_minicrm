import { afterEach, describe, expect, it, vi } from "vitest";
import { PREPARE_TIMEOUT, subscribeCardTrace } from "./card-read";
import { encodePreparedCanvas } from "./image-io";

type FakeCanvas = {
  width: number;
  height: number;
  getContext: () => { getImageData: () => void };
  toBlob: (callback: (blob: Blob | null) => void, type?: string, quality?: number) => void;
};

describe("card image export", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports jpeg without contrast or getImageData", async () => {
    const getImageData = vi.fn();
    const canvas: FakeCanvas = {
      width: 32,
      height: 16,
      getContext: () => ({ getImageData }),
      toBlob: (callback, type, quality) => {
        expect(type).toBe("image/jpeg");
        expect(quality).toBe(0.9);
        callback(new Blob(["jpeg-card"], { type: "image/jpeg" }));
      },
    };
    const blob = await encodePreparedCanvas(canvas as unknown as HTMLCanvasElement);
    expect(getImageData).not.toHaveBeenCalled();
    expect(blob.type).toBe("image/jpeg");
    expect(await blob.text()).toBe("jpeg-card");
  });

  it("fails preparation when canvas export times out", async () => {
    vi.useFakeTimers();
    const getImageData = vi.fn();
    const canvas: FakeCanvas = {
      width: 32,
      height: 16,
      getContext: () => ({ getImageData }),
      toBlob: () => undefined,
    };
    const pending = encodePreparedCanvas(canvas as unknown as HTMLCanvasElement);
    const failed = expect(pending).rejects.toThrow(PREPARE_TIMEOUT);
    await vi.advanceTimersByTimeAsync(15000);
    await failed;
    expect(getImageData).not.toHaveBeenCalled();
  });

  it("delivers the blob when a diagnostic subscriber throws", async () => {
    const stop = subscribeCardTrace(() => { throw new Error("subscriber"); });
    const canvas: FakeCanvas = {
      width: 8,
      height: 8,
      getContext: () => ({ getImageData: () => undefined }),
      toBlob: (callback, type) => callback(new Blob(["jpeg-card"], { type })),
    };
    const blob = await encodePreparedCanvas(canvas as unknown as HTMLCanvasElement);
    expect(blob.type).toBe("image/jpeg");
    await new Promise((resolve) => setTimeout(resolve, 0));
    stop();
  });
});
