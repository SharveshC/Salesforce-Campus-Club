import type { PendingGroup, RevealPayload } from './types.js';
import type {
  AdminCountsPayload,
  AdminLeaderboardPayload,
  AdminPendingPayload,
  AdminStatePayload,
  AnswerAckPayload,
  AnswerSubmitPayload,
  ErrorFatalPayload,
  GameFinishedPayload,
  LeaderboardUpdatePayload,
  QuestionOpenPayload,
  ReviewApprovePayload,
  ReviewListPayload,
  ReviewRejectPayload,
  RoundLockedPayload,
  RoundVerifyingPayload,
  StateSnapshotPayload,
} from './schemas.js';

export const EV = {
  // Player server -> client
  STATE_SNAPSHOT: 'state:snapshot',
  QUESTION_OPEN: 'question:open',
  ANSWER_ACK: 'answer:ack',
  ROUND_LOCKED: 'round:locked',
  ROUND_VERIFYING: 'round:verifying',
  ROUND_REVEAL: 'round:reveal',
  LEADERBOARD_UPDATE: 'leaderboard:update',
  GAME_FINISHED: 'game:finished',
  ERROR_FATAL: 'error:fatal',

  // Player client -> server
  ANSWER_SUBMIT: 'answer:submit',
  STATE_RESYNC: 'state:resync',

  // Admin client -> server
  ROUND_START: 'round:start',
  ROUND_LOCK: 'round:lock',
  ROUND_FORCE_CONTINUE: 'round:forceContinue',
  ROUND_PAUSE: 'round:pause',
  ROUND_RESUME: 'round:resume',
  ROUND_SKIP: 'round:skip',
  REVIEW_LIST: 'review:list',
  REVIEW_APPROVE: 'review:approve',
  REVIEW_REJECT: 'review:reject',

  // Admin server -> client
  ADMIN_STATE: 'admin:state',
  ADMIN_COUNTS: 'admin:counts',
  ADMIN_PENDING: 'admin:pending',
  ADMIN_LEADERBOARD: 'admin:leaderboard',
} as const;

export type EventName = (typeof EV)[keyof typeof EV];

export interface AdminAck {
  ok: boolean;
  error?: string;
}

export interface AdminDataAck<T> extends AdminAck {
  data?: T;
}

export interface ServerToClientEvents {
  'state:snapshot': (payload: StateSnapshotPayload) => void;
  'question:open': (payload: QuestionOpenPayload) => void;
  'answer:ack': (payload: AnswerAckPayload) => void;
  'round:locked': (payload: RoundLockedPayload) => void;
  'round:verifying': (payload: RoundVerifyingPayload) => void;
  'round:reveal': (payload: RevealPayload) => void;
  'leaderboard:update': (payload: LeaderboardUpdatePayload) => void;
  'game:finished': (payload: GameFinishedPayload) => void;
  'error:fatal': (payload: ErrorFatalPayload) => void;
}

export interface ClientToServerEvents {
  'answer:submit': (payload: AnswerSubmitPayload) => void;
  'state:resync': () => void;
}

export interface AdminServerToClientEvents {
  'admin:state': (payload: AdminStatePayload) => void;
  'admin:counts': (payload: AdminCountsPayload) => void;
  'admin:pending': (payload: AdminPendingPayload) => void;
  'admin:leaderboard': (payload: AdminLeaderboardPayload) => void;
}

export interface AdminClientToServerEvents {
  'round:start': (ack: (res: AdminAck) => void) => void;
  'round:lock': (ack: (res: AdminAck) => void) => void;
  'round:forceContinue': (ack: (res: AdminAck) => void) => void;
  'round:pause': (ack: (res: AdminAck) => void) => void;
  'round:resume': (ack: (res: AdminAck) => void) => void;
  'round:skip': (ack: (res: AdminAck) => void) => void;
  'review:list': (
    payload: ReviewListPayload,
    ack: (res: AdminDataAck<PendingGroup[]>) => void
  ) => void;
  'review:approve': (
    payload: ReviewApprovePayload,
    ack: (res: AdminAck) => void
  ) => void;
  'review:reject': (
    payload: ReviewRejectPayload,
    ack: (res: AdminAck) => void
  ) => void;
}
