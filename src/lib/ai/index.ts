import "server-only";

import { createGeminiProvider } from "./gemini";
import type { AIProvider, AIProviderOptions } from "./types";

export type { AIProvider, AIProviderOptions, DocumentFile } from "./types";
export { AIQuotaError, AIUnavailableError, isAIBusyError, isAIQuotaError } from "./retry";

let provider: AIProvider | undefined;

/**
 * Returns the app's AI provider. This is the only place that decides which
 * vendor we use: to switch, return a different implementation here.
 */
export function getAI(): AIProvider {
  provider ??= createAI();
  return provider;
}

/** A new provider with its own options, for scripts such as the evaluation. */
export function createAI(options: AIProviderOptions = {}): AIProvider {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY environment variable.");
  return createGeminiProvider(apiKey, options);
}
