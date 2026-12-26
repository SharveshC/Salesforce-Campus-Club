import { describe, expect, it } from 'vitest';
import { matchBank } from '../fuzzy.js';

describe('matchBank()', () => {
  it('returns exact match first', () => {
    const bank = new Map<string, string>([
      ['pizza', 'ans-pizza'],
      ['piza', 'ans-other'],
    ]);
    expect(matchBank('pizza', bank)).toEqual({
      answerId: 'ans-pizza',
      method: 'exact',
    });
  });

  it('fuzzy matches length 4..6 within 1 edit', () => {
    const bank = new Map<string, string>([['pizza', 'ans-pizza']]);
    expect(matchBank('piza', bank)).toEqual({
      answerId: 'ans-pizza',
      method: 'fuzzy',
    });
  });

  it('requires exact match for length <= 3 (cat does not match car)', () => {
    const bank = new Map<string, string>([['car', 'ans-car']]);
    expect(matchBank('cat', bank)).toBeNull();
    expect(matchBank('car', bank)).toEqual({
      answerId: 'ans-car',
      method: 'exact',
    });
  });

  it('fuzzy matches length >= 7 within 2 edits', () => {
    const bank = new Map<string, string>([['strawberry', 'ans-strawberry']]);
    expect(matchBank('strawbery', bank)).toEqual({
      answerId: 'ans-strawberry',
      method: 'fuzzy',
    });
    expect(matchBank('strwbery', bank)).toEqual({
      answerId: 'ans-strawberry',
      method: 'fuzzy',
    });
  });

  it('returns null when two different answerIds tie at the best distance', () => {
    const bank = new Map<string, string>([
      ['mars', 'ans-mars'],
      ['mark', 'ans-mark'],
    ]);
    expect(matchBank('marz', bank)).toBeNull();
  });

  it('does not treat two aliases of the same answerId as ambiguous', () => {
    const bank = new Map<string, string>([
      ['apple', 'ans-apple'],
      ['appls', 'ans-apple'],
    ]);
    expect(matchBank('aple', bank)).toEqual({
      answerId: 'ans-apple',
      method: 'fuzzy',
    });
  });

  it('returns null for empty input', () => {
    const bank = new Map<string, string>([['apple', 'ans-apple']]);
    expect(matchBank('', bank)).toBeNull();
  });
});
