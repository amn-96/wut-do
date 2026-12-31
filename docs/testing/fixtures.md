# Scraper fixtures

Real pages live in `packages/core/test/fixtures/` (gitignored: third-party content). They aren't included in the public repo. Capture your own with `KEY=<hub key> SERVER=<hub url> scripts/capture-fixtures.sh` against a running
server with `CHROMIUM_PATH` set (existing files are skipped; `FORCE=1` re-captures). Provider tests skip when fixtures are absent. Be gentle with request rate (see [fetching](../sources_and_providers/fetching.md)).

Captured: GameFAQs grouped search (`search.html`, fallback parser), product search (`search-products.html`, `/search_advanced`, used for ranking), guide list / multi-chunk TXT guide, a map page (`map.html`), an HTML guide (`guide-html.html`, FF7 trophy guide 72649; the provider still lists HTML rows as `txt`, so it is only captured); Neoseeker search API response, FAQ list, small and large (416KB) TXT guides,
a FAQ list linking a wiki walkthrough, a walkthrough root (TOC) and one walkthrough page, an HTML (non-`<pre>`) guide.

Zelda Dungeon (`fixtures/zeldadungeon`): homepage (game menu), ALttP game page and chapter 2 (Eastern Palace, 256x224 PNG screenshots), BotW game page (with sub-guides) and chapter 1 (81 screenshots), one PNG, one JPEG and one heart GIF; OoT root and Forest Temple, BotW shrine list and one shrine guide.

Steam (`fixtures/steam`): search for *Hades*, the *Elden Ring* guide list, an *Elden Ring* guide with spoilers (2763827450) and the long *Hollow Knight* guide (3005043947).

## TXT corpus (`fixtures/corpus/*.txt`)
Plain text of real guides as the providers extract it (`fetchGuide(...).text`), for `declaredToc` regression (`test/text.test.ts`). Built from
the captured pages above plus: GameFAQs SNES Chrono Trigger 17035; Neoseeker Castlevania DoS 1542480 (Julius Mode); Neoseeker Parasite Eve
(`/parasite-eve/faqs/`) 28658, 31680, 39901, 41089, 41679, 54125, 78288, 186724, 267901, 1599619. File names: `<site>-<game>-<id>.txt`.
`scripts/capture-fixtures.sh` saves the pages not captured above to `fixtures/corpus/src/`; `npx tsx scripts/build-corpus.ts` extracts every `.txt`.
To add one: capture the page, add it to both scripts.
