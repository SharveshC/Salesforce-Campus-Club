import {
  computeRoundScores,
  type IRepo,
  type LeaderboardEntry,
  type Question,
  type VerdictStatus,
} from '@krillion/shared';

export interface ScoredSubmission {
  playerId: string;
  raw: string;
  normalized: string;
  submittedAt: number;
  answerId: string | null;
  verdict: VerdictStatus;
  score: number;
}

export interface ScoredQuestion {
  byPlayer: Map<string, ScoredSubmission>;
  pointsByPlayer: Record<string, number>;
  countByAnswer: Record<string, number>;
  validTotal: number;
}

// Scores one question purely from durable submissions and verdicts, so it gives the same result on every retry.
export async function scoreQuestion(repo: IRepo, question: Question, roundId: string): Promise<ScoredQuestion> {
  const [subs, verdicts] = await Promise.all([repo.getSubmissions(question.id), repo.getVerdicts(question.id)]);
  const verdictBySub = new Map(verdicts.map((v) => [v.submissionId, v.verdict]));
  const validAnswerIdByPlayer: Record<string, string | null> = {};
  const rows = subs
    .filter((s) => s.roundId === roundId)
    .map((s) => {
      const verdict = verdictBySub.get(s.submissionId);
      const answerId = verdict?.status === 'valid' ? verdict.answerId : null;
      validAnswerIdByPlayer[s.playerId] = answerId;
      return { playerId: s.playerId, raw: s.raw, normalized: s.normalized, submittedAt: s.submittedAt, answerId, verdict: verdict?.status ?? 'pending' };
    });
  const { pointsByPlayer, countByAnswer, validTotal } = computeRoundScores({ maxPoints: question.maxPoints, validAnswerIdByPlayer });
  const byPlayer = new Map(rows.map((r) => [r.playerId, { ...r, score: pointsByPlayer[r.playerId] ?? 0 }]));
  return { byPlayer, pointsByPlayer, countByAnswer, validTotal };
}

// Same order as Redis ZREVRANGE (score desc, then member desc) so ranks match the leaderboard.
export function rankTotals(totals: Record<string, number>): Omit<LeaderboardEntry, 'name'>[] {
  return Object.entries(totals)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([playerId, score], i) => ({ playerId, score, rank: i + 1 }));
}

export function buildDistribution(
  countByAnswer: Record<string, number>,
  canonicalById: Record<string, string>,
): { canonical: string; count: number }[] {
  return Object.entries(countByAnswer)
    .map(([id, count]) => ({ canonical: canonicalById[id] ?? id, count }))
    .sort((a, b) => b.count - a.count || a.canonical.localeCompare(b.canonical))
    .slice(0, 10);
}
