import { createHash, timingSafeEqual } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import type { Config } from './config.js';

const sha256 = (text: string) => createHash('sha256').update(text).digest();

/** Refills `ratePerMs` tokens per millisecond up to `capacity`; `take` spends one. Idle buckets are swept so the map cannot grow without bound. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private capacity: number, private ratePerMs: number, private now = Date.now) {
    setInterval(() => this.sweep(), 60_000).unref();
  }
  private level(id: string) {
    const now = this.now();
    const bucket = this.buckets.get(id) ?? { tokens: this.capacity, at: now };
    bucket.tokens = Math.min(this.capacity, bucket.tokens + (now - bucket.at) * this.ratePerMs);
    bucket.at = now;
    this.buckets.set(id, bucket);
    return bucket;
  }
  has(id: string) { return this.level(id).tokens >= 1; }
  take(id: string) { const bucket = this.level(id); if (bucket.tokens < 1) return false; bucket.tokens -= 1; return true; }
  retryAfterSec() { return Math.ceil(1 / this.ratePerMs / 1000); }
  private sweep() { for (const id of [...this.buckets.keys()]) if (this.level(id).tokens >= this.capacity) this.buckets.delete(id); }
}

export function clientIp(c: Context, trustedProxyHops: number): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',').map((hop) => hop.trim());
  if (trustedProxyHops > 0 && forwarded?.length) return forwarded.at(-trustedProxyHops) ?? forwarded[0]!;
  return getConnInfo(c).remote.address ?? 'unknown';
}

/** Short stable label for a key in logs and limiter ids. Derived from the hash, so it does not reveal the key. */
export const keyLabel = (key: string) => sha256(key).toString('hex').slice(0, 8);

export function guards(config: Config, now = Date.now) {
  const keyHashes = config.apiKeys.map(sha256);
  const perMs = (perMin: number) => perMin / 60_000;
  const ipLimit = new RateLimiter(config.rateBurst, perMs(config.ratePerMin), now);
  const keyLimit = new RateLimiter(config.rateBurst, perMs(config.ratePerMin), now);
  const failures = new RateLimiter(config.authFailuresPer10Min, config.authFailuresPer10Min / 600_000, now);

  const tooMany = (c: Context, limiter: RateLimiter) => { c.header('retry-after', String(limiter.retryAfterSec())); return c.json({ error: 'rate limited' }, 429); };

  const middleware: MiddlewareHandler<{ Variables: { ip: string; key: string } }> = async (c, next) => {
    const ip = clientIp(c, config.trustedProxyHops);
    c.set('ip', ip);
    if (!failures.has(ip)) return tooMany(c, failures);
    if (!ipLimit.take(ip)) return tooMany(c, ipLimit);

    const presented = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '')?.[1] ?? '';
    const presentedHash = sha256(presented);
    // No early exit: every stored key is compared, so timing does not reveal which one (or how many) matched.
    const matched = keyHashes.map((stored) => timingSafeEqual(stored, presentedHash)).findIndex(Boolean);
    if (matched < 0) { failures.take(ip); return c.json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer' }); }

    c.set('key', keyLabel(config.apiKeys[matched]!));
    if (!keyLimit.take(c.get('key'))) return tooMany(c, keyLimit);
    return next();
  };
  return middleware;
}
