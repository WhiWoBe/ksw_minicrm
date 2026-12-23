import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  containedFrame,
  initialCrop,
  minimumCrop,
  moveCrop,
  normToPixels,
  orientedSize,
  outputSize,
  quarterTurns,
  resizeCrop,
  rotateCropCCW,
  rotateCropCW,
  type Corner,
  type NormRect,
} from "../shared/crop";
import { CardStepError, exportPreparedCrop, type BusyPhase } from "./card-read";
import { decodeImage, encodePreparedCanvas, type DecodedImage } from "./image-io";

type Drag = { mode: "move" | Corner; pointerId: number; x: number; y: number };

const HANDLES: { corner: Corner; label: string }[] = [
  { corner: "nw", label: "Zuschnitt oben links ändern" },
  { corner: "ne", label: "Zuschnitt oben rechts ändern" },
  { corner: "sw", label: "Zuschnitt unten links ändern" },
  { corner: "se", label: "Zuschnitt unten rechts ändern" },
];

function drawRotated(context: CanvasRenderingContext2D, source: CanvasImageSource, quarter: number, width: number, height: number) {
  const turns = quarterTurns(quarter);
  context.save();
  if (turns === 1) {
    context.translate(width, 0);
    context.rotate(Math.PI / 2);
    context.drawImage(source, 0, 0, height, width);
  } else if (turns === 2) {
    context.translate(width, height);
    context.rotate(Math.PI);
    context.drawImage(source, 0, 0, width, height);
  } else if (turns === 3) {
    context.translate(0, height);
    context.rotate(-Math.PI / 2);
    context.drawImage(source, 0, 0, height, width);
  } else {
    context.drawImage(source, 0, 0, width, height);
  }
  context.restore();
}

function cropCanvas(decoded: DecodedImage, quarter: number, crop: NormRect) {
  const oriented = orientedSize(decoded.width, decoded.height, quarter);
  const pixels = normToPixels(crop, oriented.width, oriented.height);
  const size = outputSize(pixels.w, pixels.h);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Bild konnte nicht vorbereitet werden.");
  context.scale(size.width / pixels.w, size.height / pixels.h);
  context.translate(-pixels.x, -pixels.y);
  drawRotated(context, decoded.source, quarter, oriented.width, oriented.height);
  return canvas;
}

export function CardCrop({
  file,
  onCancel,
  onConfirm,
  onPhase,
  onFail,
}: {
  file: File;
  onCancel: () => void;
  onConfirm: (blob: Blob) => void;
  onPhase: (phase: BusyPhase) => void;
  onFail: (message: string, step: "export" | "prepare") => void;
}) {
  const decodedRef = useRef<DecodedImage | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const ticket = useRef(0);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [quarter, setQuarter] = useState(0);
  const [crop, setCrop] = useState<NormRect>(initialCrop);
  const [frame, setFrame] = useState({ x: 0, y: 0, width: 1, height: 1 });
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const currentTicket = ++ticket.current;
    let decoded: DecodedImage | null = null;
    decodedRef.current?.close();
    decodedRef.current = null;
    decodeImage(file).then((image) => {
      if (currentTicket !== ticket.current) {
        image.close();
        return;
      }
      decoded = image;
      decodedRef.current = image;
      setSize({ width: image.width, height: image.height });
      setQuarter(0);
      setCrop(initialCrop());
      setNotice("");
      setError("");
    }).catch((reason: unknown) => {
      if (currentTicket === ticket.current) setError(reason instanceof Error ? reason.message : "Das Bildformat konnte nicht vorbereitet werden. Bitte ein JPEG oder PNG verwenden.");
    });
    return () => {
      ticket.current += 1;
      decoded?.close();
      if (decodedRef.current === decoded) decodedRef.current = null;
    };
  }, [file]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const decoded = decodedRef.current;
    if (!stage || !canvas || !decoded || !size) return;
    const oriented = orientedSize(size.width, size.height, quarter);
    const paint = () => {
      const source = decodedRef.current;
      if (!source) return;
      const next = containedFrame(stage.clientWidth, stage.clientHeight, oriented.width, oriented.height);
      setFrame(next);
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(next.width * ratio));
      canvas.height = Math.max(1, Math.round(next.height * ratio));
      canvas.style.left = `${next.x}px`;
      canvas.style.top = `${next.y}px`;
      canvas.style.width = `${next.width}px`;
      canvas.style.height = `${next.height}px`;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawRotated(context, source.source, quarter, next.width, next.height);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [quarter, size]);

  function limits() {
    if (!size) return { w: 0.08, h: 0.08 };
    const oriented = orientedSize(size.width, size.height, quarter);
    return minimumCrop(oriented.width, oriented.height);
  }

  function pointerDelta(event: ReactPointerEvent) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId || frame.width < 1 || frame.height < 1) return null;
    const dx = (event.clientX - current.x) / frame.width;
    const dy = (event.clientY - current.y) / frame.height;
    current.x = event.clientX;
    current.y = event.clientY;
    return { dx, dy, mode: current.mode };
  }

  function beginDrag(event: ReactPointerEvent, mode: Drag["mode"]) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { mode, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function dragPointer(event: ReactPointerEvent) {
    const delta = pointerDelta(event);
    if (!delta) return;
    event.preventDefault();
    const min = limits();
    setCrop((current) => delta.mode === "move"
      ? moveCrop(current, delta.dx, delta.dy, min.w, min.h)
      : resizeCrop(current, delta.mode, delta.dx, delta.dy, min.w, min.h));
  }

  function endDrag(event: ReactPointerEvent) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  function rotate(direction: 1 | -1) {
    setCrop((current) => direction > 0 ? rotateCropCW(current) : rotateCropCCW(current));
    setQuarter((current) => quarterTurns(current + direction));
    setNotice(direction > 0 ? "Bild nach rechts gedreht." : "Bild nach links gedreht.");
  }

  async function confirm() {
    const decoded = decodedRef.current;
    if (!decoded || exporting) return;
    const currentTicket = ticket.current;
    setExporting(true);
    setError("");
    let canvas: HTMLCanvasElement | null = null;
    try {
      const blob = await exportPreparedCrop(onPhase, {
        draw: () => {
          canvas = cropCanvas(decoded, quarter, crop);
        },
        encode: () => {
          if (!canvas) throw new Error("Bild konnte nicht vorbereitet werden.");
          return encodePreparedCanvas(canvas);
        },
      });
      if (decodedRef.current === decoded) decodedRef.current = null;
      try {
        decoded.close();
      } catch {
        // The exported blob is already complete.
      }
      onConfirm(blob);
      if (currentTicket === ticket.current) setExporting(false);
    } catch (reason) {
      if (currentTicket !== ticket.current) return;
      const step = reason instanceof CardStepError && reason.step !== "ocr" ? reason.step : "export";
      const message = reason instanceof Error ? reason.message : "Bild konnte nicht vorbereitet werden.";
      setExporting(false);
      setError(message);
      onFail(message, step);
    }
  }

  const box = {
    left: frame.x + crop.x * frame.width,
    top: frame.y + crop.y * frame.height,
    width: Math.max(1, crop.w * frame.width),
    height: Math.max(1, crop.h * frame.height),
  };

  return (
    <section className="card-crop" aria-busy={exporting} aria-label="Karte zuschneiden">
      <p aria-live="polite">{notice}</p>
      {error && <p className="error">{error}</p>}
      <div ref={stageRef} className="crop-stage">
        <canvas ref={canvasRef} aria-hidden="true" />
        {size && (
          <div
            className="crop-rect"
            role="group"
            aria-label="Zuschnitt verschieben"
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            onPointerDown={(event) => beginDrag(event, "move")}
            onPointerMove={dragPointer}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {HANDLES.map((handle) => (
              <button
                key={handle.corner}
                type="button"
                className={`crop-handle ${handle.corner}`}
                aria-label={handle.label}
                onPointerDown={(event) => beginDrag(event, handle.corner)}
                onPointerMove={dragPointer}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
            ))}
          </div>
        )}
      </div>
      <div className="actions">
        <button type="button" className="secondary" disabled={exporting} onClick={() => rotate(-1)}>Links drehen</button>
        <button type="button" className="secondary" disabled={exporting} onClick={() => rotate(1)}>Rechts drehen</button>
        <button type="button" className="secondary" disabled={exporting} onClick={() => { setQuarter(0); setCrop(initialCrop()); setNotice("Zuschnitt zurückgesetzt."); }}>Zurücksetzen</button>
        <button type="button" className="secondary" onClick={onCancel}>Abbrechen</button>
        <button type="button" className="primary" disabled={!size || exporting} onClick={() => void confirm()}>{error ? "Erneut versuchen" : "Zuschneiden und lesen"}</button>
      </div>
    </section>
  );
}
