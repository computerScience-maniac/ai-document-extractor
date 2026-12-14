/**
 * Checks that rate limiting is set up in Supabase: the keys in .env.local
 * work and supabase/rate-limits.sql has been run.
 *
 *   npm run check:rate-limit
 *
 * It counts two requests for a test visitor, so the test rows it leaves are
 * harmless and are cleaned up by the database after two days.
 */
import { getSupabase } from "@/lib/rate-limit/supabase";

async function main() {
  const supabase = getSupabase();
  if (!supabase) {
    console.error("✗ SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing from .env.local.");
    process.exit(1);
  }

  const key = `check-script:${Date.now()}`;
  const counts: number[] = [];
  for (let i = 0; i < 2; i++) {
    const { data, error } = await supabase.rpc("hit_extractor_rate_limit", {
      p_key: key,
      p_window_seconds: 60,
    });
    if (error) {
      console.error(`✗ Supabase answered: ${error.message}`);
      if (/could not find the function/i.test(error.message)) {
        console.error("  Run supabase/rate-limits.sql in the Supabase SQL Editor, then try again.");
      }
      process.exit(1);
    }
    counts.push(Number(data));
  }

  if (counts[0] === 1 && counts[1] === 2) {
    console.log("✓ Rate limiting works: Supabase counted 1, then 2.");
  } else {
    console.error(`✗ Unexpected counts: ${counts.join(", ")} (expected 1, 2).`);
    process.exit(1);
  }
}

main();
