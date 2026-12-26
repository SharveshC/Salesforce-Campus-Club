/** Runs only when DATABASE_URL is set (CI has a Postgres service). */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPgBossJobQueue } from './jobQueue.pgboss.js';

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('pg-boss job queue against real Postgres', () => {
  it('handles a burst quickly, ignores duplicate ids and dead-letters a job that keeps failing', async () => {
    const queue = createPgBossJobQueue<{ n: number }>({
      connectionString: url!,
      queueName: `krillion-test-${randomUUID()}`,
      log: () => {},
    });
    const handled: number[] = [];
    const dead: number[] = [];
    let attempts = 0;
    queue.onJob(async ({ n }) => {
      if (n === -1) {
        attempts++;
        throw new Error('always fails');
      }
      handled.push(n);
    });
    queue.onDead(async ({ n }) => {
      dead.push(n);
    });
    await queue.start();

    const firstId = randomUUID();
    await queue.enqueue(firstId, { n: 0 });
    await queue.enqueue(randomUUID(), { n: -1 });
    await Promise.all(Array.from({ length: 499 }, (_, i) => queue.enqueue(randomUUID(), { n: i + 1 })));

    await expect.poll(() => handled.length, { timeout: 10_000 }).toBe(500);
    await expect.poll(() => dead, { timeout: 15_000 }).toEqual([-1]);
    expect(attempts).toBe(3); // first try + 2 retries

    // A finished id is reported as "will not run again".
    await expect.poll(() => queue.enqueue(firstId, { n: 0 })).toBe(false);
    expect(handled).toHaveLength(500);
    await queue.stop();
  }, 40_000);
});
