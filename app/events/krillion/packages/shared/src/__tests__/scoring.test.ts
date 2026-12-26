import { describe, expect, it } from 'vitest';
import { computeRoundScores, scoreFor } from '../scoring.js';

describe('scoreFor() & computeRoundScores()', () => {
  it('awards 0 when everyone picks the same answer', () => {
    expect(scoreFor(10, 10, 1000)).toBe(0);
  });

  it('awards 990 for a unique answer among 100 valid players', () => {
    expect(scoreFor(1, 100, 1000)).toBe(990);
  });

  it('awards maxPoints when validTotal === 1', () => {
    expect(scoreFor(1, 1, 1000)).toBe(1000);
  });

  it('handles validTotal === 0 with empty countByAnswer and 0 points', () => {
    const res = computeRoundScores({
      maxPoints: 1000,
      validAnswerIdByPlayer: {
        p1: null,
        p2: null,
      },
    });
    expect(res).toEqual({
      pointsByPlayer: { p1: 0, p2: 0 },
      countByAnswer: {},
      validTotal: 0,
    });
  });

  it('computes rarity scores and ignores null answers in validTotal', () => {
    const res = computeRoundScores({
      maxPoints: 1000,
      validAnswerIdByPlayer: {
        p1: 'a1',
        p2: 'a1',
        p3: 'a1',
        p4: 'a2',
        p5: null,
      },
    });
    expect(res.validTotal).toBe(4);
    expect(res.countByAnswer).toEqual({ a1: 3, a2: 1 });
    expect(res.pointsByPlayer).toEqual({
      p1: 250,
      p2: 250,
      p3: 250,
      p4: 750,
      p5: 0,
    });
  });
});
