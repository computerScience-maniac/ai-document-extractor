/**
 * The contract every AI provider must follow.
 *
 * The rest of the app only talks to this interface, never to a vendor SDK
 * directly. To switch providers (e.g. Gemini -> another vendor), write a new
 * file that implements AIProvider and change one line in ./index.ts.
 */

/** A document file kept in memory (never written to disk). */
export interface DocumentFile {
  data: Uint8Array;
  mimeType: "application/pdf" | "image/jpeg" | "image/png";
}

export interface AIProvider {
  /**
   * Read a document and answer with JSON text that follows `jsonSchema`.
   * The caller still validates the answer: providers can make mistakes.
   */
  extractJSON(options: {
    file: DocumentFile;
    instructions: string;
    jsonSchema: Record<string, unknown>;
  }): Promise<string>;
}
