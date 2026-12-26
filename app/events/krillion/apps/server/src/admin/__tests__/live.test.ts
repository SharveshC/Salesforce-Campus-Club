import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, expect, it, vi } from 'vitest';
import type { AdminDataAck, AdminLeaderboardPayload, AdminStatePayload, PendingGroup, RevealPayload } from '@krillion/shared';
import { createServer, type GameServer } from '../../index.js';
import { createInMemoryRepo, createInMemoryVerification, loadEnv } from '../../realtime/stubs.js';
import { createFakeRedis } from '../../realtime/__tests__/fakeRedis.js';
import { registerAdmin } from '../index.js';

// The real server, round manager and sockets. Only Redis, the repo and the answer checker are in memory.
const env = loadEnv({ JWT_SECRET: 'jwt-secret-for-tests', HOST_SECRET: 'host-secret-1', JOIN_CODE: 'CODE' });
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const servers: GameServer[] = [];
const clients: Socket[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const s of servers.splice(0)) await s.close();
});

async function boot() {
  const redis = createFakeRedis();
  const repo = createInMemoryRepo();
  // Unknown answers go to the host, as the real checker will do.
  const verification = createInMemoryVerification({
    redis,
    repo,
    resolver: ({ normalized, answerIdByAlias }) => {
      const answerId = answerIdByAlias.get(normalized) ?? null;
      return { status: answerId ? 'valid' : 'pending', answerId, confidence: answerId ? 1 : 0.5, source: answerId ? 'bank' : 'llm', suggestedCanonical: null };
    },
  });
  const server = createServer({ env, redis, repo, verification, registerAdmin: (deps) => registerAdmin({ ...deps, gameId: env.GAME_ID, logger: silent }) });
  servers.push(server);
  return `http://127.0.0.1:${await server.listen(0, '127.0.0.1')}`;
}

async function client(base: string, path: string, body: object, namespace = '') {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const { token } = (await res.json()) as { token: string };
  const socket = connect(base + namespace, { auth: { token }, transports: ['websocket'], forceNew: true });
  clients.push(socket);
  const events: { name: string; payload: unknown }[] = [];
  socket.onAny((name: string, payload: unknown) => events.push({ name, payload }));
  const last = <T>(name: string) => events.filter((e) => e.name === name).at(-1)?.payload as T | undefined;
  return { socket, last, wait: (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 }) };
}

const joinAs = async (base: string, name: string) => {
  const c = await client(base, '/api/join', { code: 'CODE', name });
  await c.wait(() => expect(c.last('state:snapshot')).toBeDefined());
  return c;
};

async function hostOn(base: string) {
  const c = await client(base, '/api/host/login', { secret: 'host-secret-1' }, '/admin');
  const state = () => c.last<AdminStatePayload>('admin:state');
  await c.wait(() => expect(state()).toBeDefined());
  const send = <T>(event: string, ...args: unknown[]) => c.socket.timeout(4000).emitWithAck(event, ...args) as Promise<AdminDataAck<T>>;
  const reach = (expected: Partial<AdminStatePayload>) => c.wait(() => expect(state()).toMatchObject(expected));
  return { ...c, send, reach };
}

it('lets a host run a whole game, review answers, pause and skip', async () => {
  const base = await boot();
  const host = await hostOn(base);
  const [ann, bob, cat, dan] = await Promise.all([joinAs(base, 'Ann'), joinAs(base, 'Bob'), joinAs(base, 'Cat'), joinAs(base, 'Dan')]);

  // A double click opens one question, not two.
  const starts = await Promise.all([host.send('round:start'), host.send('round:start')]);
  expect(starts.map((r) => r.ok).sort()).toEqual([false, true]);
  await host.reach({ state: 'QUESTION_OPEN', questionIndex: 0, totalQuestions: 2 });

  expect(await host.send('round:pause')).toEqual({ ok: true });
  await host.reach({ paused: true });
  expect(await host.send('round:resume')).toEqual({ ok: true });
  await host.reach({ paused: false });

  for (const [p, text] of [[ann, 'Apple'], [bob, 'Dragonfruit'], [cat, 'aple'], [dan, 'Car']] as const) {
    p.socket.emit('answer:submit', { questionId: 'q-1', text });
    await p.wait(() => expect(p.last('answer:ack')).toMatchObject({ accepted: true }));
  }
  expect(await host.send('round:lock')).toEqual({ ok: true });
  await host.reach({ state: 'REVIEW' });

  // A host who reconnects in the middle of a review sees the queue at once.
  const second = await hostOn(base);
  await second.wait(() => expect(second.last('admin:pending')).toEqual({ questionId: 'q-1', count: 3 }));

  const queue = await host.send<PendingGroup[]>('review:list', { questionId: 'q-1' });
  expect(queue.data?.map((g) => g.normalized).sort()).toEqual(['aple', 'car', 'dragonfruit']);
  const decide = (event: string, normalized: string, extra = {}) => host.send(event, { questionId: 'q-1', normalized, ...extra });
  expect(await decide('review:approve', 'aple', { answerId: 'a-apple' })).toEqual({ ok: true });
  expect(await decide('review:approve', 'dragonfruit', { newCanonical: 'Dragon Fruit' })).toEqual({ ok: true });
  expect(await decide('review:reject', 'car')).toEqual({ ok: true });

  // The empty queue moves the round on by itself. Three valid answers: two for Apple, one for Dragon Fruit.
  await host.reach({ state: 'REVEAL' });
  const reveals = [ann, bob, cat, dan].map(async (p) => {
    await p.wait(() => expect(p.last('round:reveal')).toBeDefined());
    const { yourCanonical, points } = p.last<RevealPayload>('round:reveal')!;
    return [yourCanonical, points];
  });
  expect(await Promise.all(reveals)).toEqual([['Apple', 333], ['Dragon Fruit', 667], ['Apple', 333], [null, 0]]);
  await host.wait(() => expect(host.last<AdminLeaderboardPayload>('admin:leaderboard')?.top[0]).toMatchObject({ name: 'Bob', score: 667 }));

  expect((await host.send('round:start')).ok).toBe(true);
  await host.reach({ state: 'QUESTION_OPEN', questionIndex: 1 });
  expect((await host.send('round:skip')).ok).toBe(true);
  await host.reach({ state: 'REVEAL', questionIndex: 1 });
  expect((await host.send('round:start')).ok).toBe(true);
  await host.reach({ state: 'FINISHED', question: null });
  expect(await host.send('round:start')).toEqual({ ok: false, error: expect.stringContaining('FINISHED') });
});

it('forceContinue finalizes unreviewed answers as invalid', async () => {
  const base = await boot();
  const host = await hostOn(base);
  const ann = await joinAs(base, 'Ann');
  await host.send('round:start');
  await ann.wait(() => expect(ann.last('question:open')).toBeDefined());
  ann.socket.emit('answer:submit', { questionId: 'q-1', text: 'Dragonfruit' });
  await ann.wait(() => expect(ann.last('answer:ack')).toMatchObject({ accepted: true }));
  await host.send('round:lock');
  await host.reach({ state: 'REVIEW' });
  expect(await host.send('round:forceContinue')).toEqual({ ok: true });
  await ann.wait(() => expect(ann.last('round:reveal')).toMatchObject({ valid: false, points: 0 }));
});
