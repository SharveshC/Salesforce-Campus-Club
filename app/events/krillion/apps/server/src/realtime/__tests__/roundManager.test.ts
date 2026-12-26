import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  K,
  SUBMIT_GRACE_MS,
  type IRepo,
  type IVerification,
  type LeaderboardEntry,
  type RevealPayload,
  type StateSnapshotPayload,
  type Verdict,
} from '@krillion/shared';
import { createLeaderboard } from '../../leaderboard/index.js';
import { createRoundManager, deriveRoundId, type RoundManager } from '../roundManager.js';
import {
  createInMemoryRepo,
  createInMemoryVerification,
  deriveSubmissionId,
  type GameIO,
  type RedisLike,
  type SocketData,
} from '../stubs.js';
import { createFakeRedis } from './fakeRedis.js';

// ---------- test doubles ----------

interface Sent { event: string; payload: unknown }

function createFakeIO() {
  const sockets = new Map<string, { id: string; data: SocketData; sent: Sent[]; emit(event: string, payload: unknown): boolean }>();
  const broadcast: Sent[] = [];
  const admin: Sent[] = [];
  const io = {
    sockets: { sockets },
    emit(event: string, payload: unknown) { broadcast.push({ event, payload }); return true; },
    to(id: string) { return { emit: (event: string, payload: unknown) => sockets.get(id)?.emit(event, payload) ?? false }; },
    of(_ns: string) { return { emit(event: string, payload: unknown) { admin.push({ event, payload }); return true; } }; },
  };
  return {
    io: io as unknown as GameIO,
    broadcast,
    admin,
    connect(playerId: string) {
      const sent: Sent[] = [];
      const id = `sock-${playerId}`;
      sockets.set(id, { id, data: { playerId, role: 'player' }, sent, emit(event, payload) { sent.push({ event, payload }); return true; } });
      return sent;
    },
    events(name: string) { return broadcast.filter((b) => b.event === name).map((b) => b.payload); },
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

// Verdicts: bank hit -> valid, "mystery*" -> pending, anything else -> invalid.
const pendingVerdict: Verdict = { status: 'pending', answerId: null, confidence: 0.5, source: 'llm', suggestedCanonical: 'Mystery' };
type Resolver = NonNullable<Parameters<typeof createInMemoryVerification>[0]['resolver']>;
const defaultResolver: Resolver = (job) => {
  const hit = job.answerIdByAlias.get(job.normalized);
  if (hit) return { status: 'valid', answerId: hit, confidence: 1, source: 'bank', suggestedCanonical: null };
  if (job.normalized.startsWith('mystery')) return pendingVerdict;
  return { status: 'invalid', answerId: null, confidence: 0.99, source: 'bank', suggestedCanonical: null };
};

type Repo = ReturnType<typeof createInMemoryRepo>;

interface Env {
  redis: RedisLike;
  repo: Repo;
  verification: IVerification;
  fio: ReturnType<typeof createFakeIO>;
  rm: RoundManager;
  log: ReturnType<typeof vi.fn>;
}

const managers: RoundManager[] = [];

function setup(opts: { redis?: RedisLike; repo?: Repo; resolver?: Resolver | undefined; verification?: IVerification } = {}): Env {
  const redis = opts.redis ?? createFakeRedis();
  const repo = opts.repo ?? createInMemoryRepo();
  const verification = opts.verification ?? createInMemoryVerification({ redis, repo, resolver: opts.resolver ?? defaultResolver });
  const fio = createFakeIO();
  const log = vi.fn();
  const rm = createRoundManager({
    io: fio.io, redis, repo: repo as IRepo, verification, leaderboard: createLeaderboard({ redis, gameId: 'main' }), gameId: 'main', log,
  });
  managers.push(rm);
  return { redis, repo, verification, fio, rm, log };
}

// A fresh manager on the same Redis and Postgres simulates a server restart.
async function restart(env: Env, opts: { resolver?: Resolver } = {}): Promise<Env> {
  env.rm.dispose();
  const next = setup({ redis: env.redis, repo: env.repo, resolver: opts.resolver });
  await next.rm.recover();
  return next;
}

async function stateOf(rm: RoundManager) { return (await rm.getState()).state; }
async function waitForState(rm: RoundManager, state: string) {
  await vi.waitFor(async () => expect(await stateOf(rm)).toBe(state), { timeout: 2000, interval: 5 });
}
function sentOf(sent: Sent[], event: string) { return sent.filter((s) => s.event === event).map((s) => s.payload); }

async function addPlayers(redis: RedisLike, ...ids: string[]) {
  for (const id of ids) await redis.hset(K.players('main'), id, `Name ${id}`);
}

// Runs question 0 with p1/p2 apple, p3 cherry, p4 tomato (invalid) to REVEAL.
async function playFirstRound(env: Env) {
  await env.rm.startQuestion();
  for (const [p, text] of [['p1', 'Apple'], ['p2', 'apple!'], ['p3', 'Cherry'], ['p4', 'Tomato']] as const) {
    expect(await env.rm.submit(p, { questionId: 'q-1', text })).toEqual({ questionId: 'q-1', accepted: true });
  }
  await env.rm.lockNow();
  await waitForState(env.rm, 'REVEAL');
}

afterEach(() => {
  managers.splice(0).forEach((m) => m.dispose());
  vi.useRealTimers();
});

// ---------- tests ----------

describe('startQuestion', () => {
  it('opens question at position 0 from LOBBY, loads the bank and persists state', async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const env = setup();
    await env.rm.recover();
    await env.rm.startQuestion();

    expect(env.fio.events('question:open')).toEqual([
      { questionId: 'q-1', text: 'Name a fruit that is red', maxPoints: 1000, endsAt: 1_030_000, serverNow: 1_000_000, index: 0, total: 2 },
    ]);
    expect(await env.rm.getState()).toEqual({ state: 'QUESTION_OPEN', questionIndex: 0, endsAt: 1_030_000, paused: false });
    const hash = await env.redis.hgetall(K.gameState('main'));
    expect(hash).toMatchObject({ state: 'QUESTION_OPEN', questionIndex: '0', endsAt: '1030000', paused: '0' });
    expect(await env.redis.hget(K.bank('q-1'), 'red apple')).toBe('a-apple');
    expect(await env.redis.hget(K.answerMeta('q-1'), 'a-cherry')).toBe('Cherry');
    expect(await env.rm.getCurrentQuestionId()).toBe('q-1');
    expect(env.repo.getSavedRoundStates('main').length).toBeGreaterThan(0);
  });

  it('opens the next question from REVEAL, then FINISHED with game:finished after the last', async () => {
    const env = setup();
    await addPlayers(env.redis, 'p1', 'p2', 'p3', 'p4');
    const p1 = env.fio.connect('p1');
    await playFirstRound(env);

    await env.rm.startQuestion();
    expect(await env.rm.getState()).toMatchObject({ state: 'QUESTION_OPEN', questionIndex: 1 });
    expect(env.fio.events('question:open').at(-1)).toMatchObject({ questionId: 'q-2', index: 1, total: 2 });

    await env.rm.lockNow();
    await waitForState(env.rm, 'REVEAL');
    await env.rm.startQuestion();
    expect(await stateOf(env.rm)).toBe('FINISHED');
    expect(await env.rm.getCurrentQuestionId()).toBeNull();
    const finished = sentOf(p1, 'game:finished') as { top: LeaderboardEntry[]; me: LeaderboardEntry | null }[];
    expect(finished).toHaveLength(1);
    expect(finished[0]!.me).toMatchObject({ playerId: 'p1', score: 333 });
    expect(finished[0]!.top[0]).toMatchObject({ playerId: 'p3', score: 667, rank: 1 });
  });
});

describe('invalid transitions', () => {
  it('throws readable errors and survives a double click', async () => {
    const env = setup();
    await expect(env.rm.lockNow()).rejects.toThrow(/lock.*LOBBY/);
    await expect(env.rm.forceContinue()).rejects.toThrow(/REVIEW/);
    await expect(env.rm.pause()).rejects.toThrow(/pause/);
    await expect(env.rm.reveal()).rejects.toThrow(/reveal/);
    await expect(env.rm.skipQuestion()).rejects.toThrow(/skip/);

    const results = await Promise.allSettled([env.rm.startQuestion(), env.rm.startQuestion()]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await env.rm.getState()).toMatchObject({ state: 'QUESTION_OPEN', questionIndex: 0 });
    expect(env.fio.events('question:open')).toHaveLength(1);

    const locks = await Promise.allSettled([env.rm.lockNow(), env.rm.lockNow()]);
    expect(locks.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(env.fio.events('round:locked')).toHaveLength(1);
  });
});

describe('submit', () => {
  it('acks accepted, duplicate, closed, invalid and stores hot state', async () => {
    const env = setup();
    expect(await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' })).toEqual({ questionId: 'q-1', accepted: false, reason: 'closed' });
    await env.rm.startQuestion();

    expect(await env.rm.submit('p1', { questionId: 'q-1', text: ' Apple ' })).toEqual({ questionId: 'q-1', accepted: true });
    expect(await env.rm.submit('p1', { questionId: 'q-1', text: 'cherry' })).toEqual({ questionId: 'q-1', accepted: false, reason: 'duplicate' });
    expect(await env.rm.submit('p2', { questionId: 'q-2', text: 'apple' })).toEqual({ questionId: 'q-2', accepted: false, reason: 'closed' });
    expect(await env.rm.submit('p2', { questionId: 'q-1', text: '!!!' })).toEqual({ questionId: 'q-1', accepted: false, reason: 'invalid' });
    expect(await env.rm.submit('p2', { questionId: 'q-1', text: 'x'.repeat(61) })).toMatchObject({ accepted: false, reason: 'invalid' });
    expect(await env.rm.submit('p2', 'garbage')).toEqual({ questionId: '', accepted: false, reason: 'invalid' });

    const stored = JSON.parse((await env.redis.hget(K.answers('q-1'), 'p1'))!) as { raw: string; normalized: string };
    expect(stored).toMatchObject({ raw: 'Apple', normalized: 'apple' });
    const subs = await env.repo.getSubmissions('q-1');
    expect(subs).toHaveLength(1);
    expect(subs[0]!.submissionId).toBe(deriveSubmissionId(subs[0]!.roundId, 'p1'));
  });

  it('rejects late submissions after endsAt + SUBMIT_GRACE_MS', async () => {
    vi.useFakeTimers({ now: 0 });
    const env = setup();
    await env.rm.startQuestion();
    // Keep the lock timer from firing so only the deadline check is exercised.
    vi.setSystemTime(30_000 + SUBMIT_GRACE_MS);
    expect(await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' })).toMatchObject({ accepted: true });
    vi.setSystemTime(30_000 + SUBMIT_GRACE_MS + 1);
    expect(await env.rm.submit('p2', { questionId: 'q-1', text: 'apple' })).toEqual({ questionId: 'q-1', accepted: false, reason: 'late' });
  });

  it('still acks accepted and logs when enqueue fails after the durable insert', async () => {
    const redis = createFakeRedis();
    const repo = createInMemoryRepo();
    const inner = createInMemoryVerification({ redis, repo, resolver: defaultResolver });
    const verification: IVerification = { ...inner, enqueue: async () => { throw new Error('queue down'); } };
    const env = setup({ redis, repo, verification });
    await env.rm.startQuestion();
    expect(await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' })).toEqual({ questionId: 'q-1', accepted: true });
    expect(env.log).toHaveBeenCalledWith(expect.stringMatching(/enqueue/), expect.any(Error));
    expect(await repo.getSubmissions('q-1')).toHaveLength(1);
  });

  it('does not drain before in-flight submits have enqueued', async () => {
    const repo = createInMemoryRepo();
    const gate = deferred();
    const realCreate = repo.createSubmission.bind(repo);
    repo.createSubmission = async (row) => { await gate.promise; return realCreate(row); };
    const env = setup({ repo });
    await addPlayers(env.redis, 'p1');
    const p1 = env.fio.connect('p1');
    await env.rm.startQuestion();

    const ack = env.rm.submit('p1', { questionId: 'q-1', text: 'cherry' });
    await env.rm.lockNow();
    await new Promise((r) => setTimeout(r, 20));
    expect(await stateOf(env.rm)).toBe('VERIFYING');
    gate.resolve();
    expect(await ack).toMatchObject({ accepted: true });
    await waitForState(env.rm, 'REVEAL');
    expect(sentOf(p1, 'round:reveal')[0]).toMatchObject({ valid: true, points: 1000, yourCanonical: 'Cherry' });
  });
});

describe('lock, scoring and reveal', () => {
  it('locks automatically at endsAt + SUBMIT_GRACE_MS', async () => {
    vi.useFakeTimers({ now: 0 });
    const env = setup();
    await env.rm.startQuestion();
    await vi.advanceTimersByTimeAsync(30_000 + SUBMIT_GRACE_MS - 1);
    expect(await stateOf(env.rm)).toBe('QUESTION_OPEN');
    await vi.advanceTimersByTimeAsync(1);
    await waitForState(env.rm, 'REVEAL');
    expect(env.fio.broadcast.map((b) => b.event)).toEqual(expect.arrayContaining(['round:locked', 'round:verifying']));
  });

  it('runs a full round: locked, verifying, scores, reveal per player, then leaderboard', async () => {
    const env = setup();
    await addPlayers(env.redis, 'p1', 'p2', 'p3', 'p4', 'p5');
    const sockets = Object.fromEntries(['p1', 'p2', 'p3', 'p4', 'p5'].map((p) => [p, env.fio.connect(p)]));
    const saveScores = vi.spyOn(env.repo, 'saveRoundScores');
    const saveSubs = vi.spyOn(env.repo, 'saveSubmissions');
    const states: string[] = [];
    env.rm.onStateChange((s) => states.push(s));
    await playFirstRound(env);

    const events = env.fio.broadcast.map((b) => b.event);
    expect(events.indexOf('round:locked')).toBeLessThan(events.indexOf('round:verifying'));
    expect(env.fio.events('round:locked')).toEqual([{ questionId: 'q-1' }]);
    expect(states).toEqual(['QUESTION_OPEN', 'LOCKED', 'VERIFYING', 'SCORING', 'REVEAL']);

    const reveal = (p: string) => sentOf(sockets[p]!, 'round:reveal')[0] as RevealPayload;
    const distribution = [{ canonical: 'Apple', count: 2 }, { canonical: 'Cherry', count: 1 }];
    expect(reveal('p1')).toEqual({ questionId: 'q-1', yourRaw: 'Apple', yourCanonical: 'Apple', valid: true, matchedCount: 2, validTotal: 3, points: 333, totalScore: 333, distribution });
    expect(reveal('p3')).toMatchObject({ yourCanonical: 'Cherry', matchedCount: 1, points: 667, totalScore: 667 });
    expect(reveal('p4')).toMatchObject({ yourRaw: 'Tomato', yourCanonical: null, valid: false, matchedCount: 0, points: 0 });
    expect(reveal('p5')).toMatchObject({ yourRaw: null, valid: false, points: 0, totalScore: 0 });

    // Reveal first, then the leaderboard, on each socket.
    const p1Events = sockets.p1!.map((s) => s.event);
    expect(p1Events.indexOf('round:reveal')).toBeLessThan(p1Events.indexOf('leaderboard:update'));
    const lb = sentOf(sockets.p1!, 'leaderboard:update')[0] as { top: LeaderboardEntry[]; me: LeaderboardEntry };
    expect(lb.top.map((e) => [e.playerId, e.score])).toEqual([['p3', 667], ['p2', 333], ['p1', 333], ['p5', 0], ['p4', 0]]);
    expect(lb.me).toMatchObject({ playerId: 'p1', name: 'Name p1', score: 333 });
    const adminLb = env.fio.admin.filter((a) => a.event === 'admin:leaderboard');
    expect(adminLb).toHaveLength(1);
    expect((adminLb[0]!.payload as { top: LeaderboardEntry[] }).top).toHaveLength(5);

    const roundId = (await env.repo.getSubmissions('q-1'))[0]!.roundId;
    expect(saveScores).toHaveBeenCalledWith(roundId, expect.arrayContaining([
      { playerId: 'p3', points: 667, totalScore: 667, rank: 1 },
      { playerId: 'p1', points: 333, totalScore: 333, rank: 3 },
    ]));
    expect(saveSubs.mock.calls[0]![0]).toEqual(expect.arrayContaining([
      expect.objectContaining({ roundId, questionId: 'q-1', playerId: 'p4', answerId: null, verdict: 'invalid', score: 0 }),
      expect.objectContaining({ playerId: 'p1', answerId: 'a-apple', verdict: 'valid', score: 333 }),
    ]));
    expect(await env.redis.zscore(K.leaderboard('main'), 'p3')).toBe('667');
  });

  it('throttles leaderboard:update to LEADERBOARD_THROTTLE_MS', async () => {
    const env = setup();
    await addPlayers(env.redis, 'p1');
    const p1 = env.fio.connect('p1');
    await playFirstRound(env);
    await env.rm.startQuestion();
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVEAL');
    expect(sentOf(p1, 'round:reveal')).toHaveLength(2);
    expect(sentOf(p1, 'leaderboard:update')).toHaveLength(1);
    await vi.waitFor(() => expect(sentOf(p1, 'leaderboard:update')).toHaveLength(2), { timeout: 1500, interval: 20 });
  });
});

describe('review', () => {
  it('enters REVIEW with pending groups and leaves it automatically when they are resolved', async () => {
    const env = setup();
    const p1 = env.fio.connect('p1');
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'Mystery berry' });
    await env.rm.submit('p2', { questionId: 'q-1', text: 'apple' });
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVIEW');

    await env.verification.approve('q-1', 'mystery berry', { newCanonical: 'Mystery Berry' });
    await waitForState(env.rm, 'REVEAL');
    expect(sentOf(p1, 'round:reveal')[0]).toMatchObject({ valid: true, yourCanonical: 'Mystery Berry', points: 500 });
  });

  it('forceContinue rejects remaining groups via verification and scores them as invalid', async () => {
    const env = setup();
    const p1 = env.fio.connect('p1');
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'mystery one' });
    await env.rm.submit('p2', { questionId: 'q-1', text: 'mystery two' });
    await env.rm.submit('p3', { questionId: 'q-1', text: 'apple' });
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVIEW');
    const reject = vi.spyOn(env.verification, 'reject');

    await env.rm.forceContinue();
    expect(reject.mock.calls.map((c) => c[1]).sort()).toEqual(['mystery one', 'mystery two']);
    expect(await stateOf(env.rm)).toBe('REVEAL');
    expect(sentOf(p1, 'round:reveal')[0]).toMatchObject({ valid: false, points: 0, validTotal: 1 });
    // M2 never writes the verdicts key itself; reject did.
    expect(JSON.parse((await env.redis.hget(K.verdicts('q-1'), 'p1'))!)).toMatchObject({ status: 'invalid', source: 'admin' });
  });

  it('forceContinue is refused while still verifying', async () => {
    const gate = deferred();
    const env = setup({ resolver: async (job) => { await gate.promise; return defaultResolver(job); } });
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' });
    await env.rm.lockNow();
    await expect(env.rm.forceContinue()).rejects.toThrow(/REVIEW/);
    gate.resolve();
    await waitForState(env.rm, 'REVEAL');
  });
});

describe('pause and resume', () => {
  it('freezes the timer, broadcasts snapshots and reschedules the lock from the remaining time', async () => {
    vi.useFakeTimers({ now: 0 });
    const env = setup();
    const p1 = env.fio.connect('p1');
    await env.rm.startQuestion();
    await vi.advanceTimersByTimeAsync(10_000);
    await env.rm.pause();

    expect(await env.rm.getState()).toMatchObject({ state: 'QUESTION_OPEN', paused: true });
    expect(await env.redis.hgetall(K.gameState('main'))).toMatchObject({ paused: '1', remainingMs: '20000' });
    expect(sentOf(p1, 'state:snapshot').at(-1)).toMatchObject({ paused: true, remainingMs: 20_000, state: 'QUESTION_OPEN' });
    expect(await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' })).toMatchObject({ accepted: false, reason: 'closed' });
    await expect(env.rm.pause()).rejects.toThrow(/paused/);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await stateOf(env.rm)).toBe('QUESTION_OPEN');
    await env.rm.resume();
    expect(await env.rm.getState()).toEqual({ state: 'QUESTION_OPEN', questionIndex: 0, endsAt: 90_000, paused: false });
    expect(sentOf(p1, 'state:snapshot').at(-1)).toMatchObject({ paused: false, question: { endsAt: 90_000 } });

    await vi.advanceTimersByTimeAsync(20_000 + SUBMIT_GRACE_MS - 1);
    expect(await stateOf(env.rm)).toBe('QUESTION_OPEN');
    await vi.advanceTimersByTimeAsync(1);
    await waitForState(env.rm, 'REVEAL');
  });
});

describe('skipQuestion', () => {
  it('skips while verifying, sends snapshots, and the question stays unscored across restarts', async () => {
    const gate = deferred();
    const env = setup({ resolver: async (job) => { await gate.promise; return defaultResolver(job); } });
    await addPlayers(env.redis, 'p1');
    const p1 = env.fio.connect('p1');
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' });
    await env.rm.lockNow();
    await env.rm.skipQuestion();
    expect(await stateOf(env.rm)).toBe('REVEAL');
    expect(sentOf(p1, 'state:snapshot').at(-1)).toMatchObject({ state: 'REVEAL', reveal: null });
    gate.resolve();
    await new Promise((r) => setTimeout(r, 20));
    expect(sentOf(p1, 'round:reveal')).toHaveLength(0);

    const env2 = await restart(env);
    const p1b = env2.fio.connect('p1');
    await env2.rm.startQuestion();
    await env2.rm.submit('p1', { questionId: 'q-2', text: 'rust' });
    await env2.rm.lockNow();
    await waitForState(env2.rm, 'REVEAL');
    // Only q-2 counts: 1000 for a unique answer, nothing from the skipped q-1.
    expect(sentOf(p1b, 'round:reveal')[0]).toMatchObject({ points: 1000, totalScore: 1000 });
    expect(await env2.redis.zscore(K.leaderboard('main'), 'p1')).toBe('1000');
  });
});

describe('recover', () => {
  it('reschedules the lock of an open question from the persisted deadline', async () => {
    vi.useFakeTimers({ now: 0 });
    const env = setup();
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'apple' });
    await vi.advanceTimersByTimeAsync(5_000);
    const env2 = await restart(env);

    expect(await env2.rm.getState()).toEqual({ state: 'QUESTION_OPEN', questionIndex: 0, endsAt: 30_000, paused: false });
    // Same roundId after restart, so the durable unique constraint still applies.
    expect(await env2.rm.submit('p1', { questionId: 'q-1', text: 'cherry' })).toMatchObject({ accepted: false, reason: 'duplicate' });
    await vi.advanceTimersByTimeAsync(25_000 + SUBMIT_GRACE_MS - 1);
    expect(await stateOf(env2.rm)).toBe('QUESTION_OPEN');
    await vi.advanceTimersByTimeAsync(1);
    await waitForState(env2.rm, 'REVEAL');
  });

  it('keeps a paused question paused after restart', async () => {
    vi.useFakeTimers({ now: 0 });
    const env = setup();
    await env.rm.startQuestion();
    await vi.advanceTimersByTimeAsync(10_000);
    await env.rm.pause();
    const env2 = await restart(env);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(await env2.rm.getState()).toMatchObject({ state: 'QUESTION_OPEN', paused: true });
    await env2.rm.resume();
    expect((await env2.rm.getState()).endsAt).toBe(130_000);
  });

  for (const crashed of ['LOCKED', 'VERIFYING', 'SCORING'] as const) {
    it(`resumes from ${crashed} to REVEAL with identical, idempotent scores`, async () => {
      const env = setup();
      await addPlayers(env.redis, 'p1', 'p2', 'p3', 'p4');
      await playFirstRound(env);
      const roundId = (await env.repo.getSubmissions('q-1'))[0]!.roundId;
      const firstScores = env.repo.getSavedRoundScores(roundId);
      await env.redis.hset(K.gameState('main'), 'state', crashed);

      env.rm.dispose();
      const env2 = setup({ redis: env.redis, repo: env.repo });
      const p3 = env2.fio.connect('p3');
      await env2.rm.recover();
      await waitForState(env2.rm, 'REVEAL');
      expect(sentOf(p3, 'round:reveal')[0]).toMatchObject({ points: 667, totalScore: 667 });
      expect(env.repo.getSavedRoundScores(roundId)).toEqual(firstScores);
      expect(await env.redis.zscore(K.leaderboard('main'), 'p3')).toBe('667');
      if (crashed === 'LOCKED') expect(env2.fio.events('round:verifying')).toEqual([{ questionId: 'q-1' }]);
    });
  }

  it('re-checks pending in REVIEW: stays with pending, continues at zero', async () => {
    const env = setup();
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'mystery' });
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVIEW');

    const env2 = await restart(env);
    expect(await stateOf(env2.rm)).toBe('REVIEW');
    // Resolved while the server was down.
    await env.verification.reject('q-1', 'mystery');
    const env3 = await restart(env2);
    await waitForState(env3.rm, 'REVEAL');
  });
});

describe('getSnapshot', () => {
  it('returns every A9 field during an open question', async () => {
    vi.useFakeTimers({ now: 0 });
    const env = setup();
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'Apple!' });
    vi.setSystemTime(1_000);
    const snap = await env.rm.getSnapshot('p1');
    expect(snap).toEqual<StateSnapshotPayload>({
      state: 'QUESTION_OPEN', serverNow: 1_000, questionIndex: 0, totalQuestions: 2,
      question: { id: 'q-1', text: 'Name a fruit that is red', maxPoints: 1000, endsAt: 30_000 },
      paused: false, remainingMs: 29_000, answered: true, myAnswer: 'Apple!', myTotalScore: 0, reveal: null,
    });
    expect(await env.rm.getSnapshot('p2')).toMatchObject({ answered: false, myAnswer: null });
  });

  it('returns a lobby snapshot before the game starts', async () => {
    const env = setup();
    await env.rm.recover();
    expect(await env.rm.getSnapshot('p1')).toMatchObject({ state: 'LOBBY', question: null, paused: false, remainingMs: null, answered: false, reveal: null, totalQuestions: 2 });
  });

  it('rebuilds answered state and the reveal from durable data after a restart in REVEAL', async () => {
    const env = setup();
    await addPlayers(env.redis, 'p1', 'p2', 'p3', 'p4');
    const p1 = env.fio.connect('p1');
    await playFirstRound(env);
    const live = sentOf(p1, 'round:reveal')[0];
    // Wipe Redis hot answers so the snapshot must come from Postgres.
    await env.redis.del(K.answers('q-1'));

    const env2 = await restart(env);
    const snap = await env2.rm.getSnapshot('p1');
    expect(snap).toMatchObject({ state: 'REVEAL', answered: true, myAnswer: 'Apple', myTotalScore: 333 });
    expect(snap.reveal).toEqual(live);
  });
});

describe('audit fixes', () => {
  it('re-enqueues an accepted submission whose enqueue failed, before scoring', async () => {
    const redis = createFakeRedis();
    const repo = createInMemoryRepo();
    const inner = createInMemoryVerification({ redis, repo, resolver: defaultResolver });
    let fail = true;
    const verification: IVerification = {
      ...inner,
      enqueue: async (job) => {
        if (fail) { fail = false; throw new Error('queue down'); }
        return inner.enqueue(job);
      },
    };
    const env = setup({ redis, repo, verification });
    await addPlayers(redis, 'p1');
    const p1 = env.fio.connect('p1');
    await env.rm.startQuestion();
    expect(await env.rm.submit('p1', { questionId: 'q-1', text: 'cherry' })).toMatchObject({ accepted: true });
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVEAL');
    expect(sentOf(p1, 'round:reveal')[0]).toMatchObject({ valid: true, points: 1000 });
  });

  it('leaves REVIEW when the last group is resolved while REVIEW is being entered', async () => {
    const redis = createFakeRedis();
    const repo = createInMemoryRepo();
    const inner = createInMemoryVerification({ redis, repo, resolver: defaultResolver });
    let raced = false;
    const verification: IVerification = {
      ...inner,
      // The host resolves the last group between the pending check and the REVIEW commit.
      pendingCount: async (q) => {
        const n = await inner.pendingCount(q);
        if (n > 0 && !raced) { raced = true; await inner.reject(q, 'mystery'); }
        return n;
      },
    };
    const env = setup({ redis, repo, verification });
    await env.rm.startQuestion();
    await env.rm.submit('p1', { questionId: 'q-1', text: 'mystery' });
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVEAL');
  });

  for (const how of ['auto', 'forceContinue'] as const) {
    it(`waits for verification still in flight before scoring out of REVIEW (${how})`, async () => {
      const gate = deferred();
      const env = setup({ resolver: async (job) => { if (job.playerId === 'p2') await gate.promise; return defaultResolver(job); } });
      const p2 = env.fio.connect('p2');
      await env.rm.startQuestion();
      await env.rm.submit('p1', { questionId: 'q-1', text: 'mystery' });
      await env.rm.lockNow();
      await waitForState(env.rm, 'REVIEW');
      // A job still running in REVIEW, e.g. one the verification recovery sweep re-enqueued after a restart.
      const roundId = deriveRoundId('main', 'q-1');
      await env.repo.createSubmission({ roundId, questionId: 'q-1', playerId: 'p2', raw: 'apple', normalized: 'apple', submittedAt: 1 });
      await env.verification.enqueue({ submissionId: deriveSubmissionId(roundId, 'p2'), roundId, questionId: 'q-1', playerId: 'p2', raw: 'apple', normalized: 'apple' });

      const done = how === 'auto' ? env.verification.reject('q-1', 'mystery') : env.rm.forceContinue();
      await new Promise((r) => setTimeout(r, 30));
      expect(await stateOf(env.rm)).toBe('REVIEW');
      gate.resolve();
      await done;
      await waitForState(env.rm, 'REVEAL');
      expect(sentOf(p2, 'round:reveal')[0]).toMatchObject({ valid: true, points: 1000 });
    });
  }

  it('hydrates myTotalScore from PostgreSQL when the Redis leaderboard is missing after a restart', async () => {
    const env = setup();
    await addPlayers(env.redis, 'p1', 'p2', 'p3', 'p4');
    await playFirstRound(env);
    await env.redis.del(K.leaderboard('main'));
    const env2 = await restart(env);
    expect(await env2.rm.getSnapshot('p3')).toMatchObject({ myTotalScore: 667, reveal: { totalScore: 667 } });
  });

  it('persists round snapshots one at a time, in transition order', async () => {
    const repo = createInMemoryRepo();
    let active = 0;
    let maxActive = 0;
    const saved: string[] = [];
    repo.saveRoundState = async (_g, snap) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      // Later writes finish sooner, as they can on a connection pool.
      await new Promise((r) => setTimeout(r, Math.max(1, 20 - saved.length * 5)));
      saved.push((snap as { state: string }).state);
      active -= 1;
    };
    const env = setup({ repo });
    await env.rm.startQuestion();
    await env.rm.lockNow();
    await waitForState(env.rm, 'REVEAL');
    await vi.waitFor(() => expect(saved).toHaveLength(5), { timeout: 2000 });
    expect(saved).toEqual(['QUESTION_OPEN', 'LOCKED', 'VERIFYING', 'SCORING', 'REVEAL']);
    expect(maxActive).toBe(1);
  });
});
