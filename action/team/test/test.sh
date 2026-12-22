#!/usr/bin/env bash
# Tests the Saer design guard action's own logic without GitHub and without calling saer.app.
#
#   action/team/test/test.sh            static checks, then run.sh against a throwaway git repository
#   action/team/test/test.sh --act      also run the example workflow through `act` in host mode (needs act, Apple Silicon)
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
  python3 - "$action/action.yml" "$action/examples/saer.yml" "$action/../../.github/workflows/saer.yml" <<'PY' && ok "action.yml, the example and the repository workflow parse as YAML" || bad "YAML"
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
workflows="$action/../../.github/workflows"
check "every external action is pinned to a full commit SHA" "! grep -hE '^[[:space:]]*(-[[:space:]]*)?uses:' '$action/action.yml' '$workflows'/*.yml | grep -v '\./' | grep -v 'Sammii-HK/saer-cli/action' | grep -vE '@[0-9a-f]{40}( |\$)'"
check "no pull_request_target in the action, the example or the workflows" "! grep -q pull_request_target '$action/action.yml' '$action/run.sh' '$action/examples/saer.yml' '$workflows'/*.yml"
check "the token is only ever mapped to SAER_CI_TOKEN" "[ \"\$(grep -c 'inputs.token' '$action/action.yml')\" = 1 ] && grep -q 'SAER_CI_TOKEN: \${{ inputs.token }}' '$action/action.yml'"
check "the script never echoes the token" "! grep -nE 'echo[^#]*SAER_CI_TOKEN|printf[^#]*SAER_CI_TOKEN|set -x' '$action/run.sh'"
check "bash syntax of run.sh" "bash -n '$action/run.sh'"
check "the repository's own workflow uses the action on macos-15" "grep -q 'uses: ./action/team' '$workflows/saer.yml' && grep -q 'runs-on: macos-15' '$workflows/saer.yml'"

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

# ---- reporting to the Saer GitHub App (report-to-app) -----------------------------------------------------------
# A local server on 127.0.0.1 stands in for saer.app and for GitHub's identity-token endpoint; nothing leaves this Mac.
check "report.mjs only ever sends the key to saer.app or this machine, never prints it, and never fails the job" "grep -q 'localhost' '$action/report.mjs' && grep -q 'https://saer.app' '$action/report.mjs' && ! grep -nE '(console\.log|say)\([^)]*(key|reqToken)' '$action/report.mjs' && ! grep -q pull_request_target '$action/report.mjs' && node --check '$action/report.mjs'"
check "report-to-app is off by default and the input exists" "grep -A4 'report-to-app:' '$action/action.yml' | grep -q 'default: \"false\"'"

if command -v node >/dev/null 2>&1; then
cat >"$work/app-server.mjs" <<'JS'
import { createServer } from "node:http";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const [log, portFile] = process.argv.slice(2); // argv[4]: a file holding the reply to give
const reply = () => { try { return JSON.parse(readFileSync(process.argv[4], "utf8")); } catch { return { status: 200, body: { ok: true, conclusion: "failure" } }; } };
createServer((req, res) => {
  let body = ""; req.on("data", c => body += c);
  req.on("end", () => {
    appendFileSync(log, JSON.stringify({ method: req.method, url: req.url, auth: req.headers.authorization || "", oidc: req.headers["x-saer-oidc"] || "", body }) + "\n");
    if (req.url.startsWith("/oidc")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ value: "oidc.test.value" })); }
    const r = reply(); res.statusCode = r.status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(r.body));
  });
}).listen(0, "127.0.0.1", function () { writeFileSync(portFile, String(this.address().port)); });
JS
: >"$work/app.log"
echo '{"status":200,"body":{"ok":true,"conclusion":"failure"}}' >"$work/app.reply"
node "$work/app-server.mjs" "$work/app.log" "$work/app.port" "$work/app.reply" & srv=$!
trap 'kill $srv 2>/dev/null; rm -rf "$work"' EXIT
for _ in $(seq 1 50); do [ -s "$work/app.port" ] && break; sleep 0.1; done
port="$(cat "$work/app.port" 2>/dev/null)"

# A saer that has --review-json and writes the file the test chose.
stub2="$work/saer-stub2"
cat >"$stub2" <<S
#!/usr/bin/env bash
echo "\$*" >>"$work/saer-calls.log"
case "\$*" in
  *"ci --help"*) [ "\${STUB_HELP_REVIEW:-1}" = 1 ] && echo "  --review-json FILE   write the findings the Saer GitHub App comments on"; exit 0;;
esac
prev=""; for a in "\$@"; do [ "\$prev" = "--review-json" ] && printf '%s' "\${STUB_REVIEW:-}" >"\$a"; prev="\$a"; done
exit "\${STUB_EXIT:-0}"
S
chmod +x "$stub2"
REVIEW='{"schema":1,"result":"FAIL","files":[{"file":"src/app.css","findings":[{"rule":"colour.exact_drift","line":2,"value":"#8458d8","use":["var(--primary)"],"level":"block","fingerprint":"b6549c4fc14a5393"}]}]}'
app=(SAER_ACTION_SAER="$stub2" SAER_ACTION_REPORT_TO_APP=true SAER_ACTION_EVENT=pull_request SAER_ACTION_PR_NUMBER=7 SAER_ACTION_REPO_ID=424242
     SAER_ACTION_HEAD_SHA=0123456789abcdef0123456789abcdef01234567 SAER_ACTION_APP_URL="http://127.0.0.1:$port"
     ACTIONS_ID_TOKEN_REQUEST_URL="http://127.0.0.1:$port/oidc?x=1" ACTIONS_ID_TOKEN_REQUEST_TOKEN=request-token-test STUB_REVIEW="$REVIEW")
posts() { grep -c '"url":"/api/github/results"' "$work/app.log"; }

: >"$work/app.log"
run_action "${common[@]}" SAER_ACTION_SAER="$stub2" STUB_EXIT=1 STUB_REVIEW="$REVIEW"
check "default (report-to-app off): no review file asked for, no help probe, nothing sent, same exit code" "[ '$code' = 1 ] && ! grep -q -- 'review-json' '$work/saer-calls.log' && ! grep -q -- 'ci --help' '$work/saer-calls.log' && [ ! -s '$work/app.log' ]"

: >"$work/app.log"
run_action "${common[@]}" "${app[@]}" STUB_EXIT=1
check "report-to-app: saer is asked for --review-json, the findings are sent once, the exit code stays 1" "[ '$code' = 1 ] && grep -q -- '--review-json $work/tmp/saer-report/review.json' '$work/saer-calls.log' && [ \"\$(posts)\" = 1 ] && grep -qx 'exit-code=1' '$work/output.txt'"
check "  the request carries the repository id, pull request, head sha, exit code and the findings, and not the key in the body" "node -e '
const l=require(\"fs\").readFileSync(\"$work/app.log\",\"utf8\").trim().split(\"\\n\").map(JSON.parse).find(x=>x.url===\"/api/github/results\");
const b=JSON.parse(l.body);
if(!(b.schema===1&&b.repository.id===424242&&b.pullRequest.number===7&&b.pullRequest.headSha===\"0123456789abcdef0123456789abcdef01234567\"&&b.exitCode===1&&b.report.files[0].findings[0].value===\"#8458d8\"))process.exit(1);
if(l.body.includes(\"$KEYVAL\")||l.body.includes(\"oidc.test.value\"))process.exit(2);
if(l.auth!==\"Bearer $KEYVAL\"||l.oidc!==\"oidc.test.value\")process.exit(3);'"
check "  the identity token was requested for the audience https://saer.app with the request token" "grep -F '\"url\":\"/oidc?x=1&audience=https%3A%2F%2Fsaer.app\"' '$work/app.log' | grep -q 'Bearer request-token-test'"
check "  neither the key nor the identity token is in the log, the summary or the outputs" "! grep -rqE '$KEYVAL|oidc.test.value(\$|[^)])' '$work/summary.md' '$work/output.txt' && ! grep -v '::add-mask::' '$work/log.txt' | grep -qE '$KEYVAL|oidc.test.value|request-token-test'"

echo '{"status":200,"body":{"ok":true,"skipped":"repo_limit"}}' >"$work/app.reply"; : >"$work/app.log"
run_action "${common[@]}" "${app[@]}" STUB_EXIT=1
check "over the free repository limit: the job exits 0 even though saer ci found a failure, and says why" "[ '$code' = 0 ] && grep -qx 'app-skipped=repo_limit' '$work/output.txt' && grep -q 'repository limit is reached' '$work/summary.md' && grep -q 'skipped, repo limit reached' '$work/log.txt'"

echo '{"status":500,"body":{"error":"github_unavailable"}}' >"$work/app.reply"; : >"$work/app.log"
run_action "${common[@]}" "${app[@]}" STUB_EXIT=1
check "the App being down never changes the result: exit 1 stays 1, with a warning and one retry" "[ '$code' = 1 ] && [ \"\$(posts)\" = 2 ] && grep -q 'did not take the findings' '$work/log.txt'"
run_action "${common[@]}" "${app[@]}" STUB_EXIT=0 STUB_REVIEW='{"schema":1,"result":"PASS","files":[]}'
check "  and a pass stays a pass" "[ '$code' = 0 ]"
echo '{"status":200,"body":{"ok":true,"conclusion":"failure"}}' >"$work/app.reply"

: >"$work/app.log"
run_action "${common[@]}" "${app[@]}" STUB_EXIT=2
check "saer ci exit 2: the App is told the check could not complete (no report), and the job still exits 2" "[ '$code' = 2 ] && node -e '
const l=require(\"fs\").readFileSync(\"$work/app.log\",\"utf8\").trim().split(\"\\n\").map(JSON.parse).find(x=>x.url===\"/api/github/results\");
const b=JSON.parse(l.body); if(b.exitCode!==2||b.report!==null)process.exit(1);'"

: >"$work/app.log"
run_action "${common[@]}" "${app[@]}" STUB_HELP_REVIEW=0 STUB_EXIT=1
check "a saer without --review-json: runs as before, warns, sends nothing" "[ '$code' = 1 ] && ! grep -q -- '--review-json' '$work/saer-calls.log' && grep -q 'cannot send findings' '$work/log.txt' && [ \"\$(posts)\" = 0 ]"

: >"$work/app.log"
run_action "${common[@]}" "${app[@]}" ACTIONS_ID_TOKEN_REQUEST_URL= ACTIONS_ID_TOKEN_REQUEST_TOKEN= STUB_EXIT=1
check "without id-token: write the job says what to add, sends nothing and keeps the result" "[ '$code' = 1 ] && grep -q 'id-token: write' '$work/log.txt' && [ \"\$(posts)\" = 0 ]"

: >"$work/app.log"
run_action "${common[@]}" "${app[@]}" SAER_ACTION_EVENT=workflow_dispatch STUB_EXIT=1
check "only pull_request events are reported" "[ '$code' = 1 ] && [ \"\$(posts)\" = 0 ] && ! grep -q 'oidc' '$work/app.log'"

run_action "${common[@]}" SAER_CI_TOKEN= SAER_ACTION_ACTOR='dependabot[bot]'
check "a Dependabot run without the key says to add it as a Dependabot secret" "[ '$code' = 2 ] && grep -q 'Dependabot secrets' '$work/summary.md'"
kill $srv 2>/dev/null; wait $srv 2>/dev/null
else
  echo "SKIP report-to-app tests: node is not installed"
fi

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
