import { createHash, timingSafeEqual } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import type { Config } from './config.js';
import type { Device, createDevices } from './devices.js';

export const sha256 = (text: string) => createHash('sha256').update(text).digest();

/** Refills `ratePerMs` tokens per millisecond up to `capacity`; `take` spends one. Idle buckets are swept so the map cannot grow without bound. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(public capacity: number, public ratePerMs: number, private now = Date.now) {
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

const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;
/** The hub itself speaks plain http, so a trusted proxy has to vouch for https. Without one only this machine may connect (development). */
export const arrivedSecurely = (c: Context, trustedProxyHops: number) => (trustedProxyHops > 0
  ? !!c.req.header('x-forwarded-proto')?.split(',').every((proto) => proto.trim() === 'https')
  : LOOPBACK.test(getConnInfo(c).remote.address ?? ''));

/** Short stable label for a key in logs and limiter ids. Derived from the hash, so it does not reveal the key. */
export const keyLabel = (key: string) => sha256(key).toString('hex').slice(0, 8);

export type Role = 'admin' | 'device' | 'viewer';

const SESSION_COOKIE = 'wutdo_session';
const SESSION_MS = 30 * 24 * 3600_000;
export interface AuthVariables { ip: string; role: Role; key?: string; device?: Device }

/**
 * `ipGate` throttles by address before any key is looked at; `authenticate` then accepts an admin key (config), a paired device key, or
 * a dashboard session cookie (role viewer).
 */
export function guards(config: Config, devices: ReturnType<typeof createDevices>, now = Date.now) {
  const adminHashes = config.apiKeys.map(sha256);
  const perMs = (perMin: number) => perMin / 60_000;
  const ipLimit = new RateLimiter(config.rateBurst, perMs(config.ratePerMin), now);
  const keyLimit = new RateLimiter(config.rateBurst, perMs(config.ratePerMin), now);
  const failures = new RateLimiter(config.authFailuresPer10Min, config.authFailuresPer10Min / 600_000, now);

  // Derived from the credentials, so changing the password ends every session.
  const sessionSecret = config.hubPassword && sha256(`session:${config.hubUser}:${config.hubPassword}`).toString('hex');
  const hasSession = async (c: Context) => !!sessionSecret && Number(await getSignedCookie(c, sessionSecret, SESSION_COOKIE)) > now();
  const same = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b));

  /** Sets the session cookie when `user` and `password` match HUB_USER / HUB_PASSWORD. */
  const login = async (c: Context, user: string, password: string) => {
    // Both compared every time, so timing does not reveal which one was wrong.
    if (!sessionSecret || ![same(user, config.hubUser), same(password, config.hubPassword)].every(Boolean)) return false;
    const secure = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    await setSignedCookie(c, SESSION_COOKIE, String(now() + SESSION_MS), sessionSecret, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: SESSION_MS / 1000, secure });
    return true;
  };
  const logout = (c: Context) => deleteCookie(c, SESSION_COOKIE, { path: '/' });

  const tooMany = (c: Context, limiter: RateLimiter) => { c.header('retry-after', String(limiter.retryAfterSec())); return c.json({ error: 'rate limited' }, 429); };

  const ipGate: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
    const ip = clientIp(c, config.trustedProxyHops);
    c.set('ip', ip);
    if (!failures.has(ip)) return tooMany(c, failures);
    if (!ipLimit.take(ip)) return tooMany(c, ipLimit);
    return next();
  };

  const authenticate: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
    const presented = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '')?.[1] ?? '';
    const presentedHash = sha256(presented);
    // No early exit: every stored key is compared, so timing does not reveal which one (or how many) matched.
    const adminIndex = adminHashes.map((stored) => timingSafeEqual(stored, presentedHash)).findIndex(Boolean);
    const device = devices.find(presentedHash);
    if (adminIndex < 0 && !device) {
      if (!(await hasSession(c))) { failures.take(c.get('ip')); return c.json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer' }); }
      c.set('role', 'viewer');
      return keyLimit.take(`viewer:${c.get('ip')}`) ? next() : tooMany(c, keyLimit);
    }

    c.set('role', adminIndex >= 0 ? 'admin' : 'device');
    if (adminIndex >= 0) c.set('key', keyLabel(config.apiKeys[adminIndex]!));
    else c.set('device', device!);
    if (!keyLimit.take(c.get('key') ?? `device:${device!.id}`)) return tooMany(c, keyLimit);
    return next();
  };

  const admin: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) =>
    c.get('role') === 'admin' ? next() : c.json({ error: 'admin key required' }, 403);

  /** Applies changed `ratePerMin` / `rateBurst` from config to the live limiters. */
  const retune = () => { for (const limiter of [ipLimit, keyLimit]) { limiter.capacity = config.rateBurst; limiter.ratePerMs = perMs(config.ratePerMin); } };

  return { ipGate, authenticate, admin, login, logout, retune, failed: (c: Context) => failures.take(c.get('ip')) };
}
