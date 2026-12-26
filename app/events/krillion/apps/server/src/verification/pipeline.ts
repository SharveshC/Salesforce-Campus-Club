/**
 * The pipeline for one answer: bank -> cache -> AI. The decisions themselves
 * are the pure functions in decide.ts; this file only fetches what they need.
 * Only completed (valid/invalid) verdicts are cached in Redis, never "pending".
 * The AI's "not sure" is remembered in memory for a few minutes so later batches
 * don't pay to ask again; the host's decision is found first, in the bank or the Redis cache.
 */
import { type Answer, type IRepo, K, normalize, type Verdict } from '@krillion/shared';
import { cacheKeyFor } from './cacheKey.js';
import { decideFromAi, decideFromBank, decideFromCache } from './decide.js';
import type { LlmClient } from './llmClient.js';

export interface PipelineRedis {
  hgetall(key: string): Promise<Record<string, string>>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
}

export interface PipelineJobInput {
  questionId: string;
  raw: string;
  normalized: string;
}

function bankFromAnswers(answers: Answer[]): Map<string, string> {
  const bank = new Map<string, string>();
  for (const a of answers) {
    for (const alias of [a.canonical, ...a.aliases]) bank.set(normalize(alias), a.id);
  }
  return bank;
}

const UNSURE_TTL_MS = 10 * 60_000;

export function createVerifyAnswer(deps: { repo: IRepo; redis: PipelineRedis; llm: LlmClient; validatorVersion: string }) {
  const unsure = new Map<string, { verdict: Verdict; until: number }>();

  return async function verifyAnswer(job: PipelineJobInput): Promise<Verdict> {
    let bank = new Map(Object.entries(await deps.redis.hgetall(K.bank(job.questionId))));
    // Redis may have been restarted since the question opened: fall back to the database.
    if (bank.size === 0) bank = bankFromAnswers(await deps.repo.getAnswers(job.questionId));

    const bankVerdict = decideFromBank(job.normalized, bank);
    if (bankVerdict) return bankVerdict;

    const question = await deps.repo.getQuestion(job.questionId);
    const approvedAnswers = await deps.repo.getAnswers(job.questionId); // approved only
    const approvedIds = new Set(approvedAnswers.map((a) => a.id));
    const cacheKey = cacheKeyFor(job.questionId, question.rubricVersion, deps.validatorVersion, job.normalized);

    const cachedRaw = await deps.redis.get(cacheKey);
    const cacheVerdict = decideFromCache(cachedRaw ? (JSON.parse(cachedRaw) as Verdict) : null);
    // A cached answer id can be stale after a database re-seed.
    if (cacheVerdict && (cacheVerdict.answerId === null || approvedIds.has(cacheVerdict.answerId))) return cacheVerdict;

    const known = unsure.get(cacheKey);
    if (known && known.until > Date.now()) return known.verdict;

    const aiOutcome = await deps.llm.verify({
      question,
      approvedAnswers: approvedAnswers.map((a) => ({ id: a.id, canonical: a.canonical })),
      rawAnswer: job.raw,
    });
    const verdict = decideFromAi(aiOutcome, approvedIds);

    if (verdict.status !== 'pending') await deps.redis.set(cacheKey, JSON.stringify(verdict));
    // Not after a timeout or error: the next player with this answer gets another try.
    else if (aiOutcome.kind === 'response') unsure.set(cacheKey, { verdict, until: Date.now() + UNSURE_TTL_MS });
    return verdict;
  };
}
