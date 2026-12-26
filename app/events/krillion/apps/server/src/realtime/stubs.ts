
import { createHash, randomUUID } from 'node:crypto';
import type { Namespace, Server } from 'socket.io';
import { z } from 'zod';
import {
  K,
  normalize,
  type AdminClientToServerEvents,
  type AdminServerToClientEvents,
  type Answer,
  type ClientToServerEvents,
  type IRepo,
  type IRoundManager,
  type IVerification,
  type PendingGroup,
  type Question,
  type ServerToClientEvents,
  type Verdict,
  type VerdictStatus,
} from '@krillion/shared';

export interface SocketData {
  playerId?: string;
  name?: string;
  role: 'player' | 'host';
}

export type GameIO = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type AdminIO = Namespace<
  AdminClientToServerEvents,
  AdminServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export interface RedisLike {
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  getset(key: string, value: string): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
  hget(key: string, field: string): Promise<string | null>;
  hset(key: string, ...args: (string | number)[]): Promise<number>;
  hsetnx(key: string, field: string, value: string): Promise<number>;
  hgetall(key: string): Promise<Record<string, string>>;
  hlen(key: string): Promise<number>;
  sadd(key: string, ...members: string[]): Promise<number>;
  srem(key: string, ...members: string[]): Promise<number>;
  scard(key: string): Promise<number>;
  smembers(key: string): Promise<string[]>;
  zadd(key: string, ...args: (string | number)[]): Promise<number>;
  zscore(key: string, member: string): Promise<string | null>;
  zrevrank(key: string, member: string): Promise<number | null>;
  zrevrange(
    key: string,
    start: number,
    stop: number,
    withScores?: 'WITHSCORES',
  ): Promise<string[]>;
  quit(): Promise<string>;
}

export interface ServerEnv {
  PORT: number;
  DATABASE_URL: string;
  REDIS_URL: string;
  JWT_SECRET: string;
  HOST_SECRET: string;
  JOIN_CODE: string;
  HOST_TOKEN_TTL: string;
  MAX_PLAYERS: number;
  CORS_ORIGIN: string;
  GAME_ID: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const EnvSchema = z.object({
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1).default('postgres://krillion:krillion@localhost:5432/krillion'),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    JWT_SECRET: z.string().min(8).default('dev-jwt-secret-change-me'),
    HOST_SECRET: z.string().min(4).default('dev-host-secret-change-me'),
    JOIN_CODE: z.string().min(1).default('KRILLION26'),
    HOST_TOKEN_TTL: z.string().min(1).default('30m'),
    MAX_PLAYERS: z.coerce.number().int().positive().default(500),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    GAME_ID: z.string().min(1).default('main'),
  });
  const env = EnvSchema.parse(source);
  // Public default secrets would let anyone forge tokens, so production must set its own.
  if (source.NODE_ENV === 'production' && !(source.JWT_SECRET && source.HOST_SECRET)) {
    throw new Error('JWT_SECRET and HOST_SECRET are required secrets in production');
  }
  return env;
}

export function deriveSubmissionId(roundId: string, playerId: string): string {
  const hex = createHash('sha256').update(`${roundId}:${playerId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createStubRegisterAdmin(): (deps: {
  io: GameIO;
  roundManager: IRoundManager;
  verification: IVerification;
  redis: RedisLike;
  repo: IRepo;
}) => void {
  return () => {
    // M5 replaces this stub once apps/server/src/admin is available.
  };
}

export function createDefaultFixtureData(gameId: string): {
  questions: Question[];
  answers: Record<string, Answer[]>;
} {
  const q0: Question = {
    id: 'q-1',
    gameId,
    position: 0,
    text: 'Name a fruit that is red',
    maxPoints: 1000,
    durationS: 30,
    validationRules: {
      instructions: 'Accept fruits commonly recognized as red.',
      acceptanceCriteria: ['Must be a fruit', 'Commonly red'],
      rejectedExamples: ['Tomato'],
      examples: [
        { answer: 'Apple', valid: true },
        { answer: 'Banana', valid: false },
      ],
    },
    rubricVersion: 1,
  };
  const q1: Question = {
    id: 'q-2',
    gameId,
    position: 1,
    text: 'Name a programming language',
    maxPoints: 1000,
    durationS: 30,
    validationRules: {
      instructions: 'Accept widely recognized programming languages.',
      acceptanceCriteria: ['Must be a programming language'],
      rejectedExamples: ['HTML'],
      examples: [
        { answer: 'TypeScript', valid: true },
        { answer: 'HTML', valid: false },
      ],
    },
    rubricVersion: 1,
  };
  return {
    questions: [q0, q1],
    answers: {
      'q-1': [
        { id: 'a-apple', questionId: 'q-1', canonical: 'Apple', source: 'admin', status: 'approved', aliases: ['apple', 'red apple'] },
        { id: 'a-strawberry', questionId: 'q-1', canonical: 'Strawberry', source: 'admin', status: 'approved', aliases: ['strawberry', 'strawberries'] },
        { id: 'a-cherry', questionId: 'q-1', canonical: 'Cherry', source: 'admin', status: 'approved', aliases: ['cherry', 'cherries'] },
      ],
      'q-2': [
        { id: 'a-ts', questionId: 'q-2', canonical: 'TypeScript', source: 'admin', status: 'approved', aliases: ['typescript', 'ts'] },
        { id: 'a-rust', questionId: 'q-2', canonical: 'Rust', source: 'admin', status: 'approved', aliases: ['rust'] },
        { id: 'a-python', questionId: 'q-2', canonical: 'Python', source: 'admin', status: 'approved', aliases: ['python'] },
      ],
    },
  };
}

export function createInMemoryRepo(options: { gameId?: string; title?: string; questions?: Question[]; answers?: Record<string, Answer[]> } = {}): IRepo & {
  getSavedRoundScores(roundId: string): { playerId: string; points: number; totalScore: number; rank: number }[];
  getSavedRoundStates(gameId: string): unknown[];
  getPlayer(id: string): { id: string; displayName: string } | undefined;
} {
  const gameId = options.gameId ?? 'main';
  const title = options.title ?? 'Krillion Dev Game';
  const defaults = options.questions ? null : createDefaultFixtureData(gameId);
  const questions = (options.questions ?? defaults?.questions ?? []).slice().sort((a, b) => a.position - b.position);
  const answersByQ = new Map<string, Answer[]>();
  const initialAnswers = options.answers ?? defaults?.answers ?? {};
  for (const [qId, list] of Object.entries(initialAnswers)) {
    answersByQ.set(qId, list.map((a) => ({ ...a, aliases: [...a.aliases] })));
  }

  const players = new Map<string, { id: string; displayName: string }>();
  type SubmissionRow = {
    submissionId: string;
    roundId: string;
    questionId: string;
    playerId: string;
    raw: string;
    normalized: string;
    submittedAt: number;
    answerId: string | null;
    verdictStatus: VerdictStatus;
    score: number;
  };
  const submissionsByKey = new Map<string, SubmissionRow>();
  const submissionsById = new Map<string, SubmissionRow>();
  const verdictsBySubId = new Map<string, Verdict>();
  const roundScores = new Map<string, { playerId: string; points: number; totalScore: number; rank: number }[]>();
  const roundStates = new Map<string, unknown[]>();

  const assertAliasFree = (questionId: string, alias: string, ownerId?: string) => {
    const taken = answersByQ.get(questionId)?.some((a) => a.id !== ownerId && a.aliases.includes(alias));
    if (taken) throw new Error(`Alias already belongs to another answer: ${alias}`);
  };

  return {
    async getGame(id) {
      return { id, title };
    },
    async getQuestions(gId) {
      return questions.filter((q) => q.gameId === gId).sort((a, b) => a.position - b.position);
    },
    async getQuestion(questionId) {
      const q = questions.find((item) => item.id === questionId);
      if (!q) throw new Error(`Question not found: ${questionId}`);
      return q;
    },
    async getAnswers(questionId) {
      return (answersByQ.get(questionId) ?? []).filter((a) => a.status === 'approved');
    },
    async addAnswer(a) {
      const existing = answersByQ.get(a.questionId) ?? [];
      const aliases = a.aliases.map((al) => normalize(al));
      for (const alias of aliases) assertAliasFree(a.questionId, alias);
      const created: Answer = {
        id: randomUUID(),
        questionId: a.questionId,
        canonical: a.canonical,
        source: a.source,
        status: a.status,
        aliases,
      };
      existing.push(created);
      answersByQ.set(a.questionId, existing);
      return created;
    },
    async addAlias(answerId: string, aliasNormalized: string) {
      for (const list of answersByQ.values()) {
        const target = list.find((a) => a.id === answerId);
        if (target) {
          assertAliasFree(target.questionId, aliasNormalized, answerId);
          if (!target.aliases.includes(aliasNormalized)) {
            target.aliases.push(aliasNormalized);
          }
          return;
        }
      }
      throw new Error(`Answer not found: ${answerId}`);
    },
    async upsertPlayer(p) {
      players.set(p.id, { ...p });
    },
    async createSubmission(row) {
      const key = `${row.roundId}:${row.playerId}`;
      if (submissionsByKey.has(key)) return 'duplicate';
      const submissionId = deriveSubmissionId(row.roundId, row.playerId);
      const stored: SubmissionRow = {
        submissionId,
        roundId: row.roundId,
        questionId: row.questionId,
        playerId: row.playerId,
        raw: row.raw,
        normalized: row.normalized,
        submittedAt: row.submittedAt,
        answerId: null,
        verdictStatus: 'pending',
        score: 0,
      };
      submissionsByKey.set(key, stored);
      submissionsById.set(submissionId, stored);
      return 'created';
    },
    async saveVerdict(row) {
      const sub = submissionsById.get(row.submissionId);
      if (sub) {
        verdictsBySubId.set(row.submissionId, { ...row.verdict });
        sub.verdictStatus = row.verdict.status;
        sub.answerId = row.verdict.answerId;
      }
    },
    async getSubmissions(questionId) {
      const out = [];
      for (const row of submissionsByKey.values()) {
        if (row.questionId === questionId) {
          out.push({
            submissionId: row.submissionId,
            roundId: row.roundId,
            playerId: row.playerId,
            raw: row.raw,
            normalized: row.normalized,
            submittedAt: row.submittedAt,
          });
        }
      }
      return out;
    },
    async getVerdicts(questionId) {
      const out = [];
      for (const row of submissionsByKey.values()) {
        if (row.questionId !== questionId) continue;
        const v = verdictsBySubId.get(row.submissionId);
        if (v) out.push({ submissionId: row.submissionId, playerId: row.playerId, verdict: v });
      }
      return out;
    },
    async saveRoundScores(roundId: string, rows: { playerId: string; points: number; totalScore: number; rank: number }[]) {
      const byPlayer = new Map((roundScores.get(roundId) ?? []).map((r) => [r.playerId, r]));
      for (const r of rows) byPlayer.set(r.playerId, { ...r });
      roundScores.set(roundId, [...byPlayer.values()]);
    },
    async saveSubmissions(rows: { roundId: string; questionId: string; playerId: string; raw: string; normalized: string; answerId: string | null; verdict: VerdictStatus; score: number; submittedAt: number }[]) {
      for (const row of rows) {
        const key = `${row.roundId}:${row.playerId}`;
        const existing = submissionsByKey.get(key);
        const submissionId = existing?.submissionId ?? deriveSubmissionId(row.roundId, row.playerId);
        const updated = {
          submissionId,
          roundId: row.roundId,
          questionId: row.questionId,
          playerId: row.playerId,
          raw: row.raw,
          normalized: row.normalized,
          submittedAt: row.submittedAt,
          answerId: row.answerId,
          verdictStatus: row.verdict,
          score: row.score,
        };
        submissionsByKey.set(key, updated);
        submissionsById.set(submissionId, updated);
      }
    },
    async saveRoundState(gId: string, snapshot: unknown) {
      const list = roundStates.get(gId) ?? [];
      list.push(snapshot);
      roundStates.set(gId, list);
    },
    getSavedRoundScores(roundId) {
      return roundScores.get(roundId) ?? [];
    },
    getSavedRoundStates(gId) {
      return roundStates.get(gId) ?? [];
    },
    getPlayer(id) {
      return players.get(id);
    },
  };
}

export interface InMemoryVerificationOptions {
  redis: RedisLike;
  repo: IRepo;
  resolver?: (job: {
    submissionId: string;
    questionId: string;
    playerId: string;
    raw: string;
    normalized: string;
    answerIdByAlias: Map<string, string>;
  }) => Promise<Verdict> | Verdict;
}

export function createInMemoryVerification(options: InMemoryVerificationOptions): IVerification {
  const { redis, repo, resolver } = options;
  const listeners = new Set<(questionId: string, count: number) => void>();
  const pendingInFlight = new Map<string, Set<Promise<void>>>();
  const enqueued = new Set<string>();

  const notify = async (questionId: string) => {
    const count = await redis.scard(K.pending(questionId));
    for (const cb of listeners) cb(questionId, count);
  }

  return {
    async enqueue(job) {
      // Jobs are idempotent: a re-enqueue must not overwrite a later host decision.
      if (enqueued.has(job.submissionId)) return;
      enqueued.add(job.submissionId);
      const work = async () => {
        const answers = await repo.getAnswers(job.questionId);
        const aliasMap = new Map<string, string>();
        for (const a of answers) {
          aliasMap.set(normalize(a.canonical), a.id);
          for (const al of a.aliases) aliasMap.set(normalize(al), a.id);
        }

        let verdict: Verdict;
        if (resolver) {
          try {
            verdict = await resolver({ ...job, answerIdByAlias: aliasMap });
          } catch {
            verdict = { status: 'pending', answerId: null, confidence: 0, source: 'llm', suggestedCanonical: null };
          }
        } else {
          const hit = aliasMap.get(job.normalized);
          verdict = hit
            ? { status: 'valid', answerId: hit, confidence: 1, source: 'bank', suggestedCanonical: null }
            : { status: 'invalid', answerId: null, confidence: 0.99, source: 'bank', suggestedCanonical: null };
        }

        await repo.saveVerdict({ submissionId: job.submissionId, verdict });
        await redis.hset(K.verdicts(job.questionId), job.playerId, JSON.stringify(verdict));
        if (verdict.status === 'pending') {
          await redis.sadd(K.pending(job.questionId), job.normalized);
          await notify(job.questionId);
        }
      };

      let set = pendingInFlight.get(job.questionId);
      if (!set) {
        set = new Set();
        pendingInFlight.set(job.questionId, set);
      }
      // Like the real durable queue, enqueue returns before the job finishes; drain waits for it.
      const inFlight = set;
      const running: Promise<void> = work()
        .catch((err: unknown) => {
          enqueued.delete(job.submissionId);
          console.error('verification job failed', err);
        })
        .finally(() => inFlight.delete(running));
      inFlight.add(running);
    },
    async drain(questionId) {
      const set = pendingInFlight.get(questionId);
      while (set && set.size > 0) await Promise.all(set);
    },
    async pendingCount(questionId) {
      return redis.scard(K.pending(questionId));
    },
    async getPendingGroups(questionId) {
      const members = await redis.smembers(K.pending(questionId));
      const subs = await repo.getSubmissions(questionId);
      const verdicts = await repo.getVerdicts(questionId);
      const verdictBySub = new Map(verdicts.map((v) => [v.submissionId, v.verdict]));

      const groups: PendingGroup[] = [];
      for (const norm of members) {
        const matching = subs.filter((s) => s.normalized === norm);
        const rawExamples = Array.from(new Set(matching.map((m) => m.raw))).slice(0, 3);
        const firstVerdict = matching.map((m) => verdictBySub.get(m.submissionId)).find(Boolean);
        groups.push({
          normalized: norm,
          rawExamples,
          playerCount: matching.length,
          suggestedCanonical: firstVerdict?.suggestedCanonical ?? null,
          confidence: firstVerdict?.confidence ?? 0,
        });
      }
      return groups;
    },
    async approve(questionId: string, normalized: string, target: { answerId: string } | { newCanonical: string }) {
      let answerId: string;
      let canonical: string;
      if ('newCanonical' in target) {
        const created = await repo.addAnswer({
          questionId,
          canonical: target.newCanonical,
          aliases: [normalized],
          source: 'admin',
          status: 'approved',
        });
        answerId = created.id;
        canonical = created.canonical;
      } else {
        const answers = await repo.getAnswers(questionId);
        const found = answers.find((a) => a.id === target.answerId);
        if (!found) throw new Error(`Approved answer not found: ${target.answerId}`);
        answerId = found.id;
        canonical = found.canonical;
        await repo.addAlias(answerId, normalized);
      }

      await redis.hset(K.bank(questionId), normalized, answerId);
      await redis.hset(K.answerMeta(questionId), answerId, canonical);

      const subs = await repo.getSubmissions(questionId);
      const verdict: Verdict = {
        status: 'valid',
        answerId,
        confidence: 1,
        source: 'admin',
        suggestedCanonical: null,
      };
      for (const sub of subs) {
        if (sub.normalized !== normalized) continue;
        await repo.saveVerdict({ submissionId: sub.submissionId, verdict });
        await redis.hset(K.verdicts(questionId), sub.playerId, JSON.stringify(verdict));
      }

      await redis.srem(K.pending(questionId), normalized);
      await notify(questionId);
    },
    async reject(questionId: string, normalized: string) {
      const subs = await repo.getSubmissions(questionId);
      const verdict: Verdict = {
        status: 'invalid',
        answerId: null,
        confidence: 1,
        source: 'admin',
        suggestedCanonical: null,
      };
      for (const sub of subs) {
        if (sub.normalized !== normalized) continue;
        await repo.saveVerdict({ submissionId: sub.submissionId, verdict });
        await redis.hset(K.verdicts(questionId), sub.playerId, JSON.stringify(verdict));
      }
      await redis.srem(K.pending(questionId), normalized);
      await notify(questionId);
    },
    onPendingChange(cb: (questionId: string, count: number) => void) {
      listeners.add(cb);
    },
  };
}

