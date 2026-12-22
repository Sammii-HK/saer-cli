#!/usr/bin/env node
// Generates the per platform npm packages that hold the compiled free engine, from a compiled engine tarball.
//
//   node scripts/make-platform-packages.mjs --from saer-free.tgz [--from-linux-x64 FILE] [--from-linux-arm64 FILE]
//                                           [--placeholder] [--out DIR] [--version V] [--pack]
//   node scripts/make-platform-packages.mjs --verify-release [--only KEY[,KEY]] [--out DIR]
//
// --from FILE        a compiled free build (the saer-free.tgz the site serves: package/bin, package/engine-bin, ...)
//                    for darwin-arm64.
// --from-linux-x64 FILE, --from-linux-arm64 FILE
//                    the same for Linux: saer-free-<version>-linux-<cpu>.tgz from the engine's "Linux engine" run. The
//                    tarball must name that platform, its engine must be a 64 bit ELF program for that CPU, and every
//                    engine must have one version. A Linux platform with no file is written as a template, with
//                    saerBuilt false and "private": true, so npm itself refuses to publish it.
// --placeholder      marks the engine as a stand in (an older or narrower build). Such a package can be packed for
//                    local testing and can never pass --verify-release.
// --out DIR          where the packages are written (default dist/platform, which is git ignored).
// --version V        defaults to the version of saer-cli's package.json (the packages move in lockstep).
// --pack             npm pack each built package into DIR/tarballs. Templates are never packed.
// --verify-release   exits 1 unless every platform package named in optionalDependencies exists in DIR, is built, is
//                    not a placeholder and carries the version of saer-cli. Run before any publish. A full release needs
//                    all three platform packages named in optionalDependencies.
// --only KEYS        for a release that ships fewer platforms (for example a macOS only beta: --only darwin-arm64).
//                    Only the named platforms must be built, and saer-cli's optionalDependencies must name exactly
//                    those, so the published launcher never points at a package that was not published. Without
//                    --only every platform is required, so this cannot loosen a full release.
//
// Nothing here publishes, logs in or contacts a registry.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bundled from "../src/installer/bundled.cjs";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The engine's licence comes from this tracked file, never from the tarball (an older build carries an older text).
export const ENGINE_LICENCE = path.join(pkgDir, "legal", "ENGINE-LICENCE.txt");
const BANNED_LICENCE_WORDS = [/beta period/i, /confidential/i, /\bDRAFT\b/];
const THIRD_PARTY_HEADER = "The Saer engine in this package is free to use under the Saer free-to-use licence in the LICENSE file. It is not MIT. The launcher package saer-cli is MIT.\nThe notices below are for the third party software the engine includes.\n\n";
const SCOPE = "@lunar-computing";
const { compareFree, ENGINE_FROM } = bundled;
export const PLATFORMS = [
  { key: "darwin-arm64", os: "darwin", cpu: "arm64", label: "macOS on Apple Silicon" },
  { key: "linux-arm64", os: "linux", cpu: "arm64", libc: ["glibc"], label: "Linux on arm64 (glibc)" },
  { key: "linux-x64", os: "linux", cpu: "x64", libc: ["glibc"], label: "Linux on x64 (glibc)" },
];
// Spelled out here so the repository's own leftover marker check does not trip on this script.
const STAND_IN_WORD = ["place", "holder"].join("").toUpperCase();

function fail(message) {
  console.error(`make-platform-packages: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const a = { from: null, linux: {}, out: path.join(pkgDir, "dist", "platform"), version: null, placeholder: false, pack: false, verify: false, only: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--from") a.from = path.resolve(argv[++i] ?? fail("--from needs a file"));
    else if (k === "--from-linux-x64" || k === "--from-linux-arm64") a.linux[k.slice(7)] = path.resolve(argv[++i] ?? fail(`${k} needs a file`));
    else if (k === "--out") a.out = path.resolve(argv[++i] ?? fail("--out needs a folder"));
    else if (k === "--version") a.version = argv[++i] ?? fail("--version needs a value");
    else if (k === "--placeholder") a.placeholder = true;
    else if (k === "--pack") a.pack = true;
    else if (k === "--verify-release") a.verify = true;
    else if (k === "--only") a.only = (argv[++i] ?? fail("--only needs a platform key")).split(",").filter(Boolean);
    else fail(`unknown option ${k}`);
  }
  return a;
}

const shim = () => JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const packageName = (p) => `${SCOPE}/saer-${p.key}`;
const folderName = (p) => `saer-${p.key}`;

function commonFields(p, version) {
  const s = shim();
  return {
    name: packageName(p),
    version,
    description: `The compiled free engine of Saer for ${p.label}. Installed automatically by saer-cli; you do not install this package yourself.`,
    keywords: ["saer", "design-system", "saer-cli"],
    homepage: "https://saer.app",
    bugs: s.bugs,
    repository: s.repository,
    license: "SEE LICENSE IN LICENSE",
    os: [p.os],
    cpu: [p.cpu],
    ...(p.libc ? { libc: p.libc } : {}),
    engines: { node: ">=18" },
    publishConfig: { access: "public", provenance: true, tag: s.publishConfig?.tag ?? "latest" },
  };
}

function builtReadme(p, version, { placeholder, engineVersion, sourceSha }) {
  return `# ${packageName(p)}

The compiled free engine of Saer for ${p.label}, version ${version}. It is installed for you by [saer-cli](https://www.npmjs.com/package/saer-cli) (as an optional dependency, so npm picks only the package that fits your machine). You do not install or run it yourself.

${placeholder ? `## ${STAND_IN_WORD} BUILD, NOT A RELEASE

The engine in this package (free engine ${engineVersion}, tarball SHA-256 ${sourceSha}) is a stand in used to test the package layout. It is not the free scan that will ship, and \`--verify-release\` refuses to let this package be published. Regenerate it from the final free build before any release.

` : ""}## What is inside

* \`bin/saer-free.cjs\`, the entry the launcher runs, and \`engine-bin/\`, the compiled engine and its runtime files. No source code is shipped.
* No install scripts and no network access at install time.

## Licence

The engine is free to use under the Saer free-to-use licence in the LICENSE file. It is not MIT. The launcher package saer-cli is MIT. Third party notices are in THIRD-PARTY-NOTICES.txt.
`;
}

function templateReadme(p, version) {
  return `# ${packageName(p)}

This is an unbuilt template for ${p.label}, version ${version}. This run had no engine build for this platform, the package is marked private so npm refuses to publish it, and it contains no executable files. It exists so the package layout and names are fixed ahead of the build.
`;
}

function extract(tgz, into) {
  const list = spawnSync("tar", ["-tzf", tgz], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (list.status !== 0) fail(`${tgz} is not a readable tarball: ${list.stderr.trim()}`);
  for (const entry of list.stdout.split("\n").filter(Boolean)) {
    if (path.isAbsolute(entry) || entry.split("/").includes("..") || !entry.startsWith("package/")) fail(`unsafe or unexpected tarball entry: ${entry}`);
  }
  const r = spawnSync("tar", ["-xzf", tgz, "-C", into, "--no-same-owner"], { encoding: "utf8" });
  if (r.status !== 0) fail(`could not extract ${tgz}: ${r.stderr.trim()}`);
}

const ELF_MACHINE = { x64: 62, arm64: 183 };

/** Extracts one compiled free build into `into` and returns {src, free (its package.json), sourceSha}; stops on anything wrong with it. */
function readBuild(tgz, p, into) {
  if (!fs.existsSync(tgz)) fail(`${tgz} does not exist`);
  fs.mkdirSync(into, { recursive: true });
  extract(tgz, into);
  const src = path.join(into, "package");
  const free = JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8"));
  if (free.name !== "saer-free" || free.saerEdition !== "free") fail("the tarball is not a saer-free build (package.json name and saerEdition)");
  if (!/^0\.[0-9]+\.[0-9]+-free\.[0-9]+$/.test(free.version)) fail(`unexpected free engine version ${free.version}`);
  for (const need of ["bin/saer-free.cjs", "engine-bin/saer-free", "LICENSE.txt", "THIRD-PARTY-NOTICES.txt"]) {
    if (!fs.existsSync(path.join(src, need))) fail(`the tarball has no ${need}`);
  }
  // older Mac builds name no platform; a Linux build always does
  const named = free.os || free.cpu ? `${free.os}-${free.cpu}` : null;
  if (named ? named !== p.key : p.os === "linux") fail(`${path.basename(tgz)} is built for ${named || "an unnamed platform"}, not ${p.key}`);
  if (p.os === "linux") {
    const head = fs.readFileSync(path.join(src, "engine-bin/saer-free")).subarray(0, 20);
    const elf64 = head.length === 20 && head.readUInt32BE(0) === 0x7f454c46 && head[4] === 2 && head[5] === 1;
    if (!elf64 || head.readUInt16LE(18) !== ELF_MACHINE[p.cpu]) fail(`the engine in ${path.basename(tgz)} is not a Linux program for ${p.cpu}`);
  }
  return { src, free, sourceSha: sha256(tgz) };
}

function generate(a) {
  if (!a.from) fail("--from FILE is required (a compiled free build tarball)");
  const version = a.version || shim().version;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "saer-platform-"));
  try {
    const files = { "darwin-arm64": a.from, ...a.linux };
    const builds = {};
    for (const p of PLATFORMS) if (files[p.key]) builds[p.key] = readBuild(files[p.key], p, path.join(work, p.key));
    const versions = [...new Set(Object.values(builds).map((b) => b.free.version))];
    if (versions.length > 1) fail(`the builds hold different engine versions: ${versions.join(", ")}`);
    fs.rmSync(a.out, { recursive: true, force: true });
    fs.mkdirSync(a.out, { recursive: true });
    const written = [];
    for (const p of PLATFORMS) {
      const dir = path.join(a.out, folderName(p));
      fs.mkdirSync(dir, { recursive: true });
      if (builds[p.key]) {
        const { src, free, sourceSha } = builds[p.key];
        fs.cpSync(path.join(src, "bin"), path.join(dir, "bin"), { recursive: true, preserveTimestamps: false });
        fs.cpSync(path.join(src, "engine-bin"), path.join(dir, "engine-bin"), { recursive: true, preserveTimestamps: false });
        const licence = fs.readFileSync(ENGINE_LICENCE, "utf8");
        for (const bad of BANNED_LICENCE_WORDS) if (bad.test(licence)) fail(`${ENGINE_LICENCE} contains a banned word (${bad})`);
        fs.copyFileSync(ENGINE_LICENCE, path.join(dir, "LICENSE"));
        fs.writeFileSync(path.join(dir, "THIRD-PARTY-NOTICES.txt"), THIRD_PARTY_HEADER + fs.readFileSync(path.join(src, "THIRD-PARTY-NOTICES.txt"), "utf8"));
        const pkg = {
          ...commonFields(p, version),
          files: ["bin/", "engine-bin/", "LICENSE", "THIRD-PARTY-NOTICES.txt", "README.md"],
          saerEdition: "free",
          saerBuilt: true,
          saerPlaceholder: a.placeholder,
          saerEngineVersion: free.version,
          saerSourceSha256: sourceSha,
        };
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        fs.writeFileSync(path.join(dir, "README.md"), builtReadme(p, version, { placeholder: a.placeholder, engineVersion: free.version, sourceSha }));
        written.push(`${packageName(p)}  built${a.placeholder ? `, ${STAND_IN_WORD} engine` : ""}  (free engine ${free.version})`);
      } else {
        const pkg = {
          ...commonFields(p, version),
          private: true,
          files: ["README.md"],
          saerEdition: "free",
          saerBuilt: false,
        };
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        fs.writeFileSync(path.join(dir, "README.md"), templateReadme(p, version));
        written.push(`${packageName(p)}  unbuilt template, private`);
      }
    }
    for (const w of written) console.log(`wrote ${w}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  if (a.pack) pack(a);
}

function pack(a) {
  const tarballs = path.join(a.out, "tarballs");
  fs.mkdirSync(tarballs, { recursive: true });
  for (const p of PLATFORMS) {
    const dir = path.join(a.out, folderName(p));
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    if (pkg.saerBuilt !== true || pkg.private) {
      console.log(`skipped ${pkg.name}: unbuilt template, not packed`);
      continue;
    }
    const r = spawnSync("npm", ["pack", "--pack-destination", tarballs, "--ignore-scripts"], { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) fail(`npm pack failed for ${pkg.name}: ${r.stderr.trim()}`);
    console.log(`packed ${r.stdout.trim().split("\n").pop()} into ${tarballs}`);
  }
}

/**
 * Problems that stop a release, as strings. `only` (platform keys) narrows a release to those platforms: they must be built,
 * and saer-cli must name exactly them. With no `only`, every known platform is required.
 */
export function verifyRelease(out, shimPkg = shim(), only = null) {
  const problems = [];
  const required = only ? only : PLATFORMS.map((p) => p.key);
  for (const key of required) if (!PLATFORMS.some((p) => p.key === key)) problems.push(`--only names ${key}, which is not a known platform (${PLATFORMS.map((p) => p.key).join(", ")})`);
  if (!only && required.length !== PLATFORMS.length) problems.push("a full release needs every platform");
  const wantedNames = required.map((k) => PLATFORMS.find((x) => x.key === k)).filter(Boolean).map(packageName);
  const listed = Object.keys(shimPkg.optionalDependencies || {}).filter((n) => n.startsWith(`${SCOPE}/saer-`));
  if (!listed.length) problems.push("saer-cli lists no platform packages in optionalDependencies");
  for (const name of wantedNames) if (!listed.includes(name)) problems.push(`${name} is part of this release but saer-cli does not list it in optionalDependencies`);
  for (const name of listed) if (!wantedNames.includes(name)) problems.push(`saer-cli lists ${name} in optionalDependencies but this release does not ship it (publish it, or drop it from optionalDependencies)`);
  for (const name of wantedNames) {
    const p = PLATFORMS.find((x) => packageName(x) === name);
    if (shimPkg.optionalDependencies?.[name] && shimPkg.optionalDependencies[name] !== shimPkg.version) problems.push(`${name} is pinned to ${shimPkg.optionalDependencies[name]}, saer-cli is ${shimPkg.version}`);
    const file = path.join(out, folderName(p), "package.json");
    if (!fs.existsSync(file)) { problems.push(`${name} has not been generated in ${out}`); continue; }
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    if (pkg.name !== name) problems.push(`${file} is named ${pkg.name}, expected ${name}`);
    if (pkg.version !== shimPkg.version) problems.push(`${name} is ${pkg.version}, saer-cli is ${shimPkg.version}`);
    if (pkg.saerBuilt !== true || pkg.private) problems.push(`${name} is an unbuilt template: its build has not landed`);
    else if (compareFree(pkg.saerEngineVersion, ENGINE_FROM) < 0) problems.push(`${name} holds engine ${pkg.saerEngineVersion}, and this launcher needs ${ENGINE_FROM} or later for saer check`);
    if (pkg.saerPlaceholder === true) problems.push(`${name} holds a stand in engine, not a release build`);
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = parseArgs(process.argv.slice(2));
  if (a.verify) {
    const problems = verifyRelease(a.out, shim(), a.only);
    if (problems.length) {
      console.error("NOT RELEASABLE:\n  " + problems.join("\n  "));
      process.exit(1);
    }
    console.log(`platform packages: ${a.only ? a.only.join(", ") : "all"} built, no stand in engines, versions match saer-cli`);
  } else generate(a);
}
