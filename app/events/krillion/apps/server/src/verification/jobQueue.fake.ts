/** An in-memory JobQueue for tests, with the same behaviour as the pg-boss one. */
import type { JobQueue } from './jobQueue.js';

export function createFakeJobQueue<T>(opts?: { retryLimit?: number; retryDelayMs?: number }): JobQueue<T> {
  const retryLimit = opts?.retryLimit ?? 3;
  const retryDelayMs = opts?.retryDelayMs ?? 1;
  const state = new Map<string, 'open' | 'done'>();
  let jobHandler: ((data: T) => Promise<void>) | null = null;
  let deadHandler: ((data: T) => Promise<void>) | null = null;

  async function run(jobId: string, data: T) {
    for (let attempt = 1; ; attempt++) {
      try {
        await jobHandler?.(data);
        break;
      } catch {
        if (attempt >= retryLimit) {
          await deadHandler?.(data);
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
    state.set(jobId, 'done');
  }

  return {
    onJob(handler) {
      jobHandler = handler;
    },
    onDead(handler) {
      deadHandler = handler;
    },
    async start() {},
    async stop() {},
    async enqueue(jobId, data) {
      const current = state.get(jobId);
      if (current) return current === 'open';
      state.set(jobId, 'open');
      void run(jobId, data);
      return true;
    },
  };
}
