#!/bin/bash
# Capture real pages through the running dev server (headless Chromium) into packages/core/test/fixtures (gitignored).
# Be gentle: Cloudflare re-challenges quickly when hit repeatedly (8s between requests).
# Needs KEY (a hub API key). Files that already exist and are non-empty are skipped unless FORCE=1.
set -euo pipefail
: "${KEY:?set KEY to a hub API key}"
cd "$(dirname "$0")/.."
F=packages/core/test/fixtures; mkdir -p $F/gamefaqs $F/neoseeker $F/zeldadungeon $F/steam $F/bulbapedia $F/corpus/src
S=${SERVER:-http://127.0.0.1:8787}
cap() {
  if [ -s "$2" ] && [ "${FORCE:-}" != 1 ]; then return; fi
  enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1],safe=''))" "$1")
  curl -sf -H "Authorization: Bearer $KEY" -o "$2" -w "$1 -> %{http_code}\n" "$S/api/v1/proxy?url=$enc" || echo "$1 -> FAILED"
  sleep 8
}
cap "https://gamefaqs.gamespot.com/search?game=chrono+trigger" $F/gamefaqs/search.html
cap "https://gamefaqs.gamespot.com/search_advanced?game=chrono+trigger" $F/gamefaqs/search-products.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs" $F/gamefaqs/faqs.html
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs/55027" $F/gamefaqs/guide.html
cap "https://gamefaqs.gamespot.com/ps/197341-final-fantasy-vii/faqs/72649" $F/gamefaqs/guide-html.html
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
cap "https://www.zeldadungeon.net/echoes-of-wisdom-walkthrough-guide/" $F/zeldadungeon/eow-root.html
cap "https://www.zeldadungeon.net/wiki/Walkthrough:Suthorn_Forest_(Echoes_of_Wisdom)" $F/zeldadungeon/eow-suthorn-forest.html
cap "https://www.zeldadungeon.net/tears-of-the-kingdom-walkthrough/" $F/zeldadungeon/totk-root.html
cap "https://www.zeldadungeon.net/wiki/Walkthrough:Fire_Temple_(Tears_of_the_Kingdom)" $F/zeldadungeon/totk-fire-temple.html
cap "https://steamcommunity.com/actions/SearchApps/Hades" $F/steam/search-hades.json
cap "https://steamcommunity.com/app/1245620/guides/?browsefilter=toprated&requiredtags%5B%5D=English&p=1" $F/steam/list-elden-ring.html
cap "https://steamcommunity.com/sharedfiles/filedetails/?id=2763827450" $F/steam/guide-elden-ring.html
cap "https://steamcommunity.com/sharedfiles/filedetails/?id=3005043947" $F/steam/guide-hollow-knight.html
# TXT corpus sources (scripts/build-corpus.ts turns them into fixtures/corpus/*.txt); the three corpus guides already captured above are read from there.
C=$F/corpus/src
cap "https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs/17035" $C/gf-ct-17035.html
cap "https://www.neoseeker.com/castlevania-dawn-of-sorrow/faqs/1542480-castlevania-dos-julius.html" $C/neo-dos-julius.html
for g in 28658-walkthrough 31680-e 39901-f 41089-g 41679-story 54125-debug 78288-l38 186724-h 267901-chrysler-a 1599619-text; do
  cap "https://www.neoseeker.com/parasite-eve/faqs/$g.html" $C/pe-$g.html
done
# images (bytes=1): img1.png, b1.jpg, heart.gif are one screenshot of each kind; save with ?bytes=1 by hand if needed.
# Bulbapedia only answers a User-Agent that is not a browser's, which the hub sends for it.
BP="https://bulbapedia.bulbagarden.net/w/api.php?format=json&formatversion=2"
PARSE="$BP&action=parse&prop=text&redirects=1&disableeditsection=1&disabletoc=1&disablelimitreport=1&page=Walkthrough%3A"
cap "$BP&action=query&list=allpages&apnamespace=108&apfilterredir=nonredirects&aplimit=max" $F/bulbapedia/games.json
# the second batch: take apcontinue from games.json
cap "$BP&action=query&list=allpages&apnamespace=108&apfilterredir=nonredirects&aplimit=max&apcontinue=$(python3 -c "import json,urllib.parse;print(urllib.parse.quote(json.load(open('$F/bulbapedia/games.json'))['continue']['apcontinue']))")" $F/bulbapedia/games-2.json
cap "${PARSE}Pok%C3%A9mon_Red_and_Blue" $F/bulbapedia/rb-root.json
cap "${PARSE}Pok%C3%A9mon_Red_and_Blue%2FPart_1" $F/bulbapedia/rb-part1.json
cap "${PARSE}Pok%C3%A9mon_HeartGold_and_SoulSilver%2FPart_3" $F/bulbapedia/hgss-part3.json
cap "${PARSE}Pok%C3%A9mon_Sword_and_Shield" $F/bulbapedia/swsh-root.json
cap "${PARSE}Detective_Pikachu" $F/bulbapedia/detective-pikachu.json
cap "${PARSE}Pok%C3%A9mon_Platinum%2FPart_3" $F/bulbapedia/plat-part3.json
