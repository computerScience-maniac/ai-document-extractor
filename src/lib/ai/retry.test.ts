import assert from "node:assert/strict";
import { test } from "node:test";
import { AIQuotaError, AIUnavailableError, isAIQuotaError, withFallback } from "./retry";

/** Shaped like Gemini's error when a free-tier daily quota is used up. */
function dailyQuotaError() {
  return Object.assign(
    new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}}'),
    { status: 429 },
  );
}

test("when every model is out of daily quota, a quota error is thrown and the models are not called again", async () => {
  const calls: string[] = [];
  const outOfQuota = async (model: string) => {
    calls.push(model);
    throw dailyQuotaError();
  };

  await assert.rejects(withFallback("test", ["quota-a", "quota-b"], outOfQuota), AIQuotaError);
  assert.deepEqual(calls, ["quota-a", "quota-b"]); // one try each: retrying a daily quota is pointless

  await assert.rejects(withFallback("test", ["quota-a", "quota-b"], outOfQuota), (err) => isAIQuotaError(err));
  assert.equal(calls.length, 2); // known to be out of quota until the reset: no new calls
});

test("a model out of quota is skipped in favour of one that still works", async () => {
  const result = await withFallback("test", ["quota-c", "working"], async (model) => {
    if (model === "quota-c") throw dailyQuotaError();
    return `answer from ${model}`;
  });
  assert.equal(result, "answer from working");
});

test("busy models (not out of quota) give the ordinary 'busy' error", async () => {
  const busy = async () => {
    throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
  };
  await assert.rejects(withFallback("test", ["busy-a"], busy, { attemptsPerModel: 1 }), (err) => {
    return err instanceof AIUnavailableError && !isAIQuotaError(err);
  });
});

/** A call that never answers until it is cancelled, like a hung model. */
function hangUntilAborted(_model: string, signal: AbortSignal): Promise<string> {
  return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
}

test("after one timeout, the next model is tried straight away (no second try on the hung one)", async () => {
  const calls: string[] = [];
  const started = Date.now();
  const result = await withFallback(
    "test",
    ["hung-a", "working-b"],
    async (model, signal) => {
      calls.push(model);
      return model === "hung-a" ? hangUntilAborted(model, signal) : `answer from ${model}`;
    },
    { attemptTimeoutMs: 200, budgetMs: 5_000 },
  );
  assert.equal(result, "answer from working-b");
  assert.deepEqual(calls, ["hung-a", "working-b"]);
  assert.ok(Date.now() - started < 1_000, "no backoff wait after a timeout");
});

test("when every model hangs, each is tried once and the 'busy' error is thrown", async () => {
  const calls: string[] = [];
  await assert.rejects(
    withFallback("test", ["hung-c", "hung-d", "hung-e"], (model, signal) => {
      calls.push(model);
      return hangUntilAborted(model, signal);
    }, { attemptTimeoutMs: 100, budgetMs: 5_000 }),
    (err) => err instanceof AIUnavailableError && !isAIQuotaError(err),
  );
  assert.deepEqual(calls, ["hung-c", "hung-d", "hung-e"]);
});
