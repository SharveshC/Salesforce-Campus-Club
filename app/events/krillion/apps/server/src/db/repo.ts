import { createHash, randomUUID } from "node:crypto";
import { normalize } from "@krillion/shared";
import { checkDbHealth, createPool, type DbClient, type DbPool } from "./client.js";
import { AliasConflictError, validateGameContent } from "./contentLoader.js";
import type {
  Answer,
  FinalizedSubmissionRow,
  GameContent,
  KrillionRepo,
  Question,
  RoundScoreRow,
  RoundState,
  SubmissionRecord,
  UnqueuedSubmission,
  ValidationRules,
  Verdict,
  VerdictRecord,
  VerdictStatus,
  VerificationJobStatus,
} from "./contracts.js";

function isPgError(err: unknown): err is { code?: string; constraint?: string } {
  return typeof err === "object" && err !== null && "code" in err;
}

function assertVerdictIntegrity(verdict: Verdict): void {
  if (
    typeof verdict.confidence !== "number" ||
    !Number.isFinite(verdict.confidence) ||
    verdict.confidence < 0 ||
    verdict.confidence > 1
  ) {
    throw new Error(`Invalid verdict confidence: ${String(verdict.confidence)}`);
  }
  if (verdict.status === "valid" && !verdict.answerId) {
    throw new Error("Verdict with status 'valid' must include a non-null answerId.");
  }
  if (verdict.status !== "valid" && verdict.answerId !== null) {
    throw new Error(
      `Verdict with status '${verdict.status}' must have answerId === null.`
    );
  }
}

function verificationJobId(submissionId: string): string {
  return `verify:${submissionId}`;
}

function deterministicUuid(seed: string): string {
  const hash = createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function withTransaction<T>(
  pool: DbPool,
  fn: (client: DbClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

interface QuestionRow {
  id: string;
  game_id: string;
  position: number;
  text: string;
  max_points: number;
  duration_s: number;
  validation_rules: ValidationRules;
  rubric_version: number;
}

function mapQuestion(row: QuestionRow): Question {
  return {
    id: row.id,
    gameId: row.game_id,
    position: row.position,
    text: row.text,
    maxPoints: row.max_points,
    durationS: row.duration_s,
    validationRules: row.validation_rules,
    rubricVersion: row.rubric_version,
  };
}

interface AnswerAggRow {
  id: string;
  question_id: string;
  canonical: string;
  source: "admin" | "llm";
  status: "approved" | "pending" | "rejected";
  aliases: string[] | null;
}

function mapAnswer(row: AnswerAggRow): Answer {
  return {
    id: row.id,
    questionId: row.question_id,
    canonical: row.canonical,
    source: row.source,
    status: row.status,
    aliases: row.aliases ?? [],
  };
}

function uniqueNormalizedAliases(canonical: string, aliases: string[]): string[] {
  const result = new Set<string>();
  const canonicalNorm = normalize(canonical);
  if (canonicalNorm) {
    result.add(canonicalNorm);
  }
  for (const alias of aliases) {
    const aliasNorm = normalize(alias);
    if (aliasNorm) {
      result.add(aliasNorm);
    }
  }
  return [...result];
}

export function createRepoFromPool(pool: DbPool): KrillionRepo {
  return {
    async getGame(gameId: string): Promise<{ id: string; title: string }> {
      const res = await pool.query<{ id: string; title: string }>(
        "SELECT id, title FROM games WHERE id = $1",
        [gameId]
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error(`Game not found: ${gameId}`);
      }
      return { id: row.id, title: row.title };
    },

    async getQuestions(gameId: string): Promise<Question[]> {
      const res = await pool.query<QuestionRow>(
        `SELECT id, game_id, position, text, max_points, duration_s, validation_rules, rubric_version
         FROM questions
         WHERE game_id = $1
         ORDER BY position ASC`,
        [gameId]
      );
      return res.rows.map(mapQuestion);
    },

    async getQuestion(questionId: string): Promise<Question> {
      const res = await pool.query<QuestionRow>(
        `SELECT id, game_id, position, text, max_points, duration_s, validation_rules, rubric_version
         FROM questions
         WHERE id = $1`,
        [questionId]
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error(`Question not found: ${questionId}`);
      }
      return mapQuestion(row);
    },

    async getAnswers(questionId: string): Promise<Answer[]> {
      const res = await pool.query<AnswerAggRow>(
        `SELECT
           a.id,
           a.question_id,
           a.canonical,
           a.source,
           a.status,
           COALESCE(
             array_agg(aa.alias_normalized ORDER BY aa.alias_normalized)
               FILTER (WHERE aa.alias_normalized IS NOT NULL),
             ARRAY[]::TEXT[]
           ) AS aliases
         FROM answers a
         LEFT JOIN answer_aliases aa ON aa.answer_id = a.id
         WHERE a.question_id = $1 AND a.status = 'approved'
         GROUP BY a.id
         ORDER BY a.canonical ASC`,
        [questionId]
      );
      return res.rows.map(mapAnswer);
    },

    async addAnswer(a: {
      questionId: string;
      canonical: string;
      aliases: string[];
      source: "admin" | "llm";
      status: "approved" | "pending";
    }): Promise<Answer> {
      const canonical = a.canonical.trim();
      const canonicalNormalized = normalize(canonical);
      if (!canonicalNormalized) {
        throw new Error("Canonical answer must not normalize to an empty string.");
      }
      const normalizedAliases = uniqueNormalizedAliases(canonical, a.aliases);
      const now = Date.now();

      return withTransaction(pool, async (client) => {
        const answerRes = await client.query<{
          id: string;
          question_id: string;
          canonical: string;
          source: "admin" | "llm";
          status: "approved" | "pending" | "rejected";
        }>(
          `INSERT INTO answers (question_id, canonical, canonical_normalized, source, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (question_id, canonical_normalized)
           DO UPDATE SET
             canonical = EXCLUDED.canonical,
             source = EXCLUDED.source,
             status = EXCLUDED.status
           RETURNING id, question_id, canonical, source, status`,
          [a.questionId, canonical, canonicalNormalized, a.source, a.status, now]
        );

        const created = answerRes.rows[0];
        if (!created) {
          throw new Error("Failed to insert answer.");
        }

        for (const aliasNorm of normalizedAliases) {
          const ownerRes = await client.query<{
            answer_id: string;
            canonical: string;
          }>(
            `SELECT aa.answer_id, a.canonical
             FROM answer_aliases aa
             JOIN answers a ON a.id = aa.answer_id
             WHERE aa.question_id = $1 AND aa.alias_normalized = $2`,
            [a.questionId, aliasNorm]
          );
          const owner = ownerRes.rows[0];
          if (owner && owner.answer_id !== created.id) {
            throw new AliasConflictError(
              a.questionId,
              aliasNorm,
              owner.canonical,
              canonical
            );
          }

          try {
            await client.query(
              `INSERT INTO answer_aliases (question_id, answer_id, alias_normalized, created_at)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (answer_id, alias_normalized) DO NOTHING`,
              [a.questionId, created.id, aliasNorm, now]
            );
          } catch (err) {
            if (
              isPgError(err) &&
              err.code === "23505" &&
              err.constraint === "answer_aliases_question_alias_unique"
            ) {
              // Query outside the aborted transaction so we return AliasConflictError cleanly.
              const raceOwner = await pool.query<{ canonical: string }>(
                `SELECT a.canonical
                 FROM answer_aliases aa
                 JOIN answers a ON a.id = aa.answer_id
                 WHERE aa.question_id = $1 AND aa.alias_normalized = $2`,
                [a.questionId, aliasNorm]
              );
              throw new AliasConflictError(
                a.questionId,
                aliasNorm,
                raceOwner.rows[0]?.canonical ?? "unknown",
                canonical
              );
            }
            throw err;
          }
        }

        const aliasesRes = await client.query<{ alias_normalized: string }>(
          `SELECT alias_normalized
           FROM answer_aliases
           WHERE answer_id = $1
           ORDER BY alias_normalized ASC`,
          [created.id]
        );

        return {
          id: created.id,
          questionId: created.question_id,
          canonical: created.canonical,
          source: created.source,
          status: created.status,
          aliases: aliasesRes.rows.map((r) => r.alias_normalized),
        };
      });
    },

    async addAlias(answerId: string, aliasNormalized: string): Promise<void> {
      const cleaned = normalize(aliasNormalized);
      if (!cleaned) {
        throw new Error("Alias must not normalize to an empty string.");
      }

      const answerRes = await pool.query<{
        question_id: string;
        canonical: string;
      }>("SELECT question_id, canonical FROM answers WHERE id = $1", [answerId]);
      const answerRow = answerRes.rows[0];
      if (!answerRow) {
        throw new Error(`Answer not found: ${answerId}`);
      }

      try {
        await pool.query(
          `INSERT INTO answer_aliases (question_id, answer_id, alias_normalized, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (answer_id, alias_normalized) DO NOTHING`,
          [answerRow.question_id, answerId, cleaned, Date.now()]
        );
      } catch (err) {
        if (
          isPgError(err) &&
          err.code === "23505" &&
          err.constraint === "answer_aliases_question_alias_unique"
        ) {
          const ownerRes = await pool.query<{ canonical: string }>(
            `SELECT a.canonical
             FROM answer_aliases aa
             JOIN answers a ON a.id = aa.answer_id
             WHERE aa.question_id = $1 AND aa.alias_normalized = $2`,
            [answerRow.question_id, cleaned]
          );
          const existingCanonical = ownerRes.rows[0]?.canonical ?? "unknown";
          throw new AliasConflictError(
            answerRow.question_id,
            cleaned,
            existingCanonical,
            answerRow.canonical
          );
        }
        throw err;
      }
    },

    async upsertPlayer(p: { id: string; displayName: string }): Promise<void> {
      const displayName = p.displayName.trim();
      const now = Date.now();
      await pool.query(
        `INSERT INTO players (id, display_name, created_at, updated_at)
         VALUES ($1, $2, $3, $3)
         ON CONFLICT (id)
         DO UPDATE SET
           display_name = EXCLUDED.display_name,
           updated_at = EXCLUDED.updated_at`,
        [p.id, displayName, now]
      );
    },

    async createSubmission(row: {
      roundId: string;
      questionId: string;
      playerId: string;
      raw: string;
      normalized: string;
      submittedAt: number;
    }): Promise<"created" | "duplicate"> {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO submissions (round_id, question_id, player_id, raw, normalized, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (round_id, player_id) DO NOTHING
         RETURNING id`,
        [
          row.roundId,
          row.questionId,
          row.playerId,
          row.raw,
          row.normalized,
          row.submittedAt,
        ]
      );
      return res.rowCount === 1 ? "created" : "duplicate";
    },

    async saveVerdict(row: {
      submissionId: string;
      verdict: Verdict;
    }): Promise<void> {
      assertVerdictIntegrity(row.verdict);
      const now = Date.now();

      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO verdicts (
             submission_id, status, answer_id, confidence, source, suggested_canonical, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (submission_id)
           DO UPDATE SET
             status = EXCLUDED.status,
             answer_id = EXCLUDED.answer_id,
             confidence = EXCLUDED.confidence,
             source = EXCLUDED.source,
             suggested_canonical = EXCLUDED.suggested_canonical,
             updated_at = EXCLUDED.updated_at`,
          [
            row.submissionId,
            row.verdict.status,
            row.verdict.answerId,
            row.verdict.confidence,
            row.verdict.source,
            row.verdict.suggestedCanonical,
            now,
          ]
        );

        await client.query(
          `UPDATE verification_jobs
           SET status = 'completed', last_error = NULL, updated_at = $2
           WHERE submission_id = $1`,
          [row.submissionId, now]
        );
      });
    },

    async getSubmissions(questionId: string): Promise<SubmissionRecord[]> {
      const res = await pool.query<{
        submission_id: string;
        round_id: string;
        player_id: string;
        raw: string;
        normalized: string;
        submitted_at: string;
      }>(
        `SELECT
           id AS submission_id,
           round_id,
           player_id,
           raw,
           normalized,
           submitted_at
         FROM submissions
         WHERE question_id = $1
         ORDER BY submitted_at ASC, id ASC`,
        [questionId]
      );

      return res.rows.map((r) => ({
        submissionId: r.submission_id,
        roundId: r.round_id,
        playerId: r.player_id,
        raw: r.raw,
        normalized: r.normalized,
        submittedAt: Number(r.submitted_at),
      }));
    },

    async getVerdicts(questionId: string): Promise<VerdictRecord[]> {
      const res = await pool.query<{
        submission_id: string;
        player_id: string;
        status: VerdictStatus;
        answer_id: string | null;
        confidence: number;
        source: Verdict["source"];
        suggested_canonical: string | null;
      }>(
        `SELECT
           v.submission_id,
           s.player_id,
           v.status,
           v.answer_id,
           v.confidence,
           v.source,
           v.suggested_canonical
         FROM verdicts v
         JOIN submissions s ON s.id = v.submission_id
         WHERE s.question_id = $1`,
        [questionId]
      );

      return res.rows.map((r) => ({
        submissionId: r.submission_id,
        playerId: r.player_id,
        verdict: {
          status: r.status,
          answerId: r.answer_id,
          confidence: Number(r.confidence),
          source: r.source,
          suggestedCanonical: r.suggested_canonical,
        },
      }));
    },

    async saveRoundScores(
      roundId: string,
      rows: RoundScoreRow[]
    ): Promise<void> {
      if (rows.length === 0) {
        return;
      }
      const now = Date.now();
      const playerIds = rows.map((r) => r.playerId);
      const pointsArr = rows.map((r) => r.points);
      const totalScores = rows.map((r) => r.totalScore);
      const ranks = rows.map((r) => r.rank);

      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO round_scores (round_id, player_id, points, total_score, rank, updated_at)
           SELECT $1::uuid, t.player_id, t.points, t.total_score, t.rank, $6::bigint
           FROM unnest($2::uuid[], $3::int[], $4::int[], $5::int[])
             AS t(player_id, points, total_score, rank)
           ON CONFLICT (round_id, player_id)
           DO UPDATE SET
             points = EXCLUDED.points,
             total_score = EXCLUDED.total_score,
             rank = EXCLUDED.rank,
             updated_at = EXCLUDED.updated_at`,
          [roundId, playerIds, pointsArr, totalScores, ranks, now]
        );
      });
    },

    async saveSubmissions(rows: FinalizedSubmissionRow[]): Promise<void> {
      if (rows.length === 0) {
        return;
      }
      const now = Date.now();

      const roundIds = rows.map((r) => r.roundId);
      const questionIds = rows.map((r) => r.questionId);
      const playerIds = rows.map((r) => r.playerId);
      const raws = rows.map((r) => r.raw);
      const normalizeds = rows.map((r) => r.normalized);
      const answerIds = rows.map((r) => r.answerId);
      const verdicts = rows.map((r) => r.verdict);
      const scores = rows.map((r) => r.score);
      const submittedAts = rows.map((r) => r.submittedAt);
      const uniqueRoundIds = [...new Set(roundIds)];

      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO submissions (
             round_id, question_id, player_id, raw, normalized,
             answer_id, verdict, score, submitted_at, finalized_at
           )
           SELECT
             t.round_id, t.question_id, t.player_id, t.raw, t.normalized,
             t.answer_id, t.verdict, t.score, t.submitted_at, $10::bigint
           FROM unnest(
             $1::uuid[], $2::uuid[], $3::uuid[], $4::text[], $5::text[],
             $6::uuid[], $7::text[], $8::int[], $9::bigint[]
           ) AS t(
             round_id, question_id, player_id, raw, normalized,
             answer_id, verdict, score, submitted_at
           )
           ON CONFLICT (round_id, player_id)
           DO UPDATE SET
             answer_id = EXCLUDED.answer_id,
             verdict = EXCLUDED.verdict,
             score = EXCLUDED.score,
             finalized_at = EXCLUDED.finalized_at`,
          [
            roundIds,
            questionIds,
            playerIds,
            raws,
            normalizeds,
            answerIds,
            verdicts,
            scores,
            submittedAts,
            now,
          ]
        );

        await client.query(
          `UPDATE rounds
           SET finalized_at = COALESCE(finalized_at, $2), updated_at = $2
           WHERE id = ANY($1::uuid[])`,
          [uniqueRoundIds, now]
        );
      });
    },

    async saveRoundState(gameId: string, snapshot: unknown): Promise<void> {
      await pool.query(
        `INSERT INTO game_state_snapshots (game_id, snapshot, created_at)
         VALUES ($1, $2::jsonb, $3)`,
        [gameId, JSON.stringify(snapshot), Date.now()]
      );
    },

    async ensureRound(row: {
      id?: string;
      gameId: string;
      questionId: string;
      state: RoundState;
      startedAt?: number | null;
      endsAt?: number | null;
    }): Promise<{ id: string }> {
      const id = row.id ?? randomUUID();
      const now = Date.now();
      const res = await pool.query<{ id: string }>(
        `INSERT INTO rounds (id, game_id, question_id, state, started_at, ends_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (game_id, question_id)
         DO UPDATE SET
           state = EXCLUDED.state,
           started_at = COALESCE(EXCLUDED.started_at, rounds.started_at),
           ends_at = EXCLUDED.ends_at,
           updated_at = EXCLUDED.updated_at
         RETURNING id`,
        [
          id,
          row.gameId,
          row.questionId,
          row.state,
          row.startedAt ?? null,
          row.endsAt ?? null,
          now,
        ]
      );
      const round = res.rows[0];
      if (!round) {
        throw new Error("Failed to upsert round.");
      }
      return round;
    },

    async recordVerificationJob(row: {
      submissionId: string;
      questionId: string;
      status: VerificationJobStatus;
      attempts?: number;
      lastError?: string | null;
    }): Promise<void> {
      const now = Date.now();
      await pool.query(
        `INSERT INTO verification_jobs (
           id, submission_id, question_id, status, attempts, last_error, enqueued_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (submission_id)
         DO UPDATE SET
           status = EXCLUDED.status,
           attempts = GREATEST(verification_jobs.attempts, EXCLUDED.attempts),
           last_error = EXCLUDED.last_error,
           updated_at = EXCLUDED.updated_at`,
        [
          verificationJobId(row.submissionId),
          row.submissionId,
          row.questionId,
          row.status,
          row.attempts ?? 0,
          row.lastError ?? null,
          now,
        ]
      );
    },

    async getUnqueuedSubmissions(
      questionId?: string
    ): Promise<UnqueuedSubmission[]> {
      const params: unknown[] = [];
      let filter = "";
      if (questionId) {
        params.push(questionId);
        filter = "AND s.question_id = $1";
      }

      const res = await pool.query<{
        submission_id: string;
        round_id: string;
        question_id: string;
        player_id: string;
        raw: string;
        normalized: string;
        submitted_at: string;
      }>(
        `SELECT
           s.id AS submission_id,
           s.round_id,
           s.question_id,
           s.player_id,
           s.raw,
           s.normalized,
           s.submitted_at
         FROM submissions s
         LEFT JOIN verdicts v ON v.submission_id = s.id
         LEFT JOIN verification_jobs vj ON vj.submission_id = s.id
         WHERE v.submission_id IS NULL
           AND (vj.submission_id IS NULL OR vj.status = 'failed')
           ${filter}
         ORDER BY s.submitted_at ASC, s.id ASC`,
        params
      );

      return res.rows.map((r) => ({
        submissionId: r.submission_id,
        roundId: r.round_id,
        questionId: r.question_id,
        playerId: r.player_id,
        raw: r.raw,
        normalized: r.normalized,
        submittedAt: Number(r.submitted_at),
      }));
    },

    async getLatestRoundState(
      gameId: string
    ): Promise<{ snapshot: unknown; createdAt: number } | null> {
      const res = await pool.query<{
        snapshot: unknown;
        created_at: string;
      }>(
        `SELECT snapshot, created_at
         FROM game_state_snapshots
         WHERE game_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [gameId]
      );
      const row = res.rows[0];
      if (!row) {
        return null;
      }
      return {
        snapshot: row.snapshot,
        createdAt: Number(row.created_at),
      };
    },

    async ping(): Promise<boolean> {
      return checkDbHealth(pool);
    },

    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function createRepo(databaseUrl: string): KrillionRepo {
  const pool = createPool(databaseUrl);
  return createRepoFromPool(pool);
}

/**
 * In-memory implementation of IRepo / KrillionRepo for tests and M2/M3 local
 * development without Postgres. Enforces the same uniqueness and alias-integrity
 * rules as the Postgres schema.
 */
export function createInMemoryRepo(rawContent: GameContent): KrillionRepo {
  const content = validateGameContent(rawContent);

  const games = new Map<string, { id: string; title: string }>();
  const questions = new Map<string, Question>();
  const answers = new Map<string, Answer>();
  // questionId -> Map<aliasNormalized, answerId>
  const aliasIndex = new Map<string, Map<string, string>>();
  const players = new Map<string, { id: string; displayName: string }>();
  // `${gameId}:${questionId}` -> roundId
  const roundIdsByKey = new Map<string, string>();
  const rounds = new Map<
    string,
    { id: string; gameId: string; questionId: string; state: RoundState }
  >();
  // `${roundId}:${playerId}` -> SubmissionRecord
  const submissionsByRoundPlayer = new Map<string, SubmissionRecord>();
  const submissionsById = new Map<
    string,
    SubmissionRecord & {
      questionId: string;
      answerId: string | null;
      verdict: VerdictStatus | null;
      score: number | null;
    }
  >();
  const verdictsBySubmissionId = new Map<string, Verdict>();
  const verificationJobs = new Map<
    string,
    { status: VerificationJobStatus; attempts: number; lastError: string | null }
  >();
  const roundScores = new Map<string, Map<string, RoundScoreRow>>();
  const snapshots = new Map<string, { snapshot: unknown; createdAt: number }[]>();

  games.set(content.gameId, { id: content.gameId, title: content.title });

  for (const q of content.questions) {
    const questionId = deterministicUuid(`${content.gameId}:q:${q.position}`);
    questions.set(questionId, {
      id: questionId,
      gameId: content.gameId,
      position: q.position,
      text: q.text,
      maxPoints: q.maxPoints,
      durationS: q.durationS,
      validationRules: structuredClone(q.validationRules),
      rubricVersion: q.rubricVersion,
    });

    const qAliases = new Map<string, string>();
    aliasIndex.set(questionId, qAliases);

    for (const a of q.answers) {
      const canonicalNorm = normalize(a.canonical);
      const answerId = deterministicUuid(`${questionId}:a:${canonicalNorm}`);
      const aliases = uniqueNormalizedAliases(a.canonical, a.aliases);

      for (const aliasNorm of aliases) {
        const existingId = qAliases.get(aliasNorm);
        if (existingId && existingId !== answerId) {
          const existingAnswer = answers.get(existingId);
          throw new AliasConflictError(
            questionId,
            aliasNorm,
            existingAnswer?.canonical ?? "unknown",
            a.canonical
          );
        }
        qAliases.set(aliasNorm, answerId);
      }

      answers.set(answerId, {
        id: answerId,
        questionId,
        canonical: a.canonical,
        source: "admin",
        status: "approved",
        aliases,
      });
    }
  }

  return {
    async getGame(gameId: string): Promise<{ id: string; title: string }> {
      const game = games.get(gameId);
      if (!game) {
        throw new Error(`Game not found: ${gameId}`);
      }
      return { ...game };
    },

    async getQuestions(gameId: string): Promise<Question[]> {
      return [...questions.values()]
        .filter((q) => q.gameId === gameId)
        .sort((a, b) => a.position - b.position)
        .map((q) => structuredClone(q));
    },

    async getQuestion(questionId: string): Promise<Question> {
      const question = questions.get(questionId);
      if (!question) {
        throw new Error(`Question not found: ${questionId}`);
      }
      return structuredClone(question);
    },

    async getAnswers(questionId: string): Promise<Answer[]> {
      return [...answers.values()]
        .filter((a) => a.questionId === questionId && a.status === "approved")
        .sort((a, b) => a.canonical.localeCompare(b.canonical))
        .map((a) => structuredClone(a));
    },

    async addAnswer(a: {
      questionId: string;
      canonical: string;
      aliases: string[];
      source: "admin" | "llm";
      status: "approved" | "pending";
    }): Promise<Answer> {
      if (!questions.has(a.questionId)) {
        throw new Error(`Question not found: ${a.questionId}`);
      }
      const canonical = a.canonical.trim();
      const canonicalNorm = normalize(canonical);
      if (!canonicalNorm) {
        throw new Error("Canonical answer must not normalize to an empty string.");
      }

      let qAliases = aliasIndex.get(a.questionId);
      if (!qAliases) {
        qAliases = new Map<string, string>();
        aliasIndex.set(a.questionId, qAliases);
      }

      const existing = [...answers.values()].find(
        (entry) =>
          entry.questionId === a.questionId &&
          normalize(entry.canonical) === canonicalNorm
      );
      const answerId = existing?.id ?? randomUUID();
      const mergedAliases = [
        ...new Set([
          ...(existing?.aliases ?? []),
          ...uniqueNormalizedAliases(canonical, a.aliases),
        ]),
      ].sort();

      // Verify all aliases before mutating state (atomic conflict check).
      for (const aliasNorm of mergedAliases) {
        const ownerId = qAliases.get(aliasNorm);
        if (ownerId && ownerId !== answerId) {
          const owner = answers.get(ownerId);
          throw new AliasConflictError(
            a.questionId,
            aliasNorm,
            owner?.canonical ?? "unknown",
            canonical
          );
        }
      }

      for (const aliasNorm of mergedAliases) {
        qAliases.set(aliasNorm, answerId);
      }

      const stored: Answer = {
        id: answerId,
        questionId: a.questionId,
        canonical,
        source: a.source,
        status: a.status,
        aliases: mergedAliases,
      };
      answers.set(answerId, stored);
      return structuredClone(stored);
    },

    async addAlias(answerId: string, aliasNormalized: string): Promise<void> {
      const answer = answers.get(answerId);
      if (!answer) {
        throw new Error(`Answer not found: ${answerId}`);
      }
      const cleaned = normalize(aliasNormalized);
      if (!cleaned) {
        throw new Error("Alias must not normalize to an empty string.");
      }

      let qAliases = aliasIndex.get(answer.questionId);
      if (!qAliases) {
        qAliases = new Map<string, string>();
        aliasIndex.set(answer.questionId, qAliases);
      }

      const ownerId = qAliases.get(cleaned);
      if (ownerId && ownerId !== answerId) {
        const owner = answers.get(ownerId);
        throw new AliasConflictError(
          answer.questionId,
          cleaned,
          owner?.canonical ?? "unknown",
          answer.canonical
        );
      }

      qAliases.set(cleaned, answerId);
      if (!answer.aliases.includes(cleaned)) {
        answer.aliases = [...answer.aliases, cleaned].sort();
      }
    },

    async upsertPlayer(p: { id: string; displayName: string }): Promise<void> {
      players.set(p.id, { id: p.id, displayName: p.displayName.trim() });
    },

    async createSubmission(row: {
      roundId: string;
      questionId: string;
      playerId: string;
      raw: string;
      normalized: string;
      submittedAt: number;
    }): Promise<"created" | "duplicate"> {
      const key = `${row.roundId}:${row.playerId}`;
      if (submissionsByRoundPlayer.has(key)) {
        return "duplicate";
      }

      const submissionId = randomUUID();
      const record: SubmissionRecord = {
        submissionId,
        roundId: row.roundId,
        playerId: row.playerId,
        raw: row.raw,
        normalized: row.normalized,
        submittedAt: row.submittedAt,
      };
      submissionsByRoundPlayer.set(key, record);
      submissionsById.set(submissionId, {
        ...record,
        questionId: row.questionId,
        answerId: null,
        verdict: null,
        score: null,
      });
      return "created";
    },

    async saveVerdict(row: {
      submissionId: string;
      verdict: Verdict;
    }): Promise<void> {
      if (!submissionsById.has(row.submissionId)) {
        throw new Error(`Submission not found: ${row.submissionId}`);
      }
      assertVerdictIntegrity(row.verdict);
      verdictsBySubmissionId.set(row.submissionId, structuredClone(row.verdict));

      const existingJob = verificationJobs.get(row.submissionId);
      if (existingJob) {
        existingJob.status = "completed";
        existingJob.lastError = null;
      }
    },

    async getSubmissions(questionId: string): Promise<SubmissionRecord[]> {
      return [...submissionsById.values()]
        .filter((s) => s.questionId === questionId)
        .sort((a, b) => a.submittedAt - b.submittedAt)
        .map((s) => ({
          submissionId: s.submissionId,
          roundId: s.roundId,
          playerId: s.playerId,
          raw: s.raw,
          normalized: s.normalized,
          submittedAt: s.submittedAt,
        }));
    },

    async getVerdicts(questionId: string): Promise<VerdictRecord[]> {
      const results: VerdictRecord[] = [];
      for (const [submissionId, verdict] of verdictsBySubmissionId.entries()) {
        const sub = submissionsById.get(submissionId);
        if (sub && sub.questionId === questionId) {
          results.push({
            submissionId,
            playerId: sub.playerId,
            verdict: structuredClone(verdict),
          });
        }
      }
      return results;
    },

    async saveRoundScores(
      roundId: string,
      rows: RoundScoreRow[]
    ): Promise<void> {
      let byPlayer = roundScores.get(roundId);
      if (!byPlayer) {
        byPlayer = new Map<string, RoundScoreRow>();
        roundScores.set(roundId, byPlayer);
      }
      for (const row of rows) {
        byPlayer.set(row.playerId, { ...row });
      }
    },

    async saveSubmissions(rows: FinalizedSubmissionRow[]): Promise<void> {
      for (const row of rows) {
        const key = `${row.roundId}:${row.playerId}`;
        const existing = submissionsByRoundPlayer.get(key);
        if (existing) {
          const full = submissionsById.get(existing.submissionId);
          if (full) {
            full.answerId = row.answerId;
            full.verdict = row.verdict;
            full.score = row.score;
          }
        } else {
          const submissionId = randomUUID();
          const record: SubmissionRecord = {
            submissionId,
            roundId: row.roundId,
            playerId: row.playerId,
            raw: row.raw,
            normalized: row.normalized,
            submittedAt: row.submittedAt,
          };
          submissionsByRoundPlayer.set(key, record);
          submissionsById.set(submissionId, {
            ...record,
            questionId: row.questionId,
            answerId: row.answerId,
            verdict: row.verdict,
            score: row.score,
          });
        }
      }
    },

    async saveRoundState(gameId: string, snapshot: unknown): Promise<void> {
      let list = snapshots.get(gameId);
      if (!list) {
        list = [];
        snapshots.set(gameId, list);
      }
      list.push({ snapshot: structuredClone(snapshot), createdAt: Date.now() });
    },

    async ensureRound(row: {
      id?: string;
      gameId: string;
      questionId: string;
      state: RoundState;
      startedAt?: number | null;
      endsAt?: number | null;
    }): Promise<{ id: string }> {
      const key = `${row.gameId}:${row.questionId}`;
      const existingId = roundIdsByKey.get(key);
      if (existingId) {
        const existing = rounds.get(existingId);
        if (existing) {
          existing.state = row.state;
        }
        return { id: existingId };
      }
      const id = row.id ?? randomUUID();
      roundIdsByKey.set(key, id);
      rounds.set(id, {
        id,
        gameId: row.gameId,
        questionId: row.questionId,
        state: row.state,
      });
      return { id };
    },

    async recordVerificationJob(row: {
      submissionId: string;
      questionId: string;
      status: VerificationJobStatus;
      attempts?: number;
      lastError?: string | null;
    }): Promise<void> {
      const prev = verificationJobs.get(row.submissionId);
      verificationJobs.set(row.submissionId, {
        status: row.status,
        attempts: Math.max(prev?.attempts ?? 0, row.attempts ?? 0),
        lastError: row.lastError ?? null,
      });
    },

    async getUnqueuedSubmissions(
      questionId?: string
    ): Promise<UnqueuedSubmission[]> {
      const pending: UnqueuedSubmission[] = [];
      for (const sub of submissionsById.values()) {
        if (questionId && sub.questionId !== questionId) continue;
        if (verdictsBySubmissionId.has(sub.submissionId)) continue;
        const job = verificationJobs.get(sub.submissionId);
        if (job && job.status !== "failed") continue;
        pending.push({
          submissionId: sub.submissionId,
          roundId: sub.roundId,
          questionId: sub.questionId,
          playerId: sub.playerId,
          raw: sub.raw,
          normalized: sub.normalized,
          submittedAt: sub.submittedAt,
        });
      }
      pending.sort((a, b) => a.submittedAt - b.submittedAt);
      return pending;
    },

    async getLatestRoundState(
      gameId: string
    ): Promise<{ snapshot: unknown; createdAt: number } | null> {
      const list = snapshots.get(gameId);
      const last = list?.[list.length - 1];
      return last
        ? { snapshot: structuredClone(last.snapshot), createdAt: last.createdAt }
        : null;
    },

    async ping(): Promise<boolean> {
      return true;
    },

    async close(): Promise<void> {
      // Nothing to close for in-memory storage.
    },
  };
}
