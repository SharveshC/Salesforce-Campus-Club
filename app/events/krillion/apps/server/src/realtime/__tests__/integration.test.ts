import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { K, type AdminCountsPayload, type RevealPayload, type StateSnapshotPayload } from '@krillion/shared';
import { createServer, type GameServer } from '../../index.js';
import { createDefaultFixtureData, createInMemoryRepo, loadEnv, type RedisLike } from '../stubs.js';
import { createFakeRedis } from './fakeRedis.js';

const env = loadEnv({
  JWT_SECRET: 'jwt-secret-for-tests',
  HOST_SECRET: 'host-secret-1',
  JOIN_CODE: 'CODE',
  CORS_ORIGIN: 'http://web.test',
});

const servers: GameServer[] = [];
const clients: Socket[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const c of clients.splice(0)) c.close();
  for (const s of servers.splice(0)) await s.close();
});

type Repo = ReturnType<typeof createInMemoryRepo>;

async function boot({ redis = createFakeRedis(), repo = createInMemoryRepo(), port = 0 }: { redis?: RedisLike; repo?: Repo; port?: number } = {}) {
  const server = createServer({ env, redis, repo });
  servers.push(server);
  const boundPort = await server.listen(port, '127.0.0.1');
  return { server, redis, repo, port: boundPort, base: `http://127.0.0.1:${boundPort}` };
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

const join = (base: string, name: string) => post<{ token: string; playerId: string }>(`${base}/api/join`, { code: 'CODE', name });
const hostToken = async (base: string) => (await post<{ token: string }>(`${base}/api/host/login`, { secret: 'host-secret-1' })).token;

// Records every event from the moment the socket is created, so the snapshot sent on connect is never missed.
function client(url: string, token?: unknown) {
  const socket = connect(url, {
    auth: token === undefined ? {} : { token },
    transports: ['websocket'],
    forceNew: true,
    reconnectionDelay: 20,
    reconnectionDelayMax: 50,
  });
  clients.push(socket);
  const events: { name: string; payload: unknown }[] = [];
  socket.onAny((name: string, payload: unknown) => events.push({ name, payload }));
  const all = <T>(name: string) => events.filter((e) => e.name === name).map((e) => e.payload as T);
  const nth = async <T>(name: string, n = 1): Promise<T> => {
    await vi.waitFor(() => expect(all(name).length).toBeGreaterThanOrEqual(n), { timeout: 4000, interval: 5 });
    return all<T>(name)[n - 1]!;
  };
  const submit = async (questionId: string, text: string) => {
    const seen = all('answer:ack').length;
    socket.emit('answer:submit', { questionId, text });
    return nth('answer:ack', seen + 1);
  };
  return { socket, events, all, nth, submit };
}

async function player(base: string, name: string) {
  const joined = await join(base, name);
  const c = client(base, joined.token);
  await c.nth('state:snapshot');
  return { ...c, ...joined };
}

const connectError = (socket: Socket) =>
  new Promise<Error & { data?: unknown }>((resolve, reject) => {
    socket.once('connect_error', resolve);
    socket.once('connect', () => reject(new Error('connected, expected rejection')));
  });

describe('HTTP', () => {
  it('reports health with CORS for the configured origin', async () => {
    const { base } = await boot();
    const res = await fetch(`${base}/api/health`, { headers: { origin: 'http://web.test' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redis: true, db: true });
    expect(res.headers.get('access-control-allow-origin')).toBe('http://web.test');

    const preflight = await fetch(`${base}/api/join`, {
      method: 'OPTIONS',
      headers: { origin: 'http://web.test', 'access-control-request-method': 'POST' },
    });
    expect(preflight.headers.get('access-control-allow-origin')).toBe('http://web.test');

    const polling = await fetch(`${base}/socket.io/?EIO=4&transport=polling`, { headers: { origin: 'http://web.test' } });
    expect(polling.headers.get('access-control-allow-origin')).toBe('http://web.test');
  });

  it('reports a dependency that is down', async () => {
    const redis = createFakeRedis();
    const repo = createInMemoryRepo();
    const { base } = await boot({ redis, repo });
    vi.spyOn(redis, 'ping').mockRejectedValue(new Error('down'));
    vi.spyOn(repo, 'getGame').mockRejectedValue(new Error('down'));
    const res = await fetch(`${base}/api/health`);
    expect(await res.json()).toEqual({ ok: true, redis: false, db: false });
  });

  it('answers unknown routes with {error}', async () => {
    const { base } = await boot();
    const res = await fetch(`${base}/api/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not found' });
  });

  it('takes the client IP from X-Forwarded-For only behind a local or private proxy', async () => {
    const { server } = await boot();
    const login = (remoteAddress: string, forwardedFor: string) =>
      server.app.inject({ method: 'POST', url: '/api/host/login', remoteAddress, headers: { 'x-forwarded-for': forwardedFor }, payload: { secret: 'wrong' } });

    for (let i = 0; i < 12; i++) expect((await login('172.18.0.2', `203.0.113.${i}`)).statusCode).toBe(401);

    const direct: number[] = [];
    for (let i = 0; i < 12; i++) direct.push((await login('198.51.100.7', `203.0.113.${100 + i}`)).statusCode);
    expect(direct.at(-1)).toBe(429);
  });
});

describe('socket auth', () => {
  it('rejects missing, forged and wrong-role tokens on both namespaces', async () => {
    const { base } = await boot();
    const playerToken = (await join(base, 'Ann')).token;
    const host = await hostToken(base);
    const attempts: [string, unknown][] = [
      [base, undefined],
      [base, 'not-a-jwt'],
      [base, host],
      [`${base}/admin`, undefined],
      [`${base}/admin`, playerToken],
    ];
    for (const [url, token] of attempts) {
      const err = await connectError(client(url, token).socket);
      expect(err.message).toBe('unauthorized');
      expect(err.data).toEqual({ code: 'unauthorized' });
    }
  });
});

describe('game over sockets', () => {
  it('runs a full round with duplicate and late submits', async () => {
    const { server, base } = await boot();
    const host = client(`${base}/admin`, await hostToken(base));
    const [a, b, c] = [await player(base, 'Ann'), await player(base, 'Bob'), await player(base, 'Cat')];
    expect(a.all<StateSnapshotPayload>('state:snapshot')[0]).toMatchObject({ state: 'LOBBY', question: null });

    await server.roundManager.startQuestion();
    for (const p of [a, b, c]) expect(await p.nth('question:open')).toMatchObject({ questionId: 'q-1', index: 0, total: 2 });

    expect(await a.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: true });
    expect(await b.submit('q-1', 'apple!')).toEqual({ questionId: 'q-1', accepted: true });
    expect(await a.submit('q-1', 'Cherry')).toEqual({ questionId: 'q-1', accepted: false, reason: 'duplicate' });

    const { endsAt } = await server.roundManager.getState();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(endsAt! + 5000);
    expect(await c.submit('q-1', 'Cherry')).toEqual({ questionId: 'q-1', accepted: false, reason: 'late' });
    clock.mockRestore();
    expect(await c.submit('q-1', 'Cherry')).toEqual({ questionId: 'q-1', accepted: true });

    await server.roundManager.lockNow();
    const reveals = await Promise.all([a, b, c].map((p) => p.nth<RevealPayload>('round:reveal')));
    expect(reveals.map((r) => r.points)).toEqual([333, 333, 667]);
    expect(await a.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: false, reason: 'closed' });
    for (const p of [a, b, c]) {
      await p.nth('round:locked');
      await p.nth('leaderboard:update');
      expect(p.events.filter((e) => e.name.startsWith('admin:'))).toEqual([]);
    }
    await host.nth('admin:leaderboard');
  });

  it('restores a reconnecting player mid-round and answers state:resync', async () => {
    const { server, base } = await boot();
    const a = await player(base, 'Ann');
    await server.roundManager.startQuestion();
    await a.submit('q-1', 'Apple');
    a.socket.disconnect();

    const again = client(base, a.token);
    const snapshot = await again.nth<StateSnapshotPayload>('state:snapshot');
    expect(snapshot).toMatchObject({ state: 'QUESTION_OPEN', answered: true, myAnswer: 'Apple', question: { id: 'q-1' } });

    again.socket.emit('state:resync');
    expect(await again.nth('state:snapshot', 2)).toMatchObject({ answered: true, myAnswer: 'Apple' });
  });

  it('does not send a stale snapshot when the round changes while it is being built', async () => {
    const redis = createFakeRedis();
    const { server, base } = await boot({ redis });
    const { token } = await join(base, 'Ann');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const zscore = redis.zscore.bind(redis);
    const spy = vi.spyOn(redis, 'zscore').mockImplementationOnce(async (k, m) => {
      await gate;
      return zscore(k, m);
    });

    const a = client(base, token);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    await server.roundManager.startQuestion();
    release();
    expect(await a.nth('state:snapshot')).toMatchObject({ state: 'QUESTION_OPEN', question: { id: 'q-1' } });
  });

  it('kicks the old connection and keeps the new session', async () => {
    const { server, redis, base } = await boot();
    const first = await player(base, 'Ann');
    const reason = new Promise<string>((r) => first.socket.once('disconnect', r));

    const second = client(base, first.token);
    await second.nth('state:snapshot');
    expect(await first.nth('error:fatal')).toEqual({ code: 'kicked' });
    expect(await reason).toBe('io server disconnect');
    expect(second.socket.connected).toBe(true);
    expect(await redis.get(K.session(first.playerId))).toBe(second.socket.id);
    expect(server.io.sockets.sockets.size).toBe(1);

    await server.roundManager.startQuestion();
    expect(await second.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: true });
    expect(second.all('error:fatal')).toEqual([]);
  });

  it('decides the kick from session:{playerId} with one atomic swap, and never kicks another player', async () => {
    const { redis, base } = await boot();
    const getset = vi.spyOn(redis, 'getset');
    const first = await player(base, 'Ann');
    const bob = await join(base, 'Bob');
    // A stale session pointing at someone else's socket must not disconnect it.
    await redis.set(K.session(bob.playerId), first.socket.id!);
    const b = client(base, bob.token);
    await b.nth('state:snapshot');
    await new Promise((r) => setTimeout(r, 30));
    expect(first.all('error:fatal')).toEqual([]);
    expect(first.socket.connected).toBe(true);

    const second = client(base, first.token);
    await second.nth('state:snapshot');
    expect(await first.nth('error:fatal')).toEqual({ code: 'kicked' });
    expect(getset).toHaveBeenCalledWith(K.session(first.playerId), second.socket.id);
    expect(first.all('error:fatal')).toHaveLength(1);
    expect(b.socket.connected).toBe(true);
  });

  it('leaves exactly one of two simultaneous connections', async () => {
    const { server, redis, base } = await boot();
    const { token, playerId } = await join(base, 'Ann');
    const pair = [client(base, token), client(base, token)];

    await vi.waitFor(() => expect(pair.flatMap((c) => c.all('error:fatal'))).toEqual([{ code: 'kicked' }]));
    await vi.waitFor(() => expect(pair.filter((c) => c.socket.connected)).toHaveLength(1));
    const [survivor] = pair.filter((c) => c.socket.connected);
    expect(await redis.get(K.session(playerId))).toBe(survivor!.socket.id);
    expect(server.io.sockets.sockets.size).toBe(1);
  });

  it('sends admin:counts every second to hosts only', async () => {
    const { server, base } = await boot();
    const host = client(`${base}/admin`, await hostToken(base));
    const [a, b] = [await player(base, 'Ann'), await player(base, 'Bob')];
    await server.roundManager.startQuestion();
    await a.submit('q-1', 'Apple');

    await vi.waitFor(
      () => expect(host.all<AdminCountsPayload>('admin:counts').at(-1)).toEqual({ questionId: 'q-1', answered: 1, connected: 2 }),
      { timeout: 2500 },
    );
    expect([...a.all('admin:counts'), ...b.all('admin:counts')]).toEqual([]);
  });

  it('never acks accepted when the durable insert fails, and stays up', async () => {
    const repo = createInMemoryRepo();
    const { server, base } = await boot({ repo });
    const logged = vi.spyOn(server.app.log, 'error').mockImplementation(() => undefined);
    const a = await player(base, 'Ann');
    await server.roundManager.startQuestion();
    vi.spyOn(repo, 'createSubmission').mockRejectedValueOnce(new Error('db down'));

    expect(await a.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: false });
    expect(logged).toHaveBeenCalled();
    expect(await a.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: true });
  });

  it('survives malformed payloads', async () => {
    const { server, base } = await boot();
    vi.spyOn(server.app.log, 'error').mockImplementation(() => undefined);
    const a = await player(base, 'Ann');
    await server.roundManager.startQuestion();

    const raw: Socket = a.socket;
    for (const payload of [undefined, null, 7, 'text', [], { questionId: 5 }, { questionId: 'q-1', text: 'x'.repeat(200) }]) {
      raw.emit('answer:submit', payload);
    }
    await a.nth('answer:ack', 7);
    expect(a.all<{ accepted: boolean }>('answer:ack').every((ack) => !ack.accepted)).toBe(true);
    raw.emit('state:resync', { junk: true });
    await a.nth('state:snapshot', 2);
  });

  it('rate limits submits per player, across reconnects', async () => {
    const repo = createInMemoryRepo();
    const { server, base } = await boot({ repo });
    const [a, b] = [await player(base, 'Ann'), await player(base, 'Bob')];
    await server.roundManager.startQuestion();
    const insert = vi.spyOn(repo, 'createSubmission');
    for (let i = 0; i < 30; i++) a.socket.emit('answer:submit', { questionId: 'q-1', text: 'Apple' });
    await a.nth('answer:ack', 30);
    expect(insert).toHaveBeenCalledTimes(10);

    a.socket.disconnect();
    const again = client(base, a.token);
    await again.nth('state:snapshot');
    expect(await again.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: false, reason: 'invalid' });
    expect(await b.submit('q-1', 'Apple')).toEqual({ questionId: 'q-1', accepted: true });
  });
});

describe('restart', () => {
  it('resumes the question timer after a restart mid-question', async () => {
    const fixture = createDefaultFixtureData(env.GAME_ID);
    const repo = createInMemoryRepo({ questions: fixture.questions.map((q) => ({ ...q, durationS: 2 })), answers: fixture.answers });
    const redis = createFakeRedis();
    const before = await boot({ redis, repo });
    const a = await player(before.base, 'Ann');
    await before.server.roundManager.startQuestion();
    await a.submit('q-1', 'Apple');
    const { endsAt } = await before.server.roundManager.getState();

    const dropped = new Promise<string>((r) => a.socket.once('disconnect', r));
    servers.splice(servers.indexOf(before.server), 1);
    await before.server.close();
    // A transport drop, not a server disconnect, so that clients reconnect by themselves.
    expect(await dropped).toBe('transport close');

    const after = await boot({ redis, repo, port: before.port });
    expect(await a.nth('state:snapshot', 2)).toMatchObject({ state: 'QUESTION_OPEN', answered: true, question: { id: 'q-1', endsAt } });
    expect(await a.nth<RevealPayload>('round:reveal')).toMatchObject({ valid: true, points: 1000 });
    expect(Date.now()).toBeGreaterThanOrEqual(endsAt!);
    expect((await after.server.roundManager.getState()).state).toBe('REVEAL');
  });
});
