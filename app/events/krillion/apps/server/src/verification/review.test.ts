import { describe, expect, it } from 'vitest';
import { createReview } from './review.js';
import { createInMemoryRepo } from './testSupport/fakeRepo.js';
import { createFakeRedis } from './testSupport/fakeRedis.js';
import { Question, Verdict } from '@krillion/shared';
import { cacheKeyFor } from './cacheKey.js';

const question: Question = {
  id: 'q1',
  gameId: 'main',
  position: 0,
  text: 'Name a fruit',
  maxPoints: 1000,
  durationS: 30,
  validationRules: { instructions: '', acceptanceCriteria: [], rejectedExamples: [], examples: [] },
  rubricVersion: 1,
};

async function setUp() {
  const repo = createInMemoryRepo({ questions: [question] });
  const redis = createFakeRedis();

  await repo.addAnswer({ questionId: question.id, canonical: 'Apple', aliases: ['apple'], source: 'admin', status: 'approved' });
  const [apple] = await repo.getAnswers(question.id);

  // Two players submitted the same unknown answer; a third gave an
  // already-known one (not pending, shouldn't show up in review).
  const pendingVerdict: Verdict = {
    status: 'pending',
    answerId: null,
    confidence: 0.6,
    source: 'llm',
    suggestedCanonical: 'Pineapple',
  };
  repo._seedSubmission({ submissionId: 'sub-1', roundId: 'r1', questionId: question.id, playerId: 'p1', raw: 'Pinapple', normalized: 'pinapple', submittedAt: 1 });
  repo._seedSubmission({ submissionId: 'sub-2', roundId: 'r1', questionId: question.id, playerId: 'p2', raw: 'pineapple', normalized: 'pinapple', submittedAt: 2 });
  repo._seedSubmission({ submissionId: 'sub-3', roundId: 'r1', questionId: question.id, playerId: 'p3', raw: 'Apple', normalized: 'apple', submittedAt: 3 });
  await repo.saveVerdict({ submissionId: 'sub-1', verdict: pendingVerdict });
  await repo.saveVerdict({ submissionId: 'sub-2', verdict: pendingVerdict });
  await repo.saveVerdict({
    submissionId: 'sub-3',
    verdict: { status: 'valid', answerId: apple!.id, confidence: 1, source: 'bank', suggestedCanonical: null },
  });
  await redis.sadd(`q:${question.id}:pending`, 'pinapple');

  const review = createReview({ repo, redis, validatorVersion: 'v1' });
  return { repo, redis, review, apple: apple! };
}

describe('getPendingGroups', () => {
  it('summarizes each pending group: distinct raw examples, player count, AI suggestion', async () => {
    const { review } = await setUp();
    const groups = await review.getPendingGroups(question.id);

    expect(groups).toEqual([
      {
        normalized: 'pinapple',
        rawExamples: ['Pinapple', 'pineapple'],
        playerCount: 2,
        suggestedCanonical: 'Pineapple',
        confidence: 0.6,
      },
    ]);
  });

  it('caps raw examples at 3 distinct values', async () => {
    const { repo, redis, review } = await setUp();
    for (const [i, raw] of ['a', 'b', 'c', 'd'].entries()) {
      repo._seedSubmission({
        submissionId: `extra-${i}`,
        roundId: 'r1',
        questionId: question.id,
        playerId: `extra-player-${i}`,
        raw,
        normalized: 'manyraws',
        submittedAt: 10 + i,
      });
      await repo.saveVerdict({
        submissionId: `extra-${i}`,
        verdict: { status: 'pending', answerId: null, confidence: 0.5, source: 'llm', suggestedCanonical: null },
      });
    }
    await redis.sadd(`q:${question.id}:pending`, 'manyraws');

    const groups = await review.getPendingGroups(question.id);
    const manyRaws = groups.find((g) => g.normalized === 'manyraws');
    expect(manyRaws?.rawExamples.length).toBe(3);
    expect(manyRaws?.playerCount).toBe(4);
  });
});

describe('approve — creating a brand-new answer', () => {
  it('creates the answer, updates the bank/answerMeta, rewrites every matching verdict, and removes it from pending', async () => {
    const { repo, redis, review } = await setUp();

    await review.approve(question.id, 'pinapple', { newCanonical: 'Pineapple' });

    const answers = await repo.getAnswers(question.id);
    const pineapple = answers.find((a) => a.canonical === 'Pineapple');
    expect(pineapple).toBeDefined();
    expect(pineapple?.aliases).toContain('pinapple');

    expect(repo._getStoredVerdict('sub-1')).toEqual({
      status: 'valid',
      answerId: pineapple!.id,
      confidence: 1,
      source: 'admin',
      suggestedCanonical: null,
    });
    expect(repo._getStoredVerdict('sub-2')).toEqual(repo._getStoredVerdict('sub-1'));

    expect((await redis.smembers(`q:${question.id}:pending`)).includes('pinapple')).toBe(false);

    const bank = await redis.hgetall(`q:${question.id}:bank`);
    expect(bank.pinapple).toBe(pineapple!.id);
    const meta = await redis.hgetall(`q:${question.id}:answerMeta`);
    expect(meta[pineapple!.id]).toBe('Pineapple');

    const cacheKey = cacheKeyFor(question.id, 1, 'v1', 'pinapple');
    expect(JSON.parse((await redis.get(cacheKey))!)).toEqual(repo._getStoredVerdict('sub-1'));
  });

  it('calling approve twice (double-click) only creates one answer and does the work once', async () => {
    const { repo, review } = await setUp();

    await review.approve(question.id, 'pinapple', { newCanonical: 'Pineapple' });
    await review.approve(question.id, 'pinapple', { newCanonical: 'Pineapple' });

    const answers = await repo.getAnswers(question.id);
    expect(answers.filter((a) => a.canonical === 'Pineapple')).toHaveLength(1);
  });
});

describe('approve — matching an existing approved answer', () => {
  it('adds the alias to the existing answer instead of creating a new one', async () => {
    const { repo, redis, review, apple } = await setUp();

    await review.approve(question.id, 'pinapple', { answerId: apple.id });

    const answers = await repo.getAnswers(question.id);
    expect(answers).toHaveLength(1); // no new answer created
    expect(answers[0]?.aliases).toContain('pinapple');

    expect(repo._getStoredVerdict('sub-1')?.answerId).toBe(apple.id);
    const bank = await redis.hgetall(`q:${question.id}:bank`);
    expect(bank.pinapple).toBe(apple.id);
  });

  it('rejects an answerId that is not approved for this question', async () => {
    const { review } = await setUp();
    await expect(review.approve(question.id, 'pinapple', { answerId: 'does-not-exist' })).rejects.toThrow();
  });

  it('rejects an alias that already belongs to a different approved answer', async () => {
    const { repo, review, apple } = await setUp();
    // "pinapple" is being newly aliased to apple, but let's pre-conflict it
    // by aliasing it to a second answer first, then trying to approve it
    // again onto a third target.
    await repo.addAlias(apple.id, 'pinapple');
    const second = await repo.addAnswer({ questionId: question.id, canonical: 'Mango', aliases: [], source: 'admin', status: 'approved' });

    await expect(review.approve(question.id, 'pinapple', { answerId: second.id })).rejects.toThrow();
  });
});

describe('reject', () => {
  it('rewrites every matching verdict to invalid and removes it from pending', async () => {
    const { repo, redis, review } = await setUp();

    await review.reject(question.id, 'pinapple');

    expect(repo._getStoredVerdict('sub-1')).toEqual({
      status: 'invalid',
      answerId: null,
      confidence: 1,
      source: 'admin',
      suggestedCanonical: null,
    });
    expect(repo._getStoredVerdict('sub-2')).toEqual(repo._getStoredVerdict('sub-1'));
    expect((await redis.smembers(`q:${question.id}:pending`)).includes('pinapple')).toBe(false);
  });

  it('calling reject twice (double-click) is a safe no-op the second time', async () => {
    const { repo, review } = await setUp();

    await review.reject(question.id, 'pinapple');
    const after1 = repo._getStoredVerdict('sub-1');
    await review.reject(question.id, 'pinapple');
    const after2 = repo._getStoredVerdict('sub-1');

    expect(after2).toEqual(after1);
  });
});
