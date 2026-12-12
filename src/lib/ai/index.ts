import "server-only";

import { createGeminiProvider } from "./gemini";
import type { AIProvider } from "./types";

export type { AIProvider, DocumentFile } from "./types";
export { AIQuotaError, AIUnavailableError, isAIBusyError, isAIQuotaError } from "./retry";

let provider: AIProvider | undefined;

/**
 * Returns the app's AI provider. This is the only place that decides which
 * vendor we use: to switch, return a different implementation here.
 */
export function getAI(): AIProvider {
  if (!provider) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("Missing GEMINI_API_KEY environment variable.");
    provider = createGeminiProvider(apiKey);
  }
  return provider;
}
