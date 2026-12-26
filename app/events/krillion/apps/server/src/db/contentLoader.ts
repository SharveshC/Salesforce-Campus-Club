import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalize } from "@krillion/shared";
import type {
  ContentAnswer,
  ContentQuestion,
  GameContent,
  ValidationExample,
  ValidationRules,
} from "./contracts.js";

export class AliasConflictError extends Error {
  constructor(
    public readonly questionRef: string,
    public readonly aliasNormalized: string,
    public readonly existingCanonical: string,
    public readonly incomingCanonical: string
  ) {
    super(
      `Alias conflict on question "${questionRef}": normalized alias "${aliasNormalized}" maps to both "${existingCanonical}" and "${incomingCanonical}".`
    );
    this.name = "AliasConflictError";
  }
}

export class ContentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentValidationError";
  }
}

const DEFAULT_CONTENT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../content/game.json"
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ContentValidationError(`Expected non-empty string for ${field}.`);
  }
  return value.trim();
}

function asPositiveInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new ContentValidationError(`Expected positive integer for ${field}.`);
  }
  return value;
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    throw new ContentValidationError(`Expected string[] for ${field}.`);
  }
  return value.map((item, idx) => asNonEmptyString(item, `${field}[${idx}]`));
}

function parseExample(value: unknown, field: string): ValidationExample {
  if (!isRecord(value)) {
    throw new ContentValidationError(`Expected object for ${field}.`);
  }
  const answer = asNonEmptyString(value.answer, `${field}.answer`);
  if (typeof value.valid !== "boolean") {
    throw new ContentValidationError(`Expected boolean for ${field}.valid.`);
  }
  if (value.explanation !== undefined) {
    if (typeof value.explanation !== "string") {
      throw new ContentValidationError(
        `Expected string for ${field}.explanation.`
      );
    }
    return { answer, valid: value.valid, explanation: value.explanation };
  }
  return { answer, valid: value.valid };
}

function parseValidationRules(value: unknown, field: string): ValidationRules {
  if (!isRecord(value)) {
    throw new ContentValidationError(`Expected object for ${field}.`);
  }
  const instructions = asNonEmptyString(
    value.instructions,
    `${field}.instructions`
  );
  const acceptanceCriteria = asStringArray(
    value.acceptanceCriteria,
    `${field}.acceptanceCriteria`
  );
  const rejectedExamples = asStringArray(
    value.rejectedExamples,
    `${field}.rejectedExamples`
  );
  if (!Array.isArray(value.examples)) {
    throw new ContentValidationError(`Expected array for ${field}.examples.`);
  }
  const examples = value.examples.map((ex, idx) =>
    parseExample(ex, `${field}.examples[${idx}]`)
  );
  return { instructions, acceptanceCriteria, rejectedExamples, examples };
}

function parseAnswers(
  value: unknown,
  questionRef: string,
  field: string
): ContentAnswer[] {
  if (!Array.isArray(value)) {
    throw new ContentValidationError(`Expected array for ${field}.`);
  }

  const aliasOwner = new Map<string, string>();
  const parsed: ContentAnswer[] = [];

  for (let i = 0; i < value.length; i++) {
    const rawAnswer = value[i];
    if (!isRecord(rawAnswer)) {
      throw new ContentValidationError(`Expected object for ${field}[${i}].`);
    }

    const canonical = asNonEmptyString(
      rawAnswer.canonical,
      `${field}[${i}].canonical`
    );
    const canonicalNormalized = normalize(canonical);
    if (!canonicalNormalized) {
      throw new ContentValidationError(
        `${field}[${i}].canonical normalizes to an empty string.`
      );
    }

    const rawAliases = asStringArray(
      rawAnswer.aliases ?? [],
      `${field}[${i}].aliases`
    );

    const aliasSet = new Set<string>([canonicalNormalized]);
    for (const rawAlias of rawAliases) {
      const aliasNorm = normalize(rawAlias);
      if (!aliasNorm) {
        throw new ContentValidationError(
          `${field}[${i}].aliases contains value "${rawAlias}" that normalizes to empty string.`
        );
      }
      aliasSet.add(aliasNorm);
    }

    for (const aliasNorm of aliasSet) {
      const existing = aliasOwner.get(aliasNorm);
      if (existing !== undefined && existing !== canonicalNormalized) {
        throw new AliasConflictError(
          questionRef,
          aliasNorm,
          existing,
          canonical
        );
      }
      aliasOwner.set(aliasNorm, canonicalNormalized);
    }

    parsed.push({
      canonical,
      aliases: [...aliasSet],
    });
  }

  return parsed;
}

export function validateGameContent(raw: unknown): GameContent {
  if (!isRecord(raw)) {
    throw new ContentValidationError("content/game.json must be an object.");
  }

  const gameId = asNonEmptyString(raw.gameId, "gameId");
  const title = asNonEmptyString(raw.title, "title");

  if (!Array.isArray(raw.questions)) {
    throw new ContentValidationError("Expected array for questions.");
  }

  const seenPositions = new Set<number>();
  const questions: ContentQuestion[] = raw.questions.map((q, idx) => {
    if (!isRecord(q)) {
      throw new ContentValidationError(`Expected object for questions[${idx}].`);
    }
    if (
      typeof q.position !== "number" ||
      !Number.isInteger(q.position) ||
      q.position < 0
    ) {
      throw new ContentValidationError(
        `Expected non-negative integer for questions[${idx}].position.`
      );
    }
    if (seenPositions.has(q.position)) {
      throw new ContentValidationError(
        `Duplicate question position ${q.position} in content/game.json.`
      );
    }
    seenPositions.add(q.position);

    const text = asNonEmptyString(q.text, `questions[${idx}].text`);
    const maxPoints = asPositiveInt(
      q.maxPoints,
      `questions[${idx}].maxPoints`
    );
    const durationS = asPositiveInt(
      q.durationS,
      `questions[${idx}].durationS`
    );
    const rubricVersion = asPositiveInt(
      q.rubricVersion,
      `questions[${idx}].rubricVersion`
    );
    const validationRules = parseValidationRules(
      q.validationRules,
      `questions[${idx}].validationRules`
    );
    const answers = parseAnswers(
      q.answers,
      `#${q.position} (${text})`,
      `questions[${idx}].answers`
    );

    return {
      position: q.position,
      text,
      maxPoints,
      durationS,
      validationRules,
      rubricVersion,
      answers,
    };
  });

  questions.sort((a, b) => a.position - b.position);

  return { gameId, title, questions };
}

export function resolveContentPath(explicitPath?: string): string {
  if (explicitPath) {
    return path.resolve(explicitPath);
  }
  if (process.env.GAME_CONTENT_PATH) {
    return path.resolve(process.env.GAME_CONTENT_PATH);
  }
  return DEFAULT_CONTENT_PATH;
}

export async function loadGameContent(
  explicitPath?: string
): Promise<GameContent> {
  const filePath = resolveContentPath(explicitPath);
  const rawText = await readFile(filePath, "utf8");
  const parsed: unknown = JSON.parse(rawText);
  return validateGameContent(parsed);
}
