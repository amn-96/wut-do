# Scraper fixtures

Real pages live in `packages/core/test/fixtures/` (gitignored: third-party content). Create them with `tools/capture-fixtures.sh` against a running
server with `CHROMIUM_PATH` set. Provider tests skip when fixtures are absent. Be gentle with request rate (see ARCHITECTURE.md > Fetching).

Captured: GameFAQs grouped search (`search.html`, fallback parser), product search (`search-products.html`, `/search_advanced`, used for ranking), guide list / multi-chunk TXT guide; Neoseeker search API response, FAQ list, small and large (416KB) TXT guides,
a FAQ list linking a wiki walkthrough, a walkthrough root (TOC) and one walkthrough page, an HTML (non-`<pre>`) guide.

Still to capture:
- GameFAQs: an HTML guide and a `/map/<id>-slug` image page (single `img#gf_map`, src `.../map/<id>?raw=1`).
- Zelda Dungeon wiki page.

## TXT corpus (`fixtures/corpus/*.txt`)
Plain text of real guides as the providers extract it (`fetchGuide(...).text`), for `declaredToc` regression (`test/text.test.ts`). Built from
the captured pages above plus: GameFAQs SNES Chrono Trigger 17035; Neoseeker Castlevania DoS 1542480 (Julius Mode); Neoseeker Parasite Eve
(`/parasite-eve/faqs/`) 28658, 31680, 39901, 41089, 41679, 54125, 78288, 186724, 267901, 1599619. File names: `<site>-<game>-<id>.txt`.
To add one: capture the guide page, run it through the provider's `fetchGuide` with a stub `HttpClient`, save `.text`.
