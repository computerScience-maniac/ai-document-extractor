"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type View = { scale: number; x: number; y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };

/**
 * A photo shown full screen: pinch or the buttons to zoom, drag to move
 * around, double-tap to zoom in and out. Escape or "Close" goes back.
 */
export function ImageViewer({
  src,
  fileName,
  quarterTurns,
  onClose,
}: {
  src: string;
  fileName: string;
  quarterTurns: number;
  onClose: () => void;
}) {
  const [view, setView] = useState<View>(FIT);
  /** A finger is on the photo: follow it without the smoothing animation. */
  const [dragging, setDragging] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  /** Fingers (or the mouse) on the photo, by pointer id. */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const lastTap = useRef(0);
  const moved = useRef(false);

  // While open: no page scrolling behind it, and Escape closes. (The opener
  // puts the focus back itself: Safari does not focus a tapped button.)
  useEffect(() => {
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const zoomTo = (scale: number) =>
    setView((current) => {
      const next = clamp(scale, MIN_SCALE, MAX_SCALE);
      return next === 1 ? FIT : { ...current, scale: next };
    });

  function distance() {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function onPointerDown(event: ReactPointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    moved.current = false;
    setDragging(true);
    if (pointers.current.size === 2) pinch.current = { distance: distance(), scale: view.scale };
  }

  function onPointerMove(event: ReactPointerEvent) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    if (Math.hypot(point.x - previous.x, point.y - previous.y) > 2) moved.current = true;

    if (pointers.current.size === 2 && pinch.current) {
      const start = pinch.current;
      zoomTo((start.scale * distance()) / start.distance);
    } else if (pointers.current.size === 1 && view.scale > 1) {
      setView((current) => ({
        ...current,
        x: current.x + point.x - previous.x,
        y: current.y + point.y - previous.y,
      }));
    }
  }

  function onPointerUp(event: ReactPointerEvent) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) setDragging(false);
    if (moved.current || pointers.current.size > 0) return;
    // A double tap (or double click) zooms in, or back to the whole photo.
    const now = Date.now();
    if (now - lastTap.current < 300) {
      zoomTo(view.scale > 1 ? 1 : 2.5);
      lastTap.current = 0;
    } else {
      lastTap.current = now;
    }
  }

  const sideways = quarterTurns % 2 === 1;
  const button =
    "rounded-md bg-white/15 px-3 py-2 text-sm font-medium text-white hover:bg-white/25 disabled:opacity-40";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${fileName}, full screen`}
      className="fixed inset-0 z-50 flex flex-col bg-neutral-950/95"
    >
      <div className="flex items-center justify-between gap-2 p-3">
        <div className="flex items-center gap-2">
          <button type="button" className={button} onClick={() => zoomTo(view.scale / 1.5)} disabled={view.scale <= MIN_SCALE} aria-label="Zoom out">
            −
          </button>
          <span className="min-w-12 text-center text-sm text-white tabular-nums" aria-live="polite">
            {Math.round(view.scale * 100)}%
          </span>
          <button type="button" className={button} onClick={() => zoomTo(view.scale * 1.5)} disabled={view.scale >= MAX_SCALE} aria-label="Zoom in">
            +
          </button>
        </div>
        <button ref={closeRef} type="button" className={button} onClick={onClose}>
          ✕ Close
        </button>
      </div>
      <div
        className="relative flex flex-1 touch-none items-center justify-center overflow-hidden select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(event) => zoomTo(view.scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2))}
      >
        {/* A local blob: URL, which the Next.js image optimizer cannot load. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={fileName}
          draggable={false}
          className="max-w-none"
          style={{
            // A turned photo swaps its width and height, so it still fits the screen.
            maxWidth: sideways ? "calc(100dvh - 4.5rem)" : "100vw",
            maxHeight: sideways ? "100vw" : "calc(100dvh - 4.5rem)",
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale}) rotate(${quarterTurns * 90}deg)`,
            transition: dragging ? "none" : "transform 120ms ease-out",
          }}
        />
      </div>
    </div>
  );
}
