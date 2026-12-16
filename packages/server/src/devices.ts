import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './atomic.js';
import { sha256 } from './auth.js';

export interface Device { id: string; name: string; keyHash: string; pairedAt: number; lastSeenAt: number }

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_TTL_MS = 10 * 60_000;
const LAST_SEEN_SAVE_MS = 60_000;

/** Paired devices in `<dir>/devices.json` (key hashes only) and the in-memory, single-use pairing codes. */
export function createDevices(dir: string, now = Date.now) {
  const file = join(dir, 'devices.json');
  const devices: Device[] = (() => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return []; } })();
  const codes = new Map<string, number>();
  const savedAt = new Map<string, number>();
  let writing: Promise<void> = Promise.resolve();
  const save = () => (writing = writing.catch(() => {}).then(() => writeAtomic(file, JSON.stringify(devices, null, 2))));

  function issueCode() {
    for (const [code, expiresAt] of codes) if (expiresAt <= now()) codes.delete(code);
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    const expiresAt = now() + CODE_TTL_MS;
    codes.set(code, expiresAt);
    return { code, expiresAt };
  }

  async function pair(code: string, name: string) {
    const normalized = code.trim().toUpperCase();
    const expiresAt = codes.get(normalized);
    if (expiresAt === undefined) return undefined;
    codes.delete(normalized);
    if (expiresAt <= now()) return undefined;
    const key = randomBytes(32).toString('base64url');
    const device: Device = { id: randomBytes(4).toString('hex'), name, keyHash: sha256(key).toString('hex'), pairedAt: now(), lastSeenAt: now() };
    devices.push(device);
    await save();
    return { key, device };
  }

  /** Compares against every device so timing does not reveal which one matched. */
  const find = (keyHash: Buffer) => devices.map((device) => [device, timingSafeEqual(Buffer.from(device.keyHash, 'hex'), keyHash)] as const).find(([, same]) => same)?.[0];

  async function revoke(id: string) {
    const index = devices.findIndex((device) => device.id === id);
    if (index < 0) return undefined;
    const [device] = devices.splice(index, 1);
    await save();
    return device;
  }

  /** `lastSeenAt` is kept live in memory but written to disk at most once a minute per device. */
  async function touch(device: Device) {
    device.lastSeenAt = now();
    if (device.lastSeenAt - (savedAt.get(device.id) ?? 0) < LAST_SEEN_SAVE_MS) return;
    savedAt.set(device.id, device.lastSeenAt);
    await save();
  }

  const list = () => devices.map(({ keyHash, ...listed }) => listed);

  return { issueCode, pair, find, revoke, touch, list };
}
