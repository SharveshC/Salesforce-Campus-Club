import { describe, expect, it } from 'vitest';
import { K } from '@krillion/shared';
import { createFakeRedis } from '../../realtime/__tests__/fakeRedis.js';
import { createLeaderboard } from '../index.js';

async function setup() {
  const redis = createFakeRedis();
  await redis.hset(K.players('g'), 'p1', 'Ann', 'p2', 'Bob', 'p3', 'Cat');
  return createLeaderboard({ redis, gameId: 'g' });
}

describe('leaderboard', () => {
  it('sets absolute totals, so retries do not double count', async () => {
    const lb = await setup();
    await lb.setTotals({ p1: 10 });
    await lb.setTotals({ p1: 10 });
    expect(await lb.getScore('p1')).toBe(10);
    expect(await lb.getScore('nobody')).toBe(0);
  });

  it('lists the top n with names and ranks', async () => {
    const lb = await setup();
    await lb.setTotals({ p1: 10, p2: 30, p3: 20 });
    expect(await lb.top(2)).toEqual([
      { playerId: 'p2', name: 'Bob', score: 30, rank: 1 },
      { playerId: 'p3', name: 'Cat', score: 20, rank: 2 },
    ]);
    expect(await lb.top(0)).toEqual([]);
  });

  it('returns the own entry with its rank, or null', async () => {
    const lb = await setup();
    await lb.setTotals({ p1: 10, p2: 30 });
    expect(await lb.entry('p1')).toEqual({ playerId: 'p1', name: 'Ann', score: 10, rank: 2 });
    expect(await lb.entry('p3')).toBeNull();
  });

  it('accepts an empty update', async () => {
    const lb = await setup();
    await lb.setTotals({});
    expect(await lb.top(10)).toEqual([]);
  });
});
