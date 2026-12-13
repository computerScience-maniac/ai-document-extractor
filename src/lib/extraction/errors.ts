/**
 * An error whose message is safe and useful to show to the visitor.
 * `status` is the HTTP status the API answers with.
 */
export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ExtractionError";
  }

  /**
   * Whether sending the same file again may work: true for temporary
   * problems on our side or the AI's (busy, timeout, unreliable answer),
   * false when the file itself is the problem or the daily quota is used up.
   */
  get retryable(): boolean {
    return isRetryableStatus(this.status);
  }
}

export function isRetryableStatus(status: number): boolean {
  return status >= 500;
}
