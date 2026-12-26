import { describe, expect, it } from 'vitest';
import {
  FIXTURE_ANSWERS,
  FIXTURE_PLAYERS,
  FIXTURE_QUESTIONS,
  replayFixtureScoring,
} from '../fixtures/index.js';

describe('fixtures & scoring replay', () => {
  it('provides 3 questions, approved answers, and 150 players', () => {
    expect(FIXTURE_QUESTIONS).toHaveLength(3);
    expect(FIXTURE_ANSWERS.length).toBeGreaterThanOrEqual(10);
    expect(FIXTURE_PLAYERS).toHaveLength(150);
  });

  it('replays deterministic scoring across all 150 players', () => {
    const summaries = replayFixtureScoring();
    expect(summaries).toHaveLength(3);
    for (const summary of summaries) {
      expect(summary.validTotal).toBeGreaterThan(0);
      expect(Object.keys(summary.pointsByPlayer)).toHaveLength(150);
    }
  });
});
