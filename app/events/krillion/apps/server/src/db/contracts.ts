import type {
  Answer,
  FinalizedSubmissionRow,
  IRepo,
  Question,
  RoundScoreRow,
  RoundState,
  SubmissionRecord,
  ValidationExample,
  ValidationRules,
  Verdict,
  VerdictRecord,
  VerdictStatus,
} from "@krillion/shared";

export type {
  Answer,
  FinalizedSubmissionRow,
  IRepo,
  Question,
  RoundScoreRow,
  RoundState,
  SubmissionRecord,
  ValidationExample,
  ValidationRules,
  Verdict,
  VerdictRecord,
  VerdictStatus,
};

export interface UnqueuedSubmission {
  submissionId: string;
  roundId: string;
  questionId: string;
  playerId: string;
  raw: string;
  normalized: string;
  submittedAt: number;
}

export type VerificationJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed";

/** Extended helper methods for recovery sweeps, health checks, and shutdown. */
export interface KrillionRepo extends IRepo {
  ensureRound(row: {
    id?: string;
    gameId: string;
    questionId: string;
    state: RoundState;
    startedAt?: number | null;
    endsAt?: number | null;
  }): Promise<{ id: string }>;
  recordVerificationJob(row: {
    submissionId: string;
    questionId: string;
    status: VerificationJobStatus;
    attempts?: number;
    lastError?: string | null;
  }): Promise<void>;
  getUnqueuedSubmissions(questionId?: string): Promise<UnqueuedSubmission[]>;
  getLatestRoundState(
    gameId: string
  ): Promise<{ snapshot: unknown; createdAt: number } | null>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

/** Content file shape matching Contract A11 (content/game.json). */
export interface ContentAnswer {
  canonical: string;
  aliases: string[];
}

export interface ContentQuestion {
  position: number;
  text: string;
  maxPoints: number;
  durationS: number;
  validationRules: ValidationRules;
  rubricVersion: number;
  answers: ContentAnswer[];
}

export interface GameContent {
  gameId: string;
  title: string;
  questions: ContentQuestion[];
}
