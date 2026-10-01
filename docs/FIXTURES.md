# Scraper fixtures

Real pages live in `packages/core/test/fixtures/` (gitignored: third-party content). Create them with `tools/capture-fixtures.sh` against a running
server with `CHROMIUM_PATH` set. Provider tests skip when fixtures are absent. Be gentle with request rate (see ARCHITECTURE.md > Fetching).

Still to capture: a Neoseeker guide list, TXT guide and multi-page HTML walkthrough; a Zelda Dungeon wiki page; a GameFAQs HTML/image guide.
