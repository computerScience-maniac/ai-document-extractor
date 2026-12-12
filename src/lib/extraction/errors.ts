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
}
