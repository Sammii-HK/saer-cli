#!/usr/bin/env bash
# The leak audit: fails if anything that must not be public is in the tree.
#
#   scripts/audit-public.sh [--denylist FILE | --no-names] [--platform-package] [DIR]
#
# Checks DIR (default: this repository) for:
#   - engine material by path: Python source, tests_product, fixtures, engine folders, compiled artefacts, phase records,
#     evidence and judged-data folders, environment files and key files;
#   - home-folder paths (/Users/, /home/), the string saer-evidence, internal phase notes and held-out data names;
#   - credential-shaped strings (private key blocks, provider tokens, runner keys, passwords in URLs);
#   - names of prospects, investors and customers, from a denylist file you keep OUTSIDE this repository (one name per
#     line, matched case-insensitively). --no-names skips that check and says so; without either flag the audit stops,
#     so a missing list is never mistaken for a clean result.
# --platform-package: DIR is a built platform package (dist/platform/saer-<platform>). Exactly one thing is allowed that the
#   path rule below otherwise refuses: the compiled engine, that is the folder engine-bin and the .so and .dylib files
#   inside it. Python source, bytecode, markdown notes or anything else in it, and compiled files anywhere else, still fail,
#   and every text check still runs on the whole package.
# Exit 0: clean. 1: something found. 3: no denylist given.
set -uo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
denylist=""; nonames=0; target=""; platform=0
while [ $# -gt 0 ]; do
  case "$1" in
    --denylist) denylist="${2:-}"; shift 2 ;;
    --no-names) nonames=1; shift ;;
    --platform-package) platform=1; shift ;;
    *) target="$1"; shift ;;
  esac
done
root="$(cd "${target:-$here}" && pwd)"
if [ -z "$denylist" ] && [ "$nonames" = 0 ] && [ -n "${SAER_AUDIT_DENYLIST:-}" ]; then denylist="$SAER_AUDIT_DENYLIST"; fi
if [ -z "$denylist" ] && [ "$nonames" = 0 ]; then
  echo "audit: no denylist. Pass --denylist FILE (names of prospects, investors, customers) or --no-names." >&2
  exit 3
fi
[ -z "$denylist" ] || [ -f "$denylist" ] || { echo "audit: denylist $denylist not found" >&2; exit 3; }
cd "$root"
found=0
report() { echo "AUDIT FAIL: $1"; found=$((found + 1)); }

prune=(-name .git -o -name node_modules -o -name dist)

# 1. Paths that must not exist.
paths="$(find . \( "${prune[@]}" \) -prune -o \( \
    -name '*.py' -o -name '*.pyc' -o -name '__pycache__' -o -name 'tests_product' -o -name 'fixtures' -o -name 'fixture' \
    -o -name 'engine' -o -name 'engine-bin' -o -name '.saer-venv' -o -name '.venv' -o -name 'tier-evidence' -o -name 'saer-evidence' \
    -o -name 'participants' -o -name 'heldout*' -o -name 'held-out*' -o -name 'judged*' -o -name 'phase[0-9]*' -o -name 'PHASE*' \
    -o -name 'BENCHMARK*' -o -name 'RELEASE-0*' -o -name '*.so' -o -name '*.dylib' -o -name '*.node' -o -name '*.whl' -o -name '*.zip' \
    -o -name '*.tgz' -o -name '.env' -o -name '.env.*' -o -name '*.pem' -o -name '*.key' -o -name '*.p12' -o -name 'id_rsa*' \
  \) -print 2>/dev/null)"
if [ "$platform" = 1 ]; then
  # the compiled engine of a platform package: the engine-bin folder and the shared libraries inside it, nothing else
  paths="$(echo "$paths" | grep -vE '^\./engine-bin$|^\./engine-bin/(.*/)?[^/]+\.(so|dylib)$' || true)"
  # no markdown or other prose notes inside the compiled engine folder (nothing there is read as documentation)
  notes="$(find ./engine-bin -type f \( -name '*.md' -o -name '*.rst' -o -name '*.py' -o -name '*.pyc' \) 2>/dev/null || true)"
  [ -z "$notes" ] || paths="$(printf '%s\n%s' "$paths" "$notes" | sed '/^$/d' | sort -u)"
fi
[ -z "$paths" ] || { report "paths that must not be public:"; echo "$paths" | sed 's/^/    /'; }

# 2. Text patterns. Binary files are skipped by grep -I; the audit scripts name their own patterns, so they are skipped.
scan() { # label, extended regex, case flag
  local out
  out="$(grep -rIn $3 -E "$2" . --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=dist --exclude=audit-public.sh 2>/dev/null || true)"
  [ -z "$out" ] || { report "$1:"; echo "$out" | cut -c1-200 | sed 's/^/    /'; }
}
scan "home-folder paths" '(/Users/[A-Za-z0-9._-]+|/home/[A-Za-z0-9._-]+/|~/development)' ""
scan "internal evidence references" 'saer-evidence|saer-release-(engine|site)|saer-gh-(cli|web)|development-worktrees|dave-handoff|outreach-fullscan' "-i"
scan "internal phase or held-out notes" '(PHASE ?[0-9]+(\.[0-9]+)?[A-Za-z]?\b|held-?out ?[0-9]+|heldout[0-9]+|round ?[0-9]+ fixes|do not forward|internal notes?)' "-i"
scan "private key blocks" 'BEGIN ([A-Z]+ )?PRIVATE KEY' ""
scan "credential-shaped strings" '(sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{10,}|pk_live_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|npm_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|saer_run_[A-Za-z0-9_-]{43}|(postgres|postgresql|mysql|mongodb)(\+srv)?://[^/@ ]+:[^@ ]+@|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,})' ""
scan "hard-coded secrets" '(password|passwd|secret|api[_-]?key|access[_-]?token)["'"'"']? *[:=] *["'"'"'][A-Za-z0-9_+/=-]{16,}["'"'"']' "-i"

# 3. Names, from the list kept outside the repository: in file contents and in file names.
if [ "$nonames" = 1 ]; then
  echo "audit: WARNING: names of prospects and investors were NOT checked (--no-names)."
else
  names="$(grep -v '^[[:space:]]*\(#\|$\)' "$denylist" || true)"
  [ -n "$names" ] || { echo "audit: the denylist $denylist is empty" >&2; exit 3; }
  tmp="$(mktemp)"; echo "$names" > "$tmp"
  out="$(grep -rIn -i -F -f "$tmp" . --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=dist --exclude=audit-public.sh 2>/dev/null || true)"
  [ -z "$out" ] || { report "a name on the denylist appears in file contents (lines shown with the name hidden):"; echo "$out" | sed -E 's/^([^:]*:[0-9]+):.*/    \1/'; }
  files="$(find . \( "${prune[@]}" \) -prune -o -print 2>/dev/null | grep -i -F -f "$tmp" || true)"
  [ -z "$files" ] || { report "a name on the denylist appears in a file name:"; echo "$files" | sed 's/^/    /'; }
  rm -f "$tmp"
fi

if [ "$found" -gt 0 ]; then
  echo
  echo "audit: $found check(s) failed."
  exit 1
fi
echo "audit: clean ($root)"
