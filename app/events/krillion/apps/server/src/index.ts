import { realpathSync } from 'node:fs';
import { BlockList, isIPv6, type AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import cors from '@fastify/cors';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { Server, type ExtendedError } from 'socket.io';
import type { IRepo, IVerification } from '@krillion/shared';
import { registerAdmin } from './admin/index.js';
import { registerAuthRoutes, socketAuth } from './auth/index.js';
import { createLeaderboard } from './leaderboard/index.js';
import { createRoundManager, type RoundManager } from './realtime/roundManager.js';
import { registerSocketHandlers } from './realtime/socketHandlers.js';
import {
  createInMemoryRepo,
  createInMemoryVerification,
  createStubRegisterAdmin,
  loadEnv,
  type GameIO,
  type RedisLike,
  type ServerEnv,
} from './realtime/stubs.js';

export interface ServerOptions {
  env: ServerEnv;
  redis: RedisLike;
  repo?: IRepo;
  verification?: IVerification;
  registerAdmin?: ReturnType<typeof createStubRegisterAdmin>;
}

export interface GameServer {
  app: FastifyInstance;
  io: GameIO;
  roundManager: RoundManager;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

const HEALTH_TIMEOUT_MS = 1000;

// Caddy runs on the same host or on a private network. X-Forwarded-For is believed only from such a peer.
const localPeers = new BlockList();
for (const [address, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]] as const) {
  localPeers.addSubnet(address, prefix);
}
for (const [address, prefix] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) {
  localPeers.addSubnet(address, prefix, 'ipv6');
}
// hop 0 is the direct peer, so only one proxy is trusted and a client cannot add fake addresses in front.
const trustLocalProxy = (address: string, hop: number) => hop === 0 && localPeers.check(address, isIPv6(address) ? 'ipv6' : 'ipv4');

const isUp = (check: Promise<unknown>): Promise<boolean> =>
  Promise.race([check.then(() => true, () => false), sleep(HEALTH_TIMEOUT_MS, false, { ref: false })]);

export function createServer(options: ServerOptions): GameServer {
  const { env, redis } = options;
  const repo = options.repo ?? createInMemoryRepo({ gameId: env.GAME_ID });
  const verification = options.verification ?? createInMemoryVerification({ redis, repo });
  const registerAdmin = options.registerAdmin ?? createStubRegisterAdmin();

  const app = Fastify({ logger: { level: 'warn' }, trustProxy: trustLocalProxy });
  const log = (msg: string, err?: unknown) => app.log.error({ err }, msg);

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not found' }));
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? 'internal error' : 'invalid request' });
  });
  app.register(cors, { origin: env.CORS_ORIGIN });
  registerAuthRoutes(app, { env, repo, redis });
  app.get('/api/health', async () => {
    const [redisUp, dbUp] = await Promise.all([isUp(redis.ping()), isUp(repo.getGame(env.GAME_ID))]);
    return { ok: true, redis: redisUp, db: dbUp };
  });

  const io: GameIO = new Server(app.server, {
    cors: { origin: env.CORS_ORIGIN },
    maxHttpBufferSize: 16 * 1024, // every client payload is tiny
  });
  // A rejected socket never connects, so the code travels on connect_error instead of an error:fatal event.
  const guard = (role: 'player' | 'host') => {
    const authenticate = socketAuth(env, role);
    return (socket: Parameters<typeof authenticate>[0], next: (err?: ExtendedError) => void) =>
      authenticate(socket, (err) => next(err && Object.assign(err, { data: { code: 'unauthorized' } })));
  };
  io.use(guard('player'));
  io.of('/admin').use(guard('host'));

  const leaderboard = createLeaderboard({ redis, gameId: env.GAME_ID });
  const roundManager = createRoundManager({ io, redis, repo, verification, leaderboard, gameId: env.GAME_ID, log });
  const stopHandlers = registerSocketHandlers({ io, roundManager, redis, log });
  registerAdmin({ io, roundManager, verification, redis, repo });

  return {
    app,
    io,
    roundManager,
    async listen(port = env.PORT, host = '0.0.0.0') {
      await roundManager.recover(); // before any client can connect
      await app.listen({ port, host });
      return (app.server.address() as AddressInfo).port;
    },
    async close() {
      stopHandlers();
      roundManager.dispose();
      // Closing the transport (not disconnecting the sockets) lets clients reconnect to the next server.
      io.engine.close();
      await app.close();
    },
  };
}

async function main() {
  const env = loadEnv();
  const redis = new Redis(env.REDIS_URL);
  let redisErrorLogged = false;
  // ioredis keeps retrying; report each outage once.
  redis.on('error', (err: NodeJS.ErrnoException) => {
    if (!redisErrorLogged) console.error(`Redis unavailable, retrying: ${err.message || err.code}`);
    redisErrorLogged = true;
  });
  redis.on('ready', () => {
    redisErrorLogged = false;
  });

  // Plug the real modules in here. createRepo already exists but is not wired yet; M3 is still a placeholder:
  //   const repo = createRepo(env.DATABASE_URL);                                  // M6, src/db/repo.ts
  //   const verification = createVerification({ redis, repo });                   // M3, src/verification
  //   createServer({ env, redis, repo, verification, registerAdmin: ... });
  // Until they are wired createServer falls back to the in-memory stubs.
  const server = createServer({ env, redis, registerAdmin: (deps) => registerAdmin({ ...deps, gameId: env.GAME_ID }) });
  console.warn('Using in-memory stubs for repo and verification: data is lost on restart.');

  const shutdown = async () => {
    await server.close();
    redis.disconnect();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  try {
    const port = await server.listen();
    console.log(`Krillion server listening on port ${port}`);
  } catch (err) {
    console.error('Server failed to start:', err instanceof Error ? err.message : err);
    redis.disconnect();
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  void main();
}
