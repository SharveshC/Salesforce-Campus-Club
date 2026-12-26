import { describe, expect, it } from 'vitest';
import { MAX_ANSWER_LEN } from '../constants.js';
import { normalize } from '../normalize.js';

describe('normalize()', () => {
  it('lowercases, trims, and strips punctuation', () => {
    expect(normalize('  Piza!! ')).toBe('piza');
    expect(normalize('Hello,   World...')).toBe('hello world');
  });

  it('strips diacritics via NFKD while keeping base letters', () => {
    expect(normalize('Crème Brûlée')).toBe('creme brulee');
    expect(normalize('naïve café')).toBe('naive cafe');
  });

  it('strips emoji and symbols while preserving non-English letters', () => {
    expect(normalize('🍕 Pizza!!')).toBe('pizza');
    expect(normalize('東京 2026!')).toBe('東京 2026');
  });

  it('handles empty strings and non-alphanumeric-only input', () => {
    expect(normalize('')).toBe('');
    expect(normalize('   !!!   ')).toBe('');
  });

  it('truncates to MAX_ANSWER_LEN without throwing', () => {
    const long = 'a'.repeat(MAX_ANSWER_LEN + 25);
    expect(normalize(long)).toHaveLength(MAX_ANSWER_LEN);
  });

  it('never throws on unexpected non-string runtime input', () => {
    expect(normalize(null as unknown as string)).toBe('');
    expect(normalize(undefined as unknown as string)).toBe('');
  });
});
