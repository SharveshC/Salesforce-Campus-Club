/**
 * Local TypeScript mirror of the KRILLION Part A shared contract
 * (see `app/events/krillion/krillion-team-plan-corrected.md`).
 *
 * `packages/shared` is owned by M1 and currently contains placeholders.
 * Do NOT modify `packages/shared` from M4. Once M1 publishes `@krillion/shared`,
 * replace imports from this file with `@krillion/shared`.
 *
 * Fields marked `[M1 alignment]` represent underwater UI payload fields
 * supplied by the server (depth / rarity tier). The frontend NEVER computes
 * official rarity, points, or depth independently.
 */

export const GAME_LIMITS = {
  JOIN_NAME_MIN: 2,
  JOIN_NAME_MAX: 20,
  MAX_ANSWER_LEN: 60,
} as const;

export type RoundState =
  | "LOBBY"
  | "QUESTION_OPEN"
  | "LOCKED"
  | "VERIFYING"
  | "REVIEW"
  | "SCORING"
  | "REVEAL"
  | "FINISHED";

/**
 * Server-supplied rarity tier for a revealed answer.
 * Visual presentation only — never derived on the client.
 */
export type RarityTier =
  | "common"
  | "uncommon"
  | "rare"
  | "epic"
  | "legendary"
  | "invalid"
  | "none";

export type ConnectionStatus =
  | "unconfigured"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "kicked"
  | "unauthorized"
  | "mock";

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  score: number;
  rank: number;
  /** [M1 alignment] Server-provided depth in meters (optional until M1 adds it). */
  depth?: number;
}

export interface DistributionEntry {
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
  distribution: DistributionEntry[];
  /** [M1 alignment] Server-provided rarity tier. */
  rarityTier?: RarityTier;
  /** [M1 alignment] Server-provided total player depth in meters after this round. */
  depth?: number;
  /** [M1 alignment] Server-provided depth gained this round in meters. */
  depthDelta?: number;
}

export interface ActiveQuestionSnapshot {
  id: string;
  text: string;
  maxPoints: number;
  endsAt: number;
}

export interface StateSnapshotPayload {
  state: RoundState;
  serverNow: number;
  questionIndex: number;
  totalQuestions: number;
  question: ActiveQuestionSnapshot | null;
  paused: boolean;
  remainingMs: number | null;
  answered: boolean;
  myAnswer: string | null;
  myTotalScore: number;
  reveal: RevealPayload | null;
  /** [M1 alignment] Server-provided player count in lobby/room. */
  playerCount?: number;
  /** [M1 alignment] Server-provided current depth in meters. */
  myDepth?: number;
  /** [M1 alignment] Optional leaderboard included on snapshot. */
  leaderboard?: LeaderboardPayload | null;
}

export interface QuestionOpenPayload {
  questionId: string;
  text: string;
  maxPoints: number;
  endsAt: number;
  serverNow: number;
  index: number;
  total: number;
}

export type AnswerRejectReason = "late" | "duplicate" | "invalid" | "closed";

export interface AnswerAckPayload {
  questionId: string;
  accepted: boolean;
  reason?: AnswerRejectReason;
}

export interface RoundLockedPayload {
  questionId: string;
}

export interface RoundVerifyingPayload {
  questionId: string;
}

export interface LeaderboardPayload {
  top: LeaderboardEntry[];
  me: LeaderboardEntry | null;
}

export interface ErrorFatalPayload {
  code: "kicked" | "unauthorized";
}

export interface AnswerSubmitPayload {
  questionId: string;
  text: string;
}

export interface JoinRequestBody {
  code: string;
  name: string;
}

export interface JoinResponseBody {
  token: string;
  playerId: string;
  name: string;
}

export interface PlayerSession {
  token: string;
  playerId: string;
  name: string;
  gameCode: string;
  isMock?: boolean;
}

/**
 * Exact Socket.IO event names from Part A9.
 * Mirror of `EV` in `@krillion/shared`.
 */
export const EV = {
  STATE_SNAPSHOT: "state:snapshot",
  QUESTION_OPEN: "question:open",
  ANSWER_ACK: "answer:ack",
  ROUND_LOCKED: "round:locked",
  ROUND_VERIFYING: "round:verifying",
  ROUND_REVEAL: "round:reveal",
  LEADERBOARD_UPDATE: "leaderboard:update",
  GAME_FINISHED: "game:finished",
  ERROR_FATAL: "error:fatal",
  ANSWER_SUBMIT: "answer:submit",
  STATE_RESYNC: "state:resync",
} as const;

export interface ServerToClientEvents {
  "state:snapshot": (payload: StateSnapshotPayload) => void;
  "question:open": (payload: QuestionOpenPayload) => void;
  "answer:ack": (payload: AnswerAckPayload) => void;
  "round:locked": (payload: RoundLockedPayload) => void;
  "round:verifying": (payload: RoundVerifyingPayload) => void;
  "round:reveal": (payload: RevealPayload) => void;
  "leaderboard:update": (payload: LeaderboardPayload) => void;
  "game:finished": (payload: LeaderboardPayload) => void;
  "error:fatal": (payload: ErrorFatalPayload) => void;
}

export interface ClientToServerEvents {
  "answer:submit": (payload: AnswerSubmitPayload) => void;
  "state:resync": () => void;
}
