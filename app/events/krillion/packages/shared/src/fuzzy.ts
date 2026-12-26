import { distance } from 'fastest-levenshtein';

export interface BankMatchResult {
  answerId: string;
  method: 'exact' | 'fuzzy';
}

function getMaxEdits(length: number): number {
  if (length <= 3) return 0; // Short words must match exactly
  if (length <= 6) return 1;
  return 2;
}

/**
 * Matches a normalized answer against an aliasNormalized -> answerId bank.
 * Exact match first, then bounded Levenshtein distance.
 * Returns null if no match or if different answerIds tie at the best distance.
 */
export function matchBank(
  normalized: string,
  bank: Map<string, string>
): BankMatchResult | null {
  if (!normalized) {
    return null;
  }

  const exact = bank.get(normalized);
  if (exact !== undefined) {
    return { answerId: exact, method: 'exact' };
  }

  const maxEdits = getMaxEdits(normalized.length);
  if (maxEdits === 0) {
    return null;
  }

  let bestDist = Infinity;
  let bestAnswerId: string | null = null;
  let ambiguous = false;

  for (const [alias, answerId] of bank.entries()) {
    // Skip edit-distance computation if length difference already exceeds maxEdits
    if (Math.abs(normalized.length - alias.length) > maxEdits) {
      continue;
    }

    const edits = distance(normalized, alias);
    if (edits > maxEdits) {
      continue;
    }

    if (edits < bestDist) {
      bestDist = edits;
      bestAnswerId = answerId;
      ambiguous = false;
    } else if (edits === bestDist && answerId !== bestAnswerId) {
      ambiguous = true;
    }
  }

  if (bestAnswerId === null || ambiguous) {
    return null;
  }

  return { answerId: bestAnswerId, method: 'fuzzy' };
}
