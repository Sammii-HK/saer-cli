#!/usr/bin/env bash
# The logic of the Saer design guard action. Reads its settings from SAER_ACTION_* variables so the action and the
# local tests (test/test.sh) run the same code. Never prints the token. Exit code: saer ci's (0, 1 or 2), or 2 when
# the check could not be started: that is never a clean result.
set -uo pipefail

summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
output="${GITHUB_OUTPUT:-/dev/null}"

# Could not complete: say so in the job summary and the log, set the outputs, exit 2.
cannot() {
  echo "::error title=Saer could not run::$1"
  {
    echo "### Saer: could not complete"
    echo
    echo "$1"
    echo
    echo "Nothing was checked. This is not a clean result."
  } >>"$summary"
  echo "exit-code=2" >>"$output"
  exit 2
}

uname_s="${SAER_ACTION_UNAME_S:-$(uname -s)}"
uname_m="${SAER_ACTION_UNAME_M:-$(uname -m)}"
install="${SAER_ACTION_INSTALL:-true}"

# The Team check runs on macOS on Apple Silicon only (the free check also runs on Linux). Say so instead of failing inside the installer.
if [ "$uname_s" != "Darwin" ] || [ "$uname_m" != "arm64" ]; then
  cannot "Saer needs a macOS runner on Apple Silicon (for example macos-15). This runner is $uname_s $uname_m. The Team check does not run on Linux, Intel Macs or Windows yet."
fi

# A fork's pull request must not run with the key: refuse before anything uses it.
if [ "${SAER_ACTION_EVENT:-}" = "pull_request" ] && [ -n "${SAER_ACTION_HEAD_REPO:-}" ] && [ "${SAER_ACTION_HEAD_REPO}" != "${SAER_ACTION_REPO:-}" ]; then
  cannot "This pull request comes from a fork (${SAER_ACTION_HEAD_REPO}). Fork jobs are refused before the key is used. A maintainer can check a reviewed branch."
fi

if [ -z "${SAER_CI_TOKEN:-}" ] && [ "${SAER_ACTION_ACTOR:-}" = "dependabot[bot]" ]; then
  cannot "No CI runner key was passed. Dependabot pull requests get their own secrets: add SAER_CI_TOKEN under Dependabot secrets in the repository settings too."
fi
[ -n "${SAER_CI_TOKEN:-}" ] || cannot "No CI runner key was passed. Create one with saer ci connect, store it as a repository secret, and pass it as the token input."
[ -n "${SAER_ACTION_BASE:-}" ] || cannot "No base to compare with. Pass the base input, or run the action on a pull_request event so the base commit is known."
if ! git -C "${SAER_ACTION_PATH:-.}" rev-parse --verify --quiet "${SAER_ACTION_BASE}^{commit}" >/dev/null 2>&1; then
  cannot "The base ${SAER_ACTION_BASE} is not in this checkout. Check out with fetch-depth: 0 so the history is there."
fi

saer="${SAER_ACTION_SAER:-$HOME/.local/bin/saer}"
if [ "$install" = "true" ]; then
  if [ ! -x "$saer" ]; then
    # The same installer the documentation shows. It verifies its own checksum before it runs anything.
    curl -fsSL https://saer.app/install | sh || cannot "The Saer installer did not complete. Nothing was checked."
  fi
  "$saer" login || cannot "saer login with the runner key failed. Check that the key is valid, has not expired and has not been revoked."
fi
[ -x "$saer" ] || command -v "$saer" >/dev/null 2>&1 || cannot "No saer executable at $saer. Install Saer first, or leave install as true."

report_dir="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/saer-report"
mkdir -p "$report_dir"

args=(ci --base "$SAER_ACTION_BASE" --github --markdown "$report_dir/findings.md" --sarif "$report_dir/findings.sarif")
[ "${SAER_ACTION_STRICT:-false}" = "true" ] && args+=(--strict)
[ -n "${SAER_ACTION_CONFIG:-}" ] && args+=(--config "$SAER_ACTION_CONFIG")
# Sending findings to the Saer GitHub App is opt in. Only then is saer asked for the review file, and only if this
# version of saer has the flag: an older one runs exactly as before.
report_app="${SAER_ACTION_REPORT_TO_APP:-false}"
review_file=""
if [ "$report_app" = "true" ] && "$saer" ci --help 2>&1 | grep -q -- '--review-json'; then
  review_file="$report_dir/review.json"
  args+=(--review-json "$review_file")
fi
args+=("${SAER_ACTION_PATH:-.}")

# saer ci --github writes the annotations and the job summary itself.
"$saer" "${args[@]}"
code=$?

echo "exit-code=$code" >>"$output"
echo "report-dir=$report_dir" >>"$output"
if [ "$report_app" = "true" ]; then
  # Never changes the result, except that a repository over the App's free limit is skipped, not failed.
  SAER_ACTION_EXIT_CODE="$code" SAER_ACTION_REVIEW_FILE="$review_file" node "$(dirname "$0")/report.mjs"
  if [ "$?" = "10" ]; then
    echo "app-skipped=repo_limit" >>"$output"
    {
      echo
      echo "Saer was skipped for this repository: the repository limit is reached. This pull request was not gated."
    } >>"$summary"
    exit 0
  fi
fi
if [ "$code" -ge 2 ]; then
  {
    echo
    echo "Saer could not complete the check (exit $code). This is not a clean result."
  } >>"$summary"
fi
exit "$code"
