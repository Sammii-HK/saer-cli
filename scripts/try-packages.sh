#!/bin/sh
# A new user's first minutes with packages that are not published yet: install, scan, and a check that fails only on a new problem.
#   sh scripts/try-packages.sh ENGINE.tgz SAER-CLI.tgz VERSION
set -eu
ENGINE="$1"; COMMAND="$2"; VERSION="$3"
TOP="$(mktemp -d)"; trap 'rm -rf "$TOP"' EXIT
export HOME="$TOP/home" SAER_NO_TELEMETRY=1 CI= GITHUB_ACTIONS=
mkdir -p "$HOME" "$TOP/app/src"; cd "$TOP/app"
git init -q -b main; git config user.email test@example.com; git config user.name Test
echo '{"name":"shop","private":true,"version":"1.0.0"}' > package.json; echo node_modules > .gitignore
printf ':root {\n  --space-4: 16px;\n  --radius-md: 8px;\n}\n.card { padding: 16px; border-radius: var(--radius-md); }\n' > src/app.css
printf 'export function Search() {\n  return <form><label htmlFor="q">Search</label><input id="q" /></form>;\n}\n' > src/Search.jsx
npm install --no-audit --no-fund --save-dev "$ENGINE" "$COMMAND" > out 2>&1 || { cat out; exit 1; }
SAER=./node_modules/.bin/saer
"$SAER" --version | tee out; grep -qF "$VERSION" out || { echo "This is not $VERSION"; exit 1; }
"$SAER" scan > out 2>&1 || { cat out; exit 1; }
grep -qi "padding\|spacing" out || { cat out; echo "The scan missed the spacing written by hand"; exit 1; }
rm out; git add .gitignore package.json src; git commit -qm start; git checkout -q -b change
"$SAER" check --base main || { echo "The check failed with nothing new"; exit 1; }
printf 'export function Cancel() {\n  return <form><label>Reason</label><input id="r" /></form>;\n}\n' > src/Cancel.jsx
code=0; "$SAER" check --base main > "$TOP/out" 2>&1 || code=$?
[ "$code" = 1 ] && grep -q Cancel "$TOP/out" || { cat "$TOP/out"; echo "The check did not fail on the new problem (exit $code)"; exit 1; }
echo "Saer $VERSION works on this computer."
