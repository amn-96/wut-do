# Scraper fixtures

Real pages live in `packages/core/test/fixtures/` (gitignored: third-party content). Create them with `tools/capture-fixtures.sh` against a running
server with `CHROMIUM_PATH` set. Provider tests skip when fixtures are absent. Be gentle with request rate (see ARCHITECTURE.md > Fetching).

Captured: GameFAQs grouped search (`search.html`, fallback parser), product search (`search-products.html`, `/search_advanced`, used for ranking), guide list / multi-chunk TXT guide; Neoseeker search API response, FAQ list, small and large (416KB) TXT guides,
a FAQ list linking a wiki walkthrough, a walkthrough root (TOC) and one walkthrough page.

Still to capture:
- Neoseeker: a markup (`#markupfaq` without `#faqtxt`) guide, if any exist.
- GameFAQs: an HTML guide and a `/map/<id>-slug` image page (single `img#gf_map`, src `.../map/<id>?raw=1`).
- Zelda Dungeon wiki page.
