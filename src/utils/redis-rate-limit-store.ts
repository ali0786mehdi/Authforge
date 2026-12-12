import type { Store, Options, ClientRateLimitInfo } from 'express-rate-limit';
import { redis } from './redis';

export class RedisRateLimitStore implements Store {
  readonly localKeys = false;
  private windowMs = 900000;
  constructor(public readonly prefix: string) {}
  init(options: Options) { this.windowMs = options.windowMs; }
  private key(key: string) { return this.prefix + key; }
  async increment(key: string): Promise<ClientRateLimitInfo> {
    const result = await redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 or redis.call('PTTL',KEYS[1])<0 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return {n,redis.call('PTTL',KEYS[1])}",
      1, this.key(key), this.windowMs
    ) as [number, number];
    return { totalHits: result[0], resetTime: new Date(Date.now() + Math.max(0, result[1])) };
  }
  async decrement(key: string): Promise<void> {
    await redis.eval("local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>0 then redis.call('DECR',KEYS[1]); end; return 0",1,this.key(key));
  }
  async resetKey(key: string): Promise<void> { await redis.del(this.key(key)); }
}
