// npm pack, then npm install -g into a throwaway prefix, then run the installed `saer` from a clean HOME against the
// stand-in. Everything runs inside macOS's sandbox-exec with writes under the real home folder denied, so a stray write
// to the user's real files would fail loudly, and the test then lists what each scratch folder holds.
//
//   ESBUILD=/path/to/esbuild node --test test/npm-install.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { world, esbuild, pkgDir } = require("./support/world.cjs");

const sandbox = process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec");
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : false;
const REAL_HOME = fs.realpathSync(os.homedir());
const PROFILE = `(version 1)(allow default)(deny file-write* (subpath ${JSON.stringify(REAL_HOME)}))`;
const guard = (cmd) => (sandbox ? ["/usr/bin/sandbox-exec", "-p", PROFILE, ...cmd] : cmd);
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true });

test("npm pack gives a clean tarball; npm install -g puts saer on the PATH and writes nothing else", { skip, timeout: 120000 }, async (t) => {
  const S = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-npm-install-")));
  const watched = [".zshrc", ".zprofile", ".bash_profile", ".profile", ".local/bin/saer", ".local/share/saer/saer.cjs"].map((f) => path.join(REAL_HOME, f));
  const stamp = () => watched.map((f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : null));
  const before = stamp();
  try {
    // A pristine copy of the package (sources only), so building and packing never touch the repository.
    const pristine = (to) => {
      fs.mkdirSync(path.join(to, "node_modules"), { recursive: true });
      for (const f of ["package.json", "README.md", "CHANGELOG.md", "LICENSE", "THIRD-PARTY-NOTICES.md"]) fs.copyFileSync(path.join(pkgDir, f), path.join(to, f));
      for (const d of ["scripts", "src"]) copy(path.join(pkgDir, d), path.join(to, d));
      copy(path.join(pkgDir, "node_modules/smol-toml"), path.join(to, "node_modules/smol-toml"));
    };
    const npmEnv = (home, prefix) => ({ HOME: home, PATH: process.env.PATH, TMPDIR: S, ESBUILD: esbuild(), npm_config_prefix: prefix, npm_config_cache: path.join(S, "npm-cache"),
      npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false", npm_config_userconfig: path.join(S, "npmrc-user"), npm_config_globalconfig: path.join(S, "npmrc-global") });
    fs.writeFileSync(path.join(S, "npmrc-user"), "");
    fs.writeFileSync(path.join(S, "npmrc-global"), "");
    const npm = (args, cwd, env) => { const [cmd, ...rest] = guard(["npm", ...args]); return spawnSync(cmd, rest, { cwd, env, encoding: "utf8" }); };

    // 1. The release tarball: `npm pack` runs prepack, which builds the release launcher.
    const rel = path.join(S, "pkg-release");
    pristine(rel);
    fs.mkdirSync(path.join(S, "home-npm"));
    let r = npm(["pack", "--pack-destination", S, "--json"], rel, npmEnv(path.join(S, "home-npm"), path.join(S, "unused")));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const json = (out) => JSON.parse(out.slice(out.search(/^\[$/m)))[0]; // the prepack build prints before the JSON
    const packed = json(r.stdout);
    const releaseTgz = path.join(S, packed.filename);
    assert.deepEqual(packed.files.map((f) => f.path).sort(), ["CHANGELOG.md", "LICENSE", "README.md", "THIRD-PARTY-NOTICES.md", "dist/saer.cjs", "package.json"]);
    t.diagnostic(`release tarball ${packed.filename}: ${packed.size} bytes packed, ${packed.unpackedSize} unpacked, files ${packed.files.map((f) => f.path).join(", ")}`);
    execFileSync(process.execPath, [path.join(rel, "scripts/build.mjs"), "--verify-release", "--out", path.join(rel, "dist/saer.cjs")]);

    // 2. A DEV tarball (testing hooks on) from the same sources, so the install can talk to the stand-in. Never published.
    const dev = path.join(S, "pkg-dev");
    pristine(dev);
    execFileSync(process.execPath, [path.join(dev, "scripts/build.mjs"), "--dev", "--out", path.join(dev, "dist/saer.cjs")], { env: { ...process.env, ESBUILD: esbuild() }, stdio: "pipe" });
    fs.mkdirSync(path.join(S, "dev-out"));
    r = npm(["pack", "--ignore-scripts", "--pack-destination", path.join(S, "dev-out"), "--json"], dev, npmEnv(path.join(S, "home-npm"), path.join(S, "unused")));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const devTgz = path.join(S, "dev-out", json(r.stdout).filename);

    // 3. Install each into its own throwaway prefix.
    const install = (tgz, prefix, extra = []) => npm(["install", "-g", tgz, "--offline", "--no-audit", "--no-fund", ...extra], S, npmEnv(path.join(S, "home-npm"), prefix));
    const relPrefix = path.join(S, "prefix-release");
    const devPrefix = path.join(S, "prefix-dev");
    r = install(releaseTgz, relPrefix);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    r = install(devTgz, devPrefix);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    for (const prefix of [relPrefix, devPrefix]) {
      const bin = path.join(prefix, "bin/saer");
      assert.ok(fs.lstatSync(bin).isSymbolicLink(), "npm links the command");
      assert.equal(fs.realpathSync(bin), fs.realpathSync(path.join(prefix, "lib/node_modules/saer-cli/dist/saer.cjs")));
      assert.ok(fs.statSync(bin).mode & 0o100, "executable");
    }

    // 4. The installed DEV launcher, from a clean HOME, against the stand-in.
    const w = await world({ launcher: null });
    try {
      const saer = (args, extra = {}) => w.run(args, { command: guard([path.join(devPrefix, "bin/saer")]), extra });
      const v = await saer(["--version"]);
      assert.equal(v.code, 0, v.stderr);
      assert.equal(v.stdout.trim().split("\n").pop(), "engine FREE --version");
      const scan = await saer(["scan"], { FAKE_FREE_SUMMARY: JSON.stringify({ counts: { exact_drift: 1 }, topFindings: [{ value: "#112233", occurrences: 2, useInstead: ["color-bg"], files: ["a.css"] }] }) });
      assert.equal(scan.code, 2, scan.stdout + scan.stderr);
      assert.match(scan.stdout, /1 hard-coded colour already has a token/);
      const files = w.tree();
      t.diagnostic("HOME after `saer --version` and `saer scan`:\n    " + files.join("\n    "));
      for (const f of files) assert.ok(f === ".local/" || f === ".local/share/" || f.startsWith(".local/share/saer"), `written outside the private folder: ${f}`);
      assert.ok(!files.includes(".local/share/saer/saer.cjs") && !files.some((f) => f.startsWith(".local/bin")));
    } finally { await w.close(); }

    // 5. The installed RELEASE launcher cannot be pointed at a stand-in: it asks https://saer.app (fetch blocked here, so nothing is sent).
    const w2 = await world({ launcher: null });
    try {
      const log = path.join(w2.dir, "fetch.log");
      const r2 = await w2.run(["--version"], { command: guard([path.join(relPrefix, "bin/saer")]), extra: { NODE_OPTIONS: `--require ${path.join(__dirname, "support/no-network.cjs")}`, SAER_TEST_FETCH_LOG: log } });
      assert.notEqual(r2.code, 0);
      assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l).url), ["https://saer.app/api/install/free/manifest"]);
      assert.deepEqual(w2.server.requests, []);
      assert.deepEqual(w2.tree(), []);
      const help = await w2.run(["--help"], { command: guard([path.join(relPrefix, "bin/saer")]) });
      assert.equal(help.code, 0);
      assert.match(help.stdout, /Installed with npm/);
    } finally { await w2.close(); }

    // 6. Another platform: the shim installs (its platform packages are optional and only the matching one is used), and
    //    the launcher then says plainly that the beta does not run there (covered by the platform sentence test).
    const fake = path.join(__dirname, "support/fake-platform.cjs");
    const linuxEnv = { ...npmEnv(path.join(S, "home-npm"), path.join(S, "prefix-linux")), NODE_OPTIONS: `--require ${fake}`, SAER_TEST_PLATFORM: "linux/x64" };
    r = npm(["install", "-g", releaseTgz, "--offline", "--no-audit", "--no-fund"], S, linuxEnv);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    t.diagnostic("npm on linux/x64 installs the shim: " + fs.existsSync(path.join(S, "prefix-linux/bin/saer")));
    assert.ok(fs.existsSync(path.join(S, "prefix-linux/bin/saer")));

    // 7. What the install steps themselves wrote: the prefix and the scratch HOME's npm folder only.
    t.diagnostic("npm's HOME after pack and install:\n    " + (fs.readdirSync(path.join(S, "home-npm")).join(", ") || "(empty)"));
    assert.deepEqual(fs.readdirSync(path.join(S, "home-npm")), []);
    assert.deepEqual(stamp(), before, "the user's shell profiles and any existing saer files were not touched");
  } finally {
    fs.rmSync(S, { recursive: true, force: true });
  }
});
