#!/bin/sh
# Puts the Pokédex where the apps bundle it, without building it: from the pokedex-data branch, or for the public GitHub repository,
# which lacks that branch, out of the newest released APK.
set -eu
cd "$(dirname "$0")/.."
pack=packages/web/src/pokedex.bin
fail() { echo "$1" >&2; exit 1; }

# The hub's Docker build has no git, so it takes the file copied in beside the sources.
if ! git rev-parse --git-dir >/dev/null 2>&1; then
  [ -f "$pack" ] || fail "$pack is missing: run sh scripts/fetch-pokedex.sh before building the image."
  exit 0
fi

case "$(git remote get-url origin)" in
  *github.com*)
    [ -f "$pack" ] && exit 0
    apk=$(mktemp)
    trap 'rm -f "$apk" "$apk.pack"' EXIT
    url=$(curl -fsSL https://api.github.com/repos/amn-96/wut-do/releases | grep -o 'https://[^"]*\.apk' | head -n 1)
    curl -fsSL -o "$apk" "$url"
    unzip -p "$apk" 'assets/public/assets/pokedex-*.bin' > "$apk.pack" || fail "$url has no Pokédex."
    mv "$apk.pack" "$pack"
    ;;
  *)
    name=pokedex-$(git hash-object packages/core/src/pokedex/build.ts | cut -c1-12).bin
    git fetch -q origin pokedex-data
    git cat-file -e "FETCH_HEAD:$name" 2>/dev/null || fail "pokedex-data has no pack for this build.ts: rebuild and publish it (CLAUDE.md)."
    git show "FETCH_HEAD:$name" > "$pack"
    ;;
esac
