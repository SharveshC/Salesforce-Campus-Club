/**
 * Pure decision logic for one answer. No Redis, no DB, no network calls —
 * everything here is a plain function of its inputs, so it's easy to test
 * and easy to reason about.
 *
 * The real pipeline (built in pipeline.ts) calls these in this exact
 * order, stopping at the first one that returns a verdict:
 *   1. decideFromBank  — exact/fuzzy match against the approved answer bank
 *   2. decideFromCache — a previously cached valid/invalid decision
 *   3. decideFromAi    — only reached if neither of the above matched
 *
 * decideFromBank/decideFromCache return `null` to mean "no decision, try
 * the next step." decideFromAi is the last resort and always returns a
 * Verdict (defaulting to "pending" whenever it isn't confident).
 */
import { LLM_AUTO_ACCEPT, LLM_AUTO_REJECT, matchBank, Verdict } from '@krillion/shared';

/** What came back from the LLM call (built in Phase 2's llmClient.ts). */
export type AiOutcome =
  | {
      kind: 'response';
      decision: 'VALID' | 'INVALID' | 'UNCERTAIN';
      matchedAnswerId: string | null;
      suggestedCanonical: string | null;
      confidence: number;
    }
  | { kind: 'timeout' }
  | { kind: 'error' }
  | { kind: 'refusal' }
  | { kind: 'malformed' };

/**
 * Step 1: bank match. `bank` maps aliasNormalized -> answerId (A7).
 * Returns null (no decision yet) if nothing matches.
 */
export function decideFromBank(normalized: string, bank: Map<string, string>): Verdict | null {
  const match = matchBank(normalized, bank);
  if (!match) return null;
  return {
    status: 'valid',
    answerId: match.answerId,
    confidence: 1,
    source: match.method === 'exact' ? 'bank' : 'fuzzy',
    suggestedCanonical: null,
  };
}

/**
 * Step 2: cache lookup. Only completed (valid/invalid) verdicts are ever
 * cached (A13 #6) — a cached "pending" can't be reused, so it's treated as
 * a miss here too, just in case something wrote one anyway.
 */
export function decideFromCache(cached: Verdict | null | undefined): Verdict | null {
  if (!cached || cached.status === 'pending') return null;
  return { ...cached, source: 'cache' };
}

/**
 * Step 3: interpret the AI's response. Never returns "invalid" on
 * anything but a confident, well-formed INVALID — every failure mode
 * (timeout, error, refusal, malformed output, low confidence, an unknown
 * matchedAnswerId, or a brand-new answer group) becomes "pending" for the
 * host to review instead.
 */
export function decideFromAi(ai: AiOutcome, approvedAnswerIds: ReadonlySet<string>): Verdict {
  const pending = (suggestedCanonical: string | null = null): Verdict => ({
    status: 'pending',
    answerId: null,
    confidence: ai.kind === 'response' ? ai.confidence : 0, // shown to the host
    source: 'llm',
    suggestedCanonical,
  });

  if (ai.kind !== 'response') {
    // timeout / error / refusal / malformed output: an infrastructure
    // failure is never silently turned into "invalid".
    return pending();
  }

  if (ai.decision === 'VALID') {
    if (!ai.matchedAnswerId) return pending(ai.suggestedCanonical); // claims valid but names nothing
    if (!approvedAnswerIds.has(ai.matchedAnswerId)) return pending(ai.suggestedCanonical); // unknown/wrong id
    if (ai.confidence >= LLM_AUTO_ACCEPT) {
      return {
        status: 'valid',
        answerId: ai.matchedAnswerId,
        confidence: ai.confidence,
        source: 'llm',
        suggestedCanonical: null,
      };
    }
    return pending(ai.suggestedCanonical);
  }

  if (ai.decision === 'INVALID') {
    if (ai.confidence >= LLM_AUTO_REJECT) {
      return {
        status: 'invalid',
        answerId: null,
        confidence: ai.confidence,
        source: 'llm',
        suggestedCanonical: null,
      };
    }
    return pending(ai.suggestedCanonical);
  }

  // 'UNCERTAIN' — this is also how a brand-new answer group looks (the AI
  // has no existing approved answer to point at): always pending, and the
  // suggestion travels through for the host review screen (A13 #4).
  return pending(ai.suggestedCanonical);
}
