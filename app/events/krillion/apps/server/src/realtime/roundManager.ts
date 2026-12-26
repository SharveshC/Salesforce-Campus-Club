import {
  AnswerSubmitSchema,
  K,
  LEADERBOARD_THROTTLE_MS,
  SUBMIT_GRACE_MS,
  normalize,
  type AnswerAckPayload,
  type IRepo,
  type IRoundManager,
  type IVerification,
  type Question,
  type RevealPayload,
  type RoundState,
  type StateSnapshotPayload,
  type StoredSubmission,
} from '@krillion/shared';
import type { Leaderboard } from '../leaderboard/index.js';
import { buildDistribution, rankTotals, scoreQuestion, type ScoredQuestion } from './scoring.js';
import { deriveSubmissionId, type AdminIO, type GameIO, type RedisLike } from './stubs.js';

export interface RoundManager extends IRoundManager {
  recover(): Promise<void>;
  submit(playerId: string, payload: unknown): Promise<AnswerAckPayload>;
  getSnapshot(playerId: string): Promise<StateSnapshotPayload>;
  getCurrentQuestionId(): Promise<string | null>;
  dispose(): void;
}

export interface RoundManagerDeps {
  io: GameIO;
  redis: RedisLike;
  repo: IRepo;
  verification: IVerification;
  leaderboard: Leaderboard;
  gameId: string;
  log?: (msg: string, err?: unknown) => void;
}

// Mirrors the game:{g}:state hash. `skipped` (question ids) is an extra field so skipped questions stay unscored after a restart.
interface PersistedState {
  state: RoundState;
  questionIndex: number;
  endsAt: number | null;
  paused: boolean;
  remainingMs: number | null;
  skipped: string[];
}

interface RoundResult {
  questionId: string;
  scored: ScoredQuestion;
  canonicalById: Record<string, string>;
  distribution: { canonical: string; count: number }[];
}

const RETRY_MS = 1000;

// Deterministic, so a restarted server keeps the same roundId and the durable unique (roundId, playerId) still holds.
export function deriveRoundId(gameId: string, questionId: string): string {
  return deriveSubmissionId(`round:${gameId}`, questionId);
}

function parseState(h: Record<string, string>): PersistedState {
  const num = (v: string | undefined) => (v ? Number(v) : null);
  return {
    state: h.state as RoundState,
    questionIndex: Number(h.questionIndex ?? 0),
    endsAt: num(h.endsAt),
    paused: h.paused === '1',
    remainingMs: num(h.remainingMs),
    skipped: h.skipped ? (JSON.parse(h.skipped) as string[]) : [],
  };
}

export function createRoundManager(deps: RoundManagerDeps): RoundManager {
  const { io, redis, repo, verification, leaderboard, gameId } = deps;
  const log = deps.log ?? ((msg: string, err?: unknown) => console.error(msg, err));

  let s: PersistedState = { state: 'LOBBY', questionIndex: 0, endsAt: null, paused: false, remainingMs: null, skipped: [] };
  let questions: Question[] = [];
  let loaded: Promise<void> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let lockTimer: NodeJS.Timeout | undefined;
  let retryTimer: NodeJS.Timeout | undefined;
  let lbTimer: NodeJS.Timeout | undefined;
  let lbLastAt = 0;
  let saving: Promise<void> = Promise.resolve();
  let disposed = false;
  let result: { questionId: string; promise: Promise<RoundResult> } | null = null;
  const inflight = new Set<Promise<unknown>>();
  const listeners: ((state: RoundState) => void)[] = [];

  const load = (): Promise<void> =>
    (loaded ??= (async () => {
      questions = await repo.getQuestions(gameId);
      const h = await redis.hgetall(K.gameState(gameId));
      if (h.state) s = parseState(h);
    })().catch((err: unknown) => {
      loaded = null;
      throw err;
    }));

  // Runs state transitions one at a time, so double clicks and timer/host races cannot interleave.
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(async () => {
      await load();
      return fn();
    });
    chain = run.catch(() => undefined);
    return run;
  };

  const current = (): Question | null =>
    s.state === 'LOBBY' || s.state === 'FINISHED' ? null : (questions[s.questionIndex] ?? null);

  const assertState = (action: string, allowed: RoundState[]) => {
    if (!allowed.includes(s.state)) throw new Error(`Cannot ${action}: state is ${s.state}, expected ${allowed.join(' or ')}`);
  };

  const safe = async (work: Promise<unknown>, msg: string) => {
    try {
      await work;
    } catch (err) {
      log(msg, err);
    }
  };

  const players = () => {
    const out: { socketId: string; playerId: string }[] = [];
    for (const sock of io.sockets.sockets.values()) {
      if (sock.data.playerId) out.push({ socketId: sock.id, playerId: sock.data.playerId });
    }
    return out;
  };

  // In-memory state changes synchronously, before any await, so submit() sees it immediately.
  async function commit(patch: Partial<PersistedState>) {
    s = { ...s, ...patch };
    const q = current();
    await redis.hset(
      K.gameState(gameId),
      'state', s.state,
      'questionIndex', s.questionIndex,
      'endsAt', s.endsAt ?? '',
      'paused', s.paused ? 1 : 0,
      'remainingMs', s.remainingMs ?? '',
      'skipped', JSON.stringify(s.skipped),
    );
    // Non-blocking, but chained so the durable snapshots are written in transition order.
    const snapshot = { ...s, questionId: q?.id ?? null, roundId: q ? deriveRoundId(gameId, q.id) : null, savedAt: Date.now() };
    saving = saving.then(() => safe(repo.saveRoundState(gameId, snapshot), 'saveRoundState failed'));
    for (const cb of listeners) {
      try {
        cb(s.state);
      } catch (err) {
        log('onStateChange listener failed', err);
      }
    }
  }

  function scheduleLock() {
    clearTimeout(lockTimer);
    if (disposed || s.endsAt === null) return;
    lockTimer = setTimeout(() => {
      lockTimer = undefined;
      lockNow().catch((err: unknown) => log('scheduled lock did not run', err));
    }, Math.max(0, s.endsAt + SUBMIT_GRACE_MS - Date.now()));
  }

  async function lockNow() {
    await serial(async () => {
      assertState('lock', ['QUESTION_OPEN']);
      clearTimeout(lockTimer);
      const q = current()!;
      await commit({ state: 'LOCKED', paused: false, remainingMs: null });
      io.emit('round:locked', { questionId: q.id });
      await enterVerifying(q);
    });
  }

  async function enterVerifying(q: Question) {
    await commit({ state: 'VERIFYING' });
    io.emit('round:verifying', { questionId: q.id });
    void advance(s.questionIndex);
  }

  // Moves a locked round forward: drain, then REVIEW or scoring. Safe to call repeatedly; retries on failure.
  async function advance(index: number) {
    const q = questions[index];
    if (!q) return;
    try {
      if (s.state === 'VERIFYING' || s.state === 'REVIEW') {
        // Submits that passed the state check before the lock must enqueue before drain starts.
        await Promise.allSettled([...inflight]);
        await requeueMissing(q);
        await verification.drain(q.id);
      }
      await serial(async () => {
        if (disposed || s.questionIndex !== index) return;
        if (s.state === 'VERIFYING' || s.state === 'REVIEW') {
          if ((await verification.pendingCount(q.id)) > 0) {
            if (s.state !== 'REVIEW') await commit({ state: 'REVIEW' });
            return;
          }
          await scoreAndReveal();
        } else if (s.state === 'SCORING') {
          await scoreAndReveal();
        }
      });
    } catch (err) {
      log('round could not advance, retrying', err);
      if (!disposed) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void advance(index), RETRY_MS);
      }
    }
  }

  // Recovery sweep: an accepted submission whose enqueue failed has no verdict yet. Jobs are idempotent.
  async function requeueMissing(q: Question) {
    const roundId = deriveRoundId(gameId, q.id);
    const [subs, verdicts] = await Promise.all([repo.getSubmissions(q.id), repo.getVerdicts(q.id)]);
    const done = new Set(verdicts.map((v) => v.submissionId));
    for (const x of subs) {
      if (x.roundId !== roundId || done.has(x.submissionId)) continue;
      await verification.enqueue({ submissionId: x.submissionId, roundId, questionId: q.id, playerId: x.playerId, raw: x.raw, normalized: x.normalized });
    }
  }

  async function buildResult(q: Question): Promise<RoundResult> {
    const scored = await scoreQuestion(repo, q, deriveRoundId(gameId, q.id));
    let canonicalById = await redis.hgetall(K.answerMeta(q.id));
    if (Object.keys(scored.countByAnswer).some((id) => !(id in canonicalById))) {
      canonicalById = { ...Object.fromEntries((await repo.getAnswers(q.id)).map((a) => [a.id, a.canonical])), ...canonicalById };
    }
    return { questionId: q.id, scored, canonicalById, distribution: buildDistribution(scored.countByAnswer, canonicalById) };
  }

  // Sum of points over the first `count` questions, skipped ones excluded, from durable data only.
  async function durableTotals(count: number): Promise<Record<string, number>> {
    const totals: Record<string, number> = {};
    for (const id of Object.keys(await redis.hgetall(K.players(gameId)))) totals[id] = 0;
    for (const q of questions.slice(0, count)) {
      if (s.skipped.includes(q.id)) continue;
      const { pointsByPlayer } = await scoreQuestion(repo, q, deriveRoundId(gameId, q.id));
      for (const [id, p] of Object.entries(pointsByPlayer)) totals[id] = (totals[id] ?? 0) + p;
    }
    return totals;
  }

  // Absolute and idempotent: totals are recomputed from durable data of every scored (non-skipped) question.
  async function scoreAndPersist(q: Question): Promise<{ r: RoundResult; totals: Record<string, number> }> {
    const roundId = deriveRoundId(gameId, q.id);
    const r = await buildResult(q);
    const totals = await durableTotals(s.questionIndex);
    for (const [id, p] of Object.entries(r.scored.pointsByPlayer)) totals[id] = (totals[id] ?? 0) + p;

    await repo.saveRoundScores(
      roundId,
      rankTotals(totals).map((e) => ({ playerId: e.playerId, points: r.scored.pointsByPlayer[e.playerId] ?? 0, totalScore: e.score, rank: e.rank })),
    );
    await repo.saveSubmissions([...r.scored.byPlayer.values()].map((sub) => ({ roundId, questionId: q.id, ...sub })));
    await leaderboard.setTotals(totals);
    result = { questionId: q.id, promise: Promise.resolve(r) };
    return { r, totals };
  }

  function revealFor(playerId: string, r: RoundResult, totalScore: number): RevealPayload {
    const sub = r.scored.byPlayer.get(playerId);
    const answerId = sub?.answerId ?? null;
    return {
      questionId: r.questionId,
      yourRaw: sub?.raw ?? null,
      yourCanonical: answerId ? (r.canonicalById[answerId] ?? answerId) : null,
      valid: answerId !== null,
      matchedCount: answerId ? (r.scored.countByAnswer[answerId] ?? 0) : 0,
      validTotal: r.scored.validTotal,
      points: sub?.score ?? 0,
      totalScore,
      distribution: r.distribution,
    };
  }

  // Must run inside serial().
  async function scoreAndReveal() {
    const q = current()!;
    if (s.state !== 'SCORING') await commit({ state: 'SCORING' });
    const { r, totals } = await scoreAndPersist(q);
    await commit({ state: 'REVEAL' });
    for (const p of players()) io.to(p.socketId).emit('round:reveal', revealFor(p.playerId, r, totals[p.playerId] ?? 0));
    await safe(broadcastLeaderboard(), 'leaderboard broadcast failed');
  }

  async function broadcastLeaderboard(): Promise<void> {
    const wait = lbLastAt + LEADERBOARD_THROTTLE_MS - Date.now();
    if (wait > 0) {
      // Coalesce into one trailing broadcast.
      lbTimer ??= setTimeout(() => {
        lbTimer = undefined;
        void safe(broadcastLeaderboard(), 'leaderboard broadcast failed');
      }, wait);
      return;
    }
    lbLastAt = Date.now();
    const top20 = await leaderboard.top(20);
    const top = top20.slice(0, 10);
    (io.of('/admin') as unknown as AdminIO).emit('admin:leaderboard', { top: top20 });
    await Promise.all(
      players().map(async (p) => io.to(p.socketId).emit('leaderboard:update', { top, me: await leaderboard.entry(p.playerId) })),
    );
  }

  async function broadcastSnapshots() {
    await Promise.all(players().map(async (p) => io.to(p.socketId).emit('state:snapshot', await getSnapshot(p.playerId))));
  }

  async function loadBank(q: Question) {
    const answers = await repo.getAnswers(q.id);
    const bank = answers.flatMap((a) => a.aliases.flatMap((alias) => [alias, a.id]));
    const meta = answers.flatMap((a) => [a.id, a.canonical]);
    if (bank.length) await redis.hset(K.bank(q.id), ...bank);
    if (meta.length) await redis.hset(K.answerMeta(q.id), ...meta);
  }

  // After a restart the Redis hot answers may be missing; refill them from PostgreSQL.
  async function hydrateAnswers(q: Question) {
    const roundId = deriveRoundId(gameId, q.id);
    const subs = await repo.getSubmissions(q.id);
    await Promise.all(
      subs
        .filter((x) => x.roundId === roundId)
        .map((x) => {
          const stored: StoredSubmission = { raw: x.raw, normalized: x.normalized, submittedAt: x.submittedAt };
          return redis.hsetnx(K.answers(q.id), x.playerId, JSON.stringify(stored));
        }),
    );
  }

  async function revealFromDurable(playerId: string, q: Question): Promise<RevealPayload> {
    if (result?.questionId !== q.id) {
      const promise = buildResult(q);
      result = { questionId: q.id, promise };
      promise.catch(() => {
        if (result?.promise === promise) result = null;
      });
    }
    const r = await result.promise;
    return revealFor(playerId, r, await leaderboard.getScore(playerId));
  }

  async function getSnapshot(playerId: string): Promise<StateSnapshotPayload> {
    await load();
    const q = current();
    const now = Date.now();
    const [storedRaw, myTotalScore, revealPayload] = await Promise.all([
      q ? redis.hget(K.answers(q.id), playerId) : null,
      leaderboard.getScore(playerId),
      q && s.state === 'REVEAL' && !s.skipped.includes(q.id) ? revealFromDurable(playerId, q) : null,
    ]);
    const stored = storedRaw ? (JSON.parse(storedRaw) as StoredSubmission) : null;
    return {
      state: s.state,
      serverNow: now,
      questionIndex: s.questionIndex,
      totalQuestions: questions.length,
      question: q ? { id: q.id, text: q.text, maxPoints: q.maxPoints, endsAt: s.endsAt } : null,
      paused: s.paused,
      remainingMs: s.state === 'QUESTION_OPEN' ? (s.paused ? s.remainingMs : Math.max(0, (s.endsAt ?? now) - now)) : null,
      answered: stored !== null,
      myAnswer: stored?.raw ?? null,
      myTotalScore,
      reveal: revealPayload,
    };
  }

  async function accept(q: Question, playerId: string, raw: string, normalized: string, submittedAt: number): Promise<AnswerAckPayload> {
    const roundId = deriveRoundId(gameId, q.id);
    const created = await repo.createSubmission({ roundId, questionId: q.id, playerId, raw, normalized, submittedAt });
    if (created === 'duplicate') return { questionId: q.id, accepted: false, reason: 'duplicate' };
    // The durable insert succeeded, so the answer is accepted even if the steps below fail.
    const stored: StoredSubmission = { raw, normalized, submittedAt };
    await safe(redis.hsetnx(K.answers(q.id), playerId, JSON.stringify(stored)), 'answers hot state write failed');
    await safe(
      verification.enqueue({ submissionId: deriveSubmissionId(roundId, playerId), roundId, questionId: q.id, playerId, raw, normalized }),
      'verification enqueue failed after durable insert; the recovery sweep must re-enqueue it',
    );
    return { questionId: q.id, accepted: true };
  }

  // VERIFYING too: the last group can be resolved between the pending check and the REVIEW commit.
  // advance() re-checks everything inside serial(), so an extra call is harmless.
  verification.onPendingChange((questionId, count) => {
    if (disposed || count !== 0 || (s.state !== 'REVIEW' && s.state !== 'VERIFYING') || current()?.id !== questionId) return;
    void advance(s.questionIndex);
  });

  return {
    async getState() {
      await load();
      return { state: s.state, questionIndex: s.questionIndex, endsAt: s.endsAt, paused: s.paused };
    },

    startQuestion: () =>
      serial(async () => {
        assertState('start a question', ['LOBBY', 'REVEAL']);
        const next = s.state === 'LOBBY' ? 0 : s.questionIndex + 1;
        const q = questions[next];
        if (!q) {
          await commit({ state: 'FINISHED', endsAt: null, paused: false, remainingMs: null });
          const top = await leaderboard.top(10);
          await Promise.all(
            players().map(async (p) => io.to(p.socketId).emit('game:finished', { top, me: await leaderboard.entry(p.playerId) })),
          );
          return;
        }
        await loadBank(q);
        const now = Date.now();
        const endsAt = now + q.durationS * 1000;
        await commit({ state: 'QUESTION_OPEN', questionIndex: next, endsAt, paused: false, remainingMs: null });
        scheduleLock();
        io.emit('question:open', { questionId: q.id, text: q.text, maxPoints: q.maxPoints, endsAt, serverNow: now, index: next, total: questions.length });
      }),

    lockNow,

    forceContinue: () =>
      serial(async () => {
        assertState('forceContinue', ['REVIEW']);
        const q = current()!;
        // REVIEW is entered after drain, but a job re-enqueued later (restart, recovery sweep) may still run.
        await verification.drain(q.id);
        for (const g of await verification.getPendingGroups(q.id)) await verification.reject(q.id, g.normalized);
        await scoreAndReveal();
      }),

    reveal: () =>
      serial(async () => {
        assertState('reveal', ['SCORING']);
        await scoreAndReveal();
      }),

    pause: () =>
      serial(async () => {
        assertState('pause', ['QUESTION_OPEN']);
        if (s.paused) throw new Error('Cannot pause: already paused');
        clearTimeout(lockTimer);
        await commit({ paused: true, remainingMs: Math.max(0, (s.endsAt ?? 0) - Date.now()) });
        await safe(broadcastSnapshots(), 'snapshot broadcast failed');
      }),

    resume: () =>
      serial(async () => {
        assertState('resume', ['QUESTION_OPEN']);
        if (!s.paused) throw new Error('Cannot resume: not paused');
        await commit({ paused: false, endsAt: Date.now() + (s.remainingMs ?? 0), remainingMs: null });
        scheduleLock();
        await safe(broadcastSnapshots(), 'snapshot broadcast failed');
      }),

    skipQuestion: () =>
      serial(async () => {
        assertState('skip the question', ['QUESTION_OPEN', 'LOCKED', 'VERIFYING', 'REVIEW']);
        clearTimeout(lockTimer);
        const q = current()!;
        await commit({ state: 'REVEAL', paused: false, remainingMs: null, skipped: [...s.skipped, q.id] });
        await safe(broadcastSnapshots(), 'snapshot broadcast failed');
      }),

    onStateChange(cb) {
      listeners.push(cb);
    },

    async recover() {
      await load();
      const q = current();
      if (q) await hydrateAnswers(q);
      // Questions already scored; the current one counts once its reveal has happened.
      const scoredCount = s.state === 'REVEAL' || s.state === 'FINISHED' ? s.questionIndex + 1 : s.questionIndex;
      if (scoredCount > 0 && (await leaderboard.top(1)).length === 0) await leaderboard.setTotals(await durableTotals(scoredCount));
      if (s.state === 'QUESTION_OPEN' && !s.paused) scheduleLock();
      else if (s.state === 'LOCKED' && q) {
        await serial(async () => {
          if (s.state === 'LOCKED') await enterVerifying(q);
        });
      } else if (s.state === 'VERIFYING' || s.state === 'REVIEW' || s.state === 'SCORING') void advance(s.questionIndex);
    },

    async submit(playerId, payload) {
      await load();
      const parsed = AnswerSubmitSchema.safeParse(payload);
      if (!parsed.success) {
        const questionId =
          typeof payload === 'object' && payload !== null && 'questionId' in payload && typeof payload.questionId === 'string'
            ? payload.questionId
            : '';
        return { questionId, accepted: false, reason: 'invalid' };
      }
      const { questionId, text } = parsed.data;
      const q = current();
      if (s.state !== 'QUESTION_OPEN' || s.paused || q?.id !== questionId) return { questionId, accepted: false, reason: 'closed' };
      const now = Date.now();
      if (s.endsAt === null || now > s.endsAt + SUBMIT_GRACE_MS) return { questionId, accepted: false, reason: 'late' };
      const normalized = normalize(text);
      if (!normalized) return { questionId, accepted: false, reason: 'invalid' };
      // Registered synchronously after the state check, so lockNow() waits for it before drain.
      const work = accept(q, playerId, text, normalized, now);
      inflight.add(work);
      try {
        return await work;
      } finally {
        inflight.delete(work);
      }
    },

    getSnapshot,

    async getCurrentQuestionId() {
      await load();
      return current()?.id ?? null;
    },

    dispose() {
      disposed = true;
      clearTimeout(lockTimer);
      clearTimeout(retryTimer);
      clearTimeout(lbTimer);
    },
  };
}
