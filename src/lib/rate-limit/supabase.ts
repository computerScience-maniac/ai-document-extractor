import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-side Supabase client, used only for rate limiting.
 *
 * Uses the secret service-role key, so it must never run in the browser.
 * The "server-only" import above makes the build fail if a client component
 * ever imports this file by mistake.
 */
let client: SupabaseClient | undefined;

/** The client, or null when SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set. */
export function getSupabase(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;

  client ??= createClient(url, key, { auth: { persistSession: false } });
  return client;
}
