"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows a photo or scan fitted to the panel's width, with a button to turn
 * it a quarter turn, for photos taken sideways.
 *
 * Phone photos often store "rotate me" in their EXIF data instead of turning
 * the pixels; browsers apply that automatically, here and when drawing.
 */
export function ImagePreview({ src, fileName }: { src: string; fileName: string }) {
  const [quarterTurns, setQuarterTurns] = useState(0);
  const [failed, setFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // A turned photo is drawn on a canvas, so its new shape fits the panel.
  useEffect(() => {
    if (quarterTurns === 0) return;
    const image = new Image();
    image.onload = () => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return;
      const sideways = quarterTurns % 2 === 1;
      canvas.width = sideways ? image.naturalHeight : image.naturalWidth;
      canvas.height = sideways ? image.naturalWidth : image.naturalHeight;
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((quarterTurns * Math.PI) / 2);
      context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
    };
    image.src = src;
  }, [src, quarterTurns]);

  if (failed) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-neutral-200 text-sm text-neutral-500">
        No preview available
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        // A scrolling box: focusable, so it can be scrolled with the keyboard.
        tabIndex={0}
        role="region"
        aria-label={`Preview of ${fileName}`}
        className="max-h-[60vh] overflow-auto rounded-lg border border-neutral-200 bg-neutral-50 lg:max-h-[80vh]"
      >
        {quarterTurns === 0 ? (
          // A local blob: URL, which the Next.js image optimizer cannot load.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={`Preview of ${fileName}`}
            className="block w-full"
            onError={() => setFailed(true)}
          />
        ) : (
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`Preview of ${fileName}, turned ${quarterTurns * 90}°`}
            className="block w-full"
          />
        )}
      </div>
      <button
        type="button"
        onClick={() => setQuarterTurns((quarterTurns + 1) % 4)}
        // Below the photo, so it never hides part of the document.
        className="self-center rounded-md border border-neutral-300 px-2.5 py-1 text-sm text-neutral-700 hover:bg-neutral-100"
        title="Turn the preview a quarter turn"
      >
        ↻ Rotate
      </button>
    </div>
  );
}
