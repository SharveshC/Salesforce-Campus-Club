/**
 * PREVIEW / MOCK SOCKET ONLY.
 *
 * Used strictly for visual testing when `NEXT_PUBLIC_GAME_MOCK=1` or when a
 * user explicitly clicks the offline Demo Preview mode before M2's backend is live.
 * All depth, rarity, scoring, and leaderboard entries here simulate server payloads.
 */

import type {
  AnswerAckPayload,
  ClientToServerEvents,
  LeaderboardEntry,
  RarityTier,
  RevealPayload,
  ServerToClientEvents,
  StateSnapshotPayload,
} from "./contracts";
import type { KrillionSocket } from "./socket";

type AnyListener = (...args: unknown[]) => void;

const MOCK_PLAYERS: Omit<LeaderboardEntry, "rank">[] = [
  { playerId: "p-01", name: "Nautilus", score: 2420, depth: 1180 },
  { playerId: "p-02", name: "AbyssalRay", score: 2150, depth: 1020 },
  { playerId: "p-03", name: "CoralFox", score: 1980, depth: 940 },
  { playerId: "p-04", name: "Bathysphere", score: 1810, depth: 860 },
  { playerId: "p-05", name: "TideRunner", score: 1690, depth: 790 },
  { playerId: "p-06", name: "KelpDrift", score: 1540, depth: 720 },
  { playerId: "p-07", name: "Luminescent", score: 1410, depth: 650 },
  { playerId: "p-08", name: "DeepEcho", score: 1290, depth: 580 },
  { playerId: "p-09", name: "ReefScout", score: 1160, depth: 510 },
  { playerId: "p-10", name: "PearlDiver", score: 1040, depth: 460 },
  { playerId: "p-11", name: "BlueCurrent", score: 890, depth: 390 },
];

export interface MockScenario {
  questionId: string;
  questionText: string;
  durationS: number;
  rarityTier: RarityTier;
  points: number;
  depthDelta: number;
  valid: boolean;
  matchedCount: number;
  validTotal: number;
  distribution: { canonical: string; count: number }[];
}

export const PREVIEW_FIXTURE_ROUNDS: MockScenario[] = [
  {
    questionId: "fixture-round-1",
    questionText: "[PREVIEW FIXTURE] Server-supplied round prompt #1",
    durationS: 25,
    rarityTier: "rare",
    points: 780,
    depthDelta: 340,
    valid: true,
    matchedCount: 4,
    validTotal: 42,
    distribution: [
      { canonical: "Option Alpha", count: 16 },
      { canonical: "Option Beta", count: 11 },
      { canonical: "Option Gamma", count: 6 },
      { canonical: "Option Delta", count: 4 },
      { canonical: "Option Epsilon", count: 3 },
      { canonical: "Option Zeta", count: 2 },
    ],
  },
  {
    questionId: "fixture-round-2",
    questionText: "[PREVIEW FIXTURE] Server-supplied round prompt #2",
    durationS: 25,
    rarityTier: "legendary",
    points: 960,
    depthDelta: 560,
    valid: true,
    matchedCount: 1,
    validTotal: 40,
    distribution: [
      { canonical: "Sample A", count: 14 },
      { canonical: "Sample B", count: 10 },
      { canonical: "Sample C", count: 8 },
      { canonical: "Sample D", count: 5 },
      { canonical: "Sample E", count: 2 },
      { canonical: "Your Rare Pick", count: 1 },
    ],
  },
  {
    questionId: "fixture-round-3",
    questionText: "[PREVIEW FIXTURE] Server-supplied round prompt #3",
    durationS: 25,
    rarityTier: "common",
    points: 240,
    depthDelta: 120,
    valid: true,
    matchedCount: 24,
    validTotal: 39,
    distribution: [
      { canonical: "Popular Entry", count: 24 },
      { canonical: "Runner-Up Entry", count: 9 },
      { canonical: "Uncommon Entry", count: 4 },
      { canonical: "Rare Entry", count: 2 },
    ],
  },
];

export interface MockSocketController {
  socket: KrillionSocket<ServerToClientEvents, ClientToServerEvents>;
  advanceNext(): void;
  triggerReveal(rarity?: RarityTier): void;
  triggerFinish(): void;
  triggerReconnect(): void;
  triggerKicked(): void;
  dispose(): void;
}

export function createMockSocket(playerName: string): MockSocketController {
  const listeners = new Map<string, Set<AnyListener>>();
  const connectListeners = new Set<() => void>();
  const disconnectListeners = new Set<(reason: string) => void>();
  const reconnectListeners = new Set<() => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let connected = false;
  let roundIndex = 0;
  let currentAnswer: string | null = null;
  let totalScore = 0;
  let totalDepth = 0;
  let phase: "LOBBY" | "QUESTION_OPEN" | "VERIFYING" | "REVEAL" | "FINISHED" =
    "LOBBY";

  const emitServer = <K extends keyof ServerToClientEvents>(
    event: K,
    payload: Parameters<ServerToClientEvents[K]>[0]
  ) => {
    const set = listeners.get(event);
    if (!set) return;
    set.forEach((cb) => cb(payload));
  };

  const schedule = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };

  const buildLeaderboard = () => {
    const meRaw = {
      playerId: "preview-player-me",
      name: playerName || "Diver",
      score: totalScore,
      depth: totalDepth,
    };
    const merged = [...MOCK_PLAYERS, meRaw].sort((a, b) => b.score - a.score);
    const ranked: LeaderboardEntry[] = merged.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
    const me = ranked.find((r) => r.playerId === meRaw.playerId) ?? null;
    return { top: ranked.slice(0, 10), me };
  };

  const sendSnapshot = () => {
    const round = PREVIEW_FIXTURE_ROUNDS[roundIndex];
    const snapshot: StateSnapshotPayload = {
      state: phase,
      serverNow: Date.now(),
      questionIndex: roundIndex,
      totalQuestions: PREVIEW_FIXTURE_ROUNDS.length,
      question:
        phase === "QUESTION_OPEN" && round
          ? {
              id: round.questionId,
              text: round.questionText,
              maxPoints: 1000,
              endsAt: Date.now() + round.durationS * 1000,
            }
          : null,
      paused: false,
      remainingMs: phase === "QUESTION_OPEN" && round ? round.durationS * 1000 : null,
      answered: currentAnswer !== null,
      myAnswer: currentAnswer,
      myTotalScore: totalScore,
      myDepth: totalDepth,
      playerCount: 42,
      reveal: null,
      leaderboard: buildLeaderboard(),
    };
    emitServer("state:snapshot", snapshot);
  };

  const startRound = (index: number) => {
    roundIndex = index;
    const round = PREVIEW_FIXTURE_ROUNDS[roundIndex];
    if (!round) {
      triggerFinish();
      return;
    }
    currentAnswer = null;
    phase = "QUESTION_OPEN";
    emitServer("question:open", {
      questionId: round.questionId,
      text: round.questionText,
      maxPoints: 1000,
      endsAt: Date.now() + round.durationS * 1000,
      serverNow: Date.now(),
      index: roundIndex,
      total: PREVIEW_FIXTURE_ROUNDS.length,
    });
  };

  const triggerReveal = (overrideTier?: RarityTier) => {
    const round = PREVIEW_FIXTURE_ROUNDS[roundIndex] ?? PREVIEW_FIXTURE_ROUNDS[0];
    const tier: RarityTier =
      overrideTier ?? (currentAnswer ? round.rarityTier : "none");

    const tierStats: Record<
      RarityTier,
      { valid: boolean; points: number; delta: number; matched: number }
    > = {
      legendary: { valid: true, points: 960, delta: 560, matched: 1 },
      epic: { valid: true, points: 860, delta: 440, matched: 2 },
      rare: { valid: true, points: 720, delta: 320, matched: 4 },
      uncommon: { valid: true, points: 480, delta: 210, matched: 11 },
      common: { valid: true, points: 240, delta: 110, matched: 24 },
      invalid: { valid: false, points: 0, delta: 0, matched: 0 },
      none: { valid: false, points: 0, delta: 0, matched: 0 },
    };

    const stats = tierStats[tier];
    totalScore += stats.points;
    totalDepth += stats.delta;
    phase = "REVEAL";

    const payload: RevealPayload = {
      questionId: round.questionId,
      yourRaw: tier === "none" ? null : currentAnswer ?? "Sample Entry",
      yourCanonical: stats.valid ? currentAnswer ?? "Sample Entry" : null,
      valid: stats.valid,
      matchedCount: stats.matched,
      validTotal: round.validTotal,
      points: stats.points,
      totalScore,
      rarityTier: tier,
      depth: totalDepth,
      depthDelta: stats.delta,
      distribution: round.distribution,
    };

    emitServer("round:reveal", payload);
    emitServer("leaderboard:update", buildLeaderboard());
  };

  const triggerFinish = () => {
    phase = "FINISHED";
    emitServer("game:finished", buildLeaderboard());
  };

  const advanceNext = () => {
    if (phase === "LOBBY") {
      startRound(0);
    } else if (phase === "QUESTION_OPEN") {
      phase = "VERIFYING";
      const round = PREVIEW_FIXTURE_ROUNDS[roundIndex] ?? PREVIEW_FIXTURE_ROUNDS[0];
      emitServer("round:locked", { questionId: round.questionId });
      schedule(() => {
        emitServer("round:verifying", { questionId: round.questionId });
      }, 450);
    } else if (phase === "VERIFYING") {
      triggerReveal();
    } else if (phase === "REVEAL") {
      if (roundIndex + 1 < PREVIEW_FIXTURE_ROUNDS.length) {
        startRound(roundIndex + 1);
      } else {
        triggerFinish();
      }
    }
  };

  const triggerReconnect = () => {
    connected = false;
    disconnectListeners.forEach((cb) => cb("simulated-drop"));
    reconnectListeners.forEach((cb) => cb());
    schedule(() => {
      connected = true;
      connectListeners.forEach((cb) => cb());
      sendSnapshot();
    }, 1800);
  };

  const triggerKicked = () => {
    emitServer("error:fatal", { code: "kicked" });
    connected = false;
    disconnectListeners.forEach((cb) => cb("kicked"));
  };

  const socket: KrillionSocket<ServerToClientEvents, ClientToServerEvents> = {
    get connected() {
      return connected;
    },
    isMock: true,
    namespace: "/",
    connect() {
      schedule(() => {
        connected = true;
        connectListeners.forEach((cb) => cb());
        sendSnapshot();
      }, 150);
    },
    disconnect() {
      connected = false;
      disconnectListeners.forEach((cb) => cb("manual"));
    },
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener as AnyListener);
    },
    off(event, listener) {
      listeners.get(event)?.delete(listener as AnyListener);
    },
    onConnect(listener) {
      connectListeners.add(listener);
    },
    onDisconnect(listener) {
      disconnectListeners.add(listener);
    },
    onReconnectAttempt(listener) {
      reconnectListeners.add(listener);
    },
    emit(event, ...args) {
      if (event === "state:resync") {
        sendSnapshot();
        return;
      }
      if (event === "answer:submit") {
        const payload = args[0] as { questionId: string; text: string } | undefined;
        if (!payload) return;
        const ack: AnswerAckPayload =
          phase !== "QUESTION_OPEN"
            ? { questionId: payload.questionId, accepted: false, reason: "closed" }
            : currentAnswer !== null
              ? {
                  questionId: payload.questionId,
                  accepted: false,
                  reason: "duplicate",
                }
              : { questionId: payload.questionId, accepted: true };

        if (ack.accepted) {
          currentAnswer = payload.text.trim();
        }
        schedule(() => emitServer("answer:ack", ack), 160);
        if (ack.accepted) {
          schedule(() => {
            if (phase === "QUESTION_OPEN") {
              phase = "VERIFYING";
              emitServer("round:locked", { questionId: payload.questionId });
              emitServer("round:verifying", { questionId: payload.questionId });
            }
          }, 950);
          schedule(() => {
            if (phase === "VERIFYING") {
              triggerReveal();
            }
          }, 3400);
        }
      }
    },
  };

  return {
    socket,
    advanceNext,
    triggerReveal,
    triggerFinish,
    triggerReconnect,
    triggerKicked,
    dispose() {
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
      listeners.clear();
      connectListeners.clear();
      disconnectListeners.clear();
      reconnectListeners.clear();
    },
  };
}
