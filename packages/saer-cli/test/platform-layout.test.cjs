// The npm layout: the shim's package.json, the generator for the per platform packages, the launcher's lookup of an
// installed platform package, and the fall back to the download when there is none. Nothing reaches the network.
//
//   ESBUILD=/path/to/esbuild node --test test/platform-layout.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { tgz } = require("./support/tgz.cjs");
const { ENGINE_FROM } = require("../src/installer/bundled.cjs");
const { world, esbuild, buildDev, pkgDir } = require("./support/world.cjs");

const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
const skipBuild = esbuild() ? false : "no esbuild (set ESBUILD or run npm install)";
const onMac = process.platform === "darwin" && process.arch === "arm64";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-layout-")));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const ENGINE_VERSION = ENGINE_FROM;
const BUNDLED_STUB = `console.log("BUNDLED " + process.argv.slice(2).join(" "));\n`;
const fakeFreeTgz = (extra = {}) => tgz({
  "package.json": [JSON.stringify({ name: "saer-free", version: ENGINE_VERSION, saerEdition: "free" }), 0o644],
  "bin/saer-free.cjs": [BUNDLED_STUB, 0o644],
  "engine-bin/saer-free": ["#!/bin/sh\nexit 0\n", 0o755],
  "engine-bin/data.json": ["{}", 0o644],
  "LICENSE.txt": ["engine licence text\n", 0o644],
  "THIRD-PARTY-NOTICES.txt": ["notices\n", 0o644],
  ...extra,
});

function generate(args, tarball = fakeFreeTgz()) {
  const dir = fs.mkdtempSync(path.join(TMP, "gen-"));
  const from = path.join(dir, "free.tgz");
  fs.writeFileSync(from, tarball);
  const out = path.join(dir, "out");
  const r = spawnSync(process.execPath, [path.join(pkgDir, "scripts/make-platform-packages.mjs"), "--from", from, "--out", out, ...args], { encoding: "utf8" });
  return { ...r, out, dir };
}

test("saer-cli package.json: a credible npm page, one runtime free bundle, optional platform packages in lockstep", () => {
  for (const hook of ["preinstall", "install", "postinstall", "prepare"]) assert.equal(pkg.scripts[hook], undefined, `${hook} must not exist`);
  assert.equal(pkg.license, "MIT");
  assert.ok(fs.existsSync(path.join(pkgDir, "LICENSE")));
  assert.equal(pkg.engines.node, ">=18");
  assert.equal(pkg.os, undefined, "the shim installs everywhere; only the platform packages are restricted");
  assert.equal(pkg.cpu, undefined);
  assert.equal(pkg.funding, undefined);
  assert.deepEqual(pkg.bin, { saer: "dist/saer.cjs" });
  assert.deepEqual(pkg.files, ["dist/saer.cjs", "README.md", "CHANGELOG.md", "LICENSE", "THIRD-PARTY-NOTICES.md"]);
  assert.deepEqual(pkg.publishConfig, { access: "public", provenance: true, tag: "beta" });
  assert.equal(pkg.dependencies, undefined);
  for (const field of ["description", "homepage", "bugs", "repository", "keywords"]) assert.ok(pkg[field], field);
  assert.ok(pkg.description.length > 40 && pkg.keywords.length >= 8);
  // --verify-release (run before any publish) requires all three to be built.
  assert.deepEqual(Object.keys(pkg.optionalDependencies).sort(), ["darwin-arm64", "linux-arm64", "linux-x64"].map((k) => `@lunar-computing/saer-${k}`));
  assert.match(pkg.scripts.prepublishOnly, /make-platform-packages\.mjs --verify-release$/);
  for (const [name, v] of Object.entries(pkg.optionalDependencies)) assert.equal(v, pkg.version, `${name} is pinned exactly to the shim version`);
});

test("generator: darwin built with os and cpu, linux templates private with libc, nothing else packed", () => {
  const g = generate(["--placeholder", "--pack"]);
  assert.equal(g.status, 0, g.stderr);
  const read = (n) => JSON.parse(fs.readFileSync(path.join(g.out, n, "package.json"), "utf8"));
  const mac = read("saer-darwin-arm64"), lx = read("saer-linux-x64"), la = read("saer-linux-arm64");
  assert.equal(mac.name, "@lunar-computing/saer-darwin-arm64");
  assert.deepEqual([mac.os, mac.cpu, mac.libc], [["darwin"], ["arm64"], undefined]);
  assert.equal(mac.version, pkg.version);
  assert.equal(mac.license, "SEE LICENSE IN LICENSE");
  assert.deepEqual([mac.saerBuilt, mac.saerPlaceholder, mac.saerEngineVersion, mac.private], [true, true, ENGINE_VERSION, undefined]);
  assert.equal(mac.bin, undefined, "no bin: the launcher runs it, nothing else claims the saer command");
  assert.equal(mac.scripts, undefined, "no install scripts");
  assert.deepEqual([lx.os, lx.cpu, lx.libc, lx.private, lx.saerBuilt], [["linux"], ["x64"], ["glibc"], true, false]);
  assert.deepEqual([la.os, la.cpu, la.libc, la.private, la.saerBuilt], [["linux"], ["arm64"], ["glibc"], true, false]);
  assert.ok(fs.statSync(path.join(g.out, "saer-darwin-arm64/engine-bin/saer-free")).mode & 0o100, "the engine stays executable");
  // the licence comes from the tracked file, never from the tarball ("engine licence text" is the stand-in tarball's)
  assert.equal(fs.readFileSync(path.join(g.out, "saer-darwin-arm64/LICENSE")).toString("base64"), fs.readFileSync(path.join(pkgDir, "legal/ENGINE-LICENCE.txt")).toString("base64"));
  assert.match(fs.readFileSync(path.join(g.out, "saer-darwin-arm64/README.md"), "utf8"), /placeholder build, not a release/i);
  assert.doesNotMatch(fs.readFileSync(path.join(g.out, "saer-linux-x64/README.md"), "utf8"), /placeholder/i);
  assert.deepEqual(fs.readdirSync(path.join(g.out, "tarballs")), [`lunar-computing-saer-darwin-arm64-${pkg.version}.tgz`], "only the built package is packed");
  assert.match(g.stdout, /skipped @lunar-computing\/saer-linux-x64: unbuilt template/);
});

/** A stand-in Linux build: the right package.json fields and an engine with only an ELF header for `machine`. */
function linuxTgz(cpu, { machine = { x64: 62, arm64: 183 }[cpu], version = ENGINE_VERSION, os: named = "linux" } = {}) {
  const elf = Buffer.alloc(64);
  elf.write("\x7fELF", 0, "latin1");
  elf[4] = 2;
  elf[5] = 1;
  elf.writeUInt16LE(machine, 18);
  return fakeFreeTgz({
    "package.json": [JSON.stringify({ name: "saer-free", version, saerEdition: "free", os: [named], cpu: [cpu] }), 0o644],
    "engine-bin/saer-free": [elf, 0o755],
  });
}
function withLinux(x64, arm64, args = []) {
  const dir = fs.mkdtempSync(path.join(TMP, "linux-"));
  fs.writeFileSync(path.join(dir, "x64.tgz"), x64);
  fs.writeFileSync(path.join(dir, "arm64.tgz"), arm64);
  return generate(["--from-linux-x64", path.join(dir, "x64.tgz"), "--from-linux-arm64", path.join(dir, "arm64.tgz"), ...args]);
}

test("generator: with both Linux builds, all three packages are built, packed and releasable", async () => {
  const { verifyRelease } = await import("../scripts/make-platform-packages.mjs");
  const g = withLinux(linuxTgz("x64"), linuxTgz("arm64"), ["--pack"]);
  assert.equal(g.status, 0, g.stderr);
  for (const cpu of ["x64", "arm64"]) {
    const dir = path.join(g.out, `saer-linux-${cpu}`);
    const p = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    assert.deepEqual([p.name, p.os, p.cpu, p.libc, p.private, p.saerBuilt, p.saerPlaceholder, p.saerEngineVersion],
      [`@lunar-computing/saer-linux-${cpu}`, ["linux"], [cpu], ["glibc"], undefined, true, false, ENGINE_VERSION]);
    assert.ok(fs.statSync(path.join(dir, "engine-bin/saer-free")).mode & 0o100, "the engine stays executable");
    assert.match(fs.readFileSync(path.join(dir, "LICENSE"), "utf8"), /^SAER FREE-TO-USE SOFTWARE LICENCE\n/);
  }
  assert.equal(fs.readdirSync(path.join(g.out, "tarballs")).length, 3);
  assert.deepEqual(verifyRelease(g.out), []);
});

test("generator: refuses a Linux build for the wrong CPU, the wrong system or another engine version", () => {
  for (const [label, x64, says] of [
    ["the arm64 tarball given as x64", linuxTgz("arm64"), /built for linux-arm64, not linux-x64/],
    ["a mislabelled engine", linuxTgz("x64", { machine: 183 }), /not a Linux program for x64/],
    ["a Mac tarball", linuxTgz("x64", { os: "darwin" }), /built for darwin-x64, not linux-x64/],
    ["no platform named", fakeFreeTgz(), /built for an unnamed platform, not linux-x64/],
    ["another engine version", linuxTgz("x64", { version: "0.2.0-free.8" }), /different engine versions/],
  ]) {
    const g = withLinux(x64, linuxTgz("arm64"));
    assert.equal(g.status, 1, label);
    assert.match(g.stderr, says, label);
  }
});

test("generator: refuses an unsafe or wrong tarball", () => {
  const notFree = generate([], tgz({ "package.json": [JSON.stringify({ name: "saer-cli", version: "1.0.0" }), 0o644] }));
  assert.notEqual(notFree.status, 0);
  assert.match(notFree.stderr, /not a saer-free build|has no bin/);
  const missing = generate([], tgz({ "package.json": [JSON.stringify({ name: "saer-free", version: ENGINE_VERSION, saerEdition: "free" }), 0o644] }));
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /has no bin\/saer-free\.cjs/);
});

test("--verify-release refuses a placeholder and unbuilt templates, and passes only when everything is built", async () => {
  const { verifyRelease } = await import("../scripts/make-platform-packages.mjs");
  const g = generate(["--placeholder"]);
  const fullPkg = { ...pkg, optionalDependencies: Object.fromEntries(["darwin-arm64", "linux-arm64", "linux-x64"].map((k) => [`@lunar-computing/saer-${k}`, pkg.version])) };
  const problems = verifyRelease(g.out, fullPkg);
  assert.ok(problems.some((p) => /saer-darwin-arm64 holds a stand in engine/.test(p)), problems.join("\n"));
  assert.ok(problems.some((p) => /saer-linux-x64 is an unbuilt template/.test(p)));
  const cli = spawnSync(process.execPath, [path.join(pkgDir, "scripts/make-platform-packages.mjs"), "--verify-release", "--out", g.out], { encoding: "utf8" });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /NOT RELEASABLE/);
  // A hand made complete set passes: every package built, no placeholder, versions equal.
  const done = path.join(g.dir, "done");
  for (const n of ["saer-darwin-arm64", "saer-linux-arm64", "saer-linux-x64"]) {
    fs.mkdirSync(path.join(done, n), { recursive: true });
    fs.writeFileSync(path.join(done, n, "package.json"), JSON.stringify({ name: `@lunar-computing/${n}`, version: pkg.version, saerBuilt: true, saerEngineVersion: ENGINE_FROM }));
  }
  assert.deepEqual(verifyRelease(done, fullPkg), []);
  assert.ok(verifyRelease(done, { ...fullPkg, version: "9.9.9" }).length > 0, "a version mismatch is refused");
  const macFile = path.join(done, "saer-darwin-arm64/package.json");
  fs.writeFileSync(macFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(macFile, "utf8")), saerEngineVersion: "0.2.0-free.12" }));
  assert.deepEqual(verifyRelease(done, fullPkg), [`@lunar-computing/saer-darwin-arm64 holds engine 0.2.0-free.12, and this launcher needs ${ENGINE_FROM} or later for saer check`]);
});

test("--verify-release --only: a macOS only release needs only that package, and cannot loosen a full release", async () => {
  const { verifyRelease } = await import("../scripts/make-platform-packages.mjs");
  const g = generate([]); // real (non placeholder) darwin package, Linux templates
  const darwinOnly = { ...pkg, optionalDependencies: { "@lunar-computing/saer-darwin-arm64": pkg.version } };
  const full = { ...pkg, optionalDependencies: Object.fromEntries(["darwin-arm64", "linux-arm64", "linux-x64"].map((k) => [`@lunar-computing/saer-${k}`, pkg.version])) };
  assert.deepEqual(verifyRelease(g.out, darwinOnly, ["darwin-arm64"]), []);
  // without --only the same darwin only launcher is refused: a full release needs every platform
  const noOnly = verifyRelease(g.out, darwinOnly);
  assert.ok(noOnly.some((p) => /saer-linux-x64 is part of this release but saer-cli does not list it/.test(p)), noOnly.join("\n"));
  assert.ok(noOnly.some((p) => /saer-linux-x64 has not been generated|unbuilt template/.test(p)) || noOnly.length > 0);
  // a launcher that names a platform package the release does not ship is refused
  const stray = verifyRelease(g.out, full, ["darwin-arm64"]);
  assert.ok(stray.some((p) => /lists @lunar-computing\/saer-linux-x64 .* does not ship it/.test(p)), stray.join("\n"));
  // --only does not excuse a placeholder, a template, a wrong version or an unknown key
  const ph = generate(["--placeholder"]);
  assert.ok(verifyRelease(ph.out, darwinOnly, ["darwin-arm64"]).some((p) => /stand in engine/.test(p)));
  assert.ok(verifyRelease(g.out, darwinOnly, ["linux-x64"]).length > 0);
  assert.ok(verifyRelease(g.out, { ...darwinOnly, version: "9.9.9" }, ["darwin-arm64"]).length > 0);
  assert.ok(verifyRelease(g.out, darwinOnly, ["windows-x64"]).some((p) => /not a known platform/.test(p)));
  // the command line passes the flag through, and refuses it here: saer-cli now names the Linux packages too
  const cliDir = fs.mkdtempSync(path.join(TMP, "only-"));
  const run = spawnSync(process.execPath, [path.join(pkgDir, "scripts/make-platform-packages.mjs"), "--verify-release", "--only", "darwin-arm64", "--out", g.out], { encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /lists @lunar-computing\/saer-linux-x64 in optionalDependencies but this release does not ship it/);
  const full1 = spawnSync(process.execPath, [path.join(pkgDir, "scripts/make-platform-packages.mjs"), "--verify-release", "--out", g.out], { encoding: "utf8" });
  assert.equal(full1.status, 1);
  fs.rmSync(cliDir, { recursive: true, force: true });
});

// The launcher's own lookup, in-process.
const bundled = require("../src/installer/bundled.cjs");
function platformTree(root, { name = "@lunar-computing/saer-darwin-arm64", pkgFields = {}, entry = true, engine = true } = {}) {
  const dir = path.join(root, "node_modules", ...name.split("/"));
  fs.mkdirSync(path.join(dir, "bin"), { recursive: true });
  fs.mkdirSync(path.join(dir, "engine-bin"), { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", saerEdition: "free", saerBuilt: true, saerEngineVersion: ENGINE_VERSION, ...pkgFields }));
  if (entry) fs.writeFileSync(path.join(dir, "bin/saer-free.cjs"), BUNDLED_STUB);
  if (engine) fs.writeFileSync(path.join(dir, "engine-bin/saer-free"), "#!/bin/sh\n", { mode: 0o755 });
  return dir;
}

test("bundledFree: finds a built package for this platform and only that", () => {
  const root = fs.mkdtempSync(path.join(TMP, "lookup-"));
  const dir = platformTree(root);
  const hit = bundled.bundledFree({ from: path.join(root, "dist"), key: "darwin-arm64" });
  assert.equal(hit.entry, path.join(dir, "bin/saer-free.cjs"));
  assert.equal(hit.version, ENGINE_VERSION);
  assert.equal(bundled.bundledFree({ from: path.join(root, "dist"), key: "linux-x64" }), null, "no package for another platform");
  assert.equal(bundled.bundledFree({ from: path.join(root, "dist"), key: "win32-x64" }), null, "no package for an unknown platform");
});

test("bundledFree: refuses an unbuilt template, a wrong name or edition, missing files and a symlinked entry", () => {
  const cases = {
    "unbuilt template": { pkgFields: { saerBuilt: false } },
    "wrong edition": { pkgFields: { saerEdition: "full" } },
    "wrong name": { pkgFields: { name: "@someone/else" } },
    "no engine version": { pkgFields: { saerEngineVersion: "x" } },
    "no entry file": { entry: false },
    "no engine binary": { engine: false },
  };
  for (const [label, opts] of Object.entries(cases)) {
    const root = fs.mkdtempSync(path.join(TMP, "refuse-"));
    platformTree(root, opts);
    assert.equal(bundled.bundledFree({ from: root, key: "darwin-arm64" }), null, label);
  }
  const root = fs.mkdtempSync(path.join(TMP, "link-"));
  const dir = platformTree(root, { entry: false });
  fs.symlinkSync("/etc/hosts", path.join(dir, "bin/saer-free.cjs"));
  assert.equal(bundled.bundledFree({ from: root, key: "darwin-arm64" }), null, "a symlinked entry is not trusted");
});

test("bundledFree is looked up from the launcher's folder, not the current directory", () => {
  const root = fs.mkdtempSync(path.join(TMP, "cwd-"));
  platformTree(root);
  const elsewhere = fs.mkdtempSync(path.join(TMP, "elsewhere-"));
  const cwd = process.cwd();
  process.chdir(root);
  try {
    assert.equal(bundled.bundledFree({ from: elsewhere, key: "darwin-arm64" }), null);
  } finally { process.chdir(cwd); }
});

test("compareFree orders free engine versions", () => {
  assert.ok(bundled.compareFree("0.2.0-free.9", "0.2.0-free.7") > 0);
  assert.ok(bundled.compareFree("0.2.0-free.7", "0.3.0-free.1") < 0);
  assert.equal(bundled.compareFree("0.2.0-free.7", "0.2.0-free.7"), 0);
  assert.ok(bundled.compareFree("0.2.0-free.7", "garbage") > 0);
});

// The launcher end to end (macOS Apple Silicon only, because the launcher checks the platform before it runs anything).
const skipRun = skipBuild || (onMac ? false : "the launcher runs only on macOS with Apple Silicon");

test("with a platform package installed beside the launcher, nothing is downloaded and nothing is written", { skip: skipRun }, async () => {
  const buildDir = fs.mkdtempSync(path.join(TMP, "launcher-"));
  const launcher = buildDev(path.join(buildDir, "saer.cjs"));
  platformTree(buildDir);
  const w = await world({ launcher });
  try {
    const v = await w.run(["--version"]);
    assert.equal(v.code, 0, v.stderr);
    assert.equal(v.stdout.trim(), `saer-cli ${pkg.version}\nengine BUNDLED --version`, "both versions, the launcher first");
    const scan = await w.run(["scan"]);
    assert.match(scan.stdout, /BUNDLED scan --free/);
    assert.match(scan.stderr, /Running the free scan \(no account needed\)\.$/m);
    assert.deepEqual(w.server.paths().filter((p) => p !== "/api/telemetry"), [], "no manifest or package was requested");
    assert.deepEqual(w.tree().filter((f) => f.includes("free-")), [], "no free engine was installed in the private folder");
  } finally { await w.close(); }
});

test("without a platform package the launcher downloads the free preview exactly as before", { skip: skipRun }, async () => {
  const buildDir = fs.mkdtempSync(path.join(TMP, "launcher-none-"));
  const launcher = buildDev(path.join(buildDir, "saer.cjs"));
  platformTree(buildDir, { pkgFields: { saerBuilt: false } }); // present but an unbuilt template: ignored
  const w = await world({ launcher });
  try {
    const v = await w.run(["--version"]);
    assert.equal(v.code, 0, v.stderr);
    assert.equal(v.stdout.trim().split("\n").pop(), "engine FREE --version");
    assert.ok(w.server.paths().includes("/api/install/free/manifest"));
    assert.ok(w.tree().includes(".local/share/saer/free-current.json"));
  } finally { await w.close(); }
});

test("a newer bundled engine wins over an older download, and the download wins on a tie", { skip: skipRun }, async () => {
  // The stand in server serves free 0.2.0-free.7. First download it (no platform package), then add a newer bundled one.
  const buildDir = fs.mkdtempSync(path.join(TMP, "launcher-newer-"));
  const launcher = buildDev(path.join(buildDir, "saer.cjs"));
  const w = await world({ launcher });
  try {
    assert.equal((await w.run(["--version"])).stdout.trim().split("\n").pop(), "engine FREE --version");
    platformTree(buildDir, { pkgFields: { saerEngineVersion: "0.2.0-free.9" } });
    assert.equal((await w.run(["--version"])).stdout.trim(), `saer-cli ${pkg.version}\nengine BUNDLED --version`, "bundled free.9 is newer than the downloaded free.7");
    fs.rmSync(path.join(buildDir, "node_modules"), { recursive: true });
    platformTree(buildDir, { pkgFields: { saerEngineVersion: "0.2.0-free.7" } });
    assert.equal((await w.run(["--version"])).stdout.trim().split("\n").pop(), "engine FREE --version", "a tie goes to the verified download");
  } finally { await w.close(); }
});

test("licences: the platform package carries the approved engine licence (not a beta text), the launcher is MIT", () => {
  const g = generate([]);
  const engine = fs.readFileSync(path.join(g.out, "saer-darwin-arm64/LICENSE"), "utf8");
  assert.match(engine, /^SAER FREE-TO-USE SOFTWARE LICENCE\n/);
  for (const banned of [/beta period/i, /confidential/i, /\bDRAFT\b/]) assert.doesNotMatch(engine, banned);
  const meta = JSON.parse(fs.readFileSync(path.join(g.out, "saer-darwin-arm64/package.json"), "utf8"));
  assert.equal(meta.license, "SEE LICENSE IN LICENSE");
  const launcher = fs.readFileSync(path.join(pkgDir, "LICENSE"), "utf8");
  assert.match(launcher, /^MIT License\n/);
  assert.match(launcher, /Permission is hereby granted, free of charge/);
  assert.equal(pkg.license, "MIT");
  assert.doesNotMatch(fs.readFileSync(path.join(g.out, "saer-darwin-arm64/README.md"), "utf8"), /MIT licence of the launcher\.\s*$/m);
  assert.match(fs.readFileSync(path.join(g.out, "saer-darwin-arm64/README.md"), "utf8"), /free to use under the Saer free-to-use licence/);
  assert.match(fs.readFileSync(path.join(g.out, "saer-darwin-arm64/THIRD-PARTY-NOTICES.txt"), "utf8"), /^The Saer engine in this package is free to use under the Saer free-to-use licence/);
});

test("licences: generation refuses a tracked engine licence that contains a banned word", () => {
  const file = path.join(pkgDir, "legal/ENGINE-LICENCE.txt");
  const original = fs.readFileSync(file);
  try {
    for (const word of ["beta period", "Confidential", "DRAFT"]) {
      fs.writeFileSync(file, Buffer.concat([original, Buffer.from(`\n${word}\n`)]));
      const g = generate([]);
      assert.equal(g.status, 1, word);
      assert.match(g.stderr, /banned word/);
    }
  } finally { fs.writeFileSync(file, original); }
});
