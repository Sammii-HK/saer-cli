#!/usr/bin/env bash
# Finds the exact version to run, so the download can be kept between runs. Says nothing and sets nothing when it cannot: run.sh reports that.
set -uo pipefail
out="${GITHUB_OUTPUT:-/dev/null}"
[ -z "${SAER_PATH:-}" ] || exit 0
asked="${SAER_VERSION:-latest}"
case "$asked" in *[!A-Za-z0-9.-]*|-*) exit 0 ;; esac
cd "${RUNNER_TEMP:-/tmp}" || exit 0          # not in the checkout, whose .npmrc is not ours to follow
version="$(npm view "saer-cli@$asked" version --registry=https://registry.npmjs.org 2>/dev/null | tail -n 1)"
case "$version" in ""|*[!A-Za-z0-9.-]*) exit 0 ;; esac
echo "version=$version" >>"$out"
echo "cache=${RUNNER_TEMP:-/tmp}/saer-npm" >>"$out"
