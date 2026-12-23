// A throwaway machine for one test file: a HOME, a project folder, a stand-in saer.app and the DEV build of the launcher.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { tgz } = require("./tgz.cjs");
const standIn = require("./stand-in-server.cjs");

const pkgDir = path.resolve(__dirname, "../..");
const FREE_VERSION = "0.2.0-free.7";
const FULL_VERSION = "0.2.0-beta.8-test.1";
const SESSION = "existing-session-token-0123456789";

/** The esbuild binary the build needs, or null (the tests that need a build are then skipped and say why). */
function esbuild() {
  const candidates = [process.env.ESBUILD, path.join(pkgDir, "node_modules/.bin/esbuild")].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

function buildDev(out) {
  execFileSync(process.execPath, [path.join(pkgDir, "scripts/build.mjs"), "--dev", "--out", out], { env: { ...process.env, ESBUILD: esbuild() }, stdio: "pipe" });
  return out;
}

// The stand-in packages. The free "engine" echoes its arguments (and writes a summary when FAKE_FREE_SUMMARY is set);
// the full one answers --version and scans. Neither contains anything of the real engine.
const FREE_STUB = `const fs = require("fs");
console.log("FREE " + process.argv.slice(2).join(" "));
if (process.env.FAKE_FREE_SUMMARY !== undefined) { fs.mkdirSync(".saer", { recursive: true }); fs.writeFileSync(".saer/summary.json", process.env.FAKE_FREE_SUMMARY); process.exitCode = 2; }
`;
const FULL_STUB = `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === "--version") { console.log(${JSON.stringify(FULL_VERSION)}); process.exit(0); }
console.log("FULL " + a.join(" "));
`;

function packages({ freeFiles = {}, fullStub = FULL_STUB, freeVersion = FREE_VERSION } = {}) {
  return {
    freeTgz: tgz({
      "package.json": [JSON.stringify({ name: "saer-free", version: freeVersion, saerEdition: "free" }), 0o644],
      "bin/saer-free.cjs": [FREE_STUB, 0o644],
      "engine-bin/saer-free": ["#!/bin/sh\nexit 0\n# stand-in\n", 0o755],
      ...freeFiles,
    }),
    fullTgz: tgz({
      "package.json": [JSON.stringify({ name: "saer-cli", version: FULL_VERSION }), 0o644],
      "bin/saer.js": [fullStub, 0o755],
      "engine-bin/saer-engine": ["#!/bin/sh\nexit 0\n# stand-in\n", 0o755],
    }),
  };
}

async function world({ launcher, tamper, node = process.execPath, freeFiles, fullStub, freeVersion = FREE_VERSION } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-npm-test-")));
  const home = path.join(dir, "home");
  const proj = path.join(dir, "proj");
  fs.mkdirSync(home);
  fs.mkdirSync(proj);
  const server = await standIn.start({ ...packages({ freeFiles, fullStub, freeVersion }), fullStub: fullStub || FULL_STUB, freeVersion, fullVersion: FULL_VERSION, sessions: [SESSION], tamper });
  const env = (extra = {}) => ({
    HOME: home, PATH: `${path.dirname(node)}:/usr/bin:/bin`, SHELL: "/bin/zsh", TMPDIR: dir, LANG: "en_GB.UTF-8",
    SAER_DEV_AUTH_URL: server.url, SAER_DEV_ACCESS_PUBLIC_KEY: server.publicKeyPem, ...extra,
  });
  /** Runs `node launcher ...args` (or `command` when given) and resolves {code, stdout, stderr}. */
  const run = (args, { extra = {}, cwd = proj, command, nodeArgs = [], input, started } = {}) => new Promise((resolve, reject) => {
    const [cmd, ...pre] = command || [node, ...nodeArgs, launcher];
    const child = spawn(cmd, [...pre, ...args], { cwd, env: env(extra), stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input || "");
    if (started) started(child);
  });
  /** Every path under `root`, relative and sorted, folders ending in "/". */
  const tree = (root = home) => {
    const out = [];
    const walk = (d) => {
      for (const name of fs.readdirSync(d)) {
        const p = path.join(d, name);
        const st = fs.lstatSync(p);
        out.push(path.relative(root, p) + (st.isDirectory() ? "/" : ""));
        if (st.isDirectory()) walk(p);
      }
    };
    walk(root);
    return out.sort();
  };
  const signIn = () => {
    const file = path.join(home, ".config/saer/session.json");
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify({ token: SESSION }), { mode: 0o600 });
  };
  return { dir, home, proj, server, env, run, tree, signIn, close: async () => { await server.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

module.exports = { world, esbuild, buildDev, pkgDir, FREE_VERSION, FULL_VERSION, SESSION };
