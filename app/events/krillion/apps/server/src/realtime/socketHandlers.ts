import type { Socket } from 'socket.io';
import { K, type ClientToServerEvents, type ServerToClientEvents } from '@krillion/shared';
import { createRateLimiter } from '../auth/rateLimit.js';
import type { RoundManager } from './roundManager.js';
import type { AdminIO, GameIO, RedisLike, SocketData } from './stubs.js';

type PlayerSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const COUNTS_INTERVAL_MS = 1000;
// A real client sends one answer per question, so this only stops floods.
const EVENTS_PER_WINDOW = 10;
const WINDOW_MS = 10_000;
const SNAPSHOT_ATTEMPTS = 3;

export interface SocketHandlerDeps {
  io: GameIO;
  roundManager: RoundManager;
  redis: RedisLike;
  log: (msg: string, err: unknown) => void;
}

// Wires the player namespace and the host counters. Returns a function that stops the timer.
export function registerSocketHandlers({ io, roundManager, redis, log }: SocketHandlerDeps): () => void {
  const admin = io.of('/admin') as unknown as AdminIO;
  const allowSubmit = createRateLimiter(EVENTS_PER_WINDOW, WINDOW_MS);
  const allowResync = createRateLimiter(EVENTS_PER_WINDOW, WINDOW_MS);

  let stateVersion = 0;
  roundManager.onStateChange(() => {
    stateVersion += 1;
  });

  async function sendSnapshot(socket: PlayerSocket, playerId: string) {
    try {
      let seen: number;
      let attempts = 0;
      let snapshot;
      // Rebuild if the round moved on meanwhile, so an old snapshot cannot overwrite a newer event.
      do {
        seen = stateVersion;
        snapshot = await roundManager.getSnapshot(playerId);
      } while (seen !== stateVersion && ++attempts < SNAPSHOT_ATTEMPTS);
      socket.emit('state:snapshot', snapshot);
    } catch (err) {
      log('state:snapshot failed', err);
    }
  }

  async function handleSubmit(socket: PlayerSocket, playerId: string, payload: unknown) {
    const questionId =
      typeof payload === 'object' && payload !== null && 'questionId' in payload && typeof payload.questionId === 'string'
        ? payload.questionId
        : '';
    // The contract has no "rate limited" reason, so 'invalid' is used.
    if (!allowSubmit(playerId)) return socket.emit('answer:ack', { questionId, accepted: false, reason: 'invalid' });
    try {
      socket.emit('answer:ack', await roundManager.submit(playerId, payload));
    } catch (err) {
      log('answer:submit failed', err);
      // No reason: the answer was not stored, and the player may try again.
      socket.emit('answer:ack', { questionId, accepted: false });
    }
  }

  io.on('connection', (socket) => {
    const playerId = socket.data.playerId!;

    // One connection per player. GETSET stores this socket and returns the previous one in a single atomic step,
    // so of two simultaneous connects the later swap always kicks the earlier one and the key names the survivor.
    // Never deleted on disconnect: a late disconnect of an old socket must not remove the newer session.
    redis
      .getset(K.session(playerId), socket.id)
      .then((previous) => {
        const old = previous && previous !== socket.id ? io.sockets.sockets.get(previous) : undefined;
        if (old?.data.playerId !== playerId) return;
        old.emit('error:fatal', { code: 'kicked' });
        old.disconnect(true);
      })
      .catch((err: unknown) => log('session swap failed', err));

    socket.on('answer:submit', (payload: unknown) => void handleSubmit(socket, playerId, payload));
    socket.on('state:resync', () => {
      if (allowResync(playerId)) void sendSnapshot(socket, playerId);
    });
    void sendSnapshot(socket, playerId);
  });

  let counting = false;
  const timer = setInterval(async () => {
    // Skip when no host is watching, and do not pile up requests while Redis is slow.
    if (counting || admin.sockets.size === 0) return;
    counting = true;
    try {
      const questionId = await roundManager.getCurrentQuestionId();
      if (!questionId) return; // the contract's admin:counts needs a question
      const answered = await redis.hlen(K.answers(questionId));
      admin.emit('admin:counts', { questionId, answered, connected: io.sockets.sockets.size });
    } catch (err) {
      log('admin:counts failed', err);
    } finally {
      counting = false;
    }
  }, COUNTS_INTERVAL_MS);

  return () => clearInterval(timer);
}
