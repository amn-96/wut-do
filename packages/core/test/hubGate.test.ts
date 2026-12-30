import { afterEach, expect, it, vi } from 'vitest';
import { HUB_RETRY_MS, fetchHub, hubState, reconnectHub, setHubOffline } from '../src';

afterEach(() => { setHubOffline(false); reconnectHub(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('after one call that cannot connect, tries nothing until five minutes pass or the user reconnects', async () => {
  vi.useFakeTimers();
  const fetched = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  vi.stubGlobal('fetch', fetched);
  await expect(fetchHub('http://hub/a')).rejects.toThrow('no connection');
  await expect(fetchHub('http://hub/b')).rejects.toThrow('no connection');
  expect([hubState(), fetched.mock.calls.length]).toEqual(['down', 1]);
  vi.advanceTimersByTime(HUB_RETRY_MS);
  expect(hubState()).toBe('up');
  await expect(fetchHub('http://hub/c')).rejects.toThrow();
  reconnectHub();
  fetched.mockResolvedValue(new Response('ok'));
  expect(await (await fetchHub('http://hub/d')).text()).toBe('ok');
});

it('sends nothing in Offline Mode', async () => {
  const fetched = vi.fn();
  vi.stubGlobal('fetch', fetched);
  setHubOffline(true);
  await expect(fetchHub('http://hub/a')).rejects.toThrow('offline mode');
  expect(fetched).not.toHaveBeenCalled();
});
