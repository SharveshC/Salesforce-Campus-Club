/**
 * The durable queue: enqueue, drain, pendingCount, onPendingChange and the
 * recovery sweep. In plain words:
 *
 * - enqueue() puts one answer in line. It promises the job is saved, not that
 *   it has been checked.
 * - A worker checks each answer (pipeline.ts) and writes the verdict: database
 *   first, then Redis, then the review list if a human is needed.
 * - A job that keeps failing becomes "pending" for the host. It is never
 *   silently marked wrong.
 * - drain(q) waits until every saved submission has a verdict. If one is
 *   missing for a while (server restarted, enqueue failed), it re-queues it.
 */
import { type IRepo, K, type Verdict, type VerificationJob } from '@krillion/shared';
import type { KrillionRepo, VerificationJobStatus } from '../db/contracts.js';
import type { JobQueue } from './jobQueue.js';
import { createKeyedLock, type KeyedLock } from './lock.js';

export type { VerificationJob };

export interface QueueRedis {
  hget(key: string, field: string): Promise<string | null>;
  hset(key: string, field: string, value: string): Promise<unknown>;
  sadd(key: string, member: string): Promise<unknown>;
  scard(key: string): Promise<number>;
}

/** M6's repo has two extra recovery helpers; plain IRepo works without them. */
export type QueueRepo = IRepo & Partial<Pick<KrillionRepo, 'recordVerificationJob' | 'getUnqueuedSubmissions'>>;

export interface VerificationQueue {
  enqueue(job: VerificationJob): Promise<void>;
  drain(questionId: string): Promise<void>;
  pendingCount(questionId: string): Promise<number>;
  onPendingChange(cb: (questionId: string, count: number) => void): void;
  notifyPendingChange(questionId: string): Promise<void>;
  /** Re-queues submissions that have no verdict. Without a question id it needs M6's repo. */
  recoverySweep(questionId?: string): Promise<void>;
  startRecoverySweep(intervalMs?: number): void;
  stopRecoverySweep(): void;
}

export function createVerificationQueue(deps: {
  repo: QueueRepo;
  redis: QueueRedis;
  jobQueue: JobQueue<VerificationJob>;
  verifyAnswer: (job: VerificationJob) => Promise<Verdict>;
  withLock?: KeyedLock;
  drainPollMs?: number;
  drainRecoveryMs?: number;
  log?: (message: string, err?: unknown) => void;
}): VerificationQueue {
  const { repo, redis } = deps;
  const withLock = deps.withLock ?? createKeyedLock();
  const log = deps.log ?? ((message: string, err?: unknown) => console.error(message, err));
  const listeners: ((questionId: string, count: number) => void)[] = [];
  const running = new Map<string, number>(); // questionId -> jobs being written right now
  const started = new Set<string>(); // submission ids a worker here has already picked up

  // The durable submission id comes from the database (M6 generates it), so it
  // is looked up by (round, player) instead of trusting the id in the job.
  const submissionIds = new Map<string, string>();
  const loading = new Map<string, Promise<void>>();
  const playerKey = (job: { roundId: string; playerId: string }) => `${job.roundId}:${job.playerId}`;

  function loadIds(questionId: string): Promise<void> {
    let load = loading.get(questionId);
    if (!load) {
      load = repo
        .getSubmissions(questionId)
        .then((subs) => {
          for (const s of subs) submissionIds.set(playerKey(s), s.submissionId);
        })
        .finally(() => loading.delete(questionId));
      loading.set(questionId, load);
    }
    return load;
  }

  async function withDurableId(job: VerificationJob): Promise<VerificationJob> {
    // Two tries: a load already in progress may have started before this row was inserted.
    for (let i = 0; i < 2 && !submissionIds.has(playerKey(job)); i++) await loadIds(job.questionId);
    const submissionId = submissionIds.get(playerKey(job));
    return submissionId ? { ...job, submissionId } : job;
  }

  async function record(job: VerificationJob, status: VerificationJobStatus, lastError?: string) {
    try {
      await repo.recordVerificationJob?.({
        submissionId: job.submissionId,
        questionId: job.questionId,
        status,
        lastError: lastError ?? null,
      });
    } catch (err) {
      log('could not record verification job status', err); // bookkeeping only
    }
  }

  async function savedVerdict(job: VerificationJob): Promise<Verdict | undefined> {
    const verdicts = await repo.getVerdicts(job.questionId);
    return verdicts.find((v) => v.submissionId === job.submissionId)?.verdict;
  }

  /** A retried job must never overwrite what the host decided. */
  async function hostDecided(job: VerificationJob): Promise<boolean> {
    const hot = await redis.hget(K.verdicts(job.questionId), job.playerId);
    if (!hot || (JSON.parse(hot) as Verdict).source !== 'admin') return false;
    return (await savedVerdict(job))?.source === 'admin';
  }

  async function notifyPendingChange(questionId: string): Promise<void> {
    const count = await redis.scard(K.pending(questionId));
    for (const cb of listeners) cb(questionId, count);
  }

  async function writeVerdict(job: VerificationJob, verdict: Verdict): Promise<void> {
    const addedToReview = await withLock(job.questionId, async () => {
      if (await hostDecided(job)) return false;
      await repo.saveVerdict({ submissionId: job.submissionId, verdict });
      await redis.hset(K.verdicts(job.questionId), job.playerId, JSON.stringify(verdict));
      if (verdict.status !== 'pending') return false;
      await redis.sadd(K.pending(job.questionId), job.normalized);
      return true;
    });
    if (addedToReview) await notifyPendingChange(job.questionId);
  }

  async function tracked(job: VerificationJob, task: () => Promise<void>) {
    running.set(job.questionId, (running.get(job.questionId) ?? 0) + 1);
    try {
      await task();
    } finally {
      running.set(job.questionId, (running.get(job.questionId) ?? 1) - 1);
    }
  }

  const processJob = (job: VerificationJob) =>
    tracked(job, async () => {
      started.add(job.submissionId);
      await record(job, 'running');
      try {
        await writeVerdict(job, await deps.verifyAnswer(job));
        await record(job, 'completed');
      } catch (err) {
        await record(job, 'failed', err instanceof Error ? err.message : String(err));
        throw err; // the queue retries
      }
    });

  deps.jobQueue.onJob(processJob);
  deps.jobQueue.onDead((job) =>
    tracked(job, async () => {
      await writeVerdict(job, { status: 'pending', answerId: null, confidence: 0, source: 'llm', suggestedCanonical: null });
      await record(job, 'completed');
    }),
  );

  async function enqueue(job: VerificationJob): Promise<void> {
    const durable = await withDurableId(job);
    // Queue first, note it second: a "queued" row with no job would hide the answer from the recovery sweep.
    if (await deps.jobQueue.enqueue(durable.submissionId, durable)) {
      // A fast worker may already be on it. Don't put its status back to "queued".
      if (!started.has(durable.submissionId)) await record(durable, 'queued');
      return;
    }
    // The queue is finished with this id. Run it here only if no verdict was saved.
    if (!(await savedVerdict(durable))) await processJob(durable);
  }

  async function unverified(questionId: string): Promise<VerificationJob[]> {
    const [subs, verdicts] = await Promise.all([repo.getSubmissions(questionId), repo.getVerdicts(questionId)]);
    const done = new Set(verdicts.map((v) => v.submissionId));
    return subs
      .filter((s) => !done.has(s.submissionId))
      .map((s) => ({
        submissionId: s.submissionId,
        roundId: s.roundId,
        questionId,
        playerId: s.playerId,
        raw: s.raw,
        normalized: s.normalized,
      }));
  }

  async function recoverySweep(questionId?: string): Promise<void> {
    const jobs = questionId ? await unverified(questionId) : ((await repo.getUnqueuedSubmissions?.()) ?? []);
    for (const job of jobs) await enqueue(job);
  }

  /** Repairs the review list from the database (crash between the two writes, or Redis restart). */
  async function reconcilePending(questionId: string): Promise<void> {
    const changed = await withLock(questionId, async () => {
      const [subs, verdicts] = await Promise.all([repo.getSubmissions(questionId), repo.getVerdicts(questionId)]);
      const pending = new Set(verdicts.filter((v) => v.verdict.status === 'pending').map((v) => v.submissionId));
      const before = await redis.scard(K.pending(questionId));
      for (const s of subs) {
        if (pending.has(s.submissionId)) await redis.sadd(K.pending(questionId), s.normalized);
      }
      return (await redis.scard(K.pending(questionId))) !== before;
    });
    if (changed) await notifyPendingChange(questionId);
  }

  async function drain(questionId: string): Promise<void> {
    let lastRecovery = Date.now();
    for (;;) {
      const missing = await unverified(questionId);
      if (missing.length === 0 && !running.get(questionId)) return reconcilePending(questionId);
      if (missing.length > 0 && Date.now() - lastRecovery >= (deps.drainRecoveryMs ?? 3000)) {
        for (const job of missing) await enqueue(job);
        lastRecovery = Date.now();
      }
      await new Promise((resolve) => setTimeout(resolve, deps.drainPollMs ?? 100));
    }
  }

  let sweepTimer: ReturnType<typeof setInterval> | undefined;
  function stopRecoverySweep() {
    clearInterval(sweepTimer);
  }

  return {
    enqueue,
    drain,
    pendingCount: (questionId) => redis.scard(K.pending(questionId)),
    onPendingChange: (cb) => {
      listeners.push(cb);
    },
    notifyPendingChange,
    recoverySweep,
    startRecoverySweep(intervalMs = 30_000) {
      stopRecoverySweep();
      sweepTimer = setInterval(() => {
        recoverySweep().catch((err: unknown) => log('recovery sweep failed', err));
      }, intervalMs);
      sweepTimer.unref();
    },
    stopRecoverySweep,
  };
}
