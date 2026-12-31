#!/bin/bash
# Fills UI_FONT_DIR for `npm run ui-shots` (docs/UI_TESTING.md). Needs curl and a Debian trixie apt index (`apt-get update`); no root.
set -euo pipefail
dir=${UI_FONT_DIR:-${ANDROID_DEV:-$HOME/android-dev}/uifonts}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$dir/android" "$dir/iphone"

(cd "$work" && apt-get download -qq fonts-dejavu-core fonts-dejavu-mono fonts-inter fonts-noto-color-emoji && for deb in *.deb; do dpkg-deb -x "$deb" root; done)
find "$work/root" \( -name 'DejaVuSans*.ttf' -o -name 'Inter-*.otf' -o -name NotoColorEmoji.ttf \) -exec cp {} "$dir/iphone/" \;
cp "$dir"/iphone/{DejaVuSans.ttf,DejaVuSans-Bold.ttf,NotoColorEmoji.ttf} "$dir/android/"

# gitiles serves a file as base64.
aosp() { curl -fsSL "https://android.googlesource.com/platform/$1?format=TEXT" | base64 -d > "$dir/android/$(basename "$1")"; }
aosp external/roboto-fonts/+/refs/heads/main/Roboto-Regular.ttf
aosp frameworks/base/+/refs/heads/main/data/fonts/DroidSansMono.ttf
