#!/usr/bin/env bash
# Tests the Saer design guard action's own logic without GitHub and without calling saer.app.
#
#   action/test/test.sh            static checks, then run.sh against a throwaway git repository
#   action/test/test.sh --act      also run the example workflow through `act` in host mode (needs act, Apple Silicon)
#
# `saer` here is a stand-in script that records how it was called and exits with the code the test chose. So this tests
# the action (the refusals, the arguments, the outputs, the summary, that the token is never printed), not what Saer's
# engine finds: the engine is not in this repository.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
action="$(dirname "$here")"

work="$(mktemp -d "${TMPDIR:-/tmp}/saer-action-test.XXXXXX")"
trap 'rm -rf "$work"' EXIT
pass=0; fail=0
ok()   { pass=$((pass+1)); echo "ok   $1"; }
bad()  { fail=$((fail+1)); echo "FAIL $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

# ---- static checks -------------------------------------------------------------------------------------------
if python3 -c 'import yaml' 2>/dev/null; then
  python3 - "$action/action.yml" "$action/examples/saer.yml" "$action/../.github/workflows/saer.yml" <<'PY' && ok "action.yml, the example and the repository workflow parse as YAML" || bad "YAML"
import sys, yaml
for f in sys.argv[1:]:
    yaml.safe_load(open(f))
a = yaml.safe_load(open(sys.argv[1]))
assert a["runs"]["using"] == "composite"
assert a["inputs"]["token"]["required"] is True
for step in a["runs"]["steps"]:
    if "run" in step: assert step.get("shell") == "bash", step
PY
else
  echo "SKIP YAML parse: PyYAML is not installed (pip3 install pyyaml)"
fi
workflows="$action/../.github/workflows"
check "every external action is pinned to a full commit SHA" "! grep -hE '^[[:space:]]*(-[[:space:]]*)?uses:' '$action/action.yml' '$workflows'/*.yml | grep -v '\./' | grep -v 'Sammii-HK/saer-public/action@' | grep -vE '@[0-9a-f]{40}( |\$)'"
check "no pull_request_target in the action, the example or the workflows" "! grep -q pull_request_target '$action/action.yml' '$action/run.sh' '$action/examples/saer.yml' '$workflows'/*.yml"
check "the token is only ever mapped to SAER_CI_TOKEN" "[ \"\$(grep -c 'inputs.token' '$action/action.yml')\" = 1 ] && grep -q 'SAER_CI_TOKEN: \${{ inputs.token }}' '$action/action.yml'"
check "the script never echoes the token" "! grep -nE 'echo[^#]*SAER_CI_TOKEN|printf[^#]*SAER_CI_TOKEN|set -x' '$action/run.sh'"
check "bash syntax of run.sh" "bash -n '$action/run.sh'"
check "the repository's own workflow uses the action on macos-15" "grep -q 'uses: ./action' '$workflows/saer.yml' && grep -q 'runs-on: macos-15' '$workflows/saer.yml'"

# ---- a throwaway repository: a base commit on main and a pull-request branch --------------------------------------
repo="$work/repo"; mkdir -p "$repo"
( cd "$repo" && git init -q -b main && echo "a" > a.txt && git add -A && git -c user.email=t@t -c user.name=t commit -qm base \
  && git checkout -q -b pr && echo "b" >> a.txt && git -c user.email=t@t -c user.name=t commit -qam change )
base="$(cd "$repo" && git rev-parse main)"

# A saer stand-in: records its arguments, exits with $STUB_EXIT (default 0), never sees the key in its arguments.
stub="$work/saer-stub"
cat >"$stub" <<S
#!/usr/bin/env bash
echo "\$*" >>"$work/saer-calls.log"
exit "\${STUB_EXIT:-0}"
S
chmod +x "$stub"

# Runs run.sh in $repo with the settings after it; leaves the summary, outputs, log and code in $work.
run_action() { : >"$work/summary.md"; : >"$work/output.txt"; : >"$work/saer-calls.log"
  ( cd "$repo" && env "$@" GITHUB_STEP_SUMMARY="$work/summary.md" GITHUB_OUTPUT="$work/output.txt" RUNNER_TEMP="$work/tmp" \
      bash "$action/run.sh" ) >"$work/log.txt" 2>&1; code=$?; }
mkdir -p "$work/tmp"
KEYVAL="saer_run_EXAMPLE_ONLY"
common=(SAER_CI_TOKEN="$KEYVAL" SAER_ACTION_BASE="$base" SAER_ACTION_INSTALL=false SAER_ACTION_PATH=. SAER_ACTION_UNAME_S=Darwin SAER_ACTION_UNAME_M=arm64 SAER_ACTION_SAER="$stub")

run_action "${common[@]}" STUB_EXIT=0
check "saer ci exit 0: the action exits 0 and writes exit-code=0 and report-dir" "[ '$code' = 0 ] && grep -qx 'exit-code=0' '$work/output.txt' && grep -q '^report-dir=' '$work/output.txt'"
check "  saer was called with ci --base <sha> --github and the report files, and without --strict" "grep -q -- \"ci --base $base --github --markdown $work/tmp/saer-report/findings.md --sarif $work/tmp/saer-report/findings.sarif .\" '$work/saer-calls.log' && ! grep -q -- '--strict' '$work/saer-calls.log'"
check "  the token is not in the log, the summary or the outputs" "! grep -rq '$KEYVAL' '$work/log.txt' '$work/summary.md' '$work/output.txt' '$work/saer-calls.log'"

run_action "${common[@]}" STUB_EXIT=1
check "saer ci exit 1: the action exits 1 and writes exit-code=1" "[ '$code' = 1 ] && grep -qx 'exit-code=1' '$work/output.txt'"

run_action "${common[@]}" STUB_EXIT=2
check "saer ci exit 2: the action exits 2 and says it is not a clean result" "[ '$code' = 2 ] && grep -qi 'not a clean result' '$work/summary.md' && grep -qx 'exit-code=2' '$work/output.txt'"

run_action "${common[@]}" SAER_ACTION_STRICT=true SAER_ACTION_CONFIG=saer.config.json
check "strict and config are passed through" "grep -q -- '--strict' '$work/saer-calls.log' && grep -q -- '--config saer.config.json' '$work/saer-calls.log'"

run_action "${common[@]}" SAER_ACTION_UNAME_S=Linux SAER_ACTION_UNAME_M=x86_64
check "a Linux runner is refused before anything runs (exit 2, saer never called)" "[ '$code' = 2 ] && grep -q 'macOS runner on Apple Silicon' '$work/summary.md' && [ ! -s '$work/saer-calls.log' ]"

run_action "${common[@]}" SAER_ACTION_UNAME_S=Darwin SAER_ACTION_UNAME_M=x86_64
check "an Intel Mac runner is refused too" "[ '$code' = 2 ] && [ ! -s '$work/saer-calls.log' ]"

run_action "${common[@]}" SAER_ACTION_EVENT=pull_request SAER_ACTION_HEAD_REPO=someone/fork SAER_ACTION_REPO=owner/repo
check "a fork pull request is refused before the key is used (exit 2, saer never called)" "[ '$code' = 2 ] && grep -q 'comes from a fork' '$work/summary.md' && [ ! -s '$work/saer-calls.log' ]"

run_action "${common[@]}" SAER_CI_TOKEN=
check "a missing key exits 2 and names the fix" "[ '$code' = 2 ] && grep -q 'saer ci connect' '$work/summary.md'"

run_action "${common[@]}" SAER_ACTION_BASE=
check "a missing base exits 2" "[ '$code' = 2 ] && grep -q 'No base to compare' '$work/summary.md'"

run_action "${common[@]}" SAER_ACTION_BASE=0000000000000000000000000000000000000001
check "a base that is not in the checkout exits 2 and asks for fetch-depth 0" "[ '$code' = 2 ] && grep -q 'fetch-depth: 0' '$work/summary.md'"

run_action "${common[@]}" SAER_ACTION_SAER="$work/does-not-exist"
check "no saer executable exits 2" "[ '$code' = 2 ] && grep -q 'No saer executable' '$work/summary.md'"

# ---- act: the example workflow, run for real on this Mac in host mode -------------------------------------------
if [ "${1:-}" = "--act" ]; then
  if ! command -v act >/dev/null 2>&1; then bad "act is not installed"; else
    a1="$work/a1"; cp -R "$repo" "$a1"
    mkdir -p "$a1/.github/workflows"; cp -R "$action" "$a1/action"; rm -rf "$a1/action/test"
    head3="$(cd "$a1" && git rev-parse pr)"
    cat >"$a1/.github/workflows/saer.yml" <<YML
name: Saer design guard
on: pull_request
jobs:
  saer:
    runs-on: macos-15
    steps:
      # act's host mode starts in an empty workspace and does not check out; this step stands in for actions/checkout.
      - name: Stand-in for checkout
        shell: bash
        run: cp -R "\$SAER_TEST_SRC/." "\$GITHUB_WORKSPACE/" && git -C "\$GITHUB_WORKSPACE" checkout -q pr
      - uses: ./action
        with:
          token: \${{ secrets.SAER_CI_TOKEN }}
          install: 'false'
          saer-path: $stub
          upload-report: 'false'
YML
    cat >"$work/event.json" <<JSON
{"pull_request": {"number": 1, "base": {"sha": "$base", "ref": "main"}, "head": {"sha": "$head3", "ref": "pr", "repo": {"full_name": "owner/repo"}}}, "repository": {"full_name": "owner/repo"}}
JSON
    ( cd "$a1" && git -c user.email=t@t -c user.name=t add -A && git -c user.email=t@t -c user.name=t commit -qm workflow )
    : >"$work/saer-calls.log"
    ( cd "$a1" && STUB_EXIT=1 act pull_request -e "$work/event.json" -W .github/workflows/saer.yml -P macos-15=-self-hosted --env SAER_TEST_SRC="$a1" \
        --env STUB_EXIT=1 -s SAER_CI_TOKEN="$KEYVAL" --env GITHUB_REPOSITORY=owner/repo --no-cache-server >"$work/act.log" 2>&1 ); acode=$?
    check "act: the workflow runs the action, which fails the job when saer ci exits 1 (act exits non-zero)" "[ '$acode' != 0 ] && grep -q 'Stand-in for checkout' '$work/act.log'"
    check "act: the stand-in saer was called by the action" "grep -q -- 'ci --base $base --github' '$work/saer-calls.log'"
    check "act: the token never appears in act's output" "! grep -q '$KEYVAL' '$work/act.log'"
  fi
fi

echo
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
