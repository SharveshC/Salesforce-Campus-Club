import { describe, expect, it } from 'vitest';
import { AiOutcome, decideFromAi, decideFromBank, decideFromCache } from './decide.js';
import { normalize, Verdict } from '@krillion/shared';

describe('decideFromBank', () => {
  const bank = new Map<string, string>([
    ['apple', 'answer-apple'],
    ['strawberry', 'answer-strawberry'],
  ]);

  it('returns an exact match as valid, source bank, confidence 1', () => {
    const v = decideFromBank('apple', bank);
    expect(v).toEqual<Verdict>({
      status: 'valid',
      answerId: 'answer-apple',
      confidence: 1,
      source: 'bank',
      suggestedCanonical: null,
    });
  });

  it('returns a close typo as valid, source fuzzy', () => {
    // "strawbery" is one edit away from "strawberry" (len 9 -> max 2 edits allowed)
    const v = decideFromBank(normalize('strawbery'), bank);
    expect(v).toEqual<Verdict>({
      status: 'valid',
      answerId: 'answer-strawberry',
      confidence: 1,
      source: 'fuzzy',
      suggestedCanonical: null,
    });
  });

  it('returns null when nothing in the bank is close enough', () => {
    expect(decideFromBank('xyzxyzxyz', bank)).toBeNull();
  });

  it('returns null (ambiguous) when two different answers tie at the same distance', () => {
    const ambiguousBank = new Map<string, string>([
      ['case', 'answer-case'],
      ['cave', 'answer-cave'],
    ]);
    // "cabe" is distance 1 from both "case" and "cave" (length 4 -> max 1 edit)
    expect(decideFromBank('cabe', ambiguousBank)).toBeNull();
  });
});

describe('decideFromCache', () => {
  it('returns null for no cache entry', () => {
    expect(decideFromCache(null)).toBeNull();
    expect(decideFromCache(undefined)).toBeNull();
  });

  it('returns null for a cached pending verdict (never reused)', () => {
    const pending: Verdict = {
      status: 'pending',
      answerId: null,
      confidence: 0,
      source: 'llm',
      suggestedCanonical: null,
    };
    expect(decideFromCache(pending)).toBeNull();
  });

  it('reuses a cached valid verdict, with source rewritten to cache', () => {
    const cached: Verdict = {
      status: 'valid',
      answerId: 'answer-apple',
      confidence: 0.9,
      source: 'llm',
      suggestedCanonical: null,
    };
    expect(decideFromCache(cached)).toEqual<Verdict>({ ...cached, source: 'cache' });
  });

  it('reuses a cached invalid verdict, with source rewritten to cache', () => {
    const cached: Verdict = {
      status: 'invalid',
      answerId: null,
      confidence: 0.99,
      source: 'llm',
      suggestedCanonical: null,
    };
    expect(decideFromCache(cached)).toEqual<Verdict>({ ...cached, source: 'cache' });
  });
});

describe('decideFromAi', () => {
  const approved = new Set(['answer-apple', 'answer-strawberry']);

  it('pending on timeout', () => {
    const outcome: AiOutcome = { kind: 'timeout' };
    expect(decideFromAi(outcome, approved).status).toBe('pending');
  });

  it('pending on error', () => {
    expect(decideFromAi({ kind: 'error' }, approved).status).toBe('pending');
  });

  it('pending on refusal', () => {
    expect(decideFromAi({ kind: 'refusal' }, approved).status).toBe('pending');
  });

  it('pending on malformed output', () => {
    expect(decideFromAi({ kind: 'malformed' }, approved).status).toBe('pending');
  });

  it('VALID + known answerId + confidence >= 0.85 -> valid', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'VALID',
      matchedAnswerId: 'answer-apple',
      suggestedCanonical: null,
      confidence: 0.85,
    };
    expect(decideFromAi(outcome, approved)).toEqual<Verdict>({
      status: 'valid',
      answerId: 'answer-apple',
      confidence: 0.85,
      source: 'llm',
      suggestedCanonical: null,
    });
  });

  it('VALID + known answerId but confidence just under 0.85 -> pending', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'VALID',
      matchedAnswerId: 'answer-apple',
      suggestedCanonical: null,
      confidence: 0.84,
    };
    expect(decideFromAi(outcome, approved).status).toBe('pending');
  });

  it('VALID but matchedAnswerId is null (bad output) -> pending', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'VALID',
      matchedAnswerId: null,
      suggestedCanonical: null,
      confidence: 0.99,
    };
    expect(decideFromAi(outcome, approved).status).toBe('pending');
  });

  it('VALID + matchedAnswerId not in this question\'s approved bank -> pending, even with high confidence', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'VALID',
      matchedAnswerId: 'answer-from-a-different-question',
      suggestedCanonical: null,
      confidence: 0.99,
    };
    expect(decideFromAi(outcome, approved).status).toBe('pending');
  });

  it('INVALID + confidence >= 0.95 -> invalid', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'INVALID',
      matchedAnswerId: null,
      suggestedCanonical: null,
      confidence: 0.95,
    };
    expect(decideFromAi(outcome, approved)).toEqual<Verdict>({
      status: 'invalid',
      answerId: null,
      confidence: 0.95,
      source: 'llm',
      suggestedCanonical: null,
    });
  });

  it('INVALID + confidence just under 0.95 -> pending (never invalid on low confidence)', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'INVALID',
      matchedAnswerId: null,
      suggestedCanonical: null,
      confidence: 0.94,
    };
    expect(decideFromAi(outcome, approved).status).toBe('pending');
  });

  it('UNCERTAIN -> always pending, regardless of confidence', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'UNCERTAIN',
      matchedAnswerId: null,
      suggestedCanonical: null,
      confidence: 0.99,
    };
    expect(decideFromAi(outcome, approved).status).toBe('pending');
  });

  it('a brand-new answer group (UNCERTAIN + suggestedCanonical) is always pending, suggestion passed through', () => {
    const outcome: AiOutcome = {
      kind: 'response',
      decision: 'UNCERTAIN',
      matchedAnswerId: null,
      suggestedCanonical: 'Pineapple',
      confidence: 0.7,
    };
    expect(decideFromAi(outcome, approved)).toEqual<Verdict>({
      status: 'pending',
      answerId: null,
      confidence: 0.7,
      source: 'llm',
      suggestedCanonical: 'Pineapple',
    });
  });

  it('never returns "valid" or "invalid" for any AI outcome that is not an on-threshold response', () => {
    const outcomes: AiOutcome[] = [
      { kind: 'timeout' },
      { kind: 'error' },
      { kind: 'refusal' },
      { kind: 'malformed' },
      { kind: 'response', decision: 'UNCERTAIN', matchedAnswerId: null, suggestedCanonical: null, confidence: 1 },
    ];
    for (const outcome of outcomes) {
      expect(decideFromAi(outcome, approved).status).toBe('pending');
    }
  });
});

describe('the waterfall order (bank -> cache -> AI)', () => {
  const bank = new Map<string, string>([['apple', 'answer-apple']]);
  const approved = new Set(['answer-apple']);

  function resolve(
    normalized: string,
    cached: Verdict | null,
    ai: AiOutcome,
  ): Verdict {
    return (
      decideFromBank(normalized, bank) ?? decideFromCache(cached) ?? decideFromAi(ai, approved)
    );
  }

  it('a bank hit wins even if the cache or AI would disagree', () => {
    const cachedDisagreement: Verdict = {
      status: 'invalid',
      answerId: null,
      confidence: 1,
      source: 'cache',
      suggestedCanonical: null,
    };
    const v = resolve('apple', cachedDisagreement, { kind: 'error' });
    expect(v.status).toBe('valid');
    expect(v.source).toBe('bank');
  });

  it('a cache hit wins over the AI when the bank misses', () => {
    const cached: Verdict = {
      status: 'invalid',
      answerId: null,
      confidence: 1,
      source: 'llm',
      suggestedCanonical: null,
    };
    const v = resolve('unknown-word', cached, { kind: 'error' });
    expect(v.status).toBe('invalid');
    expect(v.source).toBe('cache');
  });

  it('falls through to the AI only when both bank and cache miss', () => {
    const v = resolve('unknown-word', null, {
      kind: 'response',
      decision: 'VALID',
      matchedAnswerId: 'answer-apple',
      suggestedCanonical: null,
      confidence: 0.9,
    });
    expect(v.status).toBe('valid');
    expect(v.source).toBe('llm');
  });
});
