import { describe, expect, it } from 'vitest';
import { K, type Verdict } from '@krillion/shared';
import {
  createInMemoryRepo,
  createInMemoryVerification,
  deriveSubmissionId,
  loadEnv,
} from '../stubs.js';
import { createFakeRedis } from './fakeRedis.js';

const row = (playerId: string, normalized: string) => ({
  roundId: 'r1', questionId: 'q-1', playerId, raw: normalized, normalized, submittedAt: 1,
});
const job = (playerId: string, normalized: string) => ({
  submissionId: deriveSubmissionId('r1', playerId),
  roundId: 'r1', questionId: 'q-1', playerId, raw: normalized, normalized,
});
const pending: Verdict = { status: 'pending', answerId: null, confidence: 0.5, source: 'llm', suggestedCanonical: 'Plum' };

describe('in-memory repo', () => {
  it('accepts one submission per player per round', async () => {
    const repo = createInMemoryRepo();
    expect(await repo.createSubmission(row('p1', 'apple'))).toBe('created');
    expect(await repo.createSubmission(row('p1', 'cherry'))).toBe('duplicate');
    expect(await repo.getSubmissions('q-1')).toHaveLength(1);
  });

  it('returns verdicts that were saved, once', async () => {
    const repo = createInMemoryRepo();
    await repo.createSubmission(row('p1', 'apple'));
    const submissionId = deriveSubmissionId('r1', 'p1');
    await repo.saveVerdict({ submissionId, verdict: pending });
    await repo.saveVerdict({ submissionId, verdict: pending });
    expect(await repo.getVerdicts('q-1')).toEqual([{ submissionId, playerId: 'p1', verdict: pending }]);
  });

  it('finalizes submissions and round scores idempotently', async () => {
    const repo = createInMemoryRepo();
    await repo.createSubmission(row('p1', 'apple'));
    const final = { ...row('p1', 'apple'), answerId: 'a-apple', verdict: 'valid' as const, score: 5 };
    await repo.saveSubmissions([final]);
    await repo.saveSubmissions([final]);
    expect(await repo.getSubmissions('q-1')).toHaveLength(1);
    const score = { playerId: 'p1', points: 5, totalScore: 5, rank: 1 };
    await repo.saveRoundScores('r1', [score]);
    await repo.saveRoundScores('r1', [score, { ...score, playerId: 'p2', rank: 2 }]);
    expect(repo.getSavedRoundScores('r1')).toHaveLength(2);
  });

  it('returns approved answers only', async () => {
    const repo = createInMemoryRepo();
    await repo.addAnswer({ questionId: 'q-1', canonical: 'Plum', aliases: ['plum'], source: 'llm', status: 'pending' });
    expect((await repo.getAnswers('q-1')).map((a) => a.canonical)).not.toContain('Plum');
  });

  it('rejects an alias that already belongs to another answer', async () => {
    const repo = createInMemoryRepo();
    await expect(repo.addAlias('a-cherry', 'apple')).rejects.toThrow(/alias/i);
    await expect(
      repo.addAnswer({ questionId: 'q-1', canonical: 'X', aliases: ['apple'], source: 'admin', status: 'approved' }),
    ).rejects.toThrow(/alias/i);
    await expect(repo.addAlias('a-apple', 'apple')).resolves.toBeUndefined();
  });
});

describe('in-memory verification', () => {
  it('runs the job and drain waits for it, without enqueue blocking', async () => {
    const redis = createFakeRedis();
    const repo = createInMemoryRepo();
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const v = createInMemoryVerification({ redis, repo, resolver: async () => { await gate; return pending; } });
    await repo.createSubmission(row('p1', 'plum'));
    await v.enqueue(job('p1', 'plum'));
    let drained = false;
    const drain = v.drain('q-1').then(() => { drained = true; });
    await new Promise((r) => setTimeout(r, 10));
    expect(drained).toBe(false);
    release();
    await drain;
    expect(await v.pendingCount('q-1')).toBe(1);
    expect(await v.getPendingGroups('q-1')).toEqual([
      { normalized: 'plum', rawExamples: ['plum'], playerCount: 1, suggestedCanonical: 'Plum', confidence: 0.5 },
    ]);
  });

  it('matches the bank by default', async () => {
    const redis = createFakeRedis();
    const repo = createInMemoryRepo();
    const v = createInMemoryVerification({ redis, repo });
    await repo.createSubmission(row('p1', 'apple'));
    await v.enqueue(job('p1', 'apple'));
    await v.drain('q-1');
    expect((await repo.getVerdicts('q-1'))[0]?.verdict).toMatchObject({ status: 'valid', answerId: 'a-apple' });
    expect(await redis.hget(K.verdicts('q-1'), 'p1')).toContain('a-apple');
  });

  it('turns a failing resolver into a pending verdict', async () => {
    const repo = createInMemoryRepo();
    const v = createInMemoryVerification({
      redis: createFakeRedis(), repo, resolver: () => { throw new Error('llm down'); },
    });
    await repo.createSubmission(row('p1', 'plum'));
    await v.enqueue(job('p1', 'plum'));
    await v.drain('q-1');
    expect(await v.pendingCount('q-1')).toBe(1);
  });

  it('does not let a re-enqueued job overwrite the host decision', async () => {
    const repo = createInMemoryRepo();
    const v = createInMemoryVerification({ redis: createFakeRedis(), repo, resolver: () => pending });
    await repo.createSubmission(row('p1', 'plum'));
    await v.enqueue(job('p1', 'plum'));
    await v.drain('q-1');
    await v.reject('q-1', 'plum');
    await v.enqueue(job('p1', 'plum'));
    await v.drain('q-1');
    expect(await v.pendingCount('q-1')).toBe(0);
    expect((await repo.getVerdicts('q-1'))[0]?.verdict.status).toBe('invalid');
  });
});

describe('loadEnv', () => {
  it('refuses default secrets in production', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/secret/i);
    expect(() =>
      loadEnv({ NODE_ENV: 'production', JWT_SECRET: 'a-real-jwt-secret', HOST_SECRET: 'a-real-host-secret' }),
    ).not.toThrow();
    expect(loadEnv({}).PORT).toBe(4000);
  });
});
