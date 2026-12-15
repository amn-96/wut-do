#!/bin/bash
# Capture real pages through the running dev server (headless Chromium) into packages/core/test/fixtures (gitignored).
# Be gentle: Cloudflare re-challenges quickly when hit repeatedly (8s between requests).
set -euo pipefail
cd "$(dirname "$0")/.."
F=packages/core/test/fixtures; mkdir -p $F/gamefaqs $F/neoseeker $F/zeldadungeon
S=${SERVER:-http://127.0.0.1:8787}
cap() { enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$1"); curl -s -o "$2" -w "$1 -> %{http_code}\n" "$S/api/v1/proxy?url=$enc"; sleep 8; }
cap "https://gamefaqs.gamespot.com/search?game=chrono+trigger" $F/gamefaqs/search.html
cap "https://gamefaqs.gamespot.com/search_advanced?game=chrono+trigger" $F/gamefaqs/search-products.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs" $F/gamefaqs/faqs.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs/55027" $F/gamefaqs/guide.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/map/7704-1000-ad-guardia-forest-map" $F/gamefaqs/map.html
cap "https://www.neoseeker.com/api_proxy/itemtitles/?keywords=chrono+trigger&type_filter%5B0%5D=Game&callback=display_products" $F/neoseeker/search.json.html
cap "https://www.neoseeker.com/chrono-trigger/faqs/" $F/neoseeker/faqs.html
cap "https://www.neoseeker.com/chrono-trigger/faqs/3085264-enemy-ai.html" $F/neoseeker/guide.html
cap "https://www.neoseeker.com/chrono-trigger/faqs/26242-f.html" $F/neoseeker/guide-large.html
cap "https://www.neoseeker.com/castlevania-dawn-of-sorrow/faqs/" $F/neoseeker/faqs-walkthrough.html
cap "https://www.neoseeker.com/castlevania-dawn-of-sorrow/walkthrough" $F/neoseeker/walkthrough.html
cap "https://www.neoseeker.com/castlevania-dawn-of-sorrow/walkthrough/The_Lost_Village" $F/neoseeker/walkthrough-page.html
cap "https://www.neoseeker.com/parasiteeve2/faqs/3065457-parasite-eve-ii.html" $F/neoseeker/guide-html.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger" $F/gamefaqs/game.html
cap "https://www.neoseeker.com/chrono-trigger/" $F/neoseeker/game.html
cap "https://www.zeldadungeon.net/" $F/zeldadungeon/home.html
cap "https://www.zeldadungeon.net/a-link-to-the-past-walkthrough/" $F/zeldadungeon/alttp-root.html
cap "https://www.zeldadungeon.net/a-link-to-the-past-walkthrough/eastern-palace/" $F/zeldadungeon/alttp-eastern.html
cap "https://www.zeldadungeon.net/breath-of-the-wild-walkthrough/" $F/zeldadungeon/botw-root.html
cap "https://www.zeldadungeon.net/breath-of-the-wild-walkthrough/great-plateau/" $F/zeldadungeon/botw-plateau.html
cap "https://www.zeldadungeon.net/ocarina-of-time-walkthrough/" $F/zeldadungeon/oot-root.html
cap "https://www.zeldadungeon.net/ocarina-of-time-walkthrough/forest-temple/" $F/zeldadungeon/oot-forest-temple.html
cap "https://www.zeldadungeon.net/breath-of-the-wild-walkthrough/shrine-locations/" $F/zeldadungeon/botw-shrines.html
cap "https://www.zeldadungeon.net/breath-of-the-wild-walkthrough/shrine-locations/dagah-keek-shrine-guide/" $F/zeldadungeon/botw-shrine-guide.html
# images (bytes=1): img1.png, b1.jpg, heart.gif are one screenshot of each kind; save with ?bytes=1 by hand if needed.
