/**
 * Computes rarity-based linear points for an answer given how many players
 * picked the same canonical answer (`count`) out of all valid answers (`validTotal`).
 */
export function scoreFor(
  count: number,
  validTotal: number,
  maxPoints: number
): number {
  if (validTotal <= 0 || count <= 0 || maxPoints <= 0) {
    return 0;
  }
  if (validTotal === 1) {
    return Math.round(maxPoints);
  }
  return Math.max(0, Math.round(maxPoints * (1 - count / validTotal)));
}

export interface ComputeRoundScoresArgs {
  maxPoints: number;
  validAnswerIdByPlayer: Record<string, string | null>;
}

export interface ComputeRoundScoresResult {
  pointsByPlayer: Record<string, number>;
  countByAnswer: Record<string, number>;
  validTotal: number;
}

/**
 * Computes per-player points and canonical answer counts for a finalized round.
 */
export function computeRoundScores(
  args: ComputeRoundScoresArgs
): ComputeRoundScoresResult {
  const entries = Object.entries(args.validAnswerIdByPlayer);
  const countByAnswer: Record<string, number> = {};
  let validTotal = 0;

  // Step 1: count how many players chose each valid canonical answer
  for (const [, answerId] of entries) {
    if (answerId === null) {
      continue;
    }
    countByAnswer[answerId] = (countByAnswer[answerId] ?? 0) + 1;
    validTotal += 1;
  }

  // Step 2: calculate each player's points using those counts
  const pointsByPlayer: Record<string, number> = {};
  for (const [playerId, answerId] of entries) {
    if (answerId === null) {
      pointsByPlayer[playerId] = 0;
      continue;
    }
    const count = countByAnswer[answerId] ?? 0;
    pointsByPlayer[playerId] = scoreFor(count, validTotal, args.maxPoints);
  }

  return { pointsByPlayer, countByAnswer, validTotal };
}
