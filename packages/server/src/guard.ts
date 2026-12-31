import dns from 'node:dns';
import https from 'node:https';
import { BlockList, type LookupFunction } from 'node:net';
import { SITE_AGENTS, SITE_COOKIES } from '@wutdo/core';
import type { Config } from './config.js';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(net, bits, 'ipv6');

export const isBlockedAddress = (address: string, family: 4 | 6) => blocked.check(address, family === 6 ? 'ipv6' : 'ipv4');

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** https on the default port, host on the allowlist, no credentials in the URL. */
export function assertAllowed(url: URL, allowHosts: string[]) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) throw new HttpError(403, 'only plain https URLs are allowed');
  if (!allowHosts.includes(url.hostname)) throw new HttpError(403, `host not allowed: ${url.hostname}`);
}

/** Checks the addresses of the actual connection, so a DNS answer that changes between check and connect (rebinding) cannot reach a private IP. */
const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    const bad = addresses?.find((entry) => isBlockedAddress(entry.address, entry.family as 4 | 6));
    if (error || bad) return callback(error ?? new HttpError(403, `${hostname} resolves to a non-public address`), '', 4);
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export interface Fetched { status: number; type: string; body: Buffer; url: string }

function once(url: URL, config: Config): Promise<Fetched & { location?: string }> {
  const cookie = SITE_COOKIES[url.hostname];
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      lookup: publicOnlyLookup, agent: false, timeout: config.fetchTimeoutMs,
      // No accept-encoding: left out, sites answer uncompressed, while Steam refuses `identity` with a 429.
      headers: { 'user-agent': SITE_AGENTS[url.hostname] ?? 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', ...(cookie && { cookie }) },
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > config.maxResponseBytes) return req.destroy(new HttpError(502, 'response too large'));
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 502, type: res.headers['content-type'] ?? 'application/octet-stream', body: Buffer.concat(chunks), url: url.toString(), location: res.headers.location }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new HttpError(504, 'upstream timeout')));
    req.on('error', reject);
  });
}

/** Allowlisted GET that revalidates every redirect hop (max 3), resolves only to public addresses, and caps time and size. */
export async function safeGet(start: URL, config: Config): Promise<Fetched> {
  let url = start;
  for (let hop = 0; ; hop++) {
    assertAllowed(url, config.proxyAllowHosts);
    const { location, ...response } = await once(url, config);
    if (!location || response.status < 300 || response.status >= 400) return response;
    if (hop === 3) throw new HttpError(502, 'too many redirects');
    url = new URL(location, url);
  }
}
