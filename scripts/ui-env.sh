# Headless browsers and device fonts for `npm run ui-shots` on a machine without root. Source it. See docs/UI_TESTING.md.
ANDROID_DEV=${ANDROID_DEV:-$HOME/android-dev}
source "$ANDROID_DEV/env.sh"
source "$ANDROID_DEV/chromelibs/env.sh"
source "$ANDROID_DEV/webkitlibs/env.sh"
export UI_FONT_DIR=$ANDROID_DEV/uifonts
# For ad-hoc Chromium scripts; ui-shots writes its own per engine.
export FONTCONFIG_FILE=$UI_FONT_DIR/android.conf
cat > "$FONTCONFIG_FILE" <<EOF
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
<dir>$UI_FONT_DIR/android</dir><cachedir>$UI_FONT_DIR/cache</cachedir>
<alias binding="same"><family>system-ui</family><prefer><family>Roboto</family></prefer></alias><alias binding="same"><family>sans-serif</family><prefer><family>Roboto</family></prefer></alias><alias binding="same"><family>monospace</family><prefer><family>Droid Sans Mono</family></prefer></alias>
<match target="pattern"><edit name="family" mode="append_last"><string>Roboto</string></edit></match>
</fontconfig>
EOF
