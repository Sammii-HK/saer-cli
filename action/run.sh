#!/usr/bin/env bash
# Runs `saer check` and passes its answer on: 0 passed, 1 new problems, 2 could not run. The check writes the annotations and the job summary.
# A run that ends without the check's own result file did not check anything, whatever its exit code, and is reported as could not run.
set -uo pipefail
out="${GITHUB_OUTPUT:-/dev/null}"
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/saer-check.XXXXXX")"
comment="$work/comment.md"

cannot() {
  printf '## Saer could not check this\n\n> [!WARNING]\n> **%s**\n>\n> Nothing was judged, so this is not a pass.\n' "$1" >"$work/said.md"
  if ! grep -qs '^## Saer could not check this' "${GITHUB_STEP_SUMMARY:-/dev/null}"; then   # saer may have said why already, in the same place
    echo "::error title=Saer could not check this::$1"
    cat "$work/said.md" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
  fi
  { echo "<!-- saer-check ${SAER_KEY} -->"; cat "$work/said.md"; } >"$comment"
  { echo "status=could_not_run"; echo "exit-code=2"; echo "comment-file=$comment"; } >>"$out"
  exit 2
}

project="${SAER_PROJECT:-.}"
SAER_KEY="$(printf '%s' "$project" | tr -c 'A-Za-z0-9._/-' '-' | cut -c1-80)"
[ "$project" = "." ] && SAER_KEY=main
[ "${SAER_TEAM_TOKEN:-false}" = "true" ] && cannot "This is the free check, and it takes no token. For the Team check with SAER_CI_TOKEN use Sammii-HK/saer-cli/action/team. For the free one take the token line out."

if [ -n "${SAER_PATH:-}" ]; then
  command -v "$SAER_PATH" >/dev/null 2>&1 || cannot "There is no saer command at the saer-path this workflow gives."
  saer=("$SAER_PATH")
else
  machine="${SAER_TEST_MACHINE:-$(uname -s) $(uname -m)}"
  case "$machine" in
    "Linux x86_64" | "Linux aarch64" | "Linux arm64" | "Darwin arm64") ;;   # an old glibc or Alpine is refused by saer itself, with the reason
    *) cannot "Saer runs on Linux and on Apple silicon Macs, and this runner is $machine. Use runs-on: ubuntu-latest." ;;
  esac
  command -v npx >/dev/null 2>&1 || cannot "This runner has no Node.js. Add actions/setup-node before this step."
  [ -n "${SAER_VERSION:-}" ] || cannot "Saer could not be found on npm. Check the version input, and that the runner can reach registry.npmjs.org."
  export npm_config_cache="${SAER_CACHE}" npm_config_registry="https://registry.npmjs.org"
  saer=(npx --yes --prefer-offline "saer-cli@${SAER_VERSION}")
fi

args=(check "$project" --sarif "$work/saer.sarif" --comment "$comment")
[ -n "${SAER_BASE:-}" ] && args+=("--base=${SAER_BASE}")
[ -n "${SAER_BASELINE:-}" ] && args+=("--baseline=${SAER_BASELINE}")
[ -n "${SAER_CONFIG:-}" ] && args+=("--config=${SAER_CONFIG}")
[ -n "${SAER_FAIL_ON:-}" ] && args+=("--fail-on=${SAER_FAIL_ON}")
[ "${SAER_REPORT:-true}" = "true" ] && args+=("--report=$work/report")
case "$project" in -*) cannot "The path input is not a folder." ;; esac

"${saer[@]}" "${args[@]}"
code=$?
[ -s "$work/saer.sarif" ] || cannot "Saer stopped before it could check anything (exit code $code). The log of this step says why."
case "$code" in
  0) status=passed ;;
  1) status=failed ;;
  *) status=could_not_run; code=2 ;;
esac
{
  echo "status=$status"
  echo "exit-code=$code"
  echo "comment-file=$comment"
  if [ "$status" != could_not_run ]; then
    echo "sarif=$work/saer.sarif"
    echo "new-problems=$(node -e '
      const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).runs[0].results;
      console.log(r.filter((x) => x.baselineState === "new" && x.level === "error").length)' "$work/saer.sarif")"
  fi
  [ -d "$work/report" ] && echo "report-dir=$work/report"
} >>"$out"
exit "$code"
