const count = (counters: Record<string, number>, name: string, by = 1) => { counters[name] = (counters[name] ?? 0) + by; };

/** In-memory counters since start, fed from the same events the hub logs. */
export function createMetrics() {
  const since = new Date().toISOString();
  const requestsByClient: Record<string, number> = {};
  const cache = { hit: 0, stale: 0, miss: 0, bypass: 0, refresh: 0 };
  const cacheWrites = { count: 0, bytes: 0 };
  const upstream: Record<string, { fetches: number; bytes: number; byStatus: Record<string, number> }> = {};

  function record(event: string, fields: Record<string, unknown>) {
    if (event === 'request') count(requestsByClient, String(fields.device ?? (fields.key ? `admin ${fields.key}` : 'unauthenticated')));
    else if (event === 'cache.read') cache[fields.outcome as keyof typeof cache]++;
    else if (event === 'cache.write') { cacheWrites.count++; cacheWrites.bytes += fields.bytes as number; }
    else if (event === 'fetch.upstream') {
      const host = (upstream[fields.host as string] ??= { fetches: 0, bytes: 0, byStatus: {} });
      host.fetches++;
      host.bytes += fields.bytes as number;
      count(host.byStatus, String(fields.status));
    }
  }

  return { record, snapshot: () => ({ since, requestsByClient, cache, cacheWrites, upstream }) };
}
