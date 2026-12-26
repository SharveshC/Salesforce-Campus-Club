import {
  REVIEWABLE,
  type Ack,
  type AdminCounts,
  type AdminState,
  type AnswerOption,
  type LeaderboardEntry,
  type PendingGroup,
  type ReviewTarget,
  type RoundCommand,
} from "./contracts";
import type { Connection, HostSocket } from "./hostSocket";

export interface HostView {
  connection: Connection;
  game: AdminState | null;
  /** Server clock minus this device's clock. */
  clockOffset: number;
  counts: AdminCounts | null;
  pendingCount: number;
  groups: PendingGroup[];
  answers: AnswerOption[];
  queueError: string | null;
  leaderboard: LeaderboardEntry[];
}

export interface HostClient {
  getView(): HostView;
  subscribe(listener: () => void): () => void;
  run(command: RoundCommand): Promise<Ack>;
  approve(normalized: string, target: ReviewTarget): Promise<Ack>;
  reject(normalized: string): Promise<Ack>;
  reloadQueue(): Promise<void>;
  close(): void;
}

export const EMPTY_VIEW: HostView = {
  connection: "connecting",
  game: null,
  clockOffset: 0,
  counts: null,
  pendingCount: 0,
  groups: [],
  answers: [],
  queueError: null,
  leaderboard: [],
};

export function createHostClient(socket: HostSocket): HostClient {
  let view = EMPTY_VIEW;
  let queueRequest = 0;
  const listeners = new Set<() => void>();

  const update = (patch: Partial<HostView>) => {
    view = { ...view, ...patch };
    listeners.forEach((listener) => listener());
  };

  async function reloadQueue() {
    const questionId = view.game?.question?.id;
    if (!questionId) return;
    // Only the newest request may write, so a slow reply cannot bring back a resolved group.
    const request = ++queueRequest;
    const [groups, answers] = await Promise.all([
      socket.send("review:list", { questionId }),
      socket.send("review:answers", { questionId }),
    ]);
    if (request !== queueRequest || view.game?.question?.id !== questionId || !REVIEWABLE.includes(view.game.state)) return;
    const failed = !groups.ok
      ? "The queue could not be loaded."
      : !answers.ok
        ? "The list of existing answers could not be loaded. You can still create or reject answers."
        : null;
    update({
      groups: groups.data ? [...groups.data].sort((a, b) => b.playerCount - a.playerCount) : view.groups,
      answers: answers.data ?? view.answers,
      queueError: failed,
    });
  }

  const clearQueue = { pendingCount: 0, groups: [], queueError: null };

  socket.onConnection((connection) => update({ connection }));
  socket.on("admin:state", (game) => {
    const sameQuestion = game.question?.id === view.game?.question?.id;
    const reviewable = REVIEWABLE.includes(game.state);
    if (!sameQuestion || !reviewable) queueRequest += 1;
    update({
      game,
      clockOffset: game.serverNow - Date.now(),
      ...(sameQuestion && reviewable ? {} : clearQueue),
      ...(sameQuestion ? {} : { answers: [] }),
    });
  });
  socket.on("admin:counts", (counts) => update({ counts }));
  socket.on("admin:pending", ({ questionId, count }) => {
    if (questionId !== view.game?.question?.id) return;
    if (count === 0) {
      queueRequest += 1;
      update(clearQueue);
    } else {
      update({ pendingCount: count });
      void reloadQueue();
    }
  });
  socket.on("admin:leaderboard", ({ top }) => update({ leaderboard: top }));

  async function decide(normalized: string, send: (questionId: string) => Promise<Ack>): Promise<Ack> {
    const questionId = view.game?.question?.id;
    if (!questionId) return { ok: false, error: "There is no question to review" };
    const result = await send(questionId);
    if (result.ok) update({ groups: view.groups.filter((g) => g.normalized !== normalized) });
    return result;
  }

  return {
    getView: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    run: (command) => socket.send(command, undefined),
    approve: (normalized, target) =>
      decide(normalized, (questionId) => socket.send("review:approve", { questionId, normalized, ...target })),
    reject: (normalized) => decide(normalized, (questionId) => socket.send("review:reject", { questionId, normalized })),
    reloadQueue,
    close() {
      listeners.clear();
      socket.close();
    },
  };
}
