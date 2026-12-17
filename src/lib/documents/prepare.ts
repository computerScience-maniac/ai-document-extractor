/**
 * Readies a photo taken with a phone before it is uploaded.
 *
 * Camera photos are often larger than the 4 MB limit and slow to send over a
 * phone's connection; they may be HEIC (iPhone), and may be stored sideways
 * with an EXIF "rotate me" tag. Redrawing the photo as a JPEG solves all of
 * this at once: it is smaller, upright in its pixels, and its EXIF data
 * (including the GPS position) is not sent along.
 */

/**
 * Longest side of a prepared photo. Enough for printed text on a full page;
 * the AI shrinks larger images itself, so more pixels only cost upload time.
 */
export const MAX_IMAGE_EDGE = 2560;

const JPEG_QUALITY = 0.85;

/** The size a photo is drawn at: shrunk to fit MAX_IMAGE_EDGE, never enlarged. */
export function fitWithin(width: number, height: number, maxEdge = MAX_IMAGE_EDGE) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** "IMG_0042.HEIC" -> "IMG_0042.jpg". */
export function jpegName(name: string): string {
  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}.jpg`;
}

function isPng(file: File): boolean {
  return file.type === "image/png" || /\.png$/i.test(file.name);
}

/**
 * Returns the file to upload: a smaller, upright JPEG for photos, or the file
 * unchanged for PDFs, PNGs that need no shrinking (screenshots stay sharp) and
 * anything the browser cannot open as an image (the usual file checks then
 * explain it, e.g. HEIC on a browser that cannot read it).
 */
export async function prepareForUpload(file: File): Promise<File> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) return file;

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      return file; // not an image this browser can read
    }

    // naturalWidth/Height already account for EXIF rotation, and drawImage
    // applies it too, so the JPEG comes out upright.
    const { naturalWidth, naturalHeight } = image;
    const size = fitWithin(naturalWidth, naturalHeight);
    const shrinks = size.width < naturalWidth;
    if (isPng(file) && !shrinks) return file;

    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff"; // transparent PNG areas would turn black in a JPEG
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image, 0, 0, size.width, size.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    // Frees the canvas memory straight away (it matters on phones).
    canvas.width = canvas.height = 0;
    if (!blob) return file;
    return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } finally {
    URL.revokeObjectURL(url);
  }
}
