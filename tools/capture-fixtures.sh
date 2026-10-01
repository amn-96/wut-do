#!/bin/bash
# Capture real pages through the running dev server (headless Chromium) into packages/core/test/fixtures (gitignored).
# Be gentle: Cloudflare re-challenges quickly when hit repeatedly. GameFAQs search is flaky via GET; if search.html has no
# ".search_result" blocks, save it by submitting the search form in a real browser instead.
set -euo pipefail
cd "$(dirname "$0")/.."
F=packages/core/test/fixtures; mkdir -p $F/gamefaqs $F/neoseeker
S=${SERVER:-http://127.0.0.1:8787}
cap() { enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$1"); curl -s -o "$2" -w "$1 -> %{http_code}\n" "$S/api/v1/proxy?url=$enc"; sleep 8; }
cap "https://gamefaqs.gamespot.com/search?game=chrono+trigger" $F/gamefaqs/search.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs" $F/gamefaqs/faqs.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs/55027" $F/gamefaqs/guide.html
cap "https://www.neoseeker.com/?q=chrono+trigger&searchby=games" $F/neoseeker/search.html
