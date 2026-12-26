/**
 * Wraps an LlmClient with two in-memory speed optimizations:
 *  - at most `concurrency` AI calls run at once (p-limit), so a burst of
 *    submissions can't overwhelm the API or the budget.
 *  - identical in-flight requests (same key) share one underlying call —
 *    20 players giving the same unknown answer at the same time make 1
 *    AI call, not 20.
 *
 * This does NOT persist anything. The durable, cross-request cache lives
 * in Redis and is read/written by queue.ts (Phase 4) using
 * `verdictCacheKey` from `_contract.ts`. This gate only prevents doing the
 * *same* work twice while it's already in flight.
 */
import pLimit from 'p-limit';
import { AiOutcome } from './decide.js';
import { LlmClient, VerifyInput } from './llmClient.js';

export function createLlmGate(deps: {
  client: LlmClient;
  concurrency: number;
  keyFor: (input: VerifyInput) => string;
}): LlmClient {
  const limit = pLimit(deps.concurrency);
  const inFlight = new Map<string, Promise<AiOutcome>>();

  return {
    verify(input: VerifyInput): Promise<AiOutcome> {
      const key = deps.keyFor(input);
      const existing = inFlight.get(key);
      if (existing) return existing;

      const promise = limit(() => deps.client.verify(input)).finally(() => {
        // Only clear our own entry — a newer call for the same key may
        // already have replaced it if this one was very slow.
        if (inFlight.get(key) === promise) inFlight.delete(key);
      });
      inFlight.set(key, promise);
      return promise;
    },
  };
}
