/**
 * Phase 6 "done when" checks:
 *  - all 150 fixture answers are verified correctly end to end.
 *  - with the AI unavailable (simulated outage), every answer the bank
 *    doesn't already know becomes "pending" — never invalid, never
 *    lost, and nothing throws.
 */
import { describe, expect, it } from 'vitest';
import { createInMemoryRepo } from './testSupport/fakeRepo.js';
import { createFakeRedis } from './testSupport/fakeRedis.js';
import { createFakeLlmClient } from './testSupport/fakeLlmClient.js';
import { createTestVerification } from './testSupport/createTestVerification.js';
import { buildFixtureSubmissions, fixtureApprovedAnswers, fixtureQuestion } from './testSupport/fixtures.js';
import { VerifyInput } from './llmClient.js';
import { AiOutcome } from './decide.js';

async function seed() {
  const repo = createInMemoryRepo({ questions: [fixtureQuestion] });
  const redis = createFakeRedis();

  const answerIdByCanonical = new Map<string, string>();
  for (const a of fixtureApprovedAnswers) {
    const created = await repo.addAnswer({
      questionId: fixtureQuestion.id,
      canonical: a.canonical,
      aliases: a.aliases,
      source: 'admin',
      status: 'approved',
    });
    answerIdByCanonical.set(a.canonical, created.id);
    // Mirror what M2 does at question-open time (A10 step 2): load the
    // approved bank into Redis.
    for (const alias of a.aliases) {
      await redis.hset(`q:${fixtureQuestion.id}:bank`, alias, created.id);
    }
  }

  return { repo, redis, answerIdByCanonical };
}

function smartFakeLlm(wrongPool: string[], newPool: string[]) {
  return createFakeLlmClient((input: VerifyInput): AiOutcome => {
    const raw = input.rawAnswer.toLowerCase();
    if (wrongPool.some((w) => w.toLowerCase() === raw)) {
      return { kind: 'response', decision: 'INVALID', matchedAnswerId: null, suggestedCanonical: null, confidence: 0.97 };
    }
    if (newPool.some((n) => n.toLowerCase() === raw)) {
      return {
        kind: 'response',
        decision: 'UNCERTAIN',
        matchedAnswerId: null,
        suggestedCanonical: input.rawAnswer,
        confidence: 0.4,
      };
    }
    // Shouldn't be reached for fixture data (bank should've caught it) —
    // fail loud in the test rather than silently misclassifying.
    throw new Error(`smartFakeLlm got an unexpected answer: ${input.rawAnswer}`);
  });
}

describe('end-to-end: 150 fixture submissions', () => {
  it('every submission ends up with the correct verdict', async () => {
    const { repo, redis } = await seed();
    const submissions = buildFixtureSubmissions();
    expect(submissions).toHaveLength(150);

    const wrongPool = submissions.filter((s) => s.category === 'wrong').map((s) => s.raw);
    const newPool = submissions.filter((s) => s.category === 'new').map((s) => s.raw);
    const llm = smartFakeLlm(wrongPool, newPool);
    const verification = createTestVerification({ repo, redis, llm });

    for (const s of submissions) {
      await repo.createSubmission({
        roundId: 'r1',
        questionId: fixtureQuestion.id,
        playerId: s.playerId,
        raw: s.raw,
        normalized: s.normalized,
        submittedAt: Date.now(),
      });
    }
    const allSubmissions = await repo.getSubmissions(fixtureQuestion.id);
    for (const sub of allSubmissions) {
      await verification.enqueue({
        submissionId: sub.submissionId,
        roundId: sub.roundId,
        questionId: fixtureQuestion.id,
        playerId: sub.playerId,
        raw: sub.raw,
        normalized: sub.normalized,
      });
    }

    await verification.drain(fixtureQuestion.id);

    const verdicts = await repo.getVerdicts(fixtureQuestion.id);
    expect(verdicts).toHaveLength(150);

    const byPlayer = new Map(verdicts.map((v) => [v.playerId, v.verdict]));
    const bySubmission = new Map(allSubmissions.map((s) => [s.playerId, s]));

    let exactOrFuzzyValid = 0;
    let wrongInvalid = 0;
    let newPending = 0;

    for (const s of submissions) {
      const verdict = byPlayer.get(s.playerId);
      expect(verdict, `missing verdict for ${s.playerId} (${s.raw})`).toBeDefined();
      if (s.category === 'exact' || s.category === 'fuzzy') {
        expect(verdict?.status).toBe('valid');
        exactOrFuzzyValid++;
      } else if (s.category === 'wrong') {
        expect(verdict?.status).toBe('invalid');
        wrongInvalid++;
      } else {
        expect(verdict?.status).toBe('pending');
        newPending++;
      }
    }

    expect(exactOrFuzzyValid).toBe(100);
    expect(wrongInvalid).toBe(25);
    expect(newPending).toBe(25);
    expect(await verification.pendingCount(fixtureQuestion.id)).toBe(
      new Set(submissions.filter((s) => s.category === 'new').map((s) => s.normalized)).size,
    );

    void bySubmission; // kept for readability of intent above
  });
});

describe('end-to-end: AI outage', () => {
  it('everything the bank does not already know becomes pending, nothing crashes', async () => {
    const { repo, redis } = await seed();
    const submissions = buildFixtureSubmissions();

    const outageLlm = createFakeLlmClient((): AiOutcome => ({ kind: 'error' }));
    const verification = createTestVerification({ repo, redis, llm: outageLlm });

    for (const s of submissions) {
      await repo.createSubmission({
        roundId: 'r1',
        questionId: fixtureQuestion.id,
        playerId: s.playerId,
        raw: s.raw,
        normalized: s.normalized,
        submittedAt: Date.now(),
      });
    }
    const allSubmissions = await repo.getSubmissions(fixtureQuestion.id);
    for (const sub of allSubmissions) {
      await expect(
        verification.enqueue({
          submissionId: sub.submissionId,
          roundId: sub.roundId,
          questionId: fixtureQuestion.id,
          playerId: sub.playerId,
          raw: sub.raw,
          normalized: sub.normalized,
        }),
      ).resolves.not.toThrow();
    }

    await verification.drain(fixtureQuestion.id);

    const verdicts = await repo.getVerdicts(fixtureQuestion.id);
    expect(verdicts).toHaveLength(150);

    const byPlayer = new Map(verdicts.map((v) => [v.playerId, v.verdict]));
    for (const s of submissions) {
      const verdict = byPlayer.get(s.playerId);
      if (s.category === 'exact' || s.category === 'fuzzy') {
        // the bank still works even though the AI is down
        expect(verdict?.status).toBe('valid');
      } else {
        // wrong *and* new both become pending when the AI can't be reached —
        // never silently "invalid" on an infrastructure failure (A13 #4).
        expect(verdict?.status).toBe('pending');
      }
    }
  });
});
