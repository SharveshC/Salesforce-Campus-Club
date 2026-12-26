/**
 * Practice game for the host page, used only when NEXT_PUBLIC_GAME_MOCK=1.
 * It follows the server's rules and error messages, but players, answers and scores are made up.
 */
import {
  REVIEWABLE,
  type Ack,
  type AdminCommands,
  type AdminServerEvents,
  type AdminState,
  type AnswerOption,
  type HostQuestion,
  type PendingGroup,
  type RoundCommand,
  type RoundState,
} from "./contracts";
import type { Connection, HostSocket } from "./hostSocket";

export interface MockHostSocket extends HostSocket {
  dropConnection(): void;
  expireSession(): void;
}

const group = (raw: string[], playerCount: number, suggestedCanonical: string | null, confidence: number): PendingGroup => ({
  normalized: raw[0]!.toLowerCase(),
  rawExamples: raw,
  playerCount,
  suggestedCanonical,
  confidence,
});

const ROUNDS: { question: HostQuestion; answers: string[]; pending: PendingGroup[] }[] = [
  {
    question: { id: "q-red-fruit", text: "Name a fruit that is red", maxPoints: 1000, durationS: 30 },
    answers: ["Apple", "Strawberry", "Cherry", "Raspberry", "Watermelon"],
    pending: [
      group(["Pomegranate", "pomegranate!!", "POMEGRANATE"], 6, "Pomegranate", 0.93),
      group(["Dragonfruit", "dragonfruit"], 4, "Dragon Fruit", 0.81),
      group(["Tomatoe", "tomatoe"], 4, null, 0.55),
      group(["Appel fruit"], 3, "Apple", 0.78),
      group(["Blood orange"], 2, "Blood Orange", 0.7),
      group(["Pitaya"], 2, "Dragon Fruit", 0.66),
      group(["Red grapes", "red grapes :)"], 2, "Grape", 0.72),
      group(["Lychee"], 1, "Lychee", 0.61),
      group(["Straw berry's"], 1, "Strawberry", 0.83),
      group(["idk something red lol"], 1, null, 0.2),
    ],
  },
  {
    question: { id: "q-prog-lang", text: "Name a programming language", maxPoints: 1000, durationS: 30 },
    answers: ["Python", "JavaScript", "Java", "Rust", "Apex"],
    pending: [
      group(["Java script es6"], 3, "JavaScript", 0.82),
      group(["HTML", "html"], 3, null, 0.6),
      group(["Brainf***"], 1, "Brainfuck", 0.74),
    ],
  },
  {
    question: { id: "q-planet", text: "Name a planet in our Solar System", maxPoints: 1000, durationS: 30 },
    answers: ["Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune"],
    pending: [],
  },
];

const PLAYERS = [
  "Aarav", "Meera", "Kabir", "Diya", "Rohan", "Ananya", "Vikram", "Isha", "Nikhil", "Priya", "Arjun",
  "Sneha", "Dev", "Tara", "Karthik", "Lakshmi", "Rahul", "Nila", "Surya", "Zoya", "Farhan", "Gita",
];

const ALLOWED: Record<RoundCommand, { label: string; states: readonly RoundState[] }> = {
  "round:start": { label: "start a question", states: ["LOBBY", "REVEAL"] },
  "round:lock": { label: "lock", states: ["QUESTION_OPEN"] },
  "round:forceContinue": { label: "continue", states: ["REVIEW"] },
  "round:pause": { label: "pause", states: ["QUESTION_OPEN"] },
  "round:resume": { label: "resume", states: ["QUESTION_OPEN"] },
  "round:skip": { label: "skip", states: REVIEWABLE },
};

const LATENCY_MS = 120;
const CHECKING_MS = 1500;
const RECONNECT_MS = 4000;

export function createMockHostSocket(): MockHostSocket {
  let state: RoundState = "LOBBY";
  let index = 0;
  let endsAt: number | null = null;
  let remainingMs: number | null = null; // set only while paused
  let connected = 18;
  let answered = 0;
  let arrived = 0; // pending groups that have come in so far
  let resolved = new Set<string>();
  let created: AnswerOption[] = [];
  let online = false;
  let closed = false;
  const scores = new Map(PLAYERS.map((name) => [name, 0]));
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const connectionListeners: ((c: Connection) => void)[] = [];
  const listeners: { [E in keyof AdminServerEvents]: ((payload: AdminServerEvents[E]) => void)[] } = {
    "admin:state": [],
    "admin:counts": [],
    "admin:pending": [],
    "admin:leaderboard": [],
  };

  const after = (ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!closed) fn();
    }, ms);
    timers.add(timer);
  };
  const emit = <E extends keyof AdminServerEvents>(event: E, payload: AdminServerEvents[E]) => {
    if (online) listeners[event].forEach((listener) => listener(payload));
  };
  const setConnection = (connection: Connection) => {
    online = connection === "connected";
    connectionListeners.forEach((listener) => listener(connection));
  };

  const round = () => ROUNDS[index]!;
  const active = () => state !== "LOBBY" && state !== "FINISHED";
  const pending = () => round().pending.slice(0, arrived).filter((g) => !resolved.has(g.normalized));
  const answers = (): AnswerOption[] => [...round().answers.map((canonical) => ({ id: `${round().question.id}:${canonical}`, canonical })), ...created];

  function sendState() {
    const now = Date.now();
    const payload: AdminState = {
      state,
      serverNow: now,
      questionIndex: index,
      totalQuestions: ROUNDS.length,
      endsAt,
      paused: remainingMs !== null,
      remainingMs: state === "QUESTION_OPEN" ? (remainingMs ?? Math.max(0, (endsAt ?? now) - now)) : null,
      question: active() ? round().question : null,
    };
    emit("admin:state", payload);
  }
  const sendPending = () => emit("admin:pending", { questionId: round().question.id, count: pending().length });
  const sendLeaderboard = () =>
    emit("admin:leaderboard", {
      top: [...scores]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([name, score], i) => ({ playerId: name, name, score, rank: i + 1 })),
    });

  function go(next: RoundState) {
    state = next;
    if (next !== "QUESTION_OPEN") remainingMs = null;
    sendState();
  }

  function lock() {
    go("LOCKED");
    arrived = round().pending.length;
    go("VERIFYING");
    sendPending();
    const lockedIndex = index;
    after(CHECKING_MS, () => {
      if (state !== "VERIFYING" || index !== lockedIndex) return;
      if (pending().length > 0) go("REVIEW");
      else score();
    });
  }

  function score() {
    go("SCORING");
    after(500, () => {
      if (state !== "SCORING") return;
      PLAYERS.forEach((name, i) => scores.set(name, scores.get(name)! + (((i * 7 + index * 11 + 5) % 20) * 47)));
      go("REVEAL");
      sendLeaderboard();
    });
  }

  // One tick a second: players arrive and answer, and time runs out.
  function tick() {
    if (state === "LOBBY" && connected < 42) connected += 2;
    if (state === "QUESTION_OPEN" && remainingMs === null) {
      answered = Math.min(connected - 1, answered + 3);
      const next = Math.min(round().pending.length, Math.floor(answered / 6));
      if (next > arrived) {
        arrived = next;
        sendPending();
      }
      if (Date.now() >= endsAt!) lock();
    }
    emit("admin:counts", { questionId: active() ? round().question.id : null, answered: active() ? answered : 0, connected });
    after(1000, tick);
  }

  function runRound(command: RoundCommand): Ack {
    const { label, states } = ALLOWED[command];
    if (!states.includes(state)) return { ok: false, error: `Cannot ${label}: the round is in ${state}, expected ${states.join(" or ")}` };
    if (command === "round:start") {
      const next = state === "LOBBY" ? 0 : index + 1;
      if (next >= ROUNDS.length) {
        endsAt = null;
        go("FINISHED");
        return { ok: true };
      }
      index = next;
      answered = 0;
      arrived = 0;
      resolved = new Set();
      created = [];
      endsAt = Date.now() + round().question.durationS * 1000;
      go("QUESTION_OPEN");
    } else if (command === "round:pause") {
      if (remainingMs !== null) return { ok: false, error: "Cannot pause: the question is already paused" };
      remainingMs = Math.max(0, endsAt! - Date.now());
      sendState();
    } else if (command === "round:resume") {
      if (remainingMs === null) return { ok: false, error: "Cannot resume: the question is not paused" };
      endsAt = Date.now() + remainingMs;
      remainingMs = null;
      sendState();
    } else if (command === "round:lock") lock();
    else if (command === "round:forceContinue") score();
    else go("REVEAL");
    return { ok: true };
  }

  function review(command: keyof AdminCommands, payload: { questionId: string; normalized?: string; answerId?: string; newCanonical?: string }): Ack<unknown> {
    if (!active() || payload.questionId !== round().question.id) return { ok: false, error: "This is not the current question" };
    if (!REVIEWABLE.includes(state)) return { ok: false, error: `Cannot review answers: the round is in ${state}` };
    if (command === "review:list") return { ok: true, data: pending() };
    if (command === "review:answers") return { ok: true, data: answers() };

    const target = pending().find((g) => g.normalized === payload.normalized);
    if (!target) return { ok: false, error: "This answer is no longer waiting for review" };
    if (payload.newCanonical !== undefined) {
      const name = payload.newCanonical.trim();
      const same = answers().find((a) => a.canonical.toLowerCase() === name.toLowerCase());
      if (same) return { ok: false, error: `"${same.canonical}" already covers this answer. Accept it as "${same.canonical}" instead` };
      created = [...created, { id: `new:${name}`, canonical: name }];
    }
    resolved.add(target.normalized);
    sendPending();
    if (state === "REVIEW" && pending().length === 0) score();
    return { ok: true };
  }

  const connect = () => {
    setConnection("connected");
    sendState();
    if (REVIEWABLE.includes(state)) sendPending();
  };

  after(300, () => {
    connect();
    tick();
  });

  return {
    on: (event, listener) => void listeners[event].push(listener),
    onConnection: (listener) => void connectionListeners.push(listener),
    send(command, payload) {
      return new Promise((resolve) => {
        after(LATENCY_MS, () => {
          const result = !online
            ? { ok: false, error: "Not connected to the game server" }
            : command.startsWith("round:")
              ? runRound(command as RoundCommand)
              : review(command, payload!);
          resolve(result as Awaited<ReturnType<typeof this.send<typeof command>>>);
        });
      });
    },
    close() {
      closed = true;
      timers.forEach(clearTimeout);
    },
    dropConnection() {
      if (!online) return;
      setConnection("disconnected");
      after(RECONNECT_MS, connect);
    },
    expireSession: () => setConnection("unauthorized"),
  };
}
