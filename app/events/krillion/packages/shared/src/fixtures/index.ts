import { matchBank } from '../fuzzy.js';
import { normalize } from '../normalize.js';
import { computeRoundScores } from '../scoring.js';
import type { Answer, Question } from '../types.js';

export const FIXTURE_GAME_ID = 'main';

export const FIXTURE_QUESTIONS: Question[] = [
  {
    id: 'q-red-fruit',
    gameId: FIXTURE_GAME_ID,
    position: 0,
    text: 'Name a fruit that is red',
    maxPoints: 1000,
    durationS: 30,
    validationRules: {
      instructions:
        'Accept fruits whose commonly recognized flesh or skin is red; do not accept vegetables.',
      acceptanceCriteria: [
        'The answer must be a fruit.',
        'The fruit must commonly be red.',
      ],
      rejectedExamples: ['Tomato'],
      examples: [
        { answer: 'Apple', valid: true },
        { answer: 'Banana', valid: false },
      ],
    },
    rubricVersion: 1,
  },
  {
    id: 'q-prog-lang',
    gameId: FIXTURE_GAME_ID,
    position: 1,
    text: 'Name a programming language',
    maxPoints: 1000,
    durationS: 30,
    validationRules: {
      instructions: 'Accept widely recognized programming languages; reject markup-only formats like HTML.',
      acceptanceCriteria: ['Must be a general-purpose or domain-specific programming language.'],
      rejectedExamples: ['HTML', 'CSS'],
      examples: [
        { answer: 'TypeScript', valid: true },
        { answer: 'HTML', valid: false },
      ],
    },
    rubricVersion: 1,
  },
  {
    id: 'q-planet',
    gameId: FIXTURE_GAME_ID,
    position: 2,
    text: 'Name a planet in our Solar System',
    maxPoints: 1000,
    durationS: 30,
    validationRules: {
      instructions: 'Accept the 8 recognized planets of the Solar System; reject dwarf planets like Pluto.',
      acceptanceCriteria: ['Must be one of the 8 planets orbiting the Sun.'],
      rejectedExamples: ['Pluto', 'Moon'],
      examples: [
        { answer: 'Mars', valid: true },
        { answer: 'Pluto', valid: false },
      ],
    },
    rubricVersion: 1,
  },
];

export const FIXTURE_ANSWERS: Answer[] = [
  // Question 1: Red fruit
  {
    id: 'ans-apple',
    questionId: 'q-red-fruit',
    canonical: 'Apple',
    source: 'admin',
    status: 'approved',
    aliases: ['apple', 'red apple', 'apples'],
  },
  {
    id: 'ans-strawberry',
    questionId: 'q-red-fruit',
    canonical: 'Strawberry',
    source: 'admin',
    status: 'approved',
    aliases: ['strawberry', 'strawberries'],
  },
  {
    id: 'ans-cherry',
    questionId: 'q-red-fruit',
    canonical: 'Cherry',
    source: 'admin',
    status: 'approved',
    aliases: ['cherry', 'cherries'],
  },
  {
    id: 'ans-watermelon',
    questionId: 'q-red-fruit',
    canonical: 'Watermelon',
    source: 'admin',
    status: 'approved',
    aliases: ['watermelon', 'water melon'],
  },
  {
    id: 'ans-pomegranate',
    questionId: 'q-red-fruit',
    canonical: 'Pomegranate',
    source: 'admin',
    status: 'approved',
    aliases: ['pomegranate', 'pomegranates'],
  },
  // Question 2: Programming language
  {
    id: 'ans-typescript',
    questionId: 'q-prog-lang',
    canonical: 'TypeScript',
    source: 'admin',
    status: 'approved',
    aliases: ['typescript', 'ts'],
  },
  {
    id: 'ans-python',
    questionId: 'q-prog-lang',
    canonical: 'Python',
    source: 'admin',
    status: 'approved',
    aliases: ['python', 'py'],
  },
  {
    id: 'ans-rust',
    questionId: 'q-prog-lang',
    canonical: 'Rust',
    source: 'admin',
    status: 'approved',
    aliases: ['rust', 'rustlang'],
  },
  {
    id: 'ans-apex',
    questionId: 'q-prog-lang',
    canonical: 'Apex',
    source: 'admin',
    status: 'approved',
    aliases: ['apex'],
  },
  // Question 3: Planet
  {
    id: 'ans-mars',
    questionId: 'q-planet',
    canonical: 'Mars',
    source: 'admin',
    status: 'approved',
    aliases: ['mars'],
  },
  {
    id: 'ans-jupiter',
    questionId: 'q-planet',
    canonical: 'Jupiter',
    source: 'admin',
    status: 'approved',
    aliases: ['jupiter'],
  },
  {
    id: 'ans-neptune',
    questionId: 'q-planet',
    canonical: 'Neptune',
    source: 'admin',
    status: 'approved',
    aliases: ['neptune'],
  },
  {
    id: 'ans-mercury',
    questionId: 'q-planet',
    canonical: 'Mercury',
    source: 'admin',
    status: 'approved',
    aliases: ['mercury'],
  },
];

export interface FixturePlayer {
  playerId: string;
  name: string;
  answersByQuestionId: Record<string, string>;
}

const Q1_POOL = [
  'Apple',
  'apple!',
  'Strawberry',
  'strawbery', // 1-edit typo
  'Cherry',
  'Watermelon',
  'Pomegranate',
  'Tomato', // invalid
  'asdf', // nonsense
];

const Q2_POOL = [
  'Python',
  'TypeScript',
  'typescrpt', // 1-edit typo
  'Rust',
  'Apex',
  'HTML', // invalid
  '???', // nonsense
];

const Q3_POOL = [
  'Mars',
  'Jupiter',
  'jupter', // 1-edit typo
  'Neptune',
  'Mercury',
  'Pluto', // invalid
];

function pickDeterministic(pool: readonly string[], index: number, salt: number): string {
  const idx = (index * 11 + salt * 13) % pool.length;
  return pool[idx] ?? '';
}

export const FIXTURE_PLAYERS: FixturePlayer[] = Array.from({ length: 150 }, (_, i) => {
  const num = String(i + 1).padStart(3, '0');
  return {
    playerId: `player-${num}`,
    name: `Player ${num}`,
    answersByQuestionId: {
      'q-red-fruit': pickDeterministic(Q1_POOL, i, 1),
      'q-prog-lang': pickDeterministic(Q2_POOL, i, 2),
      'q-planet': pickDeterministic(Q3_POOL, i, 3),
    },
  };
});

export function buildBankForQuestion(
  questionId: string,
  answers: Answer[] = FIXTURE_ANSWERS
): Map<string, string> {
  const bank = new Map<string, string>();
  for (const answer of answers) {
    if (answer.questionId !== questionId || answer.status !== 'approved') {
      continue;
    }
    for (const alias of answer.aliases) {
      bank.set(normalize(alias), answer.id);
    }
  }
  return bank;
}

export interface QuestionReplaySummary {
  questionId: string;
  validTotal: number;
  countByAnswer: Record<string, number>;
  pointsByPlayer: Record<string, number>;
}

/**
 * Replays the fixture game using normalize(), matchBank(), and computeRoundScores()
 * to produce deterministic expected points for comparison against the live server.
 */
export function replayFixtureScoring(): QuestionReplaySummary[] {
  return FIXTURE_QUESTIONS.map((question) => {
    const bank = buildBankForQuestion(question.id);
    const validAnswerIdByPlayer: Record<string, string | null> = {};

    for (const player of FIXTURE_PLAYERS) {
      const raw = player.answersByQuestionId[question.id] ?? '';
      const norm = normalize(raw);
      const match = matchBank(norm, bank);
      validAnswerIdByPlayer[player.playerId] = match ? match.answerId : null;
    }

    const result = computeRoundScores({
      maxPoints: question.maxPoints,
      validAnswerIdByPlayer,
    });

    return {
      questionId: question.id,
      ...result,
    };
  });
}
