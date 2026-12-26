/**
 * The host review methods: what the host sees, and what approve/reject do.
 * A group that is no longer pending is ignored, so a double click is harmless.
 */
import { type Answer, type ApproveTarget, type IRepo, K, normalize, type PendingGroup, PENDING_LIMIT_EXAMPLES, type Verdict } from '@krillion/shared';
import { cacheKeyFor } from './cacheKey.js';
import { createKeyedLock, type KeyedLock } from './lock.js';

export interface ReviewRedis {
  smembers(key: string): Promise<string[]>;
  srem(key: string, member: string): Promise<unknown>;
  hset(key: string, field: string, value: string): Promise<unknown>;
  set(key: string, value: string): Promise<unknown>;
}

export interface ReviewMethods {
  getPendingGroups(questionId: string): Promise<PendingGroup[]>;
  approve(questionId: string, normalized: string, target: ApproveTarget): Promise<void>;
  reject(questionId: string, normalized: string): Promise<void>;
}

export function createReview(deps: {
  repo: IRepo;
  redis: ReviewRedis;
  validatorVersion: string;
  withLock?: KeyedLock;
  /** Tells the game server the review list shrank, so it can leave REVIEW. */
  onResolved?: (questionId: string) => Promise<void>;
}): ReviewMethods {
  const { repo, redis } = deps;
  const withLock = deps.withLock ?? createKeyedLock();

  async function getPendingGroups(questionId: string): Promise<PendingGroup[]> {
    const [members, submissions, verdicts] = await Promise.all([
      redis.smembers(K.pending(questionId)),
      repo.getSubmissions(questionId),
      repo.getVerdicts(questionId),
    ]);
    const verdictBySubmission = new Map(verdicts.map((v) => [v.submissionId, v.verdict]));

    return members.map((normalized) => {
      const matching = submissions.filter((s) => s.normalized === normalized);
      let suggestedCanonical: string | null = null;
      let confidence = 0;
      for (const s of matching) {
        const verdict = verdictBySubmission.get(s.submissionId);
        if (verdict?.status !== 'pending') continue;
        suggestedCanonical = verdict.suggestedCanonical ?? suggestedCanonical;
        confidence = Math.max(confidence, verdict.confidence);
      }
      return {
        normalized,
        rawExamples: [...new Set(matching.map((s) => s.raw))].slice(0, PENDING_LIMIT_EXAMPLES),
        playerCount: new Set(matching.map((s) => s.playerId)).size,
        suggestedCanonical,
        confidence,
      };
    });
  }

  async function isPending(questionId: string, normalized: string): Promise<boolean> {
    return (await redis.smembers(K.pending(questionId))).includes(normalized);
  }

  async function finalize(questionId: string, normalized: string, verdict: Verdict): Promise<void> {
    for (const s of await repo.getSubmissions(questionId)) {
      if (s.normalized !== normalized) continue;
      await repo.saveVerdict({ submissionId: s.submissionId, verdict });
      await redis.hset(K.verdicts(questionId), s.playerId, JSON.stringify(verdict));
    }
    const question = await repo.getQuestion(questionId);
    await redis.set(cacheKeyFor(questionId, question.rubricVersion, deps.validatorVersion, normalized), JSON.stringify(verdict));
    await redis.srem(K.pending(questionId), normalized);
  }

  /** Runs `decide` if the group is still pending, then notifies the game server. */
  async function resolve(questionId: string, normalized: string, decide: () => Promise<Verdict>): Promise<void> {
    const resolved = await withLock(questionId, async () => {
      if (!(await isPending(questionId, normalized))) return false;
      await finalize(questionId, normalized, await decide());
      return true;
    });
    if (resolved) await deps.onResolved?.(questionId);
  }

  async function approveAnswer(questionId: string, normalized: string, target: ApproveTarget): Promise<Verdict> {
    const approved = await repo.getAnswers(questionId);
    let match: Answer | undefined;
    if ('answerId' in target) {
      match = approved.find((a) => a.id === target.answerId);
      if (!match) throw new Error(`"${target.answerId}" is not an approved answer for this question`);
    } else {
      const wanted = normalize(target.newCanonical);
      if (!wanted) throw new Error('The new answer name is empty');
      match = approved.find((a) => normalize(a.canonical) === wanted); // host typed an existing answer
    }

    const conflict = approved.find((a) => a.id !== match?.id && a.aliases.includes(normalized));
    if (conflict) throw new Error(`"${normalized}" already belongs to the answer "${conflict.canonical}"`);

    if (match) {
      if (!match.aliases.includes(normalized)) await repo.addAlias(match.id, normalized);
    } else if ('newCanonical' in target) {
      match = await repo.addAnswer({
        questionId,
        canonical: target.newCanonical.trim(),
        aliases: [normalized],
        source: 'admin',
        status: 'approved',
      });
    }
    if (!match) throw new Error('No answer to approve');

    await redis.hset(K.bank(questionId), normalized, match.id);
    await redis.hset(K.bank(questionId), normalize(match.canonical), match.id);
    await redis.hset(K.answerMeta(questionId), match.id, match.canonical);
    return { status: 'valid', answerId: match.id, confidence: 1, source: 'admin', suggestedCanonical: null };
  }

  return {
    getPendingGroups,
    approve: (questionId, normalized, target) =>
      resolve(questionId, normalized, () => approveAnswer(questionId, normalized, target)),
    reject: (questionId, normalized) =>
      resolve(questionId, normalized, async () => ({
        status: 'invalid',
        answerId: null,
        confidence: 1,
        source: 'admin',
        suggestedCanonical: null,
      })),
  };
}
