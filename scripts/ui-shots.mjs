// Screenshots the app in headless Chromium and WebKit with device fonts.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright-core';
import { createServer } from 'vite';

const fontDir = process.env.UI_FONT_DIR;
const shotsDir = resolve(process.env.UI_SHOTS_DIR || join(tmpdir(), 'wutdo-ui-shots'));
const SETUP_HELP = 'Set up the browsers and fonts as in docs/testing/ui_testing.md.';

// What each engine's device draws for the app's font stacks: Android WebView, and iPhone Safari (Inter and DejaVu stand in for SF Pro and SF Mono).
// Each engine sees only its own folder: WebKit skips system-ui here and would take a "Roboto" that no iPhone has.
const ENGINES = [
  { engine: chromium, executablePath: process.env.CHROMIUM_PATH, fonts: 'android', sans: 'Roboto', mono: 'Droid Sans Mono', needs: ['Roboto-Regular.ttf', 'DroidSansMono.ttf'] },
  { engine: webkit, fonts: 'iphone', sans: 'Inter', mono: 'DejaVu Sans Mono', needs: ['Inter-Regular.otf', 'DejaVuSansMono.ttf'] },
];
const SIZES = [
  { size: 'iphone', viewport: { width: 393, height: 852 }, deviceScaleFactor: 3 },
  { size: 'handheld', viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 },
];
const missing = ENGINES.flatMap(({ fonts, needs }) => needs.map((file) => join(fonts, file))).filter((file) => !fontDir || !existsSync(join(fontDir, file)));
if (missing.length) throw new Error(`UI_FONT_DIR ${fontDir ? `${fontDir} lacks ${missing.join(', ')}` : 'is not set'}. ${SETUP_HELP}`);

const alias = (family, preferred) => `<alias binding="same"><family>${family}</family><prefer><family>${preferred}</family></prefer></alias>`;
function writeFontConfig(dir, { fonts, sans, mono }) {
  const path = join(dir, `${fonts}.conf`);
  writeFileSync(path, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
<dir>${resolve(fontDir, fonts)}</dir><cachedir>${join(dir, 'cache')}</cachedir>
${alias('system-ui', sans)}${alias('sans-serif', sans)}${alias('monospace', mono)}${alias('ui-monospace', mono)}
<match target="pattern"><edit name="family" mode="append_last"><string>${sans}</string></edit></match>
<match target="font"><edit name="antialias" mode="assign"><bool>true</bool></edit><edit name="hinting" mode="assign"><bool>false</bool></edit><edit name="rgba" mode="assign"><const>none</const></edit></match>
</fontconfig>`);
  return path;
}

async function seed() {
  const { IndexedDbGuideStore, IndexedDbRecordStore } = await import('/src/idbStore.ts');
  const key = 'gamefaqs:1';
  const ref = { provider: 'gamefaqs', id: '1', gameId: '1', title: 'Pokémon Platinum Walkthrough and Strategy Guide', format: 'txt', url: 'https://example.com' };
  const guides = new IndexedDbGuideStore();
  await guides.put(key, { kind: 'txt', text: 'Route 201 connects Twinleaf Town to Sandgem Town. Wild Starly and Bidoof live in the tall grass.\n'.repeat(80) });
  await new IndexedDbRecordStore('games').put({ key, title: 'Pokémon Platinum', guides: [{ key, ref, bookmarks: [], savedAt: Date.now(), bytes: 8000, images: 0 }] });
}

async function shoot(browser, url, { size, viewport, deviceScaleFactor }) {
  const engineName = browser.browserType().name();
  const page = await browser.newPage({ viewport, deviceScaleFactor, hasTouch: true, isMobile: true, colorScheme: 'light' });
  page.setDefaultTimeout(30_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const screenshot = async (screen) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800); // sheet and panel transitions
    const path = join(shotsDir, `${engineName}-${size}-${screen}.png`);
    await page.screenshot({ path });
    console.log(path);
  };
  const game = page.getByText('Pokémon Platinum', { exact: true }).first();

  await page.goto(url);
  await page.getByRole('button', { name: 'Tools' }).waitFor();
  await page.evaluate(seed);
  await page.reload();
  await game.waitFor();
  await screenshot('home');

  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.getByText('Integrations').tap();
  await page.getByText('Metadata Providers').tap();
  await page.getByText('SteamGridDB').first().waitFor();
  await screenshot('settings-metadata');
  await page.getByText('Artwork', { exact: true }).evaluate((heading) => heading.scrollIntoView());
  await screenshot('settings-artwork');
  await page.reload();
  await game.waitFor();

  await page.getByRole('button', { name: 'Tools' }).tap();
  await page.getByText('Offline Pokédex').tap();
  await page.locator('.dex-row').first().waitFor();
  await screenshot('pokedex');

  await page.locator('.dex-row').filter({ hasText: 'Charizard' }).tap();
  const moves = page.locator('.dex-moves');
  await moves.locator('.dex-move').first().waitFor();
  await moves.locator('summary').first().tap();
  await moves.evaluate((section) => section.scrollIntoView());
  await screenshot('pokedex-moves');

  await page.reload();
  await game.tap();
  await page.getByText('Route 201').first().waitFor();
  await screenshot('reader');

  // Tapping the page first would hide the reader bar.
  await page.getByRole('button', { name: 'Reader options' }).tap();
  await page.getByRole('tab', { name: 'Pokédex' }).tap();
  await page.locator('.panel .dex-row').first().waitFor();
  await screenshot('reader-pokedex');

  await page.locator('.panel .dex-row').filter({ hasText: 'Charizard' }).tap();
  await page.locator('.panel .dex-moves .dex-move').first().waitFor();
  await page.locator('.panel .dex-moves').evaluate((section) => section.scrollIntoView());
  await screenshot('reader-moves');

  await page.close();
  if (pageErrors.length) throw new Error(`${engineName} ${size}: ${pageErrors.join('; ')}`);
}

const scratchDir = mkdtempSync(join(tmpdir(), 'wutdo-ui-'));
// Its own cache dir, so a dev server already running is not disturbed. Vite moves to the next port if one is taken.
const server = await createServer({ root: fileURLToPath(new URL('../packages/web', import.meta.url)), cacheDir: 'node_modules/.vite-ui', logLevel: 'warn' });
try {
  mkdirSync(shotsDir, { recursive: true });
  await server.listen();
  for (const setup of ENGINES) {
    const { engine, executablePath } = setup;
    const browser = await engine.launch({ executablePath, env: { ...process.env, FONTCONFIG_FILE: writeFontConfig(scratchDir, setup) } })
      .catch((error) => { throw new Error(`${engine.name()} did not start. ${SETUP_HELP}\n${error.message}`); });
    try {
      for (const size of SIZES) await shoot(browser, server.resolvedUrls.local[0], size);
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
  rmSync(scratchDir, { recursive: true });
}
