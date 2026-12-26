import { describe, expect, it } from 'vitest';
import { K } from '../redisKeys.js';

describe('K Redis key builders', () => {
  it('builds all expected key formats', () => {
    expect(K.gameState('main')).toBe('game:main:state');
    expect(K.players('main')).toBe('game:main:players');
    expect(K.session('p1')).toBe('session:p1');
    expect(K.answers('q1')).toBe('q:q1:answers');
    expect(K.verdicts('q1')).toBe('q:q1:verdicts');
    expect(K.bank('q1')).toBe('q:q1:bank');
    expect(K.answerMeta('q1')).toBe('q:q1:answerMeta');
    expect(K.pending('q1')).toBe('q:q1:pending');
    expect(K.verdictCache('q1', 2, 'v1', 'abc123')).toBe('vc:q1:2:v1:abc123');
    expect(K.leaderboard('main')).toBe('lb:main');
  });
});
