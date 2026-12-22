/**
 * The free engine that npm installs beside this launcher, in a per platform package
 * (@lunar-computing/saer-darwin-arm64 and its Linux siblings, listed as optionalDependencies of saer-cli). When one is
 * present and built for this machine, the launcher runs it and nothing is downloaded. When none is present (npm skipped
 * it, or an offline mirror lacks it), `null` is returned. On a Mac the launcher then does what it always did, download the
 * signed free package from saer.app; on Linux it says how to install the package.
 *
 * The package is looked up only from this launcher's own folder upwards (never from the current directory), and only
 * trusted when its name, its edition and its built flag are right and its entry files are real files. npm has already
 * checked the tarball's integrity against the registry.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const SCOPE = "@lunar-computing";
const PLATFORMS = {
  "darwin-arm64": `${SCOPE}/saer-darwin-arm64`,
  "linux-arm64": `${SCOPE}/saer-linux-arm64`,
  "linux-x64": `${SCOPE}/saer-linux-x64`,
};
/** The first free engine with `saer check`, and with `saer ci` and `saer init` for someone signed out. A release never ships an older one beside this launcher. */
const ENGINE_FROM = "0.2.0-free.13";
const ENTRY = "bin/saer-free.cjs";
const ENGINE = "engine-bin/saer-free";

const realFile = (file) => {
  try {
    const st = fs.lstatSync(file);
    return st.isFile() && !st.isSymbolicLink();
  } catch {
    return false;
  }
};

/**
 * { name, dir, entry, version, placeholder } for the platform package that matches this machine, or null.
 * `from` is the folder the lookup starts at and `key` the platform key; both exist for the tests.
 */
function bundledFree({ from = __dirname, key = `${process.platform}-${process.arch}` } = {}) {
  const name = PLATFORMS[key];
  if (!name) return null;
  let pkgFile;
  try {
    pkgFile = require.resolve(`${name}/package.json`, { paths: [from] });
  } catch {
    return null;
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
    const dir = path.dirname(pkgFile);
    if (pkg.name !== name || pkg.saerEdition !== "free" || pkg.saerBuilt !== true) return null;
    if (!/^0\.[0-9]+\.[0-9]+-free\.[0-9]+$/.test(String(pkg.saerEngineVersion))) return null;
    if (!realFile(path.join(dir, ENTRY)) || !realFile(path.join(dir, ENGINE))) return null;
    return { name, dir, entry: path.join(dir, ENTRY), version: pkg.saerEngineVersion, placeholder: pkg.saerPlaceholder === true };
  } catch {
    return null;
  }
}

/** Orders two free engine versions (0.2.0-free.7); negative when a is older. Anything unreadable sorts lowest. */
function compareFree(a, b) {
  const parse = (v) => /^(\d+)\.(\d+)\.(\d+)-free\.(\d+)$/.exec(String(v))?.slice(1).map(Number) || null;
  const x = parse(a), y = parse(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

module.exports = { bundledFree, compareFree, ENGINE_FROM, PLATFORMS, SCOPE };
