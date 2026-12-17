#!/usr/bin/env bash
# Fails while anything marks this repository as unfinished: the copyright holder placeholder in LICENSE, any TODO or
# FIXME marker, a placeholder contact, and the checks below. Run it before the repository is made public and before
# `npm publish`. It is meant to fail today: the founder's company details and the security contact are not set.
#
#   scripts/check-publishable.sh
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
failures=0
bad() { echo "NOT PUBLISHABLE: $1"; failures=$((failures + 1)); }

# 1. Unfinished markers anywhere in the repository (not in the two scripts that name them).
markers='TODO|FIXME|<COPYRIGHT HOLDER|PLACEHOLDER'
hits="$(grep -rInE "$markers" . \
  --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=dist \
  --exclude=check-publishable.sh --exclude=audit-public.sh 2>/dev/null || true)"
if [ -n "$hits" ]; then
  bad "unfinished markers remain:"
  echo "$hits" | sed 's/^/    /'
fi

# 2. The licence names a copyright holder.
grep -q "^Copyright (c) 2026 " LICENSE || bad "LICENSE has no copyright line"
cmp -s LICENSE packages/saer-cli/LICENSE || bad "packages/saer-cli/LICENSE differs from LICENSE"

# 3. server.json is consistent with package.json.
node scripts/validate-server-json.mjs || bad "server.json does not validate"

# 4. One GitHub owner everywhere (the owner is a placeholder until the repository exists).
owners="$( { grep -rhoE "(github\.com[/:]|uses: )[A-Za-z0-9-]+/saer-cli" package.json packages/saer-cli/package.json server.json .claude-plugin plugins action README.md .github 2>/dev/null | sed -E 's#^(github\.com[/:]|uses: )##; s#/saer-cli##'
  grep -rhoE "io\.github\.[A-Za-z0-9-]+/" server.json packages/saer-cli/package.json 2>/dev/null | sed -E 's#io\.github\.##; s#/##'; } | sort -u)"
[ "$(echo "$owners" | grep -c .)" -le 1 ] || bad "different GitHub owners are used: $(echo "$owners" | tr '\n' ' ')"

# 5. If a built launcher is present, it is a release build.
if [ -f packages/saer-cli/dist/saer.cjs ]; then
  node packages/saer-cli/scripts/build.mjs --verify-release >/dev/null || bad "packages/saer-cli/dist/saer.cjs is not a release build"
fi

# 6. The leak audit passes (names are checked when SAER_AUDIT_DENYLIST points at a file).
if [ -n "${SAER_AUDIT_DENYLIST:-}" ]; then bash scripts/audit-public.sh --denylist "$SAER_AUDIT_DENYLIST" . >/dev/null || bad "scripts/audit-public.sh fails"
else bash scripts/audit-public.sh --no-names . >/dev/null || bad "scripts/audit-public.sh fails"; fi

if [ "$failures" -gt 0 ]; then
  echo
  echo "$failures check(s) failed: this repository is not ready to publish."
  exit 1
fi
echo "publishable: no placeholders or unfinished markers, server.json and licence consistent, audit clean."
