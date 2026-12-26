import { describe, expect, it } from 'vitest';
import { createVerificationQueue, VerificationJob } from './queue.js';
import { createFakeJobQueue } from './jobQueue.fake.js';
import { createInMemoryRepo } from './testSupport/fakeRepo.js';
import { createFakeRedis } from './testSupport/fakeRedis.js';
import { Verdict } from '@krillion/shared';

function makeJob(overrides: Partial<VerificationJob> = {}): VerificationJob {
  return {
    submissionId: 'sub-1',
    roundId: 'round-1',
    questionId: 'q1',
    playerId: 'player-1',
    raw: 'Apple',
    normalized: 'apple',
    ...overrides,
  };
}

const validVerdict: Verdict = {
  status: 'valid',
  answerId: 'answer-apple',
  confidence: 1,
  source: 'bank',
  suggestedCanonical: null,
};

const pendingVerdict: Verdict = {
  status: 'pending',
  answerId: null,
  confidence: 0,
  source: 'llm',
  suggestedCanonical: null,
};

describe('createVerificationQueue — write order and basic flow', () => {
  it('writes the verdict to the repo, then the redis verdicts hash, for a valid result', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({ repo, redis, jobQueue, verifyAnswer: async () => validVerdict });

    const job = makeJob();
    await q.enqueue(job);
    await q.drain(job.questionId);

    expect(repo._getStoredVerdict(job.submissionId)).toEqual(validVerdict);
    const redisVerdicts = await redis.hgetall(`q:${job.questionId}:verdicts`);
    expect(JSON.parse(redisVerdicts[job.playerId]!)).toEqual(validVerdict);
  });

  it('a pending result is added to the review set and listeners are notified with the new count', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({ repo, redis, jobQueue, verifyAnswer: async () => pendingVerdict });

    const changes: { questionId: string; count: number }[] = [];
    q.onPendingChange((questionId, count) => changes.push({ questionId, count }));

    const job = makeJob();
    await q.enqueue(job);
    await q.drain(job.questionId);

    expect(await q.pendingCount(job.questionId)).toBe(1);
    expect(changes).toEqual([{ questionId: job.questionId, count: 1 }]);
  });

  it('a valid/invalid result never touches the pending set', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({ repo, redis, jobQueue, verifyAnswer: async () => validVerdict });

    const job = makeJob();
    await q.enqueue(job);
    await q.drain(job.questionId);

    expect(await q.pendingCount(job.questionId)).toBe(0);
  });
});

describe('createVerificationQueue — enqueue is idempotent', () => {
  it('enqueuing the same submissionId twice only verifies it once', async () => {
    let calls = 0;
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: async () => {
        calls++;
        return validVerdict;
      },
    });

    const job = makeJob();
    repo._seedSubmission({ ...job, submittedAt: 1 });
    await q.enqueue(job);
    await q.enqueue(job); // same submissionId — simulates a retried enqueue
    await q.drain(job.questionId);

    expect(calls).toBe(1);
  });
});

describe('createVerificationQueue — retries and the dead-letter path', () => {
  it('retries a transient failure and still produces the real verdict once it succeeds', async () => {
    let attempts = 0;
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>({ retryLimit: 3, retryDelayMs: 1 });
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: async () => {
        attempts++;
        if (attempts < 2) throw new Error('transient network blip');
        return validVerdict;
      },
    });

    const job = makeJob();
    await q.enqueue(job);
    await q.drain(job.questionId);

    expect(attempts).toBe(2);
    expect(repo._getStoredVerdict(job.submissionId)).toEqual(validVerdict);
  });

  it('after retries are exhausted, the submission becomes pending — never invalid, never lost', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>({ retryLimit: 2, retryDelayMs: 1 });
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: async () => {
        throw new Error('this answer always fails to verify');
      },
    });

    const job = makeJob();
    await q.enqueue(job);
    await q.drain(job.questionId);

    const stored = repo._getStoredVerdict(job.submissionId);
    expect(stored?.status).toBe('pending');
    expect(await q.pendingCount(job.questionId)).toBe(1);
  });
});

describe('createVerificationQueue — drain', () => {
  it('does not resolve while a job is still in flight', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();

    const pending: { resolve: ((v: Verdict) => void) | null } = { resolve: null };
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: () =>
        new Promise<Verdict>((resolve) => {
          pending.resolve = resolve;
        }),
    });

    const job = makeJob();
    await q.enqueue(job);

    let drained = false;
    const drainPromise = q.drain(job.questionId).then(() => {
      drained = true;
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(drained).toBe(false); // still "verifying"

    pending.resolve?.(validVerdict);
    await drainPromise;
    expect(drained).toBe(true);
  });

  it('resolves immediately for a question with no submissions at all', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({ repo, redis, jobQueue, verifyAnswer: async () => validVerdict });

    await expect(q.drain('empty-question')).resolves.toBeUndefined();
  });

  it('waits for the database to show every submission has a verdict, not just "queue empty"', async () => {
    // Simulates the restart case: a submission exists in the DB with no
    // verdict yet, and nothing is tracked as "in flight" (as if the
    // server had just restarted). drain() must still not return early.
    const repo = createInMemoryRepo();
    repo._seedSubmission({
      submissionId: 'orphan-1',
      roundId: 'round-1',
      questionId: 'q1',
      playerId: 'player-9',
      raw: 'Mango',
      normalized: 'mango',
      submittedAt: Date.now(),
    });
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({ repo, redis, jobQueue, verifyAnswer: async () => validVerdict });

    let drained = false;
    const drainPromise = q.drain('q1').then(() => {
      drained = true;
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(drained).toBe(false); // orphan-1 has no verdict and isn't queued

    // Once the recovery sweep (or anything else) verifies it, drain should settle.
    await q.recoverySweep('q1');
    await drainPromise;
    expect(drained).toBe(true);
  });
});

describe('createVerificationQueue — recovery sweep', () => {
  it('re-enqueues a submission with no verdict and leaves already-verified ones alone', async () => {
    const repo = createInMemoryRepo();
    repo._seedSubmission({
      submissionId: 'needs-verdict',
      roundId: 'round-1',
      questionId: 'q1',
      playerId: 'player-2',
      raw: 'Banana',
      normalized: 'banana',
      submittedAt: Date.now(),
    });

    let verified: string[] = [];
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: async (job) => {
        verified.push(job.submissionId);
        return validVerdict;
      },
    });

    await q.recoverySweep('q1');
    await q.drain('q1');

    expect(verified).toEqual(['needs-verdict']);
  });

  it('does not re-enqueue a submission that already has a verdict', async () => {
    const repo = createInMemoryRepo();
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    let verifyCalls = 0;
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: async () => {
        verifyCalls++;
        return validVerdict;
      },
    });

    const job = makeJob({ submissionId: 'already-done' });
    await q.enqueue(job);
    await q.drain(job.questionId);
    expect(verifyCalls).toBe(1);

    await q.recoverySweep(job.questionId);
    await q.drain(job.questionId);
    expect(verifyCalls).toBe(1); // unchanged — it already has a verdict
  });

  it('does not double-enqueue a submission that is already in flight', async () => {
    const repo = createInMemoryRepo();
    repo._seedSubmission({
      submissionId: 'slow-one',
      roundId: 'round-1',
      questionId: 'q1',
      playerId: 'player-3',
      raw: 'Grape',
      normalized: 'grape',
      submittedAt: Date.now(),
    });

    let verifyCalls = 0;
    const redis = createFakeRedis();
    const jobQueue = createFakeJobQueue<VerificationJob>();
    const pending: { resolve: ((v: Verdict) => void) | null } = { resolve: null };
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue,
      verifyAnswer: () => {
        verifyCalls++;
        return new Promise<Verdict>((resolve) => {
          pending.resolve = resolve;
        });
      },
    });

    // First sweep starts verifying it (slowly)...
    const sweep1 = q.recoverySweep('q1');
    await new Promise((r) => setTimeout(r, 5));
    // ...a second sweep runs before it finishes.
    const sweep2 = q.recoverySweep('q1');

    await Promise.all([sweep1, sweep2]);
    pending.resolve?.(validVerdict);
    await q.drain('q1');

    expect(verifyCalls).toBe(1);
  });
});
