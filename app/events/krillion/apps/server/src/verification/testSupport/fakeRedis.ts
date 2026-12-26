/**
 * An in-memory stand-in for the subset of ioredis this module needs
 * (hashes, sets, plain get/set for the verdict cache). Per the setup
 * instructions: no real Redis needed for tests.
 */
export interface FakeRedis {
  hgetall(key: string): Promise<Record<string, string>>;
  hset(key: string, field: string, value: string): Promise<unknown>;
  sadd(key: string, member: string): Promise<unknown>;
  srem(key: string, member: string): Promise<unknown>;
  scard(key: string): Promise<number>;
  smembers(key: string): Promise<string[]>;
  hget(key: string, field: string): Promise<string | null>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
}

export function createFakeRedis(): FakeRedis {
  const hashes = new Map<string, Map<string, string>>();
  const sets = new Map<string, Set<string>>();
  const strings = new Map<string, string>();

  return {
    async hgetall(key) {
      const h = hashes.get(key);
      return h ? Object.fromEntries(h) : {};
    },
    async hset(key, field, value) {
      let h = hashes.get(key);
      if (!h) {
        h = new Map();
        hashes.set(key, h);
      }
      h.set(field, value);
    },
    async hget(key, field) {
      return hashes.get(key)?.get(field) ?? null;
    },
    async sadd(key, member) {
      let s = sets.get(key);
      if (!s) {
        s = new Set();
        sets.set(key, s);
      }
      s.add(member);
    },
    async srem(key, member) {
      sets.get(key)?.delete(member);
    },
    async scard(key) {
      return sets.get(key)?.size ?? 0;
    },
    async smembers(key) {
      return [...(sets.get(key) ?? [])];
    },
    async get(key) {
      return strings.get(key) ?? null;
    },
    async set(key, value) {
      strings.set(key, value);
    },
  };
}
