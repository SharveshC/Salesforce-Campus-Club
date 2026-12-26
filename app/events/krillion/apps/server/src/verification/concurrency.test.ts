import { describe, expect, it } from 'vitest';
import { createLlmGate } from './concurrency.js';
import { LlmClient, VerifyInput } from './llmClient.js';
import { AiOutcome } from './decide.js';
import { Question } from '@krillion/shared';

const question: Question = {
  id: 'q1',
  gameId: 'main',
  position: 0,
  text: 'Name a fruit',
  maxPoints: 1000,
  durationS: 30,
  validationRules: { instructions: '', acceptanceCriteria: [], rejectedExamples: [], examples: [] },
  rubricVersion: 1,
};

function input(rawAnswer: string): VerifyInput {
  return { question, approvedAnswers: [], rawAnswer };
}

function delayedOutcome(ms: number, outcome: AiOutcome): Promise<AiOutcome> {
  return new Promise((resolve) => setTimeout(() => resolve(outcome), ms));
}

describe('createLlmGate — in-flight de-duplication', () => {
  it('20 identical in-flight requests make exactly 1 underlying AI call', async () => {
    let calls = 0;
    const client: LlmClient = {
      verify: async () => {
        calls++;
        return delayedOutcome(20, { kind: 'response', decision: 'UNCERTAIN', matchedAnswerId: null, suggestedCanonical: null, confidence: 0.5 });
      },
    };
    const gate = createLlmGate({ client, concurrency: 8, keyFor: (i) => i.rawAnswer });

    const results = await Promise.all(Array.from({ length: 20 }, () => gate.verify(input('mystery fruit'))));

    expect(calls).toBe(1);
    for (const r of results) expect(r).toEqual(results[0]);
  });

  it('different keys each make their own call', async () => {
    let calls = 0;
    const client: LlmClient = {
      verify: async (i) => {
        calls++;
        return delayedOutcome(10, { kind: 'response', decision: 'UNCERTAIN', matchedAnswerId: null, suggestedCanonical: i.rawAnswer, confidence: 0.5 });
      },
    };
    const gate = createLlmGate({ client, concurrency: 8, keyFor: (i) => i.rawAnswer });

    await Promise.all([gate.verify(input('mango')), gate.verify(input('papaya')), gate.verify(input('mango'))]);

    expect(calls).toBe(2); // mango shared, papaya separate
  });

  it('after a call finishes, a later call with the same key makes a fresh call', async () => {
    let calls = 0;
    const client: LlmClient = {
      verify: async () => {
        calls++;
        return { kind: 'response', decision: 'UNCERTAIN', matchedAnswerId: null, suggestedCanonical: null, confidence: 0.5 };
      },
    };
    const gate = createLlmGate({ client, concurrency: 8, keyFor: (i) => i.rawAnswer });

    await gate.verify(input('mango'));
    await gate.verify(input('mango'));

    expect(calls).toBe(2);
  });
});

describe('createLlmGate — concurrency limit', () => {
  it('never runs more than `concurrency` calls at the same time', async () => {
    let current = 0;
    let max = 0;
    const client: LlmClient = {
      verify: async (i) => {
        current++;
        max = Math.max(max, current);
        const outcome = await delayedOutcome(15, {
          kind: 'response',
          decision: 'UNCERTAIN',
          matchedAnswerId: null,
          suggestedCanonical: null,
          confidence: 0.5,
        });
        current--;
        return outcome;
      },
    };
    // distinct keys so none of them de-duplicate — we're testing the limiter, not the dedup.
    const gate = createLlmGate({ client, concurrency: 3, keyFor: (i) => i.rawAnswer });

    await Promise.all(Array.from({ length: 10 }, (_, idx) => gate.verify(input(`answer-${idx}`))));

    expect(max).toBeLessThanOrEqual(3);
  });
});
