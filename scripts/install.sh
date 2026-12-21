#!/bin/sh
# Copy the am-i-watched mod into the Herdr app and check it.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
app_home=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
dest="$app_home/mods/am-i-watched"
mkdir -p "$dest"
cp "$here"/mods/am-i-watched/*.js "$here"/mods/am-i-watched/*.svg "$here"/mods/am-i-watched/mod.json "$dest/"
herdr-app check "$dest"
echo "Installed to $dest"
