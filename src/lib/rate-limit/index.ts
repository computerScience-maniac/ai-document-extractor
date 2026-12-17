import "server-only";

import { createHmac } from "node:crypto";

import { checkRateLimit, createMemoryCounter, type Counter, type RateLimitResult } from "./check";
import { extractLimits, siteLimits } from "./limits";
import { getSupabase } from "./supabase";

/**
 * Per-visitor rate limiting for document reading.
 *
 * Counts live in Supabase, not in memory: on Vercel every request can run on
 * a different server instance, so an in-memory counter would see only part of
 * the traffic. Visitors are identified by a keyed hash of their IP address;
 * the address itself is never stored.
 */

export type { RateLimitResult } from "./check";
export { dailyLimit } from "./limits";

/**
 * Counts one document read by this visitor, and says whether it is allowed.
 * The site-wide daily cap is counted only for requests the visitor's own
 * limits allow, so one visitor sending too many cannot use it up.
 */
export async function limitExtraction(headers: Headers): Promise<RateLimitResult> {
  const counter = defaultCounter();
  if (!counter) return { ok: true };
  const visitor = await checkRateLimit(visitorId(headers), extractLimits(), counter);
  if (!visitor.ok) return visitor;
  return checkRateLimit(siteId(), siteLimits(), counter);
}

/** A slow database must not make every upload slow: give up and allow the request. */
const COUNTER_TIMEOUT_MS = 3_000;

const supabaseCounter: Counter = async (key, windowSeconds) => {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase is not configured");
  const { data, error } = await supabase
    .rpc("hit_extractor_rate_limit", { p_key: key, p_window_seconds: windowSeconds })
    .abortSignal(AbortSignal.timeout(COUNTER_TIMEOUT_MS));
  if (error) throw new Error(error.message);
  return Number(data);
};

/** For running the app locally without Supabase. Never used in production. */
const memoryCounter = createMemoryCounter();

let warned = false;
function warnOnce(message: string) {
  if (!warned) console.warn(message);
  warned = true;
}

/** Supabase when configured; otherwise memory locally, and nothing in production. */
function defaultCounter(): Counter | null {
  if (getSupabase()) return supabaseCounter;
  if (process.env.NODE_ENV !== "production") {
    warnOnce("[rate-limit] Supabase is not configured: counting requests in memory (local use only).");
    return memoryCounter;
  }
  warnOnce("[rate-limit] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing: rate limiting is OFF.");
  return null;
}

/**
 * An anonymous id for the visitor, from their IP address. Vercel sets these
 * headers itself, so visitors can't fake them to dodge the limits.
 */
function visitorId(headers: Headers): string {
  const ip =
    headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  return keyedHash(ip);
}

/** The key the whole site's count is kept under, hashed like the visitor ids. */
function siteId(): string {
  return keyedHash("site");
}

function keyedHash(value: string): string {
  // Keyed with a server secret, so the hash can't be reversed by trying every IP address.
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "rate-limit";
  return createHmac("sha256", secret).update(value).digest("hex").slice(0, 32);
}
