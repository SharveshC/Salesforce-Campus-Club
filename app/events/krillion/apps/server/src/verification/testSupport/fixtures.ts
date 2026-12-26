/**
 * Local fixtures for M3's own integration test (the "150 fixture
 * answers" / "AI outage" done-when checks). The real shared fixtures
 * (per the team plan, packages/shared/src/fixtures/) are M1's job — this
 * is a small, self-contained stand-in just for testing the verification
 * module end to end, not meant to be imported by anyone else.
 */
import { Question } from '@krillion/shared';

export const fixtureQuestion: Question = {
  id: 'q-fruit',
  gameId: 'main',
  position: 0,
  text: 'Name a fruit',
  maxPoints: 1000,
  durationS: 30,
  validationRules: {
    instructions: 'Accept any real fruit name.',
    acceptanceCriteria: ['The answer must be a fruit.'],
    rejectedExamples: ['Carrot', 'Potato'],
    examples: [],
  },
  rubricVersion: 1,
};

export const fixtureApprovedAnswers = [
  { canonical: 'Apple', aliases: ['apple'] },
  { canonical: 'Banana', aliases: ['banana'] },
  { canonical: 'Cherry', aliases: ['cherry'] },
];

export type FixtureCategory = 'exact' | 'fuzzy' | 'wrong' | 'new';

export interface FixtureSubmission {
  playerId: string;
  raw: string;
  normalized: string;
  category: FixtureCategory;
}

/** 150 synthetic players: 50 exact bank hits, 50 one-typo-away hits, 25
 * clearly wrong answers, 25 unknown/new fruit names. */
export function buildFixtureSubmissions(): FixtureSubmission[] {
  const submissions: FixtureSubmission[] = [];
  let n = 0;

  const exactPool = ['Apple', 'Banana', 'Cherry'];
  for (let i = 0; i < 50; i++) {
    const raw = exactPool[i % exactPool.length]!;
    submissions.push({ playerId: `player-${n++}`, raw, normalized: raw.toLowerCase(), category: 'exact' });
  }

  const fuzzyPool: [string, string][] = [
    ['Aple', 'aple'],
    ['Banan', 'banan'],
    ['Cherrry', 'cherrry'],
  ];
  for (let i = 0; i < 50; i++) {
    const [raw, normalized] = fuzzyPool[i % fuzzyPool.length]!;
    submissions.push({ playerId: `player-${n++}`, raw, normalized, category: 'fuzzy' });
  }

  const wrongPool = ['Carrot', 'Potato', 'Bread', 'Chair'];
  for (let i = 0; i < 25; i++) {
    const raw = wrongPool[i % wrongPool.length]!;
    submissions.push({ playerId: `player-${n++}`, raw, normalized: raw.toLowerCase(), category: 'wrong' });
  }

  const newPool = ['Dragonfruit', 'Kiwi', 'Papaya', 'Lychee', 'Guava'];
  for (let i = 0; i < 25; i++) {
    const raw = newPool[i % newPool.length]!;
    submissions.push({ playerId: `player-${n++}`, raw, normalized: raw.toLowerCase(), category: 'new' });
  }

  return submissions;
}
