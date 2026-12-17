"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ImageViewer } from "./ImageViewer";

/**
 * Shows a photo or scan fitted to the panel, with a button to turn it a
 * quarter turn, for photos taken sideways. A tap opens it full screen, to
 * zoom in.
 *
 * On phones the preview never scrolls on its own: the whole photo is shown,
 * so a vertical swipe on it scrolls the page instead of getting stuck in it.
 *
 * Phone photos often store "rotate me" in their EXIF data instead of turning
 * the pixels; browsers apply that automatically, here and when drawing.
 */
export function ImagePreview({ src, fileName }: { src: string; fileName: string }) {
  const [quarterTurns, setQuarterTurns] = useState(0);
  const [failed, setFailed] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeFullScreen = useCallback(() => {
    setFullScreen(false);
    openerRef.current?.focus(); // back where the visitor was
  }, []);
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
        role="region"
        aria-label={`Preview of ${fileName}`}
        // Phones: no scrolling inside, the photo is shrunk to fit. Wide screens:
        // full width, scrolling inside a tall box beside the fields.
        className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 lg:max-h-[80vh] lg:overflow-auto"
      >
        <button
          ref={openerRef}
          type="button"
          onClick={() => setFullScreen(true)}
          aria-label={`Open ${fileName} full screen, to zoom in`}
          className="block w-full cursor-zoom-in"
        >
          {quarterTurns === 0 ? (
            // A local blob: URL, which the Next.js image optimizer cannot load.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={`Preview of ${fileName}`}
              className="mx-auto block max-h-[60vh] w-auto max-w-full lg:max-h-none lg:w-full"
              onError={() => setFailed(true)}
            />
          ) : (
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`Preview of ${fileName}, turned ${quarterTurns * 90}°`}
              className="mx-auto block max-h-[60vh] w-auto max-w-full lg:max-h-none lg:w-full"
            />
          )}
        </button>
      </div>
      {fullScreen && (
        <ImageViewer src={src} fileName={fileName} quarterTurns={quarterTurns} onClose={closeFullScreen} />
      )}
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
