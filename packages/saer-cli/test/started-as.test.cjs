// How this person started Saer, passed on to the engine so its next steps can be copied; what whoami says; the engine's exit code 2 for a
// folder with no front-end files, its errors as JSON, and its own way to stop a write.
//
//   ESBUILD=/path/to/esbuild node --test test/started-as.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const { inTerminal, noTerminal } = require("./support/terminal.cjs");
const engine = require("./support/fix-engine.cjs");
const commands = require("../src/installer/commands.cjs");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the launcher runs only on macOS with Apple Silicon";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-started-as-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const KEY = `saer-${process.platform}-${process.arch}`;

/** The launcher and the free engine installed under `root`/node_modules the way npm does it. */
function install(root, version = "0.2.0-free.11") {
  const at = (...p) => path.join(root, "node_modules", ...p);
  fs.mkdirSync(at("saer-cli/dist"), { recursive: true });
  fs.copyFileSync(DEV, at("saer-cli/dist/saer.cjs"));
  const pkg = at("@lunar-computing", KEY);
  for (const [name, [text, mode]] of Object.entries({ ...engine.files, "engine-bin/saer-free": ["#!/bin/sh\nexit 0\n", 0o755] })) {
    fs.mkdirSync(path.dirname(path.join(pkg, name)), { recursive: true });
    fs.writeFileSync(path.join(pkg, name), text, { mode });
  }
  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: `@lunar-computing/${KEY}`, version: "0.0.1", saerEdition: "free", saerBuilt: true, saerEngineVersion: version }));
  return at("saer-cli/dist/saer.cjs");
}

/** A project with the launcher started as `form`: "npx", "project" or "global". */
async function started(form, fn, version) {
  const w = await world({ launcher: DEV });
  try {
    const root = form === "project" ? w.proj : path.join(w.dir, form === "npx" ? "npm/_npx/0123456789abcdef" : "prefix/lib");
    fs.mkdirSync(root, { recursive: true });
    w.launcher = install(root, version);
    w.seen = path.join(w.dir, "env.log");
    w.env2 = () => fs.readFileSync(w.seen, "utf8").trim().split("\n");
    w.go = (args, o = {}) => w.run(args, { ...o, command: [process.execPath, w.launcher], extra: { FIX_ENV: w.seen, SAER_NO_TELEMETRY: "1", ...o.extra } });
    for (const f of ["a.css", "b.css"]) fs.writeFileSync(path.join(w.proj, f), "red");
    await fn(w);
  } finally { await w.close(); }
}
const FORMS = [["npx", "npx saer-cli@latest"], ["project", "npx saer-cli"], ["global", "saer"]];

test("the engine and the launcher's own messages use the command this person can type; never npx saer", { skip, timeout: 90000 }, async () => {
  for (const [form, command] of FORMS) {
    await started(form, async (w) => {
      await w.go(["scan"]);
      await w.go(["fix"]);
      assert.deepEqual(w.env2(), [`${command}|`, `${command}|`], "no terminal is claimed when there is none");
      const sub = path.join(w.proj, "packages/app");
      fs.mkdirSync(sub, { recursive: true });
      await w.go(["fix"], { cwd: sub });
      assert.equal(w.env2()[2], `${command}|`, "also from a folder inside the project");
      const all = [await w.go(["scna"]), await w.go(["scan", "--full"]), await w.go(["agent", "claude"]), await w.go(["whoami"]), await w.go(["--help"]), await w.go(["fix", "--help"]), await w.go([])]
        .map((r) => r.stdout + r.stderr);
      assert.ok(all[0].includes(`Did you mean ${command} scan?`));
      for (const i of [1, 2, 3]) assert.ok(all[i].includes(`${command} login`), all[i]);
      for (const i of [4, 5]) assert.equal(all[i].startsWith(`Type ${command} where this page says saer.`), command !== "saer");
      assert.doesNotMatch(all.join("\n"), /npx saer(?!-cli)/);
    });
  }
});

test("typed: a different copy in the project does not count, and only a known form is taken from the workspace", { skip }, () => {
  const root = fs.mkdtempSync(path.join(TMP, "typed-"));
  const mine = install(path.join(root, "prefix/lib"));
  const other = install(path.join(root, "app"));
  assert.equal(commands.typed(mine, path.join(root, "app"), {}), "saer");
  assert.equal(commands.typed(other, path.join(root, "app"), {}), "npx saer-cli");
  assert.equal(commands.typed(other, root, {}), "saer");
  assert.equal(commands.typed(mine, root, { SAER_COMMAND: "npx saer-cli@latest" }), "npx saer-cli@latest");
  assert.equal(commands.typed(mine, root, { SAER_COMMAND: "rm -rf" }), "saer");
  assert.equal(commands.say("Run saer login. saer-cli and the saer command stay.", "npx saer-cli"), "Run npx saer-cli login. saer-cli and the saer command stay.");
});

test("in a terminal the engine is told that a person reads it, also for /fix in the workspace; not under --json", { skip: skip || noTerminal, timeout: 60000 }, async () => {
  await started("npx", async (w) => {
    const extra = { FIX_ENV: w.seen, SAER_NO_TELEMETRY: "1" };
    await inTerminal(w, w.launcher, ["fix"], extra);
    await w.go(["fix", "--json"], { extra: { SAER_STDOUT_TTY: "1" } });
    assert.deepEqual(w.env2(), ["npx saer-cli@latest|1", "npx saer-cli@latest|"]);
    await inTerminal(w, w.launcher, [], extra, 'expect "\u203a"\nsend "/fix\\r"\nexpect "Apply exactly these changes?"\nsend "n\\r"\nexpect "\u203a"\nsend "/exit\\r"\nexpect eof');
    assert.equal(w.env2()[2], "npx saer-cli@latest|1");
  });
});

test("whoami: signed out, on the Free plan and in a trial, in words and within 80 columns", { skip, timeout: 60000 }, async () => {
  await started("global", async (w) => {
    const out = await w.go(["whoami"]);
    assert.equal(out.code, 0);
    assert.match(out.stdout, /^Not signed in\.\n\nFree with no sign-in: saer scan, its report, saer check and saer fix\.\n/);
    assert.match(out.stdout, /\n {2}saer login\n$/);
    w.signIn();
    const trial = await w.go(["whoami"]);
    assert.match(trial.stdout, /^Signed in\. Your (trial|paid access) runs until \d{4}-\d\d-\d\d\./);
    for (const r of [out, trial]) {
      assert.doesNotMatch(r.stdout, /Features:|scan\.full|agents\.local|report\.export/);
      assert.ok(Math.max(...r.stdout.split("\n").map((l) => l.length)) <= 80);
    }
  });
});

test("a scan that found no front-end files keeps exit 2 and its JSON, and is not counted as a use", { skip: skip || noTerminal, timeout: 60000 }, async () => {
  const nothing = { access: "free", schema: 2, scan: { filesRead: 0 }, coverage: { status: "LIMITED" }, counts: { findings: 0 }, topFindings: [] };
  await started("global", async (w) => {
    const r = await w.go(["scan", "--json"], { extra: { SCAN_ANSWER: JSON.stringify([2, nothing]) } });
    assert.equal(r.code, 2);
    assert.deepEqual(JSON.parse(r.stdout), { ...nothing, edition: "free", editionReason: "signed-out" });
    fs.mkdirSync(path.join(w.proj, ".saer"));
    const file = path.join(w.proj, ".saer/summary.json");
    for (const [summary, counted] of [[nothing, false], [{ ...nothing, scan: { filesRead: 3 } }, true]]) {
      fs.writeFileSync(file, JSON.stringify(summary));
      // a real scan writes this after it starts; written here before it, a slow start would make it look like an older scan's
      fs.utimesSync(file, new Date(), new Date(Date.now() + 60000));
      const before = w.server.requests.length;
      await inTerminal(w, w.launcher, ["scan"], { SCAN_ANSWER: JSON.stringify([counted ? 0 : 2, summary]) });
      assert.equal(w.server.requests.slice(before).some((q) => q.path === "/api/telemetry"), counted);
    }
  });
});

test("the engine's own errors come through as one JSON object with its reason and exit code", { skip }, async () => {
  await started("global", async (w) => {
    const failed = { access: "free", status: "FAILED", reason: "NO_SUCH_FOLDER", message: "There is no folder at app." };
    const r = await w.go(["scan", "app", "--json"], { extra: { SCAN_ANSWER: JSON.stringify([1, failed]) } });
    assert.equal(r.code, 1);
    assert.deepEqual(JSON.parse(r.stdout), { ...failed, edition: "free", editionReason: "signed-out" });
  });
});

test("stopping an engine that finishes by itself: told at once, so the write is kept and the scan after it is not waited for", { skip, timeout: 60000 }, async () => {
  const until = async (check) => { for (let i = 0; i < 400 && !check(); i++) await new Promise((r) => setTimeout(r, 25)); };
  await started("global", async (w) => {
    const css = () => ["a.css", "b.css"].map((f) => fs.readFileSync(path.join(w.proj, f), "utf8"));
    const reading = path.join(w.dir, "reading");
    const early = await w.go(["fix", "--write", "--json"], { extra: { FIX_FINISHES: "1", FIX_READING: reading, FIX_SLOW_READ: "9000" },
      started: (child) => until(() => fs.existsSync(reading)).then(() => child.kill("SIGINT")) });
    assert.equal(early.code, 130);
    assert.deepEqual([JSON.parse(early.stdout).status, css()], ["CANCELLED", ["red", "red"]]);
    const began = Date.now();
    const r = await w.go(["fix", "--write", "--json"], { extra: { FIX_FINISHES: "1", FIX_SLOW_WRITE: "500", FIX_SLOW_RESCAN: "15000" },
      started: (child) => until(() => css().includes("blue")).then(() => child.kill("SIGINT")) });
    assert.equal(r.code, 130);
    assert.deepEqual([JSON.parse(r.stdout).status, JSON.parse(r.stdout).rescan.status, css()], ["APPLIED", "STOPPED", ["blue", "blue"]]);
    assert.ok(Date.now() - began < 12000, "the scan after the write was not waited for");
  });
});
