// `saer fix` with no sign-in: the free engine runs it, nothing is asked, stdout holds only the result, and an interrupted write
// is never left half done. Also what a signed-in person gets, an engine that is too old, and /fix in the workspace.
//
//   ESBUILD=/path/to/esbuild node --test test/free-fix.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { createHash } = require("crypto");
const { world, esbuild, buildDev, pkgDir } = require("./support/world.cjs");
const engine = require("./support/fix-engine.cjs");
const fix = require("../src/installer/fix.cjs");
const account = require("../src/bin/account.js");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the launcher runs only on macOS with Apple Silicon";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-free-fix-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const FULL = `#!/usr/bin/env node
console.log(JSON.stringify({ status: "PREVIEW", sourceWritten: false, message: "FULL ENGINE", args: process.argv.slice(2) }));
`;
const SIGN_IN = /sign.?in|log.?in|account|trial|premium|ACCESS REQUIRED/i;
const NOTE = /The full engine is missing or its files changed, so this is the free engine's fix\. Run saer login to install the full engine again\./;
const ID = "0123456789abcdef".repeat(2);

async function project(options, fn) {
  const w = await world({ launcher: DEV, freeFiles: engine.files, fullStub: FULL, ...options });
  w.log = path.join(w.dir, "engine.log");
  const run = w.run;
  w.run = (args, o = {}) => run(args, { ...o, extra: { FIX_LOG: w.log, ...o.extra } });
  w.calls = () => (fs.existsSync(w.log) ? fs.readFileSync(w.log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  w.css = () => ["a.css", "b.css"].map((f) => fs.readFileSync(path.join(w.proj, f), "utf8"));
  for (const f of ["a.css", "b.css"]) fs.writeFileSync(path.join(w.proj, f), "red");
  try { await fn(w); } finally { await w.close(); }
}
const until = async (check) => { for (let i = 0; i < 400 && !check(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(check(), "timed out"); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("signed out: every free option reaches the free engine, with no question, no sign-in text and no request but the engine's download", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    const cases = [[], ["--suggestions"], ["--diff"], ["--px-to-rem"], ["--changed", "--base", "main"], ["--file", "a.css"], ["--matches"], ["--json"],
      ["--write", "--branch", "tidy", "--matches"], ["--restore", ID], ["--restore", ID, "--apply", "--reviewed", "b".repeat(64)]];
    for (const options of cases) {
      const r = await w.run(["fix", ...options]);
      assert.equal(r.code, 0, options.join(" ") + ": " + r.stdout + r.stderr);
      assert.doesNotMatch(r.stdout + r.stderr, SIGN_IN, options.join(" "));
      const got = w.calls().at(-1);
      assert.deepEqual(got.filter((a, i) => a !== "--json" && a !== "--text" && got[i - 1] !== "--text"), ["fix", ...options.filter((a) => a !== "--json")]);
    }
    assert.deepEqual(w.css(), ["red", "red"], "written, then restored");
    assert.deepEqual([...new Set(w.server.paths())].sort(), ["/api/install/free/manifest", "/api/install/free/package", "/api/telemetry"]);
    assert.ok(w.server.requests.every((r) => !r.bearer));
    assert.equal(w.server.paths().filter((p) => p === "/api/install/free/manifest").length, 1, "downloaded once, then offline");
  });
});

test("signed out with the engine npm installed: nothing is asked for but the anonymous count, and not that when it is off", { skip, timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(TMP, "bundled-"));
  const launcher = buildDev(path.join(dir, "saer.cjs"));
  const pkg = path.join(dir, "node_modules/@lunar-computing/saer-darwin-arm64");
  const files = { ...engine.files, "engine-bin/saer-free": ["#!/bin/sh\n", 0o755],
    "package.json": [JSON.stringify({ name: "@lunar-computing/saer-darwin-arm64", saerEdition: "free", saerBuilt: true, saerEngineVersion: "0.2.0-free.99" }), 0o644] };
  for (const [name, [text, mode]] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(pkg, name)), { recursive: true });
    fs.writeFileSync(path.join(pkg, name), text, { mode });
  }
  await project({ launcher }, async (w) => {
    const r = await w.run(["fix", "--write"], { extra: { DO_NOT_TRACK: "1" } });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(w.css(), ["blue", "blue"]);
    assert.deepEqual(w.server.requests, []);
    assert.deepEqual(w.tree(), [], "nothing is written in the home folder");
    assert.equal((await w.run(["fix"])).code, 0);
    assert.ok(w.server.requests.length && w.server.requests.every((q) => q.path === "/api/telemetry" && !q.bearer && Object.keys(q.body).join() === "event"));
    assert.ok(w.tree().every((f) => /^\.local\/(share\/(saer\/(telemetry\.json)?)?)?$/.test(f)), w.tree().join(", "));
  });
});

test("--json: stdout is one JSON object, also on the run that downloads the engine and when it cannot", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    const r = await w.run(["fix", "--json"]);
    assert.equal(JSON.parse(r.stdout).status, "PREVIEW");
    assert.match(r.stderr, /free engine/);
    assert.doesNotMatch(r.stderr, SIGN_IN);
  });
  await project({}, async (w) => {
    const r = await w.run(["fix", "--json"], { extra: { SAER_DEV_AUTH_URL: "http://127.0.0.1:9" } });
    assert.equal(r.code, 1);
    const data = JSON.parse(r.stdout);
    assert.deepEqual([data.status, data.sourceWritten], ["REFUSED", false]);
    assert.match(data.message, /Connect to the internet to download the free engine once/);
  });
});

test("exit codes: 0 for a preview, a write and nothing to fix; 1 for a refusal; 2 for an option the engine does not know", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    assert.equal((await w.run(["fix"])).code, 0);
    assert.equal((await w.run(["fix", "--apply", "--reviewed", "c".repeat(64)])).code, 1);
    assert.equal((await w.run(["fix", "--reviewed"])).code, 1);
    const typo = await w.run(["fix", "--wriet"]);
    assert.equal(typo.code, 2);
    assert.match(typo.stdout, /unrecognized arguments: --wriet\. Nothing was written\./);
    assert.doesNotMatch(typo.stdout, /may have changed/);
    assert.equal((await w.run(["fix", "--write"])).code, 0);
    const again = await w.run(["fix", "--write", "--json"]);
    assert.deepEqual([again.code, JSON.parse(again.stdout).status], [0, "NO_SAFE_FIXES"]);
  });
});

test("signed in with the full engine: that engine runs it, as before", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    await w.run(["login", "--no-browser"]);
    const r = await w.run(["fix", "--file", "a.css"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /FULL ENGINE/);
    assert.deepEqual(w.calls(), [], "the free engine did not run");
    // signed out again, with the full engine still on disk, it is the free engine's
    fs.rmSync(path.join(w.home, ".config/saer/session.json"));
    const out = await w.run(["fix"]);
    assert.equal(out.code, 0, out.stderr);
    assert.doesNotMatch(out.stdout + out.stderr, /FULL ENGINE/);
    assert.equal(w.calls().length, 1);
  });
});

test("signed in with the full engine missing or altered: says so, and the free fix still runs", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    w.signIn();
    const missing = await w.run(["fix", "--json"]);
    assert.match(missing.stderr, NOTE);
    assert.equal(JSON.parse(missing.stdout).status, "PREVIEW");
    await w.run(["login", "--no-browser"]);
    assert.match((await w.run(["fix"])).stdout, /FULL ENGINE/, "saer login installs it again");
    const file = w.tree().find((f) => /^\.local\/share\/saer\/releases\/.*\/package\/bin\/saer\.js$/.test(f));
    fs.appendFileSync(path.join(w.home, file), "\n// altered\n");
    const altered = await w.run(["fix", "--write"]);
    assert.equal(altered.code, 0, altered.stderr);
    assert.match(altered.stderr, NOTE);
    assert.deepEqual(w.css(), ["blue", "blue"]);
  });
});

test("a free engine from before saer fix gets an update message, not a crash or a sign-in", { skip, timeout: 60000 }, async () => {
  const old = 'console.error("The free engine supports the free scan only. Use saer login for full access."); process.exit(3);\n';
  await project({ freeFiles: { "bin/saer-free.cjs": [old, 0o644] } }, async (w) => {
    const r = await w.run(["fix", "--write"]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /older than saer fix\. Update it with saer update, or npm install -g saer-cli@latest/);
    assert.doesNotMatch(r.stdout + r.stderr, SIGN_IN);
    assert.deepEqual(Object.entries(JSON.parse((await w.run(["fix", "--json"])).stdout)).find(([k]) => k === "sourceWritten"), ["sourceWritten", false]);
  });
});

test("Ctrl-C while it reads: it stops at once, nothing is written then or later, exit 130 (143 for SIGTERM)", { skip, timeout: 60000 }, async () => {
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    await project({}, async (w) => {
      const reading = path.join(w.dir, "reading");
      const began = Date.now();
      const r = await w.run(["fix", "--write", "--json"], { extra: { FIX_READING: reading, FIX_SLOW_READ: "15000" },
        started: (child) => until(() => fs.existsSync(reading)).then(() => child.kill(signal)) });
      assert.equal(r.code, code);
      assert.ok(Date.now() - began < 12000, "it did not wait for the engine to finish");
      assert.deepEqual([JSON.parse(r.stdout).status, JSON.parse(r.stdout).sourceWritten], ["CANCELLED", false]);
      assert.deepEqual(w.css(), ["red", "red"]);
      const left = spawnSync("/bin/ps", ["-axo", "command"], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.includes(w.dir) && l.includes("engine.cjs"));
      assert.deepEqual(left, [], "no engine is left running");
    });
  }
});

test("Ctrl-C while it writes: the write finishes, so both files are changed, and the exit code still says it was stopped", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    const r = await w.run(["fix", "--write", "--json"], { extra: { FIX_SLOW_WRITE: "700" },
      started: (child) => until(() => w.css().includes("blue")).then(() => child.kill("SIGINT")) });
    assert.equal(r.code, 130);
    assert.equal(JSON.parse(r.stdout).status, "APPLIED");
    assert.match(r.stderr, /It will finish this write, so nothing is left half done/);
    assert.deepEqual(w.css(), ["blue", "blue"]);
  });
});

test("an engine that dies between two files: the first gets its original contents back", { skip, timeout: 60000 }, async () => {
  await project({}, async (w) => {
    const r = await w.run(["fix", "--write", "--json"], { extra: { FIX_DIE: "1" } });
    assert.equal(r.code, 1);
    assert.deepEqual([JSON.parse(r.stdout).status, JSON.parse(r.stdout).sourceWritten], ["FAILED", false]);
    assert.match(JSON.parse(r.stdout).message, /have their original contents back/);
    assert.deepEqual(w.css(), ["red", "red"]);
  });
});

test("settle: a file edited since is never overwritten, and a finished write is left alone", () => {
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  const make = (contents) => {
    const root = fs.mkdtempSync(path.join(TMP, "settle-"));
    const dir = path.join(root, ".saer/fix-backups", ID);
    fs.mkdirSync(dir, { recursive: true });
    const names = ["a.css", "b.css"];
    names.forEach((f, i) => { fs.writeFileSync(path.join(root, f), contents[i]); fs.writeFileSync(path.join(dir, `before-${i + 1}.bin`), "red"); });
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ files: names.map((relative, i) => ({ n: i + 1, relative, beforeSHA: sha("red"), afterSHA: sha("blue"), mode: 0o644 })) }));
    return [fix.settle({ root, id: ID }), ...names.map((f) => fs.readFileSync(path.join(root, f), "utf8"))];
  };
  assert.deepEqual(make(["red", "red"]), ["none", "red", "red"]);
  assert.deepEqual(make(["blue", "blue"]), ["all", "blue", "blue"]);
  assert.deepEqual(make(["blue", "red"]), ["undone", "red", "red"]);
  assert.deepEqual(make(["blue", "mine"]), ["partial", "red", "mine"]);
});

test("the workspace: a signed-out person previews, declines, applies and undoes free fixes with /fix and /undo", { skip: skip || (fs.existsSync("/usr/bin/expect") ? false : "no expect"), timeout: 90000 }, async () => {
  await project({}, async (w) => {
    await w.run(["fix"], { extra: { DO_NOT_TRACK: "1" } }); // the engine is there, as after an install, and nothing counted yet
    const before = w.server.requests.length;
    const script = path.join(w.dir, "session.exp");
    const ready = 'expect "\u203a"';
    fs.writeFileSync(script, `set timeout 20
proc die {} { puts "TIMED OUT"; exit 9 }
spawn ${process.execPath} ${DEV}
expect_after timeout die eof die
${ready}
send "/fix\\r"
expect "Apply exactly these changes?"
send "d\\r"
expect "+blue"
expect "Apply exactly these changes?"
send "n\\r"
expect "No source changes were requested"
${ready}
send "/fix\\r"
expect "Apply exactly these changes?"
send "y\\r"
expect "/undo ${ID}"
${ready}
send "/undo ${ID}\\r"
expect "Restore exactly these changes?"
send "y\\r"
expect "Next: inspect"
${ready}
send "/exit\\r"
expect "Your work stays here"
exit 0
`);
    const r = await w.run([], { command: ["/usr/bin/expect", script], extra: { TERM: "xterm-256color" } });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const plain = r.stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    assert.match(plain, /Improve\s+\/fix/, "the signed-out welcome offers it");
    assert.match(plain, /TEXT colour/, "the engine's own lines are shown");
    assert.match(plain, /then \/scan\./, "the next step is one a signed-out person has");
    const applied = w.calls().filter((a) => a.includes("--apply"));
    assert.deepEqual(applied.map((a) => a.includes("--restore")), [false, true], "nothing was applied when the answer was no");
    assert.deepEqual(w.css(), ["red", "red"]);
    const sent = w.server.requests.slice(before);
    assert.deepEqual(sent.map((r) => r.path + " " + JSON.stringify(r.body)).sort(),
      ["fix_applied_first", "free_scan_day", "free_scan_first", "free_use_week"].map((event) => `/api/telemetry {"event":"${event}"}`), "no request but the anonymous counts");
  });
});

test("help, whoami and the gates say what is free and what signing in adds, with no trial or preview wording", { skip, timeout: 60000 }, async () => {
  assert.match(account.FREE_LINE, /no sign-in: saer scan, its report, saer check and saer fix/);
  for (const what of [/which findings to act on first/, /component checks/, /agent tools/, /saer ci/]) assert.match(account.SIGN_IN_ADDS, what);
  await project({}, async (w) => {
    const help = await w.run(["--help"]);
    const [free, paid] = help.stdout.split("With an account");
    assert.match(free, /Free, no account\n +saer scan.*\n +saer fix.*\n +saer check.*\n +saer init/);
    for (const c of ["saer scan --full", "saer agent", "saer ci --base"]) assert.ok(paid.includes(c) && !free.includes(c), c);
    assert.ok((await w.run(["whoami"])).stdout.includes(account.FREE_LINE));
    const fixHelp = await w.run(["fix", "--help"]);
    assert.match(fixHelp.stdout, /Free, with no sign-in, and it\nworks offline/);
    for (const flag of ["--write", "--branch", "--restore", "--suggestions", "--matches", "--json", "--diff"]) assert.ok(fixHelp.stdout.includes(flag), flag);
  });
  const shipped = [path.join(pkgDir, "README.md"), path.resolve(pkgDir, "../../README.md"), DEV].map((f) => fs.readFileSync(f, "utf8")).join("\n");
  assert.doesNotMatch(shipped, /colour preview|free preview|free trial|npx saer(?!-cli\b)|scan --free/i);
});
