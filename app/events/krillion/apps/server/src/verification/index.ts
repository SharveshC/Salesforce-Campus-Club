/**
 * Public entry point for the verification module (M3):
 * createVerification({ redis, repo }) implements IVerification (A6).
 *
 * Settings come from the environment (A3): DATABASE_URL, LLM_API_KEY,
 * LLM_MODEL, LLM_TIMEOUT_MS, VALIDATOR_VERSION. With no key or model the game
 * still works: whatever the answer bank doesn't know goes to the host.
 *
 * The queue starts on its own; callers don't have to await `ready`.
 */
import { type IVerification, LLM_CONCURRENCY, LLM_TIMEOUT_MS, normalize, VALIDATOR_VERSION } from '@krillion/shared';
import { cacheKeyFor } from './cacheKey.js';
import { createLlmGate } from './concurrency.js';
import type { JobQueue } from './jobQueue.js';
import { createPgBossJobQueue } from './jobQueue.pgboss.js';
import { createOpenAiLlmClient, type LlmClient } from './llmClient.js';
import { createKeyedLock } from './lock.js';
import { createVerifyAnswer, type PipelineRedis } from './pipeline.js';
import { createVerificationQueue, type QueueRedis, type QueueRepo, type VerificationJob } from './queue.js';
import { createReview, type ReviewRedis } from './review.js';

/** The Redis calls this module uses; both ioredis and M2's RedisLike fit. */
export type VerificationRedis = PipelineRedis & QueueRedis & ReviewRedis;

export interface VerificationDeps {
  redis: VerificationRedis;
  repo: QueueRepo;
  env?: NodeJS.ProcessEnv;
  /** Tests replace these two. */
  jobQueue?: JobQueue<VerificationJob>;
  llm?: LlmClient;
}

export type Verification = IVerification & { ready: Promise<void>; close(): Promise<void> };

function llmFromEnv(env: NodeJS.ProcessEnv): LlmClient {
  const apiKey = env.LLM_API_KEY;
  const model = env.LLM_MODEL;
  if (apiKey && model) {
    return createOpenAiLlmClient({ apiKey, model, timeoutMs: Number(env.LLM_TIMEOUT_MS) || LLM_TIMEOUT_MS });
  }
  console.warn('LLM_API_KEY or LLM_MODEL is not set: unknown answers will go to host review.');
  return { verify: async () => ({ kind: 'error' }) };
}

export function createVerification(deps: VerificationDeps): Verification {
  const env = deps.env ?? process.env;
  const { redis, repo } = deps;
  const validatorVersion = env.VALIDATOR_VERSION || VALIDATOR_VERSION;

  const llm = createLlmGate({
    client: deps.llm ?? llmFromEnv(env),
    concurrency: LLM_CONCURRENCY,
    keyFor: (input) => cacheKeyFor(input.question.id, input.question.rubricVersion, validatorVersion, normalize(input.rawAnswer)),
  });
  const jobQueue =
    deps.jobQueue ??
    createPgBossJobQueue<VerificationJob>({
      connectionString: env.DATABASE_URL || 'postgres://krillion:krillion@localhost:5432/krillion',
      queueName: 'krillion-verification',
    });

  const withLock = createKeyedLock();
  const queue = createVerificationQueue({
    repo,
    redis,
    jobQueue,
    withLock,
    verifyAnswer: createVerifyAnswer({ repo, redis, llm, validatorVersion }),
  });
  const review = createReview({ repo, redis, validatorVersion, withLock, onResolved: queue.notifyPendingChange });

  let starting: Promise<void> | undefined;
  function start(): Promise<void> {
    starting ??= jobQueue.start().then(
      () => {
        queue.startRecoverySweep();
        queue.recoverySweep().catch((err: unknown) => console.error('startup recovery failed', err));
      },
      (err: unknown) => {
        starting = undefined; // try again on the next call
        throw err;
      },
    );
    return starting;
  }
  const ready = start();
  ready.catch((err: unknown) => console.error('verification queue failed to start', err));

  return {
    async enqueue(job) {
      await start();
      await queue.enqueue(job);
    },
    async drain(questionId) {
      await start();
      await queue.drain(questionId);
    },
    pendingCount: queue.pendingCount,
    getPendingGroups: review.getPendingGroups,
    approve: review.approve,
    reject: review.reject,
    onPendingChange: queue.onPendingChange,
    ready,
    async close() {
      queue.stopRecoverySweep();
      await ready.catch(() => {});
      await jobQueue.stop();
    },
  };
}
