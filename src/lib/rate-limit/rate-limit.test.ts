import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { checkRateLimit, createMemoryCounter, type Counter } from "./check";
import { dailyLimit, extractLimits, siteLimits, type Limit } from "./limits";

const limits: Limit[] = [
  { name: "minute", max: 2, windowSeconds: 60 },
  { name: "day", max: 3, windowSeconds: 24 * 60 * 60 },
];

/** 2026-12-14 10:00:30 UTC: 30 seconds into a minute, 10 hours into the day. */
const NOW = Date.UTC(2026, 11, 14, 10, 0, 30);

describe("checkRateLimit", () => {
  test("allows requests up to the limit, then refuses with a wait time", async () => {
    const counter = createMemoryCounter(() => NOW);
    assert.deepEqual(await checkRateLimit("visitor", limits, counter, NOW), { ok: true });
    assert.deepEqual(await checkRateLimit("visitor", limits, counter, NOW), { ok: true });

    const third = await checkRateLimit("visitor", limits, counter, NOW);
    assert.equal(third.ok, false);
    assert.ok(!third.ok);
    assert.equal(third.retryAfterSeconds, 30); // until the next full minute
    assert.equal(third.retryable, true);
    assert.match(third.message, /wait 30 seconds/);
  });

  test("each visitor has their own count", async () => {
    const counter = createMemoryCounter(() => NOW);
    await checkRateLimit("a", limits, counter, NOW);
    await checkRateLimit("a", limits, counter, NOW);
    assert.deepEqual(await checkRateLimit("b", limits, counter, NOW), { ok: true });
  });

  test("a new minute starts a new count", async () => {
    let now = NOW;
    const counter = createMemoryCounter(() => now);
    await checkRateLimit("visitor", limits, counter, now);
    await checkRateLimit("visitor", limits, counter, now);
    now += 60_000;
    assert.deepEqual(await checkRateLimit("visitor", limits, counter, now), { ok: true });
  });

  test("the daily limit wins over the minute limit: waiting a minute would not help", async () => {
    let now = NOW;
    const counter = createMemoryCounter(() => now);
    for (let i = 0; i < 3; i++) {
      await checkRateLimit("visitor", limits, counter, now);
      now += 60_000;
    }
    const result = await checkRateLimit("visitor", limits, counter, now);
    assert.ok(!result.ok);
    assert.equal(result.retryable, false);
    assert.match(result.message, /today's 3 free documents/);
    assert.match(result.message, /about 14 hours/); // 10:03 UTC -> midnight UTC
  });

  test("a broken counter allows the request instead of blocking the demo", async () => {
    const broken: Counter = async () => {
      throw new Error("database unreachable");
    };
    const originalError = console.error;
    console.error = () => {};
    try {
      assert.deepEqual(await checkRateLimit("visitor", limits, broken, NOW), { ok: true });
    } finally {
      console.error = originalError;
    }
  });
});

describe("extractLimits", () => {
  test("has sensible defaults", () => {
    const [minute, day] = extractLimits({});
    assert.equal(minute.windowSeconds, 60);
    assert.ok(minute.max >= 10);
    assert.equal(day.windowSeconds, 86400);
    assert.equal(dailyLimit(extractLimits({})), day.max);
  });

  test("one visitor may read 10 documents a day by default", () => {
    assert.equal(dailyLimit(extractLimits({})), 10);
    const [minute] = extractLimits({});
    assert.ok(minute.max <= 10, "the minute limit is no higher than the daily one");
  });

  test("can be changed with environment variables, ignoring invalid values", () => {
    const changed = extractLimits({ EXTRACT_LIMIT_PER_MINUTE: "5", EXTRACT_LIMIT_PER_DAY: "100" });
    assert.deepEqual(changed.map((l) => l.max), [5, 100]);

    const invalid = extractLimits({ EXTRACT_LIMIT_PER_MINUTE: "0", EXTRACT_LIMIT_PER_DAY: "lots" });
    assert.deepEqual(invalid.map((l) => l.max), extractLimits({}).map((l) => l.max));
  });
});

describe("site-wide daily cap", () => {
  const site = siteLimits({ EXTRACT_LIMIT_SITE_PER_DAY: "3" });

  test("defaults to 100 a day, configurable with EXTRACT_LIMIT_SITE_PER_DAY", () => {
    assert.deepEqual(siteLimits({}).map((l) => [l.max, l.windowSeconds, l.scope]), [[100, 86400, "site"]]);
    assert.equal(site[0].max, 3);
    assert.equal(siteLimits({ EXTRACT_LIMIT_SITE_PER_DAY: "none" })[0].max, 100);
  });

  test("counts every visitor together, then refuses with a friendly, non-retryable message", async () => {
    const counter = createMemoryCounter(() => NOW);
    for (let i = 0; i < 3; i++) assert.deepEqual(await checkRateLimit("site-key", site, counter, NOW), { ok: true });
    const refused = await checkRateLimit("site-key", site, counter, NOW);
    assert.equal(refused.ok, false);
    if (refused.ok) return;
    assert.equal(refused.retryable, false);
    assert.match(refused.message, /free demo has read all the documents it can for today/);
    assert.match(refused.message, /about 14 hours/);
    assert.match(refused.message, /samples still work/);
  });
});

describe("old counts are deleted without a cron job", () => {
  const sql = readFileSync("supabase/rate-limits.sql", "utf8");
  const fn = sql.slice(sql.indexOf("create or replace function public.hit_extractor_rate_limit"));

  test("the counting function deletes windows older than two days", () => {
    assert.match(fn, /delete from extractor_rate_limits where window_start < now\(\) - interval '2 days'/);
  });

  test("on every write that opens a new daily window, not by chance", () => {
    assert.match(fn, /if new_count = 1 and p_window_seconds >= 86400 then\s+delete/);
    assert.doesNotMatch(fn, /random\(\)/);
  });

  test("an index on window_start keeps the cleanup cheap", () => {
    assert.match(sql, /create index if not exists \w+\s+on public\.extractor_rate_limits \(window_start\)/);
  });

  test("the app always counts in a daily window, so the cleanup runs every day the site is used", () => {
    assert.ok(extractLimits({}).some((limit) => limit.windowSeconds >= 86_400));
    assert.ok(siteLimits({}).some((limit) => limit.windowSeconds >= 86_400));
  });
});
