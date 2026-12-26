/** One test per problem found when the module met the real game server and database. */
import type { Question } from '@krillion/shared';
import { describe, expect, it, vi } from 'vitest';
import { createVerification } from './index.js';
import { createFakeJobQueue } from './jobQueue.fake.js';
import type { LlmClient } from './llmClient.js';
import { createVerifyAnswer } from './pipeline.js';
import { createVerificationQueue, type VerificationJob } from './queue.js';
import { createInMemoryRepo } from './testSupport/fakeRepo.js';
import { createFakeRedis } from './testSupport/fakeRedis.js';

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
  await repo.createSubmission({ roundId: 'r1', questionId: 'q1', playerId: 'p1', raw: 'Mango', normalized: 'mango', submittedAt: 1 });
  const [sub] = await repo.getSubmissions('q1');
  const job: VerificationJob = { submissionId: 'made-up-by-the-caller', roundId: 'r1', questionId: 'q1', playerId: 'p1', raw: 'Mango', normalized: 'mango' };
  return { repo, redis: createFakeRedis(), sub: sub!, job };
}

const uncertain: LlmClient = {
  verify: async () => ({ kind: 'response', decision: 'UNCERTAIN', matchedAnswerId: null, suggestedCanonical: 'Mango', confidence: 0.6 }),
};

describe('regressions', () => {
  it("saves the verdict under the database's submission id, not the id in the job", async () => {
    const { repo, redis, sub, job } = await setUp();
    const v = createVerification({ redis, repo, env: {}, llm: uncertain, jobQueue: createFakeJobQueue<VerificationJob>() });
    await v.enqueue(job);
    await v.drain('q1');
    expect(repo._getStoredVerdict(sub.submissionId)?.status).toBe('pending');
    expect(repo._getStoredVerdict(job.submissionId)).toBeUndefined();
    await v.close();
  });

  it.each(['approve', 'reject'] as const)('%s tells the game server the review list is empty', async (action) => {
    const { repo, redis, job } = await setUp();
    const v = createVerification({ redis, repo, env: {}, llm: uncertain, jobQueue: createFakeJobQueue<VerificationJob>() });
    const counts: number[] = [];
    v.onPendingChange((_q, count) => counts.push(count));
    await v.enqueue(job);
    await v.drain('q1');
    if (action === 'approve') await v.approve('q1', 'mango', { newCanonical: 'Mango' });
    else await v.reject('q1', 'mango');
    expect(counts).toEqual([1, 0]);
    await v.close();
  });

  it('with no API key, unknown answers go to the host instead of failing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { repo, redis, job } = await setUp();
    const v = createVerification({ redis, repo, env: {}, jobQueue: createFakeJobQueue<VerificationJob>() });
    await v.enqueue(job);
    await v.drain('q1');
    expect(await v.pendingCount('q1')).toBe(1);
    await v.close();
    vi.restoreAllMocks();
  });

  it('asks the AI once about an answer it was unsure of, but tries again after a failure', async () => {
    const { repo, redis } = await setUp();
    const verify = vi.fn<LlmClient['verify']>().mockResolvedValueOnce({ kind: 'timeout' }).mockImplementation(uncertain.verify);
    const run = createVerifyAnswer({ repo, redis, llm: { verify }, validatorVersion: 'v1' });
    const answer = { questionId: 'q1', raw: 'Mango', normalized: 'mango' };
    for (let i = 0; i < 4; i++) expect((await run(answer)).status).toBe('pending');
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it('only notes "queued" once the job is really queued, and ends on "completed"', async () => {
    const { repo, redis, job } = await setUp();
    const statuses: string[] = [];
    const recording = Object.assign(repo, {
      recordVerificationJob: async (row: { status: string }) => void statuses.push(row.status),
    });
    const verifyAnswer = async () => ({ status: 'invalid' as const, answerId: null, confidence: 1, source: 'llm' as const, suggestedCanonical: null });

    const broken = createFakeJobQueue<VerificationJob>();
    broken.enqueue = async () => Promise.reject(new Error('database down'));
    const failing = createVerificationQueue({ repo: recording, redis, jobQueue: broken, verifyAnswer });
    await expect(failing.enqueue(job)).rejects.toThrow('database down');
    expect(statuses).toEqual([]);

    const q = createVerificationQueue({ repo: recording, redis, jobQueue: createFakeJobQueue<VerificationJob>(), verifyAnswer });
    await q.enqueue(job);
    await vi.waitFor(() => expect(statuses.at(-1)).toBe('completed'));
    expect(statuses.slice(statuses.indexOf('running'))).not.toContain('queued');
  });

  it('drain re-queues a submission that was saved but never enqueued', async () => {
    const { repo, redis, sub } = await setUp();
    const q = createVerificationQueue({
      repo,
      redis,
      jobQueue: createFakeJobQueue<VerificationJob>(),
      verifyAnswer: async () => ({ status: 'invalid', answerId: null, confidence: 1, source: 'llm', suggestedCanonical: null }),
      drainPollMs: 1,
      drainRecoveryMs: 5,
    });
    await q.drain('q1');
    expect(repo._getStoredVerdict(sub.submissionId)?.status).toBe('invalid');
  });

  it('drain restores the review list if Redis lost it', async () => {
    const { repo, redis, sub } = await setUp();
    await repo.saveVerdict({ submissionId: sub.submissionId, verdict: { status: 'pending', answerId: null, confidence: 0, source: 'llm', suggestedCanonical: null } });
    const q = createVerificationQueue({ repo, redis, jobQueue: createFakeJobQueue<VerificationJob>(), verifyAnswer: async () => Promise.reject(new Error('unused')) });
    await q.drain('q1');
    expect(await q.pendingCount('q1')).toBe(1);
  });
});
