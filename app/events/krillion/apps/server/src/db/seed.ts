import { pathToFileURL } from "node:url";
import { normalize } from "@krillion/shared";
import { createPool, type DbPool } from "./client.js";
import {
  AliasConflictError,
  loadGameContent,
  validateGameContent,
} from "./contentLoader.js";
import type { GameContent } from "./contracts.js";

export interface SeedSummary {
  gameId: string;
  questions: number;
  answers: number;
  aliases: number;
}

/**
 * Idempotently seeds games, questions, approved answers, and normalized aliases
 * inside a single Postgres transaction. Throws AliasConflictError if the same
 * normalized alias maps to two different canonical answers within a question.
 */
export async function seedGameContent(
  pool: DbPool,
  rawContent: GameContent
): Promise<SeedSummary> {
  const content = validateGameContent(rawContent);
  const now = Date.now();
  const client = await pool.connect();

  let answerCount = 0;
  let aliasCount = 0;

  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO games (id, title, created_at, updated_at)
       VALUES ($1, $2, $3, $3)
       ON CONFLICT (id)
       DO UPDATE SET
         title = EXCLUDED.title,
         updated_at = EXCLUDED.updated_at`,
      [content.gameId, content.title, now]
    );

    for (const q of content.questions) {
      const qRes = await client.query<{ id: string }>(
        `INSERT INTO questions (
           game_id, position, text, max_points, duration_s,
           validation_rules, rubric_version, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $8)
         ON CONFLICT (game_id, position)
         DO UPDATE SET
           text = EXCLUDED.text,
           max_points = EXCLUDED.max_points,
           duration_s = EXCLUDED.duration_s,
           validation_rules = EXCLUDED.validation_rules,
           rubric_version = EXCLUDED.rubric_version,
           updated_at = EXCLUDED.updated_at
         RETURNING id`,
        [
          content.gameId,
          q.position,
          q.text,
          q.maxPoints,
          q.durationS,
          JSON.stringify(q.validationRules),
          q.rubricVersion,
          now,
        ]
      );

      const questionId = qRes.rows[0]?.id;
      if (!questionId) {
        throw new Error(`Failed to upsert question at position ${q.position}.`);
      }

      for (const a of q.answers) {
        const canonical = a.canonical.trim();
        const canonicalNorm = normalize(canonical);
        const aRes = await client.query<{ id: string }>(
          `INSERT INTO answers (
             question_id, canonical, canonical_normalized, source, status, created_at
           )
           VALUES ($1, $2, $3, 'admin', 'approved', $4)
           ON CONFLICT (question_id, canonical_normalized)
           DO UPDATE SET
             canonical = EXCLUDED.canonical,
             source = 'admin',
             status = 'approved'
           RETURNING id`,
          [questionId, canonical, canonicalNorm, now]
        );

        const answerId = aRes.rows[0]?.id;
        if (!answerId) {
          throw new Error(`Failed to upsert answer "${canonical}".`);
        }
        answerCount += 1;

        for (const rawAlias of a.aliases) {
          const aliasNorm = normalize(rawAlias);
          if (!aliasNorm) continue;

          // Check existing ownership in Postgres so conflicts fail clearly even across re-seeds.
          const existingOwner = await client.query<{
            answer_id: string;
            canonical: string;
          }>(
            `SELECT aa.answer_id, a.canonical
             FROM answer_aliases aa
             JOIN answers a ON a.id = aa.answer_id
             WHERE aa.question_id = $1 AND aa.alias_normalized = $2`,
            [questionId, aliasNorm]
          );
          const owner = existingOwner.rows[0];
          if (owner && owner.answer_id !== answerId) {
            throw new AliasConflictError(
              `#${q.position} (${q.text})`,
              aliasNorm,
              owner.canonical,
              canonical
            );
          }

          await client.query(
            `INSERT INTO answer_aliases (question_id, answer_id, alias_normalized, created_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (answer_id, alias_normalized) DO NOTHING`,
            [questionId, answerId, aliasNorm, now]
          );
          aliasCount += 1;
        }
      }
    }

    await client.query("COMMIT");

    return {
      gameId: content.gameId,
      questions: content.questions.length,
      answers: answerCount,
      aliases: aliasCount,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required.");
  }

  const contentArg = process.argv[2];
  const content = await loadGameContent(contentArg);
  const pool = createPool(databaseUrl);

  try {
    const summary = await seedGameContent(pool, content);
    console.log(
      `[db:seed] Seeded game "${summary.gameId}": ${summary.questions} question(s), ${summary.answers} answer(s), ${summary.aliases} alias(es).`
    );
    if (summary.questions === 0) {
      console.log(
        "[db:seed] Note: content/game.json currently has 0 questions. Add questions and re-run db:seed."
      );
    }
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((err: unknown) => {
    console.error("[db:seed] Failed:", err);
    process.exitCode = 1;
  });
}
