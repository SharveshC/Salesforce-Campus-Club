import { K, type LeaderboardEntry } from '@krillion/shared';
import type { RedisLike } from '../realtime/stubs.js';

export function createLeaderboard({ redis, gameId }: { redis: RedisLike; gameId: string }) {
  const key = K.leaderboard(gameId);
  const nameOf = async (playerId: string) => (await redis.hget(K.players(gameId), playerId)) ?? 'Unknown';

  return {
    // Totals are absolute (ZADD), so a retried scoring pass cannot award points twice.
    async setTotals(totals: Record<string, number>): Promise<void> {
      const args = Object.entries(totals).flatMap(([playerId, total]) => [total, playerId]);
      if (args.length > 0) await redis.zadd(key, ...args);
    },

    async getScore(playerId: string): Promise<number> {
      return Number((await redis.zscore(key, playerId)) ?? 0);
    },

    async top(n: number): Promise<LeaderboardEntry[]> {
      if (n <= 0) return []; // a stop index of -1 would mean "everything"
      const flat = await redis.zrevrange(key, 0, n - 1, 'WITHSCORES');
      return Promise.all(
        Array.from({ length: flat.length / 2 }, async (_, i) => {
          const playerId = flat[i * 2]!;
          return { playerId, name: await nameOf(playerId), score: Number(flat[i * 2 + 1]), rank: i + 1 };
        }),
      );
    },

    async entry(playerId: string): Promise<LeaderboardEntry | null> {
      const [index, score, name] = await Promise.all([
        redis.zrevrank(key, playerId),
        redis.zscore(key, playerId),
        nameOf(playerId),
      ]);
      if (index === null || score === null) return null;
      return { playerId, name, score: Number(score), rank: index + 1 };
    },
  };
}

export type Leaderboard = ReturnType<typeof createLeaderboard>;
