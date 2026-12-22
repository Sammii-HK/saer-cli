/**
 * How this copy of the launcher was installed. This is the npm package (`npm install -g saer-cli`, or npx): npm puts the
 * `saer` command on the PATH and owns the launcher file, so the hosted launcher's own installation steps are switched
 * off. Everything else (the signed manifests, the SHA-256 checks, the free engine, sign-in, the private engine folder
 * under ~/.local/share/saer) is the hosted launcher's code, unchanged.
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

/**
 * True when `file` is the saer-cli that npm put in this project: the nearest node_modules/saer-cli at or above `cwd` leads to it. That is
 * the copy `npx saer-cli` runs there.
 */
function inProject(file, cwd = process.cwd()) {
  try {
    const real = fs.realpathSync(file);
    for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
      const pkg = path.join(dir, "node_modules/saer-cli");
      if (fs.existsSync(pkg)) return !path.relative(fs.realpathSync(pkg), real).startsWith("..");
      if (path.dirname(dir) === dir) return false;
    }
  } catch {
    return false;
  }
}

module.exports = { NPM_MODE, PLATFORM_MESSAGE, inNpxCache, inProject };
