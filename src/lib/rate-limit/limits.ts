/**
 * Per-visitor limits for reading documents. Every document read is one call
 * to the AI, whose free tier has a daily quota shared by all visitors: these
 * limits stop one visitor (or a script) from using it all up.
 *
 * No server-only code here, so the page can show the daily limit.
 */

export type Limit = {
  name: string;
  max: number;
  windowSeconds: number;
  /** "site" counts every visitor together; the default counts one visitor. */
  scope?: "visitor" | "site";
};

const MINUTE = 60;
const DAY = 24 * 60 * 60;

/** Room for a batch of documents at once, not for a script. */
const DEFAULT_PER_MINUTE = 10;
/** Enough to try a handful of your own documents (the samples are free). */
const DEFAULT_PER_DAY = 10;
/**
 * Every visitor together. The AI's free tier has a daily quota per model,
 * shared by everyone: this keeps a few busy visitors from using it all up.
 */
const DEFAULT_SITE_PER_DAY = 100;

/**
 * The limits in force. Both can be changed without editing code, with
 * EXTRACT_LIMIT_PER_MINUTE and EXTRACT_LIMIT_PER_DAY.
 */
export function extractLimits(env: Record<string, string | undefined> = process.env): Limit[] {
  return [
    {
      name: "extract-minute",
      max: positiveInt(env.EXTRACT_LIMIT_PER_MINUTE) ?? DEFAULT_PER_MINUTE,
      windowSeconds: MINUTE,
    },
    {
      name: "extract-day",
      max: positiveInt(env.EXTRACT_LIMIT_PER_DAY) ?? DEFAULT_PER_DAY,
      windowSeconds: DAY,
    },
  ];
}

/**
 * The limit for the whole site, every visitor together. Can be changed with
 * EXTRACT_LIMIT_SITE_PER_DAY.
 */
export function siteLimits(env: Record<string, string | undefined> = process.env): Limit[] {
  return [
    {
      name: "extract-site-day",
      max: positiveInt(env.EXTRACT_LIMIT_SITE_PER_DAY) ?? DEFAULT_SITE_PER_DAY,
      windowSeconds: DAY,
      scope: "site",
    },
  ];
}

export function dailyLimit(limits: Limit[] = extractLimits()): number {
  return limits.find((limit) => limit.windowSeconds === DAY)?.max ?? DEFAULT_PER_DAY;
}

function positiveInt(value: string | undefined): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** A friendly explanation for a visitor who hit a limit, and whether retrying soon helps. */
export function limitMessage(limit: Limit, retryAfterSeconds: number): { message: string; retryable: boolean } {
  if (limit.windowSeconds <= MINUTE) {
    return {
      message: `You're sending documents very quickly. Please wait ${retryAfterSeconds} seconds, then try again.`,
      retryable: true,
    };
  }
  // Daily windows follow the UTC day, so "tomorrow" may be wrong: give the hours instead.
  const hours = Math.max(1, Math.ceil(retryAfterSeconds / 3600));
  if (limit.scope === "site") {
    return {
      message: `This free demo has read all the documents it can for today, for every visitor together. Please come back in about ${hours} hour${hours === 1 ? "" : "s"}. The samples still work.`,
      retryable: false,
    };
  }
  return {
    message: `You've used today's ${limit.max} free documents in this demo. You can read more in about ${hours} hour${hours === 1 ? "" : "s"}.`,
    retryable: false,
  };
}
