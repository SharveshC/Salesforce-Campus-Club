import { MAX_ANSWER_LEN } from './constants.js';

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const NON_ALNUM_RE = /[^\p{L}\p{N}]+/gu;

/**
 * Cleans up a player answer or alias for bank lookup and grouping.
 * Never throws, even on unexpected input.
 */
export function normalize(raw: string): string {
  try {
    if (typeof raw !== 'string') {
      return '';
    }

    const cleaned = raw
      .normalize('NFKD') // Split accented characters into base letter + accent mark
      .replace(COMBINING_MARKS_RE, '') // Drop the accent marks
      .toLowerCase()
      .replace(NON_ALNUM_RE, ' ') // Turn punctuation/emojis/extra spaces into one space
      .trim();

    return cleaned.slice(0, MAX_ANSWER_LEN).trim();
  } catch {
    return '';
  }
}
