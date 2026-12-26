/**
 * Local copy of the admin part of the Krillion contract (Part A4 and A9 of the team plan).
 * The website cannot import `@krillion/shared` yet, because it is built with npm outside the pnpm workspace.
 * Keep this in step with `packages/shared/src/schemas.ts` and `events.ts`.
 */

export type RoundState =
  | "LOBBY"
  | "QUESTION_OPEN"
  | "LOCKED"
  | "VERIFYING"
  | "REVIEW"
  | "SCORING"
  | "REVEAL"
  | "FINISHED";

/** The fields of the shared `Question` that the host page shows. */
export interface HostQuestion {
  id: string;
  text: string;
  maxPoints: number;
  durationS: number;
}

export interface AdminState {
  state: RoundState;
  serverNow: number;
  questionIndex: number;
  totalQuestions: number;
  endsAt: number | null;
  paused: boolean;
  remainingMs: number | null;
  question: HostQuestion | null;
}

export interface AdminCounts {
  questionId: string | null;
  answered: number;
  connected: number;
}

export interface AdminPending {
  questionId: string;
  count: number;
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

export interface AnswerOption {
  id: string;
  canonical: string;
}

export interface AdminServerEvents {
  "admin:state": AdminState;
  "admin:counts": AdminCounts;
  "admin:pending": AdminPending;
  "admin:leaderboard": { top: LeaderboardEntry[] };
}

export type RoundCommand =
  | "round:start"
  | "round:lock"
  | "round:forceContinue"
  | "round:pause"
  | "round:resume"
  | "round:skip";

export type ReviewTarget = { answerId: string } | { newCanonical: string };

/** Payload and ack data of every command the host can send. */
export interface AdminCommands extends Record<RoundCommand, { payload: undefined; data: undefined }> {
  "review:list": { payload: { questionId: string }; data: PendingGroup[] };
  "review:answers": { payload: { questionId: string }; data: AnswerOption[] };
  "review:approve": { payload: { questionId: string; normalized: string } & ReviewTarget; data: undefined };
  "review:reject": { payload: { questionId: string; normalized: string }; data: undefined };
}

export interface Ack<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export const MAX_ANSWER_LEN = 60;

/** Answers can be reviewed in these states. Later, scores are final. */
export const REVIEWABLE: readonly RoundState[] = ["QUESTION_OPEN", "LOCKED", "VERIFYING", "REVIEW"];
