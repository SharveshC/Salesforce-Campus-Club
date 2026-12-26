import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { HostLoginBodySchema, JoinBodySchema, K, type IRepo } from '@krillion/shared';
import type { RedisLike, ServerEnv, SocketData } from '../realtime/stubs.js';
import { createRateLimiter } from './rateLimit.js';

const PLAYER_TOKEN_TTL = '12h';
// A whole venue (500 players, with retries) can share one public IP.
const JOIN_LIMIT_PER_MINUTE = 1200;
const HOST_LOGIN_LIMIT_PER_MINUTE = 10;

const TokenSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(['player', 'host']),
  name: z.string(),
});
export type TokenPayload = z.infer<typeof TokenSchema>;

// The host signing key depends on HOST_SECRET, so rotating it invalidates every host token.
function signingKey(role: unknown, env: ServerEnv): string | Buffer {
  return role === 'host'
    ? createHmac('sha256', env.JWT_SECRET).update(env.HOST_SECRET).digest()
    : env.JWT_SECRET;
}

export function signToken(payload: TokenPayload, env: ServerEnv): string {
  const { sub, role, name } = payload;
  const expiresIn = (role === 'host' ? env.HOST_TOKEN_TTL : PLAYER_TOKEN_TTL) as NonNullable<SignOptions['expiresIn']>;
  return jwt.sign({ sub, role, name }, signingKey(role, env), { algorithm: 'HS256', expiresIn });
}

export function verifyToken(token: unknown, env: ServerEnv): TokenPayload | null {
  if (typeof token !== 'string') return null;
  try {
    // The unverified role only selects the key; the signature check below decides.
    const claimed = jwt.decode(token);
    const role = typeof claimed === 'object' ? claimed?.role : undefined;
    const verified = jwt.verify(token, signingKey(role, env), { algorithms: ['HS256'] });
    return TokenSchema.safeParse(verified).data ?? null;
  } catch {
    return null;
  }
}

// Hashing first gives equal lengths, which timingSafeEqual requires.
function secretEquals(given: string, expected: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

function handleError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  const status = error.statusCode ?? 500;
  if (status >= 500) request.log.error(error);
  return reply.code(status).send({ error: status >= 500 ? 'internal error' : 'invalid request' });
}

function routeOptions(maxPerMinute: number) {
  const allow = createRateLimiter(maxPerMinute, 60_000);
  return {
    bodyLimit: 2048,
    errorHandler: handleError,
    onRequest: async (request: FastifyRequest, reply: FastifyReply) => {
      if (!allow(request.ip)) return reply.code(429).send({ error: 'too many requests' });
    },
  };
}

export function registerAuthRoutes(
  app: FastifyInstance,
  { env, repo, redis }: { env: ServerEnv; repo: IRepo; redis: RedisLike },
): void {
  let joining = 0; // join requests in progress, each holding a seat until it ends

  app.post('/api/join', routeOptions(JOIN_LIMIT_PER_MINUTE), async (request, reply) => {
    const body = JoinBodySchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'code and a name of 2 to 20 characters are required' });
    const { code, name } = body.data;
    if (!secretEquals(code, env.JOIN_CODE)) return reply.code(401).send({ error: 'wrong join code' });

    // Reserve before the await: a join that finishes while HLEN is pending must still be counted.
    const reserved = ++joining;
    const playerId = randomUUID();
    try {
      const joined = await redis.hlen(K.players(env.GAME_ID));
      if (joined + reserved > env.MAX_PLAYERS) return reply.code(403).send({ error: 'game is full' });
      await repo.upsertPlayer({ id: playerId, displayName: name });
      await redis.hset(K.players(env.GAME_ID), playerId, name);
    } finally {
      joining -= 1;
    }
    return { token: signToken({ sub: playerId, role: 'player', name }, env), playerId, name };
  });

  app.post('/api/host/login', routeOptions(HOST_LOGIN_LIMIT_PER_MINUTE), async (request, reply) => {
    const body = HostLoginBodySchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'secret is required' });
    if (!secretEquals(body.data.secret, env.HOST_SECRET)) return reply.code(401).send({ error: 'wrong secret' });
    return { token: signToken({ sub: 'host', role: 'host', name: 'Host' }, env) };
  });
}

interface AuthSocket {
  handshake: { auth: Record<string, unknown> };
  data: Partial<SocketData>;
}

export function socketAuth(env: ServerEnv, role: TokenPayload['role']) {
  return (socket: AuthSocket, next: (err?: Error) => void): void => {
    const payload = verifyToken(socket.handshake.auth.token, env);
    if (payload?.role !== role) return next(new Error('unauthorized'));
    Object.assign(socket.data, { role, name: payload.name }, role === 'player' && { playerId: payload.sub });
    next();
  };
}
