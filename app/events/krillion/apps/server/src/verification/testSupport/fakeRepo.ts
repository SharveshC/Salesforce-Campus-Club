/**
 * An in-memory IRepo for tests, per the setup instructions ("Build fakes
 * for testing: an in-memory IRepo..."). No Postgres needed. M6's real
 * repo.ts must honor the exact same IRepo signatures (A6).
 */
import { Answer, IRepo, Question, Verdict } from '@krillion/shared';

interface SubmissionRow {
  submissionId: string;
  roundId: string;
  questionId: string;
  playerId: string;
  raw: string;
  normalized: string;
  submittedAt: number;
}

export interface InMemoryRepo extends IRepo {
  /** Test helper: insert a submission directly, bypassing createSubmission
   * (e.g. to simulate "this submission exists but has no verdict yet",
   * for recovery-sweep tests). Not part of IRepo. */
  _seedSubmission(row: SubmissionRow): void;
  /** Test helper: read back what saveVerdict() has stored. Not part of IRepo. */
  _getStoredVerdict(submissionId: string): Verdict | undefined;
}

export function createInMemoryRepo(seed?: { game?: { id: string; title: string }; questions?: Question[]; answers?: Answer[] }): InMemoryRepo {
  const game = seed?.game ?? { id: 'main', title: 'Test Game' };
  const questions = new Map<string, Question>((seed?.questions ?? []).map((q) => [q.id, q]));
  const answers = new Map<string, Answer>((seed?.answers ?? []).map((a) => [a.id, a]));
  const submissions = new Map<string, SubmissionRow>();
  const submissionKeys = new Set<string>(); // `${roundId}:${playerId}` -> enforce one-answer-per-player
  const verdicts = new Map<string, Verdict>(); // by submissionId
  let nextAnswerId = 1;

  return {
    async getGame() {
      return game;
    },
    async getQuestions() {
      return [...questions.values()].sort((a, b) => a.position - b.position);
    },
    async getQuestion(questionId) {
      const q = questions.get(questionId);
      if (!q) throw new Error(`unknown question ${questionId}`);
      return q;
    },
    async getAnswers(questionId) {
      return [...answers.values()].filter((a) => a.questionId === questionId && a.status === 'approved');
    },
    async addAnswer(a) {
      const answer: Answer = {
        id: `answer-${nextAnswerId++}`,
        questionId: a.questionId,
        canonical: a.canonical,
        source: a.source,
        status: a.status,
        aliases: a.aliases,
      };
      answers.set(answer.id, answer);
      return answer;
    },
    async addAlias(answerId, aliasNormalized) {
      const answer = answers.get(answerId);
      if (!answer) throw new Error(`unknown answer ${answerId}`);
      if (!answer.aliases.includes(aliasNormalized)) answer.aliases.push(aliasNormalized);
    },
    async upsertPlayer() {
      // not needed by M3's tests; no-op
    },
    async createSubmission(row) {
      const key = `${row.roundId}:${row.playerId}`;
      if (submissionKeys.has(key)) return 'duplicate';
      submissionKeys.add(key);
      const submissionId = `sub-${submissions.size + 1}`;
      submissions.set(submissionId, { submissionId, ...row });
      return 'created';
    },
    async saveVerdict(row) {
      verdicts.set(row.submissionId, row.verdict);
    },
    async getSubmissions(questionId) {
      return [...submissions.values()].filter((s) => s.questionId === questionId);
    },
    async getVerdicts(questionId) {
      const rows: { submissionId: string; playerId: string; verdict: Verdict }[] = [];
      for (const sub of submissions.values()) {
        if (sub.questionId !== questionId) continue;
        const verdict = verdicts.get(sub.submissionId);
        if (verdict) rows.push({ submissionId: sub.submissionId, playerId: sub.playerId, verdict });
      }
      return rows;
    },
    async saveRoundScores() {
      // not needed by M3's tests; no-op
    },
    async saveSubmissions() {
      // not needed by M3's tests; no-op
    },
    async saveRoundState() {
      // not needed by M3's tests; no-op
    },

    _seedSubmission(row) {
      submissions.set(row.submissionId, row);
      submissionKeys.add(`${row.roundId}:${row.playerId}`);
    },
    _getStoredVerdict(submissionId) {
      return verdicts.get(submissionId);
    },
  };
}
