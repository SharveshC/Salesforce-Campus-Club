/**
 * The real, PostgreSQL-backed JobQueue (pg-boss).
 *
 * Speed: pg-boss polls, and each poll takes one batch. Several workers taking
 * large batches, with the jobs in a batch run in parallel, keeps a burst of
 * 500 answers from being handled one per poll. A slow AI call only holds up
 * its own worker's batch. The AI limit itself is in concurrency.ts.
 */
import PgBoss from 'pg-boss';
import type { JobQueue } from './jobQueue.js';

export function createPgBossJobQueue<T extends object>(opts: {
  connectionString: string;
  queueName: string;
  retryLimit?: number;
  retryDelaySeconds?: number;
  workers?: number;
  batchSize?: number;
  log?: (message: string, err?: unknown) => void;
}): JobQueue<T> {
  const log = opts.log ?? ((message: string, err?: unknown) => console.error(message, err));
  const boss = new PgBoss(opts.connectionString);
  // Without a listener, one dropped database connection would crash the whole game server.
  boss.on('error', (err) => log('verification queue error', err));

  const deadLetter = `${opts.queueName}.dead`;
  const retryLimit = opts.retryLimit ?? 2;
  const retryDelay = opts.retryDelaySeconds ?? 1;
  const running = new Set<string>();

  let jobHandler: ((data: T) => Promise<void>) | null = null;
  let deadHandler: ((data: T) => Promise<void>) | null = null;

  async function listen(queue: string, handler: (data: T) => Promise<void>) {
    const options = { batchSize: opts.batchSize ?? 20, pollingIntervalSeconds: 0.5 };
    await boss.work<T>(queue, options, async (jobs) => {
      await Promise.all(
        jobs.map(async (job) => {
          running.add(job.id);
          try {
            await handler(job.data);
          } catch (err) {
            // Fail only this job; throwing would fail the whole batch.
            log('verification job failed', err);
            await boss.fail(queue, job.id, { message: err instanceof Error ? err.message : String(err) });
          } finally {
            running.delete(job.id);
          }
        }),
      );
    });
  }

  return {
    onJob(handler) {
      jobHandler = handler;
    },
    onDead(handler) {
      deadHandler = handler;
    },

    async start() {
      await boss.start();
      // The dead-letter queue has to exist before a queue can point at it.
      await boss.createQueue(deadLetter, { name: deadLetter });
      await boss.createQueue(opts.queueName, {
        name: opts.queueName,
        retryLimit,
        retryDelay,
        retryBackoff: true,
        expireInSeconds: 120,
        deadLetter,
      });
      for (let i = 0; i < (opts.workers ?? 5); i++) {
        if (jobHandler) await listen(opts.queueName, jobHandler);
      }
      if (deadHandler) await listen(deadLetter, deadHandler);
    },

    async stop() {
      await boss.stop({ graceful: true, timeout: 5000 });
    },

    async enqueue(jobId, data) {
      // The explicit id is the idempotency key: a second insert returns null.
      const inserted = await boss.send(opts.queueName, data, {
        id: jobId,
        retryLimit,
        retryDelay,
        retryBackoff: true,
        expireInSeconds: 120,
      });
      if (inserted) return true;
      const existing = await boss.getJobById(opts.queueName, jobId);
      // "active" but not running here means the server died mid-job.
      return existing?.state === 'created' || existing?.state === 'retry' || running.has(jobId);
    },
  };
}
