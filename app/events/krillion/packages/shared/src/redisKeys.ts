export const K = {
  gameState: (gameId: string): string => `game:${gameId}:state`,
  players: (gameId: string): string => `game:${gameId}:players`,
  session: (playerId: string): string => `session:${playerId}`,
  answers: (questionId: string): string => `q:${questionId}:answers`,
  verdicts: (questionId: string): string => `q:${questionId}:verdicts`,
  bank: (questionId: string): string => `q:${questionId}:bank`,
  answerMeta: (questionId: string): string => `q:${questionId}:answerMeta`,
  pending: (questionId: string): string => `q:${questionId}:pending`,
  verdictCache: (
    questionId: string,
    rubricVersion: number | string,
    validatorVersion: string,
    normalizedHash: string
  ): string => `vc:${questionId}:${rubricVersion}:${validatorVersion}:${normalizedHash}`,
  leaderboard: (gameId: string): string => `lb:${gameId}`,
} as const;
