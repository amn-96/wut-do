# Capturing scraper fixtures

Target sites return 403 to datacenter IPs, so selectors were written blind. From a normal browser/connection save raw HTML to
`packages/core/test/fixtures/<provider>/` (gitignore anything personal):

- GameFAQs: search results (`/search?game=chrono+trigger`), a game's `/faqs` list, a TXT guide `?print=1`, an HTML guide, a map/image guide.
- Neoseeker: search, a game's guide list, a TXT guide, page 1+2 of a multi-page HTML walkthrough.
- Zelda Dungeon: a game wiki root and one walkthrough page.

Then write provider tests that feed fixtures through a stub `HttpClient` and assert parsed games/guides. Use "curl -A <browser UA>" or
save-as from the browser; if curl is Cloudflare-challenged, save from the browser.
