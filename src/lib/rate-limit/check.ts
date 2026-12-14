import { limitMessage, type Limit } from "./limits";

/** Adds one request to `key` in the current window and returns the new count. */
export type Counter = (key: string, windowSeconds: number) => Promise<number>;

export type RateLimitResult =
  | { ok: true }
  | { ok: false; message: string; retryable: boolean; retryAfterSeconds: number };

/**
 * Counts this request against each limit. If counting fails (e.g. the
 * database is unreachable), the request is allowed: a broken counter should
 * not take the whole demo down.
 */
export async function checkRateLimit(
  visitor: string,
  limits: Limit[],
  counter: Counter,
  now = Date.now(),
): Promise<RateLimitResult> {
  try {
    const counts = await Promise.all(
      limits.map((limit) => counter(`${limit.name}:${visitor}`, limit.windowSeconds)),
    );
    // The longest window first: once the daily limit is reached, waiting a minute won't help.
    const exceeded = limits
      .filter((limit, i) => counts[i] > limit.max)
      .sort((a, b) => b.windowSeconds - a.windowSeconds)[0];
    if (!exceeded) return { ok: true };
    const retryAfterSeconds = secondsUntilWindowEnds(exceeded.windowSeconds, now);
    return { ok: false, retryAfterSeconds, ...limitMessage(exceeded, retryAfterSeconds) };
  } catch (err) {
    console.error("[rate-limit] check failed, allowing the request:", err);
    return { ok: true };
  }
}

/** Creates a counter that keeps its counts in memory, for local use and tests. */
export function createMemoryCounter(clock: () => number = Date.now): Counter {
  const counts = new Map<string, number>();
  return async (key, windowSeconds) => {
    const windowKey = `${key}@${windowStart(windowSeconds, clock())}`;
    const count = (counts.get(windowKey) ?? 0) + 1;
    counts.set(windowKey, count);
    return count;
  };
}

/** Windows are aligned to the clock (as in the database function), e.g. each full minute. */
function windowStart(windowSeconds: number, now: number): number {
  const seconds = Math.floor(now / 1000);
  return seconds - (seconds % windowSeconds);
}

function secondsUntilWindowEnds(windowSeconds: number, now: number): number {
  return windowStart(windowSeconds, now) + windowSeconds - Math.floor(now / 1000);
}
