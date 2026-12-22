#!/bin/sh
# Makes the pictures of the main README and of the npm README again, from real output of an installed saer-cli.
#   scripts/pictures/make.sh APP
#   APP is a folder where npm installed the saer-cli to show, for example from the two packed tarballs of a release:
#     mkdir app && cd app && npm init -y && npm install ../saer-cli-VERSION.tgz ../lunar-computing-saer-darwin-arm64-VERSION.tgz
# Writes docs/assets/logo-*.svg, hero-*.svg, report-*.webp, social-preview.png and npm-{logo,scan,fix,report}.png, then the text of scripts/pictures/output,
# so a changed finding shows up in review. It needs Google Chrome, cwebp and playwright-core (see shots.mjs).
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"; ASSETS="$HERE/../../docs/assets"
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
"$HERE/capture.sh" "$1" "$OUT"
node "$HERE/logo.mjs"
node "$HERE/hero.mjs" "$OUT" "$ASSETS"
node "$HERE/shots.mjs" "$OUT" "$ASSETS"
mkdir -p "$HERE/output"
cp "$OUT"/*.txt "$OUT/fix.diff" "$HERE/output/"
