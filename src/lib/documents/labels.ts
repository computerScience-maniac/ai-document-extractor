/** Words shown about a document's state, kept in one place so they stay the same everywhere. */

/** Shown once the reviewer has changed a value the AI read. */
export const CORRECTED_LABEL = "✓ Corrected by you";

/** The button that puts back the values as the AI read them. */
export const RESTORE_LABEL = "Restore the AI's reading";

/** "Retrying (try 3 of 3)": the AI was busy, and this try comes next. */
export function retryLabel(retry: { attempt: number; of: number }): string {
  return `Retrying (try ${retry.attempt} of ${retry.of})`;
}
