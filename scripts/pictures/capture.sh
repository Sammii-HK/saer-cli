#!/bin/sh
# Runs Saer on Quillfold, a made-up app, and keeps what it printed. No account, no telemetry, an empty HOME.
# Usage: capture.sh APP OUT_DIR
#   APP is a folder where npm installed saer-cli (with its platform package).
# Writes scan, preview, fix and rescan output at two widths, the real git diff, the report, and version.txt.
set -eu
APP="$(cd "$1" && pwd -P)"; HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$2"; OUT="$(cd "$2" && pwd -P)"
WORK="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/home"
export HOME="$WORK/home" NO_COLOR=1 SAER_NO_TELEMETRY=1 SAER_NO_OPEN=1 SAER_COMMAND="npx saer-cli@latest"
export GIT_AUTHOR_NAME=quillfold GIT_AUTHOR_EMAIL=quillfold@example.invalid GIT_COMMITTER_NAME=quillfold GIT_COMMITTER_EMAIL=quillfold@example.invalid
saer() { node "$APP/node_modules/saer-cli/dist/saer.cjs" "$@" 2>/dev/null | sed -E 's#^  /[^ ]*quillfold$#  quillfold#; s/[[:space:]]+$//'; }
saer --version > "$OUT/version.txt"
for size in wide:54 narrow:44; do
  name="${size%%:*}"; export COLUMNS="${size##*:}"
  mkdir "$WORK/$name"; cp -R "$HERE/quillfold" "$WORK/$name/quillfold"; cd "$WORK/$name/quillfold"
  git init -q -b main . && git add -A && git commit -qm "Quillfold"
  saer scan --name Quillfold > "$OUT/scan-$name.txt"
  cp .saer/report.html "$WORK/report.html"
  saer fix > "$OUT/preview-$name.txt"
  saer fix --matches --write --branch > "$OUT/fix-$name.txt"
  git diff main HEAD > "$OUT/fix.diff"
  saer scan --name Quillfold > "$OUT/rescan-$name.txt"
done
cp "$WORK/report.html" "$OUT/report.html"
if grep -lE "$WORK|/private/|/var/folders" "$OUT"/*; then echo "capture: a local path is left in the output" >&2; exit 1; fi
echo "captured $(head -1 "$OUT/version.txt") in $OUT"
