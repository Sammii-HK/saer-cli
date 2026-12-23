// The npm launcher in npm mode, against a stand-in for saer.app, with a throwaway HOME. Nothing reaches the network:
// the dev build only talks to 127.0.0.1, and the release build is run with fetch blocked.
//
//   ESBUILD=/path/to/esbuild node --test test/npm-mode.test.cjs        (esbuild is also found in node_modules/.bin after npm install)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { world, esbuild, buildDev, pkgDir, FREE_VERSION, FULL_VERSION } = require("./support/world.cjs");
const { inTerminal, noTerminal } = require("./support/terminal.cjs");

const skip = esbuild() ? false : "no esbuild (set ESBUILD or run npm install): the launcher cannot be bundled";
const BUILD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "saer-npm-build-"));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(BUILD_DIR, "saer-dev.cjs")); });
test.after(() => fs.rmSync(BUILD_DIR, { recursive: true, force: true }));
const telemetryEvents = (w) => w.server.requests.filter((r) => r.path === "/api/telemetry").map((r) => r.body.event);

test("package.json: no install-time scripts, node >=18, installs everywhere, one runtime-free bundle", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
  for (const hook of ["preinstall", "install", "postinstall", "prepare"]) assert.equal(pkg.scripts[hook], undefined, `${hook} must not exist: nothing may run at install time`);
  assert.equal(pkg.engines.node, ">=18");
  assert.equal(pkg.os, undefined, "the shim installs everywhere; the platform packages (optionalDependencies) carry os and cpu");
  assert.equal(pkg.cpu, undefined);
  assert.deepEqual(pkg.bin, { saer: "dist/saer.cjs" });
  assert.equal(pkg.dependencies, undefined, "smol-toml is bundled, not a runtime dependency");
  assert.equal(pkg.devDependencies["smol-toml"], "1.9.1");
  assert.equal(pkg.license, "MIT", "the launcher is MIT; the engine in the platform packages has its own licence");
  assert.match(pkg.mcpName, /^io\.github\.[A-Za-z0-9-]+\/[a-z0-9-]+$/);
});

test("--help in npm mode says how the launcher is updated and writes nothing", { skip }, async () => {
  const w = await world({ launcher: DEV });
  try {
    const r = await w.run(["--help"]);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /Installed with npm: update this launcher with\s+npm install -g saer-cli@latest/);
    assert.deepEqual(w.tree(), []);
    assert.deepEqual(w.server.requests, []);
  } finally { await w.close(); }
});

test("self-install is refused: no shim, no PATH edit, no ~/.local/bin, nothing written", { skip }, async () => {
  const w = await world({ launcher: DEV });
  try {
    const r = await w.run(["self-install"]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /installed with npm and is already on your PATH, so nothing was written/);
    assert.deepEqual(w.tree(), [], "HOME stays empty: no .zshrc, no .local/bin, no launcher copy");
    assert.deepEqual(w.server.requests, []);
  } finally { await w.close(); }
});

test("first run downloads and verifies the free preview, and writes only the private engine folder", { skip }, async () => {
  const w = await world({ launcher: DEV });
  try {
    const r = await w.run(["--version"]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout.trim().split("\n").pop(), "engine FREE --version");
    assert.equal(r.stdout.trim().split("\n").slice(-2)[0], `saer-cli ${JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).version}`);
    const files = w.tree();
    assert.ok(files.includes(".local/share/saer/free-current.json"), files.join("\n"));
    assert.ok(files.some((f) => f.startsWith(`.local/share/saer/free-releases/${FREE_VERSION}-`) && f.endsWith("/checksums.json")));
    for (const f of files) assert.ok(f === ".local/" || f === ".local/share/" || f.startsWith(".local/share/saer"), `unexpected path written: ${f}`);
    assert.ok(!files.includes(".local/share/saer/saer.cjs"), "npm owns the launcher: it is never copied or replaced");
    assert.ok(!files.some((f) => f.startsWith(".local/bin") || f.startsWith(".config") || /^\.(zshrc|zprofile|bash_profile|profile)$/.test(f)));
    assert.deepEqual(w.server.paths().filter((p) => p !== "/api/install/free/package"), ["/api/install/free/manifest"]);
    assert.equal(telemetryEvents(w).includes("self_install_completed"), false, "an install count is only sent by the saer.app installer");
    const dir = fs.statSync(path.join(w.home, ".local/share/saer"));
    assert.equal(dir.mode & 0o777, 0o700);
  } finally { await w.close(); }
});

test("a signed-out `saer scan` runs the free preview and prints the findings", { skip }, async () => {
  const w = await world({ launcher: DEV });
  try {
    const summary = { counts: { exact_drift: 2 }, topFindings: [{ value: "#8458d8", occurrences: 3, useInstead: ["color-primary"], files: ["src/a.tsx"] }] };
    const r = await w.run(["scan"], { extra: { FAKE_FREE_SUMMARY: JSON.stringify(summary) } });
    assert.equal(r.code, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /FREE scan --free/);
    assert.match(r.stdout, /2 hard-coded colours already have tokens/);
    assert.match(r.stdout, /#8458d8/);
    assert.match(r.stderr, /Running the free scan \(no account needed\)\.$/m);
    assert.ok(fs.existsSync(path.join(w.proj, ".saer/summary.json")));
  } finally { await w.close(); }
});

test("telemetry: the names it always had, with the one-time notice; opt-outs, CI and runner keys send nothing", { skip: skip || noTerminal }, async () => {
  const summary = { FAKE_FREE_SUMMARY: JSON.stringify({ counts: { exact_drift: 0 }, topFindings: [] }) };
  const w = await world({ launcher: DEV });
  try {
    const first = await inTerminal(w, DEV, ["scan", "--free"], summary);
    assert.match(first.plain, /SAER_NO_TELEMETRY=1/);
    assert.deepEqual(telemetryEvents(w).filter((e) => /^free_scan/.test(e)).sort(), ["free_scan_day", "free_scan_first"]);
    for (const [name, extra] of [["SAER_NO_TELEMETRY", { SAER_NO_TELEMETRY: "1" }], ["DO_NOT_TRACK", { DO_NOT_TRACK: "1" }], ["CI", { CI: "true" }],
      ["a runner key", { SAER_CI_TOKEN: "saer_run_" + "A".repeat(43) }]]) {
      const v = await world({ launcher: DEV });
      try {
        const r = await inTerminal(v, DEV, ["scan", "--free"], { ...extra, ...summary });
        assert.match(r.plain, /FREE scan/, name);
        assert.deepEqual(telemetryEvents(v), [], `${name} must send nothing`);
      } finally { await v.close(); }
    }
  } finally { await w.close(); }
});

test("a tampered package is refused and nothing is installed: wrong bytes, wrong signature", { skip }, async () => {
  for (const tamper of ["free-bytes", "free-signature"]) {
    const w = await world({ launcher: DEV, tamper });
    try {
      const r = await w.run(["--version"]);
      assert.notEqual(r.code, 0, tamper);
      assert.match(r.stderr, /integrity check failed|Could not verify the free Saer package manifest/, tamper + ": " + r.stderr);
      assert.ok(!w.tree().some((f) => f.includes("free-current.json") || f.includes("free-releases/") && !f.endsWith("free-releases/")), tamper + " left an installation: " + w.tree().join(","));
    } finally { await w.close(); }
  }
});

test("saer login installs the verified full engine in the same private folder; full commands then run it", { skip, timeout: 60000 }, async () => {
  const w = await world({ launcher: DEV });
  try {
    await w.run(["--version"]); // the free preview first, as a new user would
    const r = await w.run(["login", "--no-browser"]);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Saer installed\. Run saer scan --full in your project\./);
    const files = w.tree();
    assert.ok(files.includes(".local/share/saer/current.json"));
    assert.ok(files.some((f) => f.startsWith(`.local/share/saer/releases/${FULL_VERSION}-`) && f.endsWith("/package/bin/saer.js")));
    assert.ok(files.includes(".config/saer/session.json"));
    assert.equal(fs.statSync(path.join(w.home, ".config/saer/session.json")).mode & 0o777, 0o600);
    assert.ok(!files.includes(".local/share/saer/saer.cjs"), "the launcher file is still npm's");
    assert.ok(!files.some((f) => f.startsWith(".local/bin")));
    const v = await w.run(["--version"]);
    assert.equal(v.stdout.trim(), `saer-cli ${require("../package.json").version}\nengine ${FULL_VERSION}`, "the full engine has its own number, so the launcher is named too");
    const scan = await w.run(["scan", "--full"]);
    assert.match(scan.stdout, /FULL scan --full/);
    const update = await w.run(["update"]);
    assert.equal(update.code, 0, update.stderr);
    assert.match(update.stdout, /The launcher itself is updated by npm: npm install -g saer-cli@latest/);
    assert.ok(!w.tree().includes(".local/share/saer/saer.cjs"));
  } finally { await w.close(); }
});

test("an engine the signed manifest does not describe is refused after sign-in", { skip, timeout: 60000 }, async () => {
  const w = await world({ launcher: DEV, tamper: "full-bytes" });
  try {
    w.signIn();
    const r = await w.run(["login", "--no-browser"]);
    assert.notEqual(r.code, 0, r.stdout);
    assert.match(r.stderr, /Package integrity check failed\. Nothing was installed/);
    assert.ok(!w.tree().includes(".local/share/saer/current.json"));
  } finally { await w.close(); }
});

test("a machine Saer has no engine for gets one clear message and nothing is downloaded", { skip }, async () => {
  for (const [platform, says] of [["linux/x64/musl", /uses musl/], ["linux/x64/2.27", /glibc 2\.27/], ["darwin/x64", /Intel Macs/], ["win32/x64", /WSL 2/]]) {
    const w = await world({ launcher: DEV });
    try {
      const r = await w.run(["--version"], { nodeArgs: ["--require", path.join(__dirname, "support/fake-platform.cjs")], extra: { SAER_TEST_PLATFORM: platform } });
      assert.equal(r.code, 1, platform);
      assert.match(r.stderr, /^saer: Saer runs on Apple Silicon Macs and on Linux \(x64 and arm64, glibc 2\.28 or newer\)\. .+\n$/, platform);
      assert.match(r.stderr, says, platform);
      assert.deepEqual(w.server.requests, [], platform + " must not reach the network");
      assert.deepEqual(w.tree(), []);
    } finally { await w.close(); }
  }
});

test("MCP entry for an agent: a stable launcher path for a global install; npx for the npx cache", () => {
  const agent = require("../src/installer/agent.cjs");
  const stable = agent.entryFor("claude", path.join(pkgDir, "dist/saer.cjs"), "/work/app");
  assert.deepEqual(stable.args, [path.join(pkgDir, "dist/saer.cjs"), "mcp", "/work/app"]);
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "saer-npx-"));
  try {
    const file = path.join(cache, "_npx/abc123/node_modules/saer-cli/dist/saer.cjs");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
    assert.deepEqual(agent.entryFor("claude", file, "/work/app"), { type: "stdio", command: "npx", args: ["-y", "saer-cli", "mcp", "/work/app"] });
    assert.equal(agent.entryFor("codex", file, "/work/app").command, "npx");
  } finally { fs.rmSync(cache, { recursive: true, force: true }); }
});

test("release build: production key and compiled=true are fixed in, so SAER_DEV_* cannot redirect sign-in", { skip }, async () => {
  const release = path.join(BUILD_DIR, "saer-release.cjs");
  execFileSync(process.execPath, [path.join(pkgDir, "scripts/build.mjs"), "--out", release], { env: { ...process.env, ESBUILD: esbuild() }, stdio: "pipe" });
  execFileSync(process.execPath, [path.join(pkgDir, "scripts/build.mjs"), "--verify-release", "--out", release], { stdio: "pipe" });
  const text = fs.readFileSync(release, "utf8");
  assert.ok(text.startsWith("#!/usr/bin/env node\n"));
  assert.ok(text.includes("MCowBQYDK2VwAyEAJZDKruJpZdU1Q/C/0cgxPk7LPzX+2tB6BnlsxrR1bE4="));
  assert.ok(!text.includes("const PUBLIC_KEY = '';"));
  // Behaviour: with a stand-in address and key in the environment, the release build still asks https://saer.app (fetch is blocked, so nothing is sent).
  const w = await world({ launcher: release });
  try {
    const log = path.join(w.dir, "fetch.log");
    const r = await w.run(["--version"], { nodeArgs: ["--require", path.join(__dirname, "support/no-network.cjs")], extra: { SAER_TEST_FETCH_LOG: log } });
    assert.notEqual(r.code, 0);
    const asked = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(asked.length, 1);
    assert.equal(asked[0].url, "https://saer.app/api/install/free/manifest");
    assert.deepEqual(w.server.requests, [], "the stand-in was never contacted");
    assert.deepEqual(w.tree(), []);
  } finally { await w.close(); }
});
