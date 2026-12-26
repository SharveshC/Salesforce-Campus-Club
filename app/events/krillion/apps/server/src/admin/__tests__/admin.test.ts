import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminDataAck, IRoundManager, IVerification, PendingGroup, RoundState } from '@krillion/shared';
import { createInMemoryRepo, type GameIO } from '../../realtime/stubs.js';
import { createFakeRedis } from '../../realtime/__tests__/fakeRedis.js';
import { registerAdmin } from '../index.js';

const group = (normalized: string): PendingGroup => ({ normalized, rawExamples: [normalized], playerCount: 1, suggestedCanonical: null, confidence: 0 });

function setup() {
  let current = { state: 'LOBBY' as RoundState, questionIndex: 0, endsAt: null as number | null, paused: false };
  let pending = [group('dragonfruit')];
  const stateListeners: ((s: RoundState) => void)[] = [];
  const pendingListeners: ((q: string, n: number) => void)[] = [];

  const roundManager = {
    getState: vi.fn(async () => ({ ...current })),
    startQuestion: vi.fn(async () => undefined),
    lockNow: vi.fn(async () => undefined),
    forceContinue: vi.fn(async () => undefined),
    reveal: vi.fn(async () => undefined),
    pause: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
    skipQuestion: vi.fn(async () => undefined),
    onStateChange: (cb: (s: RoundState) => void) => void stateListeners.push(cb),
  } satisfies IRoundManager;
  const resolve = async (_q: string, normalized: string) => {
    pending = pending.filter((g) => g.normalized !== normalized);
  };
  const verification = {
    enqueue: vi.fn(async () => undefined),
    drain: vi.fn(async () => undefined),
    pendingCount: vi.fn(async () => pending.length),
    getPendingGroups: vi.fn(async () => pending),
    approve: vi.fn(resolve as IVerification['approve']),
    reject: vi.fn(resolve),
    onPendingChange: (cb: (q: string, n: number) => void) => void pendingListeners.push(cb),
  } satisfies IVerification;

  const broadcast: { event: string; payload: unknown }[] = [];
  const connectListeners: ((s: unknown) => void)[] = [];
  const io = {
    of: () => ({
      on: (_event: 'connection', cb: (s: unknown) => void) => connectListeners.push(cb),
      emit: (event: string, payload: unknown) => broadcast.push({ event, payload }),
    }),
  } as unknown as GameIO;
  const repo = createInMemoryRepo();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  registerAdmin({ io, roundManager, verification, redis: createFakeRedis(), repo, gameId: 'main', logger });

  function connect(role: 'host' | 'player' = 'host') {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const sent: { event: string; payload: unknown }[] = [];
    const socket = {
      id: 'socket-1',
      data: { role },
      on: (event: string, cb: (...args: unknown[]) => void) => handlers.set(event, cb),
      emit: (event: string, payload: unknown) => sent.push({ event, payload }),
    };
    for (const cb of connectListeners) cb(socket);
    const send = (event: string, payload?: unknown) =>
      new Promise<AdminDataAck<unknown>>((ack) => (payload === undefined ? handlers.get(event)!(ack) : handlers.get(event)!(payload, ack)));
    return { send, sent, handlers };
  }

  return {
    roundManager, verification, repo, logger, connect, broadcast,
    set: (patch: Partial<typeof current>) => (current = { ...current, ...patch }),
    changeState: (patch: Partial<typeof current>) => {
      current = { ...current, ...patch };
      for (const cb of stateListeners) cb(current.state);
    },
    changePending: (n: number) => pendingListeners.forEach((cb) => cb('q-1', n)),
  };
}

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const STATES: RoundState[] = ['LOBBY', 'QUESTION_OPEN', 'LOCKED', 'VERIFYING', 'REVIEW', 'SCORING', 'REVEAL', 'FINISHED'];
const REVIEWABLE: RoundState[] = ['QUESTION_OPEN', 'LOCKED', 'VERIFYING', 'REVIEW'];

describe('round commands', () => {
  const cases: [string, Exclude<keyof IRoundManager, 'onStateChange'>, RoundState[], boolean][] = [
    ['round:start', 'startQuestion', ['LOBBY', 'REVEAL'], false],
    ['round:lock', 'lockNow', ['QUESTION_OPEN'], false],
    ['round:forceContinue', 'forceContinue', ['REVIEW'], false],
    ['round:pause', 'pause', ['QUESTION_OPEN'], false],
    ['round:resume', 'resume', ['QUESTION_OPEN'], true],
    ['round:skip', 'skipQuestion', REVIEWABLE, false],
  ];

  it.each(cases)('%s calls %s only in the right states', async (event, method, allowed, paused) => {
    const { send } = t.connect();
    for (const state of STATES) {
      t.roundManager[method].mockClear();
      t.set({ state, paused });
      const res = await send(event);
      if (allowed.includes(state)) {
        expect(res).toEqual({ ok: true });
        expect(t.roundManager[method]).toHaveBeenCalledTimes(1);
      } else {
        expect(res).toEqual({ ok: false, error: expect.stringContaining(state) });
        expect(t.roundManager[method]).not.toHaveBeenCalled();
      }
    }
  });

  it('refuses to pause twice or resume a running question', async () => {
    const { send } = t.connect();
    t.set({ state: 'QUESTION_OPEN', paused: true });
    expect(await send('round:pause')).toEqual({ ok: false, error: expect.stringContaining('already paused') });
    t.set({ paused: false });
    expect(await send('round:resume')).toEqual({ ok: false, error: expect.stringContaining('not paused') });
  });

  it('explains a double click that loses the race', async () => {
    const { send } = t.connect();
    t.roundManager.startQuestion.mockImplementationOnce(async () => {
      t.set({ state: 'QUESTION_OPEN' });
      throw new Error('internal wording');
    });
    expect(await send('round:start')).toEqual({ ok: false, error: expect.stringContaining('QUESTION_OPEN') });
  });

  it('logs an unexpected failure and hides its details from the host', async () => {
    const { send } = t.connect();
    t.roundManager.startQuestion.mockRejectedValueOnce(new Error('postgres://user:secret@db'));
    const res = await send('round:start');
    expect(res.ok).toBe(false);
    expect(res.error).not.toContain('secret');
    expect(t.logger.error).toHaveBeenCalledTimes(1);
  });

  it('refuses a socket without the host role and does not crash without an ack', async () => {
    const player = t.connect('player');
    expect(await player.send('round:start')).toEqual({ ok: false, error: 'unauthorized' });
    expect(t.roundManager.startQuestion).not.toHaveBeenCalled();

    t.connect().handlers.get('round:start')!();
    await vi.waitFor(() => expect(t.roundManager.startQuestion).toHaveBeenCalledTimes(1));
  });
});

describe('review', () => {
  const target = { questionId: 'q-1', normalized: 'dragonfruit' };
  beforeEach(() => t.set({ state: 'REVIEW' }));

  it('lists pending groups', async () => {
    expect(await t.connect().send('review:list', { questionId: 'q-1' })).toEqual({ ok: true, data: [group('dragonfruit')] });
  });

  it('approves into an existing answer or a new one, and rejects', async () => {
    const { send } = t.connect();
    expect(await send('review:approve', { ...target, answerId: 'a-apple' })).toEqual({ ok: true });
    expect(t.verification.approve).toHaveBeenLastCalledWith('q-1', 'dragonfruit', { answerId: 'a-apple' });

    t = setup();
    t.set({ state: 'REVIEW' });
    expect(await t.connect().send('review:approve', { ...target, newCanonical: ' Dragon Fruit ' })).toEqual({ ok: true });
    expect(t.verification.approve).toHaveBeenLastCalledWith('q-1', 'dragonfruit', { newCanonical: 'Dragon Fruit' });

    t = setup();
    t.set({ state: 'REVIEW' });
    expect(await t.connect().send('review:reject', target)).toEqual({ ok: true });
    expect(t.verification.reject).toHaveBeenLastCalledWith('q-1', 'dragonfruit');
  });

  it('refuses bad payloads, other questions, unknown answers and duplicate names', async () => {
    const { send } = t.connect();
    const bad: [string, unknown, string][] = [
      ['review:list', {}, 'Invalid request'],
      ['review:approve', target, 'exactly one'],
      ['review:approve', { ...target, answerId: 'a-apple', newCanonical: 'X' }, 'exactly one'],
      ['review:reject', 'nonsense', 'Invalid request'],
      ['review:reject', { ...target, questionId: 'q-2' }, 'not the current question'],
      ['review:reject', { ...target, normalized: 'other' }, 'no longer waiting'],
      ['review:approve', { ...target, answerId: 'a-ts' }, 'does not belong'],
      ['review:approve', { ...target, newCanonical: '!!!' }, 'at least one letter'],
      ['review:approve', { ...target, newCanonical: 'Red Apple' }, 'Accept it as "Apple"'],
    ];
    for (const [event, payload, message] of bad) {
      expect(await send(event, payload)).toEqual({ ok: false, error: expect.stringContaining(message) });
    }
    expect(t.verification.approve).not.toHaveBeenCalled();
    expect(t.verification.reject).not.toHaveBeenCalled();
  });

  it('refuses changes once scoring has started', async () => {
    const { send } = t.connect();
    for (const state of ['SCORING', 'REVEAL'] as const) {
      t.set({ state });
      expect(await send('review:reject', target)).toEqual({ ok: false, error: expect.stringContaining(state) });
    }
    expect(t.verification.reject).not.toHaveBeenCalled();
  });

  it('applies a double click once', async () => {
    const { send } = t.connect();
    const results = await Promise.all([1, 2].map(() => send('review:approve', { ...target, newCanonical: 'Dragon Fruit' })));
    expect(results.map((r) => r.ok)).toEqual([true, false]);
    expect(t.verification.approve).toHaveBeenCalledTimes(1);
  });

  it('finishes a running approval before forceContinue, but never holds up skip', async () => {
    const { send } = t.connect();
    let finish!: () => void;
    t.verification.approve.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
    const approving = send('review:approve', { ...target, answerId: 'a-apple' });
    await vi.waitFor(() => expect(t.verification.approve).toHaveBeenCalled());
    const continuing = send('round:forceContinue');
    expect(await send('round:skip')).toEqual({ ok: true });
    expect(t.roundManager.forceContinue).not.toHaveBeenCalled();
    finish();
    await Promise.all([approving, continuing]);
    expect(t.roundManager.forceContinue).toHaveBeenCalledTimes(1);
  });
});

describe('updates to the host', () => {
  it('sends state on connect, with the queue size only while answers can be reviewed', async () => {
    const lobby = t.connect();
    await vi.waitFor(() => expect(lobby.sent).toHaveLength(1));
    expect(lobby.sent[0]).toEqual({
      event: 'admin:state',
      payload: { state: 'LOBBY', questionIndex: 0, totalQuestions: 2, endsAt: null, paused: false, question: null },
    });

    t.set({ state: 'REVIEW' });
    const review = t.connect();
    await vi.waitFor(() => expect(review.sent).toHaveLength(2));
    expect(review.sent[0]!.payload).toMatchObject({ state: 'REVIEW', question: { id: 'q-1' } });
    expect(review.sent[1]).toEqual({ event: 'admin:pending', payload: { questionId: 'q-1', count: 1 } });
  });

  it('broadcasts state and queue changes', async () => {
    t.changeState({ state: 'QUESTION_OPEN', questionIndex: 1, endsAt: 123 });
    await vi.waitFor(() => expect(t.broadcast).toHaveLength(1));
    expect(t.broadcast[0]!.payload).toMatchObject({ state: 'QUESTION_OPEN', endsAt: 123, question: { id: 'q-2' } });
    t.changePending(4);
    expect(t.broadcast[1]).toEqual({ event: 'admin:pending', payload: { questionId: 'q-1', count: 4 } });
  });

  it('recovers after the questions fail to load', async () => {
    vi.spyOn(t.repo, 'getQuestions').mockRejectedValueOnce(new Error('db down'));
    t.connect();
    await vi.waitFor(() => expect(t.logger.error).toHaveBeenCalledTimes(1));
    const retry = t.connect();
    await vi.waitFor(() => expect(retry.sent).toHaveLength(1));
  });
});
