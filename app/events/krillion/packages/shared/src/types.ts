export type RoundState =
  | 'LOBBY'
  | 'QUESTION_OPEN'
  | 'LOCKED'
  | 'VERIFYING'
  | 'REVIEW'
  | 'SCORING'
  | 'REVEAL'
  | 'FINISHED';

export interface ValidationExample {
  answer: string;
  valid: boolean;
  explanation?: string;
}

export interface ValidationRules {
  instructions: string;
  acceptanceCriteria: string[];
  rejectedExamples: string[];
  examples: ValidationExample[];
}

export interface Question {
  id: string;
  gameId: string;
  position: number;
  text: string;
  maxPoints: number;
  durationS: number;
  validationRules: ValidationRules;
  rubricVersion: number;
}

export type AnswerSource = 'admin' | 'llm';
export type AnswerStatus = 'approved' | 'pending' | 'rejected';

export interface Answer {
  id: string;
  questionId: string;
  canonical: string;
  source: AnswerSource;
  status: AnswerStatus;
  aliases: string[];
}

export type VerdictStatus = 'valid' | 'invalid' | 'pending';
export type VerdictSource = 'bank' | 'fuzzy' | 'cache' | 'llm' | 'admin';

export interface Verdict {
  status: VerdictStatus;
  answerId: string | null;
  confidence: number;
  source: VerdictSource;
  suggestedCanonical: string | null;
}

export interface StoredSubmission {
  raw: string;
  normalized: string;
  submittedAt: number;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  score: number;
  rank: number;
}

export interface PendingGroup {
  normalized: string;
  rawExamples: string[];
  playerCount: number;
  suggestedCanonical: string | null;
  confidence: number;
}

export interface RevealDistributionItem {
  canonical: string;
  count: number;
}

export interface RevealPayload {
  questionId: string;
  yourRaw: string | null;
  yourCanonical: string | null;
  valid: boolean;
  matchedCount: number;
  validTotal: number;
  points: number;
  totalScore: number;
  distribution: RevealDistributionItem[];
}

export interface RoundManagerState {
  state: RoundState;
  questionIndex: number;
  endsAt: number | null;
  paused: boolean;
}

export interface IRoundManager {
  getState(): Promise<RoundManagerState>;
  startQuestion(): Promise<void>;
  lockNow(): Promise<void>;
  forceContinue(): Promise<void>;
  reveal(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  skipQuestion(): Promise<void>;
  onStateChange(cb: (s: RoundState) => void): void;
}

export interface VerificationJob {
  submissionId: string;
  roundId: string;
  questionId: string;
  playerId: string;
  raw: string;
  normalized: string;
}

export type ApproveTarget = { answerId: string } | { newCanonical: string };

export interface IVerification {
  enqueue(job: VerificationJob): Promise<void>;
  drain(questionId: string): Promise<void>;
  pendingCount(questionId: string): Promise<number>;
  getPendingGroups(questionId: string): Promise<PendingGroup[]>;
  approve(questionId: string, normalized: string, target: ApproveTarget): Promise<void>;
  reject(questionId: string, normalized: string): Promise<void>;
  onPendingChange(cb: (questionId: string, count: number) => void): void;
}

export interface SubmissionRecord {
  submissionId: string;
  roundId: string;
  playerId: string;
  raw: string;
  normalized: string;
  submittedAt: number;
}

export interface VerdictRecord {
  submissionId: string;
  playerId: string;
  verdict: Verdict;
}

export interface RoundScoreRow {
  playerId: string;
  points: number;
  totalScore: number;
  rank: number;
}

export interface FinalizedSubmissionRow {
  roundId: string;
  questionId: string;
  playerId: string;
  raw: string;
  normalized: string;
  answerId: string | null;
  verdict: VerdictStatus;
  score: number;
  submittedAt: number;
}

export interface IRepo {
  getGame(gameId: string): Promise<{ id: string; title: string }>;
  getQuestions(gameId: string): Promise<Question[]>;
  getQuestion(questionId: string): Promise<Question>;
  getAnswers(questionId: string): Promise<Answer[]>;
  addAnswer(a: {
    questionId: string;
    canonical: string;
    aliases: string[];
    source: AnswerSource;
    status: 'approved' | 'pending';
  }): Promise<Answer>;
  addAlias(answerId: string, aliasNormalized: string): Promise<void>;
  upsertPlayer(p: { id: string; displayName: string }): Promise<void>;
  createSubmission(row: {
    roundId: string;
    questionId: string;
    playerId: string;
    raw: string;
    normalized: string;
    submittedAt: number;
  }): Promise<'created' | 'duplicate'>;
  saveVerdict(row: { submissionId: string; verdict: Verdict }): Promise<void>;
  getSubmissions(questionId: string): Promise<SubmissionRecord[]>;
  getVerdicts(questionId: string): Promise<VerdictRecord[]>;
  saveRoundScores(roundId: string, rows: RoundScoreRow[]): Promise<void>;
  saveSubmissions(rows: FinalizedSubmissionRow[]): Promise<void>;
  saveRoundState(gameId: string, snapshot: unknown): Promise<void>;
}
