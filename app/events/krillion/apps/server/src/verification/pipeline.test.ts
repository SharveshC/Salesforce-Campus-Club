import { describe, expect, it } from 'vitest';
import { cacheKeyFor } from './cacheKey.js';
import { createVerifyAnswer } from './pipeline.js';
import { createInMemoryRepo } from './testSupport/fakeRepo.js';
import { createFakeRedis } from './testSupport/fakeRedis.js';
import { createFakeLlmClient } from './testSupport/fakeLlmClient.js';
import { Question } from '@krillion/shared';

const question: Question = {
  id: 'q1',
  gameId: 'main',
  position: 0,
  text: 'Name a fruit that is red',
  maxPoints: 1000,
  durationS: 30,
  validationRules: {
    instructions: 'Accept fruits whose commonly recognized flesh or skin is red.',
    acceptanceCriteria: ['The answer must be a fruit.'],
    rejectedExamples: ['Tomato'],
    examples: [],
  },
  rubricVersion: 1,
};

function setUp() {
  const repo = createInMemoryRepo({ questions: [question] });
  const redis = createFakeRedis();
  return { repo, redis };
}

describe('createVerifyAnswer — the full bank -> cache -> AI pipeline', () => {
  it('a bank hit short-circuits: the AI is never called', async () => {
    const { repo, redis } = setUp();
    await redis.hset(`q:${question.id}:bank`, 'apple', 'answer-apple');

    let aiCalls = 0;
    const llm = createFakeLlmClient(() => {
      aiCalls++;
      return { kind: 'response', decision: 'VALID', matchedAnswerId: 'answer-apple', suggestedCanonical: null, confidence: 1 };
    });
    const verifyAnswer = createVerifyAnswer({ repo, redis, llm, validatorVersion: 'v1' });

    const verdict = await verifyAnswer({ questionId: question.id, raw: 'Apple', normalized: 'apple' });

    expect(verdict).toEqual({ status: 'valid', answerId: 'answer-apple', confidence: 1, source: 'bank', suggestedCanonical: null });
    expect(aiCalls).toBe(0);
  });

  it('a cache hit short-circuits when the bank misses: the AI is never called, source becomes "cache"', async () => {
    const { repo, redis } = setUp();
    const cachedVerdict = { status: 'invalid' as const, answerId: null, confidence: 0.99, source: 'llm' as const, suggestedCanonical: null };
    // vc:{questionId}:{rubricVersion}:{validatorVersion}:{sha256(normalized)} — built the same way pipeline.ts does.
    const key = cacheKeyFor(question.id, 1, 'v1', 'notafruit');
    await redis.set(key, JSON.stringify(cachedVerdict));

    let aiCalls = 0;
    const llm = createFakeLlmClient(() => {
      aiCalls++;
      return { kind: 'error' };
    });
    const verifyAnswer = createVerifyAnswer({ repo, redis, llm, validatorVersion: 'v1' });

    const verdict = await verifyAnswer({ questionId: question.id, raw: 'notafruit', normalized: 'notafruit' });

    expect(verdict).toEqual({ ...cachedVerdict, source: 'cache' });
    expect(aiCalls).toBe(0);
  });

  it('falls through to the AI when both bank and cache miss, and caches a completed (valid) result', async () => {
    const { repo, redis } = setUp();
    await repo.addAnswer({ questionId: question.id, canonical: 'Apple', aliases: ['apple'], source: 'admin', status: 'approved' });
    const [approved] = await repo.getAnswers(question.id);

    const llm = createFakeLlmClient({
      kind: 'response',
      decision: 'VALID',
      matchedAnswerId: approved!.id,
      suggestedCanonical: null,
      confidence: 0.9,
    });
    const verifyAnswer = createVerifyAnswer({ repo, redis, llm, validatorVersion: 'v1' });

    const verdict = await verifyAnswer({ questionId: question.id, raw: 'Pomme', normalized: 'pomme' });

    expect(verdict).toEqual({ status: 'valid', answerId: approved!.id, confidence: 0.9, source: 'llm', suggestedCanonical: null });

    const key = cacheKeyFor(question.id, 1, 'v1', 'pomme');
    const cached = await redis.get(key);
    expect(cached).not.toBeNull();
    expect(JSON.parse(cached!)).toEqual(verdict);
  });

  it('never caches a pending result', async () => {
    const { repo, redis } = setUp();
    const llm = createFakeLlmClient({ kind: 'timeout' });
    const verifyAnswer = createVerifyAnswer({ repo, redis, llm, validatorVersion: 'v1' });

    const verdict = await verifyAnswer({ questionId: question.id, raw: 'mystery', normalized: 'mystery' });

    expect(verdict.status).toBe('pending');
    const key = cacheKeyFor(question.id, 1, 'v1', 'mystery');
    expect(await redis.get(key)).toBeNull();
  });

  it('passes only approved answers to the AI prompt, with the right question', async () => {
    const { repo, redis } = setUp();
    await repo.addAnswer({ questionId: question.id, canonical: 'Apple', aliases: ['apple'], source: 'admin', status: 'approved' });

    let seenApprovedCount = -1;
    let seenQuestionId = '';
    const llm = createFakeLlmClient((input) => {
      seenApprovedCount = input.approvedAnswers.length;
      seenQuestionId = input.question.id;
      return { kind: 'response', decision: 'UNCERTAIN', matchedAnswerId: null, suggestedCanonical: null, confidence: 0.5 };
    });
    const verifyAnswer = createVerifyAnswer({ repo, redis, llm, validatorVersion: 'v1' });

    await verifyAnswer({ questionId: question.id, raw: 'mango', normalized: 'mango' });

    expect(seenApprovedCount).toBe(1);
    expect(seenQuestionId).toBe(question.id);
  });
});
