import type {
  ActiveQuestionSnapshot,
  AnswerAckPayload,
  AnswerRejectReason,
  ConnectionStatus,
  ErrorFatalPayload,
  LeaderboardEntry,
  LeaderboardPayload,
  QuestionOpenPayload,
  RevealPayload,
  RoundState,
  StateSnapshotPayload,
} from "./contracts";

export interface PlayerGameState {
  connectionStatus: ConnectionStatus;
  fatalError: ErrorFatalPayload["code"] | null;
  roundState: RoundState;
  serverOffsetMs: number;
  questionIndex: number;
  totalQuestions: number;
  activeQuestion: ActiveQuestionSnapshot | null;
  paused: boolean;
  remainingMs: number | null;
  answered: boolean;
  submitting: boolean;
  myAnswer: string | null;
  submitError: AnswerRejectReason | null;
  myTotalScore: number;
  previousDepth: number;
  currentDepth: number;
  playerCount: number | null;
  reveal: RevealPayload | null;
  leaderboardTop: LeaderboardEntry[];
  leaderboardMe: LeaderboardEntry | null;
  previousRanks: Record<string, number>;
  questionDurationMs: number | null;
  depthReported: boolean;
}

export const INITIAL_GAME_STATE: PlayerGameState = {
  connectionStatus: "connecting",
  fatalError: null,
  roundState: "LOBBY",
  serverOffsetMs: 0,
  questionIndex: 0,
  totalQuestions: 0,
  activeQuestion: null,
  paused: false,
  remainingMs: null,
  answered: false,
  submitting: false,
  myAnswer: null,
  submitError: null,
  myTotalScore: 0,
  previousDepth: 0,
  currentDepth: 0,
  playerCount: null,
  reveal: null,
  leaderboardTop: [],
  leaderboardMe: null,
  previousRanks: {},
  questionDurationMs: null,
  depthReported: false,
};

export type GameAction =
  | { type: "RESET" }
  | { type: "CONNECTION"; status: ConnectionStatus }
  | { type: "SNAPSHOT"; payload: StateSnapshotPayload }
  | { type: "QUESTION_OPEN"; payload: QuestionOpenPayload }
  | { type: "ANSWER_PENDING"; text: string }
  | { type: "ANSWER_ACK"; payload: AnswerAckPayload }
  | { type: "ROUND_LOCKED" }
  | { type: "ROUND_VERIFYING" }
  | { type: "ROUND_REVEAL"; payload: RevealPayload }
  | { type: "LEADERBOARD_UPDATE"; payload: LeaderboardPayload }
  | { type: "GAME_FINISHED"; payload: LeaderboardPayload }
  | { type: "FATAL_ERROR"; payload: ErrorFatalPayload };

function recordRankMap(
  top: LeaderboardEntry[],
  me: LeaderboardEntry | null
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const entry of top) {
    map[entry.playerId] = entry.rank;
  }
  if (me) {
    map[me.playerId] = me.rank;
  }
  return map;
}

export function gameReducer(
  state: PlayerGameState,
  action: GameAction
): PlayerGameState {
  switch (action.type) {
    case "RESET":
      return INITIAL_GAME_STATE;
    case "CONNECTION":
      return {
        ...state,
        connectionStatus: action.status,
      };

    case "SNAPSHOT": {
      const p = action.payload;
      const offset = p.serverNow - Date.now();
      const nextDepth =
        typeof p.myDepth === "number"
          ? p.myDepth
          : typeof p.reveal?.depth === "number"
            ? p.reveal.depth
            : state.currentDepth;
      const nextTop = p.leaderboard?.top ?? state.leaderboardTop;
      const nextMe = p.leaderboard?.me ?? state.leaderboardMe;
      return {
        ...state,
        fatalError: null,
        roundState: p.state,
        serverOffsetMs: offset,
        questionIndex: p.questionIndex,
        totalQuestions: p.totalQuestions,
        activeQuestion: p.question,
        paused: p.paused,
        remainingMs: p.remainingMs,
        answered: p.answered,
        submitting: false,
        myAnswer: p.myAnswer,
        submitError: null,
        myTotalScore: p.myTotalScore,
        previousDepth: state.currentDepth,
        currentDepth: nextDepth,
        playerCount:
          typeof p.playerCount === "number" ? p.playerCount : state.playerCount,
        reveal: p.reveal,
        leaderboardTop: nextTop,
        leaderboardMe: nextMe,
        previousRanks: recordRankMap(state.leaderboardTop, state.leaderboardMe),
        questionDurationMs: p.question
           ? Math.max(0, p.question.endsAt - p.serverNow)
           : null,

        depthReported:
           typeof p.myDepth === "number" ||
           typeof p.reveal?.depth === "number",
      };
    }

    case "QUESTION_OPEN": {
      const p = action.payload;
      return {
        ...state,
        roundState: "QUESTION_OPEN",
        serverOffsetMs: p.serverNow - Date.now(),
        questionIndex: p.index,
        totalQuestions: p.total,
        activeQuestion: {
          id: p.questionId,
          text: p.text,
          maxPoints: p.maxPoints,
          endsAt: p.endsAt,
        },
        paused: false,
        remainingMs: null,
        answered: false,
        submitting: false,
        myAnswer: null,
        submitError: null,
        reveal: null,
        previousDepth: state.currentDepth,
        questionDurationMs: Math.max(0, p.endsAt - p.serverNow),
        depthReported: state.depthReported,
      };
    }

    case "ANSWER_PENDING":
      return {
        ...state,
        submitting: true,
        myAnswer: action.text,
        submitError: null,
      };

    case "ANSWER_ACK":
      if (action.payload.accepted) {
        return {
          ...state,
          submitting: false,
          answered: true,
          submitError: null,
        };
      }
      return {
        ...state,
        submitting: false,
        answered: action.payload.reason === "duplicate" ? true : state.answered,
        submitError: action.payload.reason ?? "invalid",
      };

    case "ROUND_LOCKED":
      return {
        ...state,
        roundState: "LOCKED",
        submitting: false,
      };

    case "ROUND_VERIFYING":
      return {
        ...state,
        roundState: "VERIFYING",
        submitting: false,
      };

    case "ROUND_REVEAL": {
      const p = action.payload;
      const serverDepth =
        typeof p.depth === "number" ? p.depth : state.currentDepth;
      return {
        ...state,
        roundState: "REVEAL",
        reveal: p,
        myTotalScore: p.totalScore,
        previousDepth: state.currentDepth,
        currentDepth: serverDepth,
        myAnswer: p.yourRaw ?? state.myAnswer,
        submitting: false,
        questionDurationMs: null,
        depthReported:
          typeof p.depth === "number" || state.depthReported,
      };
    }

    case "LEADERBOARD_UPDATE":
      return {
        ...state,
        previousRanks: recordRankMap(state.leaderboardTop, state.leaderboardMe),
        leaderboardTop: action.payload.top,
        leaderboardMe: action.payload.me,
      };

    case "GAME_FINISHED":
      return {
        ...state,
        roundState: "FINISHED",
        previousRanks: recordRankMap(state.leaderboardTop, state.leaderboardMe),
        leaderboardTop: action.payload.top,
        leaderboardMe: action.payload.me,
      };

    case "FATAL_ERROR":
      return {
        ...state,
        fatalError: action.payload.code,
        connectionStatus: action.payload.code,
      };
  }
}

/**
 * Computes informational countdown using server offset per Part A10.
 * Never ends the round on the client — server drives state transitions.
 */
export function computeRemainingSeconds(
  endsAt: number | null,
  serverOffsetMs: number,
  paused: boolean,
  remainingMs: number | null
): number {
  if (paused && typeof remainingMs === "number") {
    return Math.max(0, Math.ceil(remainingMs / 1000));
  }
  if (!endsAt) return 0;
  const serverNowEstimate = Date.now() + serverOffsetMs;
  return Math.max(0, Math.ceil((endsAt - serverNowEstimate) / 1000));
}

export interface OceanDepthZone {
  id: "sunlight" | "twilight" | "midnight" | "abyssal" | "hadal";
  label: string;
  rangeLabel: string;
  accent: string;
  coralGlow: string;
}

/**
 * Pure visual helper mapping a server-provided depth (meters) to an ocean
 * environment palette and zone label. Never calculates official player depth.
 */
export function getOceanDepthZone(depthMeters: number): OceanDepthZone {
  if (depthMeters < 200) {
    return {
      id: "sunlight",
      label: "SUNLIGHT ZONE",
      rangeLabel: "0–199m",
      accent: "#3de8f5",
      coralGlow: "#22d3ee",
    };
  }
  if (depthMeters < 500) {
    return {
      id: "twilight",
      label: "TWILIGHT ZONE",
      rangeLabel: "200–499m",
      accent: "#2dd4bf",
      coralGlow: "#818cf8",
    };
  }
  if (depthMeters < 900) {
    return {
      id: "midnight",
      label: "MIDNIGHT ZONE",
      rangeLabel: "500–899m",
      accent: "#38bdf8",
      coralGlow: "#a855f7",
    };
  }
  if (depthMeters < 1400) {
    return {
      id: "abyssal",
      label: "ABYSSAL ZONE",
      rangeLabel: "900–1399m",
      accent: "#c084fc",
      coralGlow: "#06f5d6",
    };
  }
  return {
    id: "hadal",
    label: "HADAL TRENCH",
    rangeLabel: "1400m+",
    accent: "#67f7e2",
    coralGlow: "#d946ef",
  };
}
