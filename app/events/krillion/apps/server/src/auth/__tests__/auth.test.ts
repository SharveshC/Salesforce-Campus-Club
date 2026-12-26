import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Fastify from 'fastify';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { K } from '@krillion/shared';
import { createFakeRedis } from '../../realtime/__tests__/fakeRedis.js';
import { createInMemoryRepo, loadEnv, type SocketData } from '../../realtime/stubs.js';
import { registerAuthRoutes, signToken, socketAuth, verifyToken } from '../index.js';

const env = loadEnv({ JWT_SECRET: 'jwt-secret-for-tests', HOST_SECRET: 'host-secret-1', JOIN_CODE: 'CODE', GAME_ID: 'g' });

async function setup(overrides: Partial<typeof env> = {}) {
  const app = Fastify();
  const repo = createInMemoryRepo();
  const redis = createFakeRedis();
  registerAuthRoutes(app, { env: { ...env, ...overrides }, repo, redis });
  await app.ready();
  const post = (url: string, payload: object | string, remoteAddress = '10.0.0.1') =>
    app.inject({ method: 'POST', url, payload, remoteAddress, headers: { 'content-type': 'application/json' } });
  return { app, repo, redis, post };
}

afterEach(() => vi.useRealTimers());

describe('POST /api/join', () => {
  it('creates a player and returns a 12h player token', async () => {
    const { post, repo, redis } = await setup();
    const res = await post('/api/join', { code: 'CODE', name: '  Ann  ' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ token: string; playerId: string; name: string }>();
    expect(body.name).toBe('Ann');
    expect(body.playerId).toMatch(/^[0-9a-f-]{36}$/);
    expect(repo.getPlayer(body.playerId)?.displayName).toBe('Ann');
    expect(await redis.hget(K.players('g'), body.playerId)).toBe('Ann');
    expect(verifyToken(body.token, env)).toEqual({ sub: body.playerId, role: 'player', name: 'Ann' });
    const claims = jwt.decode(body.token) as { iat: number; exp: number };
    expect(claims.exp - claims.iat).toBe(12 * 3600);
  });

  it('answers 401 for a wrong code', async () => {
    const { post } = await setup();
    const res = await post('/api/join', { code: 'NOPE', name: 'Ann' });
    expect(res.statusCode).toBe(401);
    expect(typeof res.json<{ error: string }>().error).toBe('string');
  });

  it.each([
    ['short name', { code: 'CODE', name: ' a ' }],
    ['long name', { code: 'CODE', name: 'a'.repeat(21) }],
    ['missing fields', {}],
    ['malformed JSON', '{"code":'],
    ['oversized body', { code: 'CODE', name: 'Ann', junk: 'x'.repeat(5000) }],
  ])('answers 4xx {error} for %s', async (_label, payload) => {
    const { post } = await setup();
    const res = await post('/api/join', payload);
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(Object.keys(res.json())).toEqual(['error']);
  });

  it('enforces MAX_PLAYERS even for simultaneous joins', async () => {
    const { post, redis } = await setup({ MAX_PLAYERS: 3 });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => post('/api/join', { code: 'CODE', name: `p${i}x` })));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(3);
    expect(results.filter((r) => r.statusCode === 403)).toHaveLength(7);
    expect(await redis.hlen(K.players('g'))).toBe(3);
  });

  it('enforces MAX_PLAYERS when a slow player count overlaps another join', async () => {
    const { post, redis, repo } = await setup({ MAX_PLAYERS: 1 });
    const gate = () => {
      let open!: () => void;
      const closed = new Promise<void>((r) => { open = r; });
      return { closed, open };
    };
    const [bSaving, bSave, aCounting, aCount] = [gate(), gate(), gate(), gate()];
    const upsert = repo.upsertPlayer;
    repo.upsertPlayer = async (p) => {
      bSaving.open();
      await bSave.closed;
      await upsert(p);
    };
    const hlen = redis.hlen;
    const join = (name: string) => post('/api/join', { code: 'CODE', name }).then((r) => r.statusCode);

    const b = join('Bob');
    await bSaving.closed; // B holds the only seat but is not in the players hash yet
    redis.hlen = async (key) => {
      const stale = await hlen(key);
      aCounting.open();
      await aCount.closed;
      return stale;
    };
    const a = join('Ann');
    await aCounting.closed; // A has read a count of 0
    bSave.open();
    const bStatus = await b;
    aCount.open();

    expect([bStatus, await a]).toEqual([200, 403]);
    redis.hlen = hlen;
    expect(await redis.hlen(K.players('g'))).toBe(1);
  });

  it('lets 500 players behind one IP join, then limits a flood', async () => {
    const { post } = await setup({ MAX_PLAYERS: 5000 });
    for (let i = 0; i < 500; i++) {
      expect((await post('/api/join', { code: 'CODE', name: `p${i}x` })).statusCode).toBe(200);
    }
    let last = 200;
    for (let i = 0; i < 1000 && last !== 429; i++) last = (await post('/api/join', { code: 'NOPE', name: 'Ann' })).statusCode;
    expect(last).toBe(429);
    expect((await post('/api/join', { code: 'CODE', name: 'Ann' }, '10.0.0.2')).statusCode).toBe(200);
  });

  it('does not leak internal errors', async () => {
    const { post, repo } = await setup();
    repo.upsertPlayer = async () => { throw new Error('pg password wrong'); };
    const res = await post('/api/join', { code: 'CODE', name: 'Ann' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'internal error' });
  });
});

describe('POST /api/host/login', () => {
  it('returns a host token with HOST_TOKEN_TTL', async () => {
    const { post } = await setup();
    const res = await post('/api/host/login', { secret: 'host-secret-1' });
    expect(res.statusCode).toBe(200);
    const { token } = res.json<{ token: string }>();
    expect(verifyToken(token, env)?.role).toBe('host');
    const claims = jwt.decode(token) as { iat: number; exp: number };
    expect(claims.exp - claims.iat).toBe(30 * 60);
  });

  it('rejects a wrong secret and limits guessing, then recovers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { post } = await setup();
    expect((await post('/api/host/login', { secret: 'wrong' })).statusCode).toBe(401);
    for (let i = 0; i < 9; i++) await post('/api/host/login', { secret: 'wrong' });
    expect((await post('/api/host/login', { secret: 'host-secret-1' })).statusCode).toBe(429);
    vi.advanceTimersByTime(61_000);
    expect((await post('/api/host/login', { secret: 'host-secret-1' })).statusCode).toBe(200);
  });
});

describe('tokens', () => {
  const host = { sub: 'host', role: 'host' as const, name: 'Host' };

  it('invalidates host tokens, not player tokens, when HOST_SECRET rotates', () => {
    const rotated = { ...env, HOST_SECRET: 'host-secret-2' };
    expect(verifyToken(signToken(host, env), rotated)).toBeNull();
    expect(verifyToken(signToken({ sub: 'p', role: 'player', name: 'Ann' }, env), rotated)).not.toBeNull();
  });

  it('rejects forged, expired, unsigned and non-string tokens', () => {
    expect(verifyToken(jwt.sign(host, env.JWT_SECRET), env)).toBeNull();
    expect(verifyToken(jwt.sign(host, '', { algorithm: 'none' }), env)).toBeNull();
    expect(verifyToken(jwt.sign({ sub: 'p', role: 'player', name: 'A', exp: 1 }, env.JWT_SECRET), env)).toBeNull();
    for (const bad of [undefined, 42, '', 'a.b.c']) expect(verifyToken(bad, env)).toBeNull();
  });
});

describe('socketAuth', () => {
  it('sets socket.data for the right role and rejects the rest', async () => {
    const http = createServer();
    const server = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(http);
    server.use(socketAuth(env, 'player'));
    const seen: SocketData[] = [];
    server.on('connection', (s) => seen.push(s.data));
    await new Promise<void>((r) => http.listen(0, r));
    const url = `http://localhost:${(http.address() as AddressInfo).port}`;
    const attempt = (token?: string) =>
      new Promise<string>((resolve) => {
        const c = connect(url, { auth: { token }, transports: ['websocket'], reconnection: false });
        c.on('connect', () => { c.close(); resolve('ok'); });
        c.on('connect_error', (e) => { c.close(); resolve(e.message); });
      });
    expect(await attempt(signToken({ sub: 'p1', role: 'player', name: 'Ann' }, env))).toBe('ok');
    expect(await attempt(signToken({ sub: 'host', role: 'host', name: 'Host' }, env))).toBe('unauthorized');
    expect(await attempt('junk')).toBe('unauthorized');
    expect(await attempt()).toBe('unauthorized');
    expect(seen).toEqual([{ playerId: 'p1', name: 'Ann', role: 'player' }]);
    await server.close();
  });
});
