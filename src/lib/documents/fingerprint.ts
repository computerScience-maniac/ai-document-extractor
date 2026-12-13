/**
 * Identifies a file by its content, so the same file added twice (even under
 * another name) is recognised and not sent to the AI a second time.
 */
export async function fileFingerprint(file: Blob): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  // Only available on https:// and localhost; the size is a rough fallback.
  if (!subtle) return `size:${file.size}`;
  const digest = await subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
