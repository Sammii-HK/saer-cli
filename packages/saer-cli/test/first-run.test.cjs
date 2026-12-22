// What a brand new person, a script and a coding agent meet first: help, a mistyped command, `saer` with nobody at the keyboard,
// clean output, nothing that opens by itself, and one plain sentence where Saer cannot run.
//
//   ESBUILD=/path/to/esbuild node --test test/first-run.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const commands = require("../src/installer/commands.cjs");
const { commandFor } = require("../src/installer/interactive.cjs");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the launcher runs only on macOS with Apple Silicon";
const terminal = skip || (fs.existsSync("/usr/bin/expect") ? false : "no expect");
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-first-run-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const SIGN_IN = /sign.?in|log.?in|trial/i;
const ESC = /\x1b/;
const widest = (text) => Math.max(...text.split("\n").map((l) => Array.from(l).length));

async function fresh(options, fn) {
  const w = await world({ launcher: DEV, ...options });
  try { await fn(w); } finally { await w.close(); }
}

/** A world whose `open` and `xdg-open` only write down that they were called. */
async function withOpeners(fn) {
  await fresh({}, async (w) => {
    const bin = path.join(w.dir, "fakebin");
    const log = path.join(w.dir, "opened.log");
    fs.mkdirSync(bin);
    for (const name of ["open", "xdg-open"]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $@" >> "${log}"\n`, { mode: 0o755 });
    await fn(w, { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, TERM: "xterm-256color" }, () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : ""));
  });
}

/** Runs the launcher in a real terminal of `columns` columns; `steps` are expect lines. */
async function inTerminal(w, args, extra, steps, columns = 80) {
  const script = path.join(w.dir, "session.exp");
  fs.writeFileSync(script, `set timeout 20
set stty_init "rows 30 columns ${columns}"
spawn ${process.execPath} ${DEV} ${args.join(" ")}
expect_after timeout {exit 9}
${steps}
`);
  const r = await w.run([], { command: ["/usr/bin/expect", script], extra });
  return { ...r, plain: r.stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "") };
}

test("a mistyped or unknown command: says so, suggests the nearest one, exit 2, and never a sign-in or a download", { skip }, async () => {
  await fresh({}, async (w) => {
    for (const [word, near] of [["scna", "scan"], ["scann", "scan"], ["fxi", "fix"], ["logn", "login"], ["SCAN", "scan"], ["wat", null], ["constructor", null], ["--sacn", "scan"]]) {
      const r = await w.run([word]);
      assert.equal(r.code, 2, word);
      assert.equal(r.stdout, "");
      assert.match(r.stderr, new RegExp(`"${word}" is not a Saer command\\.`));
      assert.match(r.stderr, /saer --help/);
      if (near) assert.match(r.stderr, new RegExp(`Did you mean saer ${near}\\?`));
      else assert.doesNotMatch(r.stderr, /Did you mean/, word);
      if (near !== "login") assert.doesNotMatch(r.stderr, SIGN_IN, word);
      assert.doesNotMatch(r.stderr, /not installed|files changed/);
    }
    assert.deepEqual(w.server.requests, []);
  });
});

test("saer with no terminal, or in CI: a short start, not the slash commands; exit 0, no request, no colour codes", { skip }, async () => {
  await fresh({}, async (w) => {
    for (const extra of [{}, { CI: "true" }, { NO_COLOR: "1" }]) {
      const r = await w.run([], { extra });
      assert.equal(r.code, 0);
      assert.match(r.stdout, /saer scan .*\n.*saer fix /);
      assert.doesNotMatch(r.stdout, /needs a terminal|\/overview|\/scan/);
      assert.doesNotMatch(r.stdout, SIGN_IN);
      assert.doesNotMatch(r.stdout, ESC);
      assert.ok(r.stdout.trim().split("\n").length <= 10 && widest(r.stdout) <= 60, r.stdout);
    }
    assert.deepEqual(w.server.requests, []);
  });
  // someone who used npx has no `saer` on the PATH, so they are shown what they can type
  assert.match(commands.start("npx saer-cli@latest"), /npx saer-cli@latest scan .*\n +npx saer-cli@latest fix /);
});

test("help: two groups on one screen of 60 columns; a page for every command, signed out, that runs nothing", { skip, timeout: 60000 }, async () => {
  await fresh({}, async (w) => {
    const help = await w.run(["--help"]);
    assert.match(help.stdout, /Free, no account\n[\s\S]*With an account\n/);
    assert.ok(help.stdout.trim().split("\n").length <= 28, "one screen");
    assert.ok(widest(help.stdout) <= 60, `${widest(help.stdout)} columns`);
    assert.doesNotMatch(help.stdout, /--free/);
    assert.equal((await w.run(["help"])).stdout, help.stdout);
    for (const name of commands.COMMANDS.filter((c) => !["help", "version", "self-install"].includes(c))) {
      const r = await w.run([name, "--help"]);
      assert.equal(r.code, 0, name + ": " + r.stderr);
      assert.match(r.stdout, /saer/, name);
      assert.equal(r.stderr, "", name);
    }
    for (const args of [["agent", "claude", "--help"], ["ci", "connect", "--help"]]) assert.equal((await w.run(args)).code, 0, args.join(" "));
    const scan = (await w.run(["scan", "--help"])).stdout;
    for (const s of ["--json", "--output", "--open", "Exit codes", "Nothing opens unless you ask"]) assert.ok(scan.includes(s), s);
    assert.ok(!scan.includes("--free") && widest(scan) <= 60);
    const fix = (await w.run(["fix", "--help"])).stdout;
    assert.ok(fix.includes("Exit codes") && widest(fix) <= 60, `${widest(fix)} columns`);
    assert.deepEqual(w.server.requests, [], "help downloads nothing");
    assert.deepEqual(w.tree(), []);
    w.signIn();
    await w.run(["logout", "--help"]);
    assert.ok(w.tree().includes(".config/saer/session.json"), "asking for help does not sign anyone out");
  });
});

test("saer scan alone is the free scan signed out; --free still works and is in no message", { skip, timeout: 60000 }, async () => {
  await fresh({}, async (w) => {
    const plain = await w.run(["scan"]);
    const old = await w.run(["scan", "--free"]);
    assert.deepEqual([plain.code, old.code], [0, 0]);
    assert.match(plain.stdout, /FREE scan --free/);
    assert.match(old.stdout, /FREE scan --free/);
    for (const args of [["init"], ["agent", "claude"], ["mcp", "."], ["scan", "--full"], ["ci", "--base", "main"], ["whoami"], ["--help"]]) {
      const r = await w.run(args);
      assert.doesNotMatch(r.stdout + r.stderr, /--free/, args.join(" "));
    }
  });
  assert.deepEqual(commandFor("/scan", { full: false }).args, ["scan", "--free"]);
  assert.deepEqual(commandFor("/scan").args, ["scan"], "saer scan itself picks the edition and says so");
  assert.deepEqual(commandFor("/free").args, ["scan", "--free"], "people who know it keep it");
});

test("--json: stdout is the engine's result alone, also on the run that downloads the engine, and an object when it cannot run", { skip }, async () => {
  await fresh({}, async (w) => {
    const r = await w.run(["scan", "--json"]);
    assert.equal(r.code, 0);
    assert.doesNotMatch(r.stdout, /Checking|Downloading|installed|Running/i);
    assert.match(r.stderr, /Checking the free engine package/);
    assert.doesNotMatch(r.stdout + r.stderr, ESC);
  });
  await fresh({}, async (w) => {
    const r = await w.run(["scan", "--json"], { extra: { SAER_DEV_AUTH_URL: "http://127.0.0.1:9" } });
    assert.equal(r.code, 1);
    assert.equal(JSON.parse(r.stdout).status, "FAILED");
    assert.match(JSON.parse(r.stdout).message, /Connect to the internet/);
  });
});

test("no terminal: nothing asks a question or waits, whatever the command", { skip, timeout: 60000 }, async () => {
  await fresh({}, async (w) => {
    for (const args of [["init"], ["agent", "claude"], ["mcp", "."], ["scan", "--full"], ["cloud", "connect"], ["ci"]]) {
      for (const extra of [{}, { CI: "true" }]) {
        const r = await w.run(args, { extra });
        assert.ok([1, 2, 3].includes(r.code), args.join(" "));
        assert.doesNotMatch(r.stdout + r.stderr, /\[Y\/n\]/);
      }
    }
  });
});

test("saer ci signed out says that nothing was checked, and why, in text and in JSON; exit 2", { skip }, async () => {
  await fresh({}, async (w) => {
    const r = await w.run(["ci", "--base", "main"]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /^Nothing was checked, so this is not a pass\. saer ci needs an account, and nobody is signed in here\./);
    const json = JSON.parse((await w.run(["ci", "--json"])).stdout);
    assert.deepEqual([json.status, json.reason, json.ci.exitCode], ["CI_FAILED", "SIGN_IN_REQUIRED", 2]);
  });
});

test("Alpine, an Intel Mac and Windows: one message for every command that needs the engine, before any question or download", { skip, timeout: 90000 }, async () => {
  const { freeProblem } = require("../src/installer/platform.cjs");
  for (const platform of ["linux/x64/musl", "darwin/x64", "win32/x64"]) {
    const [os, arch, family] = platform.split("/");
    const SENTENCE = freeProblem({ platform: os, arch, libc: () => ({ family }) });
    await fresh({}, async (w) => {
      const run = (args) => w.run(args, { nodeArgs: ["--require", path.join(__dirname, "support/fake-platform.cjs")], extra: { SAER_TEST_PLATFORM: platform } });
      for (const args of [["scan"], ["scan", "--full"], ["fix"], ["init"], ["mcp", "."], ["agent", "claude"], ["login"]]) {
        const r = await run(args);
        assert.deepEqual([r.code, r.stdout, r.stderr.trim()], [1, "", "saer: " + SENTENCE], `${platform} ${args.join(" ")}`);
      }
      assert.equal(JSON.parse((await run(["scan", "--json"])).stdout).message, SENTENCE);
      const ci = await run(["ci", "--base", "main"]);
      assert.deepEqual([ci.code, ci.stderr.trim()], [2, "Nothing was checked. " + SENTENCE], platform);
      assert.equal((await run(["--help"])).code, 0);
      assert.deepEqual(w.server.requests, []);
    });
  }
});

test("Node older than 18: one sentence with the version found, exit 1, and 2 from saer ci", { skip }, async () => {
  await fresh({}, async (w) => {
    const old = path.join(w.dir, "old-node.cjs");
    fs.writeFileSync(old, 'Object.defineProperty(process.versions, "node", { value: "16.20.2" });\n');
    for (const [args, code] of [[["scan"], 1], [[], 1], [["ci"], 2]]) {
      const r = await w.run(args, { nodeArgs: ["--require", old] });
      assert.equal(r.code, code);
      assert.equal(r.stdout, "");
      assert.match(r.stderr, /^saer: Saer needs Node 18 or newer, and this is Node 16\.20\.2\. .*nodejs\.org.*\n$/);
    }
  });
});

test("in a terminal: scans and the workspace open nothing by themselves; /report opens the local file, once", { skip: terminal, timeout: 90000 }, async () => {
  await withOpeners(async (w, extra, opened) => {
    const scan = await inTerminal(w, ["scan"], extra, "expect eof");
    assert.equal(scan.code, 0, scan.stdout + scan.stderr);
    assert.doesNotMatch(scan.plain, /\[Y\/n\]/);
    assert.equal(opened(), "", "saer scan opened something");
    fs.mkdirSync(path.join(w.proj, ".saer"), { recursive: true });
    fs.writeFileSync(path.join(w.proj, ".saer/report.html"), "<p>report</p>");
    const s = await inTerminal(w, [], extra, `expect "\u203a"
send "/scan\\r"
expect "previews the certain fixes"
expect "\u203a"
exec sleep 1
send "/exit\\r"
expect "Your work stays here"
exit 0`);
    assert.equal(s.code, 0, s.stdout + s.stderr);
    assert.match(s.plain, /^FREE scan .*--free --no-open$/m, "/scan is the free scan for someone signed out, printed as the engine draws it");
    assert.match(s.plain, /\u25CF Scanned/);
    assert.equal(opened(), "", "the workspace opened something");
    const r = await inTerminal(w, [], extra, `expect "\u203a"
send "/report\\r"
expect "Opened for you"
expect "\u203a"
send "/exit\\r"
expect "Your work stays here"
exit 0`);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.equal(opened().trim(), `open ${path.join(w.proj, ".saer/report.html")}`, "a file, never an address that can go dead");
  });
});

test("the signed-out first screen: scan, report, fix, no sign-in wall, and it fits 60 columns", { skip: terminal, timeout: 60000 }, async () => {
  await withOpeners(async (w, extra) => {
    const s = await inTerminal(w, [], { ...extra, NO_COLOR: "1" }, 'expect "\u203a"\nsend "/exit\\r"\nexpect "Your work stays here"\nexit 0', 60);
    assert.equal(s.code, 0, s.stdout + s.stderr);
    const at = ["/scan  ", "/report  ", "/fix  ", "/login  "].map((c) => s.plain.indexOf(c));
    assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), "in the order you use them: " + at);
    assert.doesNotMatch(s.plain, /\/free|needs an account|\[Y\/n\]/i);
    const screen = s.plain.split("\n").slice(1).filter((l) => !/^\s+Project/.test(l) && !l.includes("Your work stays")); // the folder's own path may be long
    assert.ok(Math.max(...screen.map((l) => Array.from(l).length)) <= 60, screen.join("\n"));
    assert.doesNotMatch(s.stdout, /\x1b\[[0-9;]*[1-9][0-9;]*m/, "no colour with NO_COLOR");
    assert.deepEqual(w.server.requests, []);
  });
});
