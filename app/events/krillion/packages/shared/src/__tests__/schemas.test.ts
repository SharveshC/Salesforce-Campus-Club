import { describe, expect, it } from 'vitest';
import {
  AdminLeaderboardSchema,
  AnswerSubmitSchema,
  JoinBodySchema,
  LeaderboardUpdateSchema,
  ReviewApproveSchema,
  ReviewListAckSchema,
  RevealPayloadSchema,
  VerdictSchema,
} from '../schemas.js';

describe('Zod schemas', () => {
  it('validates JoinBodySchema and rejects short/long names', () => {
    expect(JoinBodySchema.safeParse({ code: 'KRILLION26', name: '  Roohit  ' }).success).toBe(true);
    expect(JoinBodySchema.safeParse({ code: 'KRILLION26', name: 'A' }).success).toBe(false);
    expect(JoinBodySchema.safeParse({ code: 'KRILLION26', name: 'x'.repeat(21) }).success).toBe(false);
    expect(JoinBodySchema.safeParse({ code: '', name: 'Alice' }).success).toBe(false);
  });

  it('validates AnswerSubmitSchema length bounds', () => {
    expect(AnswerSubmitSchema.safeParse({ questionId: 'q1', text: 'Apple' }).success).toBe(true);
    expect(AnswerSubmitSchema.safeParse({ questionId: 'q1', text: '   ' }).success).toBe(false);
    expect(
      AnswerSubmitSchema.safeParse({ questionId: 'q1', text: 'a'.repeat(61) }).success
    ).toBe(false);
  });

  it('enforces exactly one of answerId or newCanonical on ReviewApproveSchema', () => {
    expect(
      ReviewApproveSchema.safeParse({
        questionId: 'q1',
        normalized: 'mango',
        answerId: 'ans-1',
      }).success
    ).toBe(true);

    expect(
      ReviewApproveSchema.safeParse({
        questionId: 'q1',
        normalized: 'mango',
        newCanonical: 'Mango',
      }).success
    ).toBe(true);

    expect(
      ReviewApproveSchema.safeParse({
        questionId: 'q1',
        normalized: 'mango',
      }).success
    ).toBe(false);

    expect(
      ReviewApproveSchema.safeParse({
        questionId: 'q1',
        normalized: 'mango',
        answerId: 'ans-1',
        newCanonical: 'Mango',
      }).success
    ).toBe(false);
  });

  it('enforces VerdictSchema answerId iff status is valid', () => {
    expect(
      VerdictSchema.safeParse({
        status: 'valid',
        answerId: 'ans-1',
        confidence: 1,
        source: 'bank',
        suggestedCanonical: null,
      }).success
    ).toBe(true);

    expect(
      VerdictSchema.safeParse({
        status: 'valid',
        answerId: null,
        confidence: 1,
        source: 'bank',
        suggestedCanonical: null,
      }).success
    ).toBe(false);

    expect(
      VerdictSchema.safeParse({
        status: 'invalid',
        answerId: 'ans-1',
        confidence: 0.99,
        source: 'llm',
        suggestedCanonical: null,
      }).success
    ).toBe(false);

    expect(
      VerdictSchema.safeParse({
        status: 'pending',
        answerId: null,
        confidence: 0.5,
        source: 'llm',
        suggestedCanonical: 'Dragonfruit',
      }).success
    ).toBe(true);
  });

  it('enforces array max bounds on reveal and leaderboard payloads', () => {
    const entry = { playerId: 'p1', name: 'Alice', score: 100, rank: 1 };
    expect(
      LeaderboardUpdateSchema.safeParse({
        top: Array.from({ length: 10 }, () => entry),
        me: entry,
      }).success
    ).toBe(true);
    expect(
      LeaderboardUpdateSchema.safeParse({
        top: Array.from({ length: 11 }, () => entry),
        me: entry,
      }).success
    ).toBe(false);

    expect(
      AdminLeaderboardSchema.safeParse({
        top: Array.from({ length: 20 }, () => entry),
      }).success
    ).toBe(true);
    expect(
      AdminLeaderboardSchema.safeParse({
        top: Array.from({ length: 21 }, () => entry),
      }).success
    ).toBe(false);

    const distItem = { canonical: 'Apple', count: 5 };
    expect(
      RevealPayloadSchema.safeParse({
        questionId: 'q1',
        yourRaw: 'apple',
        yourCanonical: 'Apple',
        valid: true,
        matchedCount: 5,
        validTotal: 10,
        points: 500,
        totalScore: 500,
        distribution: Array.from({ length: 10 }, () => distItem),
      }).success
    ).toBe(true);
    expect(
      RevealPayloadSchema.safeParse({
        questionId: 'q1',
        yourRaw: 'apple',
        yourCanonical: 'Apple',
        valid: true,
        matchedCount: 5,
        validTotal: 10,
        points: 500,
        totalScore: 500,
        distribution: Array.from({ length: 11 }, () => distItem),
      }).success
    ).toBe(false);
  });

  it('validates ReviewListAckSchema with optional pending groups data', () => {
    expect(
      ReviewListAckSchema.safeParse({
        ok: true,
        data: [
          {
            normalized: 'pomelo',
            rawExamples: ['Pomelo'],
            playerCount: 2,
            suggestedCanonical: 'Pomelo',
            confidence: 0.72,
          },
        ],
      }).success
    ).toBe(true);

    expect(ReviewListAckSchema.safeParse({ ok: false, error: 'Not found' }).success).toBe(true);
  });
});
