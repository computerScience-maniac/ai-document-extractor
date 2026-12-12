import { GoogleGenAI, ThinkingLevel } from "@google/genai";

import { withFallback } from "./retry";
import type { AIProvider } from "./types";

/**
 * Models in order of preference. All read PDFs and images directly and have a
 * free tier. The others are used only when the first is overloaded or out of
 * quota (each model has its own capacity and quota).
 */
const MODELS = ["gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];

/**
 * Thinking tokens count against maxOutputTokens and add delay. Reading a
 * document needs little reasoning: the arithmetic is checked by our own code.
 */
const THINKING = { thinkingLevel: ThinkingLevel.MINIMAL };

export function createGeminiProvider(apiKey: string): AIProvider {
  const client = new GoogleGenAI({ apiKey });

  return {
    async extractJSON({ file, instructions, jsonSchema }) {
      const response = await withFallback(
        "extract",
        MODELS,
        (model, abortSignal) =>
          client.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    inlineData: {
                      mimeType: file.mimeType,
                      data: Buffer.from(file.data).toString("base64"),
                    },
                  },
                  { text: "Extract the data from this document." },
                ],
              },
            ],
            config: {
              abortSignal,
              systemInstruction: instructions,
              temperature: 0, // same document, same answer
              maxOutputTokens: 8192, // room for long invoices with many lines
              thinkingConfig: THINKING,
              responseMimeType: "application/json",
              responseJsonSchema: jsonSchema, // the model must answer in this shape
            },
          }),
        // Reading a document takes a few seconds; a busy model can take much longer.
        { attemptTimeoutMs: 30_000, budgetMs: 50_000 },
      );
      return response.text ?? "";
    },
  };
}
