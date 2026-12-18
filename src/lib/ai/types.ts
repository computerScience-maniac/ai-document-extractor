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

/** Choices for a provider made for a script (the app uses the defaults). */
export interface AIProviderOptions {
  /**
   * Use only the preferred model: when it is busy or out of quota, fail
   * instead of switching to another model. Used so an evaluation run never
   * mixes models.
   */
  mainModelOnly?: boolean;
  /** Called with the name of the model that gave each answer. */
  onAnswer?: (model: string) => void;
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
