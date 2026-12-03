import Redis from 'ioredis';
import { RedisThrottlerStorage } from '../src/common/auth/redis-throttler.storage';

describe('Redis rate-limit storage (e2e)', () => {
  const redis = new Redis(process.env.REDIS_URL!, { keyPrefix: process.env.REDIS_KEY_PREFIX });
  const storage = new RedisThrottlerStorage(redis);
  afterAll(() => redis.quit());

  it('counts hits across calls and blocks once the limit is exceeded', async () => {
    const key = `login-${Date.now()}`;
    const results = [];
    for (let i = 0; i < 4; i++)
      results.push(await storage.increment(key, 60_000, 3, 120_000, 'default'));
    expect(results.map((r) => r.totalHits)).toEqual([1, 2, 3, 4]);
    expect(results.slice(0, 3).every((r) => !r.isBlocked)).toBe(true);
    expect(results[3].isBlocked).toBe(true);
    expect(results[3].timeToBlockExpire).toBeGreaterThan(60);
  });

  it('keeps separate counters per key', async () => {
    const a = await storage.increment(`a-${Date.now()}`, 60_000, 1, 0, 'default');
    const b = await storage.increment(`b-${Date.now()}`, 60_000, 1, 0, 'default');
    expect(a.totalHits).toBe(1);
    expect(b.totalHits).toBe(1);
  });
});
