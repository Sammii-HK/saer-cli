/**
 * How this copy of the launcher was installed. This is the npm package (`npm install -g saer-cli`, or npx): npm puts the
 * `saer` command on the PATH and owns the launcher file, so the hosted launcher's own installation steps are switched
 * off. Everything else (the signed manifests, the SHA-256 checks, the free preview, sign-in, the private engine folder
 * under ~/.local/share/saer, telemetry and its opt-outs) is the hosted launcher's code, unchanged.
 *
 * The constant is a plain literal on purpose: nothing in the environment can switch it.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const NPM_MODE = true;

/** The one sentence shown for any platform other than macOS on Apple Silicon. */
const PLATFORM_MESSAGE = "Saer's beta runs on macOS with Apple Silicon today. Linux and other platforms are coming.";

/** True when `file` sits in npx's temporary cache (_npx), where it is not a stable place to point an agent at. */
function inNpxCache(file) {
  try {
    return fs.realpathSync(file).split(path.sep).includes("_npx");
  } catch {
    return false;
  }
}

module.exports = { NPM_MODE, PLATFORM_MESSAGE, inNpxCache };
