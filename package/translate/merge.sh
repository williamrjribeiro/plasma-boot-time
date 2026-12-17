#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Extracts translatable strings into template.pot and merges them into every
# <lang>.po file. Based on KDE's widget translation guide:
# https://develop.kde.org/docs/plasma/widget/translations-i18n/
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
PACKAGE="$DIR/.."
pluginId=$(sed -n 's/.*"Id": *"\([^"]*\)".*/\1/p' "$PACKAGE/metadata.json")
version=$(sed -n 's/.*"Version": *"\([^"]*\)".*/\1/p' "$PACKAGE/metadata.json")
[ -n "$pluginId" ] || { echo "[merge] could not read the plugin Id from metadata.json" >&2; exit 1; }

cd "$PACKAGE"
find contents -name '*.qml' -o -name '*.js' | sort > "$DIR/infiles.list"
xgettext \
  --files-from="$DIR/infiles.list" \
  --from-code=UTF-8 \
  --language=JavaScript \
  --width=400 \
  --add-location=file \
  --add-comments=TRANSLATORS \
  -ki18n:1 -ki18nc:1c,2 -ki18np:1,2 -ki18ncp:1c,2,3 \
  --package-name="Boot Time" \
  --package-version="$version" \
  --msgid-bugs-address="https://github.com/williamrjribeiro/plasma-boot-time/issues" \
  -o "$DIR/template.pot.new"
rm -f "$DIR/infiles.list"
sed -i 's/charset=CHARSET/charset=UTF-8/; s/^# SOME DESCRIPTIVE TITLE\./# Boot Time widget translations/' "$DIR/template.pot.new"

# Keep the old file when only the creation date changed, to avoid noisy diffs.
if [ -f "$DIR/template.pot" ] && diff -q \
    <(grep -v POT-Creation-Date "$DIR/template.pot") \
    <(grep -v POT-Creation-Date "$DIR/template.pot.new") >/dev/null 2>&1; then
  rm "$DIR/template.pot.new"
else
  mv "$DIR/template.pot.new" "$DIR/template.pot"
fi

for po in "$DIR"/*.po; do
  [ -e "$po" ] || continue
  msgmerge --quiet --width=400 --add-location=file --no-fuzzy-matching --update --backup=none "$po" "$DIR/template.pot"
  echo "[merge] $(basename "$po")"
done
echo "[merge] done: $pluginId"
