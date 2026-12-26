import type { RedisLike } from '../stubs.js';

// In-memory RedisLike for tests. Reuse one instance across two servers to simulate a restart.
export function createFakeRedis(): RedisLike {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const sets = new Map<string, Set<string>>();
  const zsets = new Map<string, Map<string, number>>();
  const all = [strings, hashes, sets, zsets];

  const hash = (k: string) => hashes.get(k) ?? hashes.set(k, new Map()).get(k)!;
  const set = (k: string) => sets.get(k) ?? sets.set(k, new Set()).get(k)!;
  const zset = (k: string) => zsets.get(k) ?? zsets.set(k, new Map()).get(k)!;
  // Redis order for ZREV*: score desc, then member desc.
  const ranked = (k: string) =>
    [...(zsets.get(k) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1));

  return {
    async ping() { return 'PONG'; },
    async get(k) { return strings.get(k) ?? null; },
    async set(k, v) { strings.set(k, v); return 'OK'; },
    async getset(k, v) { const old = strings.get(k) ?? null; strings.set(k, v); return old; },
    async del(...keys) {
      let n = 0;
      for (const k of keys) if (all.map((m) => m.delete(k)).some(Boolean)) n++;
      return n;
    },
    async hget(k, f) { return hashes.get(k)?.get(f) ?? null; },
    async hset(k, ...args) {
      if (args.length === 0 || args.length % 2) throw new Error('ERR wrong number of arguments for hset');
      let n = 0;
      for (let i = 0; i < args.length; i += 2) {
        const f = String(args[i]);
        if (!hash(k).has(f)) n++;
        hash(k).set(f, String(args[i + 1]));
      }
      return n;
    },
    async hsetnx(k, f, v) { if (hash(k).has(f)) return 0; hash(k).set(f, v); return 1; },
    async hgetall(k) { return Object.fromEntries(hashes.get(k) ?? []); },
    async hlen(k) { return hashes.get(k)?.size ?? 0; },
    async sadd(k, ...m) { const before = set(k).size; m.forEach((x) => set(k).add(x)); return set(k).size - before; },
    async srem(k, ...m) { return m.filter((x) => sets.get(k)?.delete(x)).length; },
    async scard(k) { return sets.get(k)?.size ?? 0; },
    async smembers(k) { return [...(sets.get(k) ?? [])]; },
    async zadd(k, ...args) {
      let n = 0;
      for (let i = 0; i < args.length; i += 2) {
        const m = String(args[i + 1]);
        if (!zset(k).has(m)) n++;
        zset(k).set(m, Number(args[i]));
      }
      return n;
    },
    async zscore(k, m) { const s = zsets.get(k)?.get(m); return s === undefined ? null : String(s); },
    async zrevrank(k, m) { const i = ranked(k).findIndex(([x]) => x === m); return i < 0 ? null : i; },
    async zrevrange(k, start, stop, withScores) {
      const rows = ranked(k).slice(start, stop < 0 ? undefined : stop + 1);
      return withScores ? rows.flatMap(([m, s]) => [m, String(s)]) : rows.map(([m]) => m);
    },
    async quit() { return 'OK'; },
  };
}
