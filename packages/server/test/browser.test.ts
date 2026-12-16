import { describe, expect, it, vi } from 'vitest';

const launched = vi.hoisted(() => ({ pages: [] as Array<{ challenged: boolean; closed: boolean }>, challengedWarmups: 1 }));

vi.mock('playwright-core', () => ({
  chromium: {
    launch: async () => ({
      on: () => {},
      newContext: async () => ({
        route: async () => {},
        storageState: async () => ({}),
        browser: () => ({ close: async () => {} }),
        newPage: async () => {
          const state = { challenged: launched.challengedWarmups-- > 0, closed: false };
          launched.pages.push(state);
          return {
            goto: async () => {},
            title: async () => (state.challenged ? 'Just a moment...' : 'Home'),
            waitForTimeout: async () => {},
            url: () => 'https://img.test/',
            close: async () => { state.closed = true; },
            evaluate: async () => (state.challenged
              ? { status: 200, type: 'text/html', base64: '' }
              : { status: 200, type: 'image/png', base64: Buffer.from([7]).toString('base64') }),
          };
        },
      }),
    }),
  },
}));

const { createBrowser } = await import('../src/browser.js');

describe('hub image fetch page', () => {
  it('re-warms after a challenged warm-up instead of 403ing until Chromium restarts', async () => {
    const browser = createBrowser({ sandbox: false, idleMs: 60_000, allowHosts: ['img.test'], imageConcurrency: 2 });
    const first = await browser.getBytes('https://img.test/a.png');
    expect(first.status).toBe(403);
    expect(launched.pages[0]!.closed).toBe(true);

    const second = await browser.getBytes('https://img.test/a.png');
    expect([second.status, [...second.bytes]]).toEqual([200, [7]]);
    expect(launched.pages).toHaveLength(2);
    await browser.close();
  });
});
