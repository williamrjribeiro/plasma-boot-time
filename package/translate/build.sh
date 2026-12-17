#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Compiles every <lang>.po into contents/locale/<lang>/LC_MESSAGES/plasma_applet_<id>.mo,
# the layout Plasma loads widget translations from.
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
PACKAGE="$DIR/.."
pluginId=$(sed -n 's/.*"Id": *"\([^"]*\)".*/\1/p' "$PACKAGE/metadata.json")
[ -n "$pluginId" ] || { echo "[build] could not read the plugin Id from metadata.json" >&2; exit 1; }

rm -rf "$PACKAGE/contents/locale"
for po in "$DIR"/*.po; do
  [ -e "$po" ] || continue
  lang=$(basename "$po" .po)
  out="$PACKAGE/contents/locale/$lang/LC_MESSAGES/plasma_applet_$pluginId.mo"
  mkdir -p "$(dirname "$out")"
  msgfmt --check -o "$out" "$po"
  echo "[build] $lang"
done
