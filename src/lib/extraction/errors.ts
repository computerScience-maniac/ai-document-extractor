/**
 * An error whose message is safe and useful to show to the visitor.
 * `status` is the HTTP status the API answers with.
 */
export class ExtractionError extends Error {
  /**
   * Whether sending the same file again may work: true for temporary
   * problems on our side or the AI's (busy, timeout, unreliable answer),
   * false when the file itself is the problem, the daily quota is used up,
   * or the server is set up wrongly (e.g. an invalid API key).
   */
  readonly retryable: boolean;

  constructor(
    message: string,
    readonly status: number,
    options: { retryable?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "ExtractionError";
    this.retryable = options.retryable ?? isRetryableStatus(status);
  }
}

export function isRetryableStatus(status: number): boolean {
  return status >= 500;
}
