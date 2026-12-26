import { pino } from 'pino';
import type { Socket } from 'socket.io';
import {
  EV,
  ReviewApproveSchema,
  ReviewListSchema,
  ReviewRejectSchema,
  normalize,
  type AdminClientToServerEvents,
  type AdminDataAck,
  type AdminServerToClientEvents,
  type IRepo,
  type IRoundManager,
  type IVerification,
  type PendingGroup,
  type Question,
  type RoundState,
} from '@krillion/shared';
import type { AdminIO, GameIO, RedisLike, SocketData } from '../realtime/stubs.js';

type AdminSocket = Socket<AdminClientToServerEvents, AdminServerToClientEvents, Record<string, never>, SocketData>;
type GameState = Awaited<ReturnType<IRoundManager['getState']>>;

export interface AdminLogger {
  info(details: object, msg: string): void;
  warn(details: object, msg: string): void;
  error(details: object, msg: string): void;
}

export interface AdminDeps {
  io: GameIO;
  roundManager: IRoundManager;
  verification: IVerification;
  redis: RedisLike;
  repo: IRepo;
  gameId?: string;
  logger?: AdminLogger;
}

// An error whose message is safe and useful to show to the host. Any other error is logged and hidden.
class HostError extends Error {}

// Verdicts can still change in these states. Later, scores are final.
const REVIEWABLE: RoundState[] = ['QUESTION_OPEN', 'LOCKED', 'VERIFYING', 'REVIEW'];

interface RoundCommand {
  label: string;
  allowed: RoundState[];
  paused?: boolean; // required pause state, if it matters
  run(roundManager: IRoundManager): Promise<void>;
}

const ROUND_COMMANDS = {
  [EV.ROUND_START]: { label: 'start a question', allowed: ['LOBBY', 'REVEAL'], run: (r) => r.startQuestion() },
  [EV.ROUND_LOCK]: { label: 'lock', allowed: ['QUESTION_OPEN'], run: (r) => r.lockNow() },
  [EV.ROUND_FORCE_CONTINUE]: { label: 'continue', allowed: ['REVIEW'], run: (r) => r.forceContinue() },
  [EV.ROUND_PAUSE]: { label: 'pause', allowed: ['QUESTION_OPEN'], paused: false, run: (r) => r.pause() },
  [EV.ROUND_RESUME]: { label: 'resume', allowed: ['QUESTION_OPEN'], paused: true, run: (r) => r.resume() },
  [EV.ROUND_SKIP]: { label: 'skip', allowed: REVIEWABLE, run: (r) => r.skipQuestion() },
} satisfies Record<string, RoundCommand>;

function assertAllowed({ label, allowed, paused }: RoundCommand, now: GameState): void {
  if (!allowed.includes(now.state)) {
    throw new HostError(`Cannot ${label}: the round is in ${now.state}, expected ${allowed.join(' or ')}`);
  }
  if (paused !== undefined && now.paused !== paused) {
    throw new HostError(`Cannot ${label}: the question is ${now.paused ? 'already paused' : 'not paused'}`);
  }
}

export function registerAdmin(deps: AdminDeps): void {
  const { roundManager, verification, repo } = deps;
  const gameId = deps.gameId ?? process.env.GAME_ID ?? 'main';
  const logger = deps.logger ?? pino({ name: 'krillion-admin' });
  const admin = deps.io.of('/admin') as unknown as AdminIO;

  // Questions do not change during a game. A failed load is retried on the next call.
  let questions: Promise<Question[]> | null = null;
  const loadQuestions = () =>
    (questions ??= repo.getQuestions(gameId).catch((err: unknown) => {
      questions = null;
      throw err;
    }));

  async function readState() {
    const list = await loadQuestions();
    // Read last, so what is sent is never older than the state at this moment.
    const now = await roundManager.getState();
    const question = now.state === 'LOBBY' || now.state === 'FINISHED' ? null : (list[now.questionIndex] ?? null);
    return { ...now, totalQuestions: list.length, question };
  }

  async function sendState(target: Pick<AdminIO, 'emit'> | AdminSocket) {
    const { state, questionIndex, totalQuestions, endsAt, paused, question } = await readState();
    target.emit(EV.ADMIN_STATE, { state, questionIndex, totalQuestions, endsAt, paused, question });
    return { state, question };
  }

  // Review decisions and forceContinue run one at a time, so a double click sees the result of the first click
  // and forceContinue cannot reject a group that is being approved. Lock, pause and skip never wait here.
  let reviewChain: Promise<unknown> = Promise.resolve();
  const inReviewOrder = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = reviewChain.then(fn);
    reviewChain = run.catch(() => undefined);
    return run;
  };

  async function runRoundCommand(command: RoundCommand) {
    assertAllowed(command, await roundManager.getState());
    try {
      await command.run(roundManager);
    } catch (err) {
      logger.warn({ err, command: command.label }, 'round command did not complete');
      // If the state moved on meanwhile (double click, timer), say so. Otherwise it is a real failure.
      assertAllowed(command, await roundManager.getState());
      throw err;
    }
  }

  async function assertReviewable(questionId: string) {
    const { state, question } = await readState();
    if (question?.id !== questionId) throw new HostError('This is not the current question');
    if (!REVIEWABLE.includes(state)) throw new HostError(`Cannot review answers: the round is in ${state}`);
  }

  async function assertPending(questionId: string, normalized: string) {
    await assertReviewable(questionId);
    const groups = await verification.getPendingGroups(questionId);
    if (!groups.some((g) => g.normalized === normalized)) throw new HostError('This answer is no longer waiting for review');
  }

  function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, payload: unknown): T {
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw new HostError(`Invalid request: ${parsed.error.issues[0]?.message ?? 'bad payload'}`);
    return parsed.data;
  }

  async function list(payload: unknown): Promise<PendingGroup[]> {
    const { questionId } = parse(ReviewListSchema, payload);
    await assertReviewable(questionId);
    return verification.getPendingGroups(questionId);
  }

  async function approve(payload: unknown) {
    const { questionId, normalized, answerId, newCanonical } = parse(ReviewApproveSchema, payload);
    await assertPending(questionId, normalized);
    const answers = await repo.getAnswers(questionId);
    if (answerId !== undefined) {
      if (!answers.some((a) => a.id === answerId)) throw new HostError('That answer does not belong to this question');
      return verification.approve(questionId, normalized, { answerId });
    }
    // Two answers for the same thing would split its players into two groups and give both too many points.
    const name = normalize(newCanonical!);
    if (!name) throw new HostError('The new answer needs at least one letter or number');
    const same = answers.find((a) => normalize(a.canonical) === name || a.aliases.includes(name));
    if (same) throw new HostError(`"${same.canonical}" already covers this answer. Accept it as "${same.canonical}" instead`);
    await verification.approve(questionId, normalized, { newCanonical: newCanonical! });
  }

  async function reject(payload: unknown) {
    const { questionId, normalized } = parse(ReviewRejectSchema, payload);
    await assertPending(questionId, normalized);
    await verification.reject(questionId, normalized);
  }

  function handle(socket: AdminSocket, event: string, action: (payload: unknown) => Promise<unknown>) {
    const listener = async (...args: unknown[]) => {
      const last = args.at(-1);
      const ack = typeof last === 'function' ? (last as (res: AdminDataAck<unknown>) => void) : () => undefined;
      const payload = typeof args[0] === 'function' ? undefined : args[0];
      const entry = { event, payload, socketId: socket.id };
      try {
        if (socket.data.role !== 'host') throw new HostError('unauthorized');
        const data = await action(payload);
        logger.info(entry, 'host action done');
        ack(data === undefined ? { ok: true } : { ok: true, data });
      } catch (err) {
        if (err instanceof HostError) {
          logger.warn({ ...entry, reason: err.message }, 'host action refused');
          ack({ ok: false, error: err.message });
        } else {
          logger.error({ ...entry, err }, 'host action failed');
          ack({ ok: false, error: 'Something went wrong on the server. Please try again' });
        }
      }
    };
    // Payloads come from the network, so they are treated as unknown and checked by the action.
    (socket as unknown as { on(event: string, listener: (...args: unknown[]) => void): void }).on(event, (...args) => void listener(...args));
  }

  roundManager.onStateChange(() => {
    sendState(admin).catch((err: unknown) => logger.error({ err }, 'admin:state failed'));
  });
  verification.onPendingChange((questionId, count) => {
    admin.emit(EV.ADMIN_PENDING, { questionId, count });
  });

  admin.on('connection', (socket) => {
    for (const [event, command] of Object.entries<RoundCommand>(ROUND_COMMANDS)) {
      const run = () => runRoundCommand(command);
      handle(socket, event, event === EV.ROUND_FORCE_CONTINUE ? () => inReviewOrder(run) : run);
    }
    handle(socket, EV.REVIEW_LIST, list);
    handle(socket, EV.REVIEW_APPROVE, (payload) => inReviewOrder(() => approve(payload)));
    handle(socket, EV.REVIEW_REJECT, (payload) => inReviewOrder(() => reject(payload)));

    // A host who reconnects also needs the size of the queue, not only the next change to it.
    void (async () => {
      const { state, question } = await sendState(socket);
      if (!question || !REVIEWABLE.includes(state)) return;
      socket.emit(EV.ADMIN_PENDING, { questionId: question.id, count: await verification.pendingCount(question.id) });
    })().catch((err: unknown) => logger.error({ err }, 'initial host state failed'));
  });
}
