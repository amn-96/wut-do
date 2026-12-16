import { describe, expect, it, vi } from 'vitest';

const chromium = vi.hoisted(() => ({ gotos: [] as string[], launches: 0 }));

vi.mock('playwright-core', () => ({
  chromium: {
    launch: async () => {
      chromium.launches++;
      return {
        on: () => {},
        newContext: async () => ({
          storageState: async () => ({}),
          browser: () => ({ close: async () => {} }),
          newPage: async () => ({
            route: async () => {},
            goto: async (url: string) => { chromium.gotos.push(url); return { status: () => 200 }; },
            evaluate: async (script: string) => {
              if (script.includes('readyState')) return 'Home';
              if (script.includes('FileReader')) return { status: 200, type: 'image/png', base64: Buffer.from([7]).toString('base64') };
              return 'https://img.test/';
            },
          }),
        }),
      };
    },
  },
}));

const { createBrowser } = await import('../src/browser.js');

describe('hub Chromium driver', () => {
  it('fetches an image through the shared fetcher, and warms again after Chromium closes for idleness', async () => {
    const browser = createBrowser({ sandbox: false, idleMs: 60_000, imageConcurrency: 2 });
    const first = await browser.fetcher.getBytes('https://img.test/a.png');
    expect([first.status, [...first.bytes]]).toEqual([200, [7]]);
    await browser.fetcher.getBytes('https://img.test/b.png');
    expect(chromium.gotos).toEqual(['https://img.test/']);

    await browser.close();
    await browser.fetcher.getBytes('https://img.test/a.png');
    expect(chromium.gotos).toEqual(['https://img.test/', 'https://img.test/']);
    expect(chromium.launches).toBe(2);
    await browser.close();
  });
});
