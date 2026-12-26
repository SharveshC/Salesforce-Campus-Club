import { randomUUID } from "node:crypto";
import { normalize } from "@krillion/shared";
import { describe, expect, it } from "vitest";
import { AliasConflictError, validateGameContent } from "./contentLoader.js";
import type { GameContent } from "./contracts.js";
import { createInMemoryRepo } from "./repo.js";

const sampleContent: GameContent = {
  gameId: "main",
  title: "Test Game",
  questions: [
    {
      position: 0,
      text: "Name a fruit that is red",
      maxPoints: 1000,
      durationS: 30,
      validationRules: {
        instructions: "Accept red fruits.",
        acceptanceCriteria: ["Must be a fruit.", "Commonly red."],
        rejectedExamples: ["Tomato"],
        examples: [
          { answer: "Apple", valid: true },
          { answer: "Banana", valid: false },
        ],
      },
      rubricVersion: 1,
      answers: [
        { canonical: "Apple", aliases: ["apple", "red apple"] },
        { canonical: "Strawberry", aliases: ["strawberry", "strawberries"] },
      ],
    },
  ],
};

describe("normalize", () => {
  it("strips diacritics, punctuation, collapses spaces, and lowercases", () => {
    expect(normalize("  Café!!  Pîza  ")).toBe("cafe piza");
  });

  it("handles empty and emoji-only input safely", () => {
    expect(normalize("")).toBe("");
    expect(normalize("🍎🍎")).toBe("");
  });

  it("truncates to 60 characters", () => {
    expect(normalize("a".repeat(120)).length).toBe(60);
  });
});

describe("validateGameContent", () => {
  it("rejects duplicate normalized aliases mapped to different canonical answers", () => {
    expect(() =>
      validateGameContent({
        ...sampleContent,
        questions: [
          {
            ...sampleContent.questions[0]!,
            answers: [
              { canonical: "Apple", aliases: ["red fruit"] },
              { canonical: "Cherry", aliases: ["Red Fruit!"] },
            ],
          },
        ],
      })
    ).toThrow(AliasConflictError);
  });

  it("allows empty questions list so questions can be added later", () => {
    const validated = validateGameContent({
      gameId: "main",
      title: "Empty",
      questions: [],
    });
    expect(validated.questions).toEqual([]);
  });
});

describe("createInMemoryRepo", () => {
  it("enforces one submission per player per round", async () => {
    const repo = createInMemoryRepo(sampleContent);
    const [q] = await repo.getQuestions("main");
    const round = await repo.ensureRound({
      gameId: "main",
      questionId: q!.id,
      state: "QUESTION_OPEN",
      startedAt: 1000,
      endsAt: 31000,
    });
    const playerId = randomUUID();
    await repo.upsertPlayer({ id: playerId, displayName: "Alice" });

    const first = await repo.createSubmission({
      roundId: round.id,
      questionId: q!.id,
      playerId,
      raw: "Apple",
      normalized: "apple",
      submittedAt: 2000,
    });
    const second = await repo.createSubmission({
      roundId: round.id,
      questionId: q!.id,
      playerId,
      raw: "Cherry",
      normalized: "cherry",
      submittedAt: 3000,
    });

    expect(first).toBe("created");
    expect(second).toBe("duplicate");
  });

  it("returns only approved answers and rejects conflicting aliases", async () => {
    const repo = createInMemoryRepo(sampleContent);
    const [q] = await repo.getQuestions("main");
    await repo.addAnswer({
      questionId: q!.id,
      canonical: "Dragonfruit",
      aliases: ["dragon fruit"],
      source: "llm",
      status: "pending",
    });

    const approved = await repo.getAnswers(q!.id);
    expect(approved.map((a) => a.canonical)).toEqual(["Apple", "Strawberry"]);

    const apple = approved.find((a) => a.canonical === "Apple")!;
    await expect(repo.addAlias(apple.id, "strawberry")).rejects.toThrow(
      AliasConflictError
    );
  });

  it("tracks unqueued submissions and clears them once verdict is saved", async () => {
    const repo = createInMemoryRepo(sampleContent);
    const [q] = await repo.getQuestions("main");
    const [apple] = await repo.getAnswers(q!.id);
    const round = await repo.ensureRound({
      gameId: "main",
      questionId: q!.id,
      state: "QUESTION_OPEN",
    });
    const playerId = randomUUID();
    await repo.upsertPlayer({ id: playerId, displayName: "Bob" });
    await repo.createSubmission({
      roundId: round.id,
      questionId: q!.id,
      playerId,
      raw: "Apple",
      normalized: "apple",
      submittedAt: 1000,
    });

    const unqueued = await repo.getUnqueuedSubmissions(q!.id);
    expect(unqueued).toHaveLength(1);

    await repo.recordVerificationJob({
      submissionId: unqueued[0]!.submissionId,
      questionId: q!.id,
      status: "queued",
    });
    expect(await repo.getUnqueuedSubmissions(q!.id)).toHaveLength(0);

    await repo.saveVerdict({
      submissionId: unqueued[0]!.submissionId,
      verdict: {
        status: "valid",
        answerId: apple!.id,
        confidence: 1,
        source: "bank",
        suggestedCanonical: null,
      },
    });
    const verdicts = await repo.getVerdicts(q!.id);
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]!.verdict.answerId).toBe(apple!.id);
  });

  it("persists snapshots and idempotent round scores", async () => {
    const repo = createInMemoryRepo(sampleContent);
    const [q] = await repo.getQuestions("main");
    const round = await repo.ensureRound({
      gameId: "main",
      questionId: q!.id,
      state: "SCORING",
    });
    const playerId = randomUUID();

    await repo.saveRoundScores(round.id, [
      { playerId, points: 500, totalScore: 500, rank: 1 },
    ]);
    await repo.saveRoundScores(round.id, [
      { playerId, points: 500, totalScore: 500, rank: 1 },
    ]);

    await repo.saveRoundState("main", { state: "SCORING", questionIndex: 0 });
    const latest = await repo.getLatestRoundState("main");
    expect(latest?.snapshot).toEqual({ state: "SCORING", questionIndex: 0 });
  });
});
