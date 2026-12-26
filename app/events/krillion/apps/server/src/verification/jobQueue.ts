/**
 * A tiny durable-job-queue abstraction, so queue.ts doesn't care whether it is
 * talking to pg-boss (Postgres) or the in-memory fake used in tests.
 *
 * `enqueue(jobId, data)` is idempotent on jobId. It resolves to true when the
 * job is waiting or running, and false when the queue already finished with
 * that id and will never run it again (the caller must then handle it).
 *
 * `onJob` is the worker, retried by the queue on failure. `onDead` runs after
 * the retries are used up.
 */
export interface JobQueue<T> {
  enqueue(jobId: string, data: T): Promise<boolean>;
  onJob(handler: (data: T) => Promise<void>): void;
  onDead(handler: (data: T) => Promise<void>): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}
