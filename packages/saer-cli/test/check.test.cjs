// The free check through the launcher: which engine answers `saer check`, `saer ci` and `saer init`, and that anything short of an answer is
// exit code 2. The engine is a stand-in that writes down how it was called.
//
//   ESBUILD=/path/to/esbuild node --test test/check.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const { ENGINE_FROM } = require("../src/installer/bundled.cjs");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the launcher runs only on macOS with Apple Silicon";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-check-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const ENGINE = `const fs = require("fs");
fs.appendFileSync(process.env.CHECK_LOG, JSON.stringify({ args: process.argv.slice(2), command: process.env.SAER_COMMAND, release: process.env.SAER_RELEASE }) + "\\n");
if (process.env.CHECK_DIES) process.kill(process.pid, "SIGKILL");
console.log(process.env.CHECK_SAYS || "ENGINE");
process.exitCode = Number(process.env.CHECK_CODE || 0);
`;
const KEY = `saer-${process.platform}-${process.arch}`;
const NEWER = ENGINE_FROM.replace(/\d+$/, (n) => Number(n) + 1);
const OLDER = ENGINE_FROM.replace(/\d+$/, (n) => Number(n) - 1);
const engineFiles = { "bin/saer-free.cjs": [ENGINE, 0o644] };

/** A machine with the launcher and, when `npm` is a version, the platform package npm installs beside it. `hosted` is what saer.app would serve. */
async function machine({ npm = ENGINE_FROM, hosted = NEWER, form = "global", signedIn = false }, fn) {
  const w = await world({ launcher: DEV, freeVersion: hosted, freeFiles: engineFiles });
  try {
    const modules = path.join(form === "npx" ? path.join(w.dir, "npm/_npx/0123456789abcdef") : form === "project" ? w.proj : path.join(w.dir, "prefix/lib"), "node_modules");
    const launcher = path.join(modules, "saer-cli/dist/saer.cjs");
    fs.mkdirSync(path.dirname(launcher), { recursive: true });
    fs.copyFileSync(DEV, launcher);
    if (npm) {
      const pkg = path.join(modules, "@lunar-computing", KEY);
      for (const d of ["bin", "engine-bin"]) fs.mkdirSync(path.join(pkg, d), { recursive: true });
      fs.writeFileSync(path.join(pkg, "bin/saer-free.cjs"), ENGINE);
      fs.writeFileSync(path.join(pkg, "engine-bin/saer-free"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: `@lunar-computing/${KEY}`, version: "0.0.1", saerEdition: "free", saerBuilt: true, saerEngineVersion: npm }));
    }
    if (signedIn) w.signIn();
    const log = path.join(w.dir, "check.log");
    w.calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
    // the counts are off here, so what these tests see is the check itself; counting it is telemetry.test.cjs
    w.go = (args, extra = {}, nodeArgs = []) => w.run(args, { command: [process.execPath, ...nodeArgs, launcher], extra: { CHECK_LOG: log, DO_NOT_TRACK: "1", ...extra } });
    await fn(w);
  } finally { await w.close(); }
}

test("check is the free engine's for everyone; ci and init only for someone signed out; arguments, output and exit codes 0, 1 and 2 pass through", { skip, timeout: 60000 }, async () => {
  await machine({}, async (w) => {
    const args = [["check", "apps/web", "--base", "main", "--json"], ["ci", "--base=main"], ["init", "--yes", "--github"]];
    for (const a of args) for (const code of [0, 1, 2]) {
      const r = await w.go(a, { CHECK_CODE: String(code), CHECK_SAYS: '{"a":1}' });
      assert.deepEqual([r.code, r.stdout, r.stderr], [code, '{"a":1}\n', ""], a.join(" "));
    }
    assert.deepEqual(w.calls().map((c) => c.args), args.flatMap((a) => [a, a, a]));
    assert.deepEqual(w.server.requests, [], "with the counts off, nothing contacts saer.app");
    const connect = await w.go(["ci", "connect", "--yes"]);
    assert.match(connect.stderr, /Sign in first/);
    assert.equal(w.calls().length, 9);
  });
  await machine({ signedIn: true }, async (w) => {
    assert.equal((await w.go(["check"], { CHECK_CODE: "1" })).code, 1);
    for (const a of [["ci", "--base", "main"], ["init"]]) assert.match((await w.go(a)).stderr, /not installed or its files changed/, a[0]);
    assert.deepEqual(w.calls().map((c) => c.args), [["check"]], "signed in, ci and init are the full engine's");
    assert.deepEqual(w.server.requests, [], "the check does not even renew a sign-in");
  });
});

test("a job with SAER_CI_TOKEN set, even to nothing, never gets the free check in place of the Team check", { skip, timeout: 60000 }, async () => {
  await machine({}, async (w) => {
    for (const SAER_CI_TOKEN of ["", "saer_run_EXAMPLE_ONLY"]) {
      const r = await w.go(["ci", "--base", "main"], { SAER_CI_TOKEN });
      assert.equal(r.code, 2);
      assert.deepEqual(w.calls(), []);
    }
    assert.equal((await w.go(["check"], { SAER_CI_TOKEN: "" })).code, 0, "saer check is always the free one");
  });
});

test("the engine: an older one is replaced once, progress goes to stderr, and stdout stays the result", { skip, timeout: 60000 }, async () => {
  for (const npm of [OLDER, null]) {
    await machine({ npm }, async (w) => {
      const r = await w.go(["check", "--json"], { CHECK_SAYS: '{"status":"passed"}' });
      assert.deepEqual([r.code, JSON.parse(r.stdout)], [0, { status: "passed" }], r.stderr);
      assert.match(r.stderr, /Checking the free engine package/);
      const asked = w.server.requests.length;
      assert.equal((await w.go(["check"])).stderr, "");
      assert.equal(w.server.requests.length, asked, "the second run downloads nothing");
    });
  }
});

/** Every way of not getting an answer: [what, machine, environment, node arguments, what it says]. */
const FAKE = ["--require", path.join(__dirname, "support/fake-platform.cjs")];
const NO_ANSWER = [
  ["another kind of computer", {}, { SAER_TEST_PLATFORM: "linux/x64/musl" }, FAKE, /This Linux uses musl/, "PLATFORM"],
  ["no engine and no network", { npm: null }, { SAER_DEV_AUTH_URL: "http://127.0.0.1:9" }, [], /Connect to the internet/, "ENGINE_UNAVAILABLE"],
  ["saer.app only has an older engine", { npm: null, hosted: OLDER }, {}, [], /needs a newer engine[\s\S]*npm install -g saer-cli@latest/, "ENGINE_TOO_OLD"],
  ["the engine is killed", {}, { CHECK_DIES: "1" }, [], /stopped before it could answer/, "ENGINE_STOPPED"],
  ["an exit code the check does not have", {}, { CHECK_CODE: "3" }, [], /stopped before it could answer/, "ENGINE_STOPPED"],
];

test("whatever keeps the engine from answering is exit code 2, never 1, and says that nothing was checked", { skip, timeout: 120000 }, async () => {
  for (const [what, on, extra, nodeArgs, says, reason] of NO_ANSWER) {
    await machine(on, async (w) => {
      for (const a of [["check"], ["ci", "--base", "main"], ["init", "--yes"]]) {
        const r = await w.go(a, extra, nodeArgs);
        assert.equal(r.code, 2, `${what}: ${a[0]}\n${r.stderr}`);
        assert.match(r.stderr, says, what);
        assert.match(r.stderr, a[0] === "init" ? /Nothing was written/ : /Nothing was checked, so this is not a pass/);
      }
      if (reason === "ENGINE_STOPPED") return;                       // there the engine had stdout first
      const json = await w.go(["check", "--json"], { ...extra, GITHUB_ACTIONS: "true" }, nodeArgs);
      const said = JSON.parse(json.stdout);
      assert.deepEqual([json.code, said.schema, said.status, said.exitCode, said.error.code], [2, "saer-check/1", "could_not_run", 2, reason]);
      assert.match(json.stderr, /^::error title=Saer could not check this::/m);
    });
  }
});

test("in GitHub Actions a check that could not run is one error and one summary; --no-github keeps both out", { skip, timeout: 60000 }, async () => {
  await machine({ npm: null }, async (w) => {
    const summary = path.join(w.dir, "summary.md");
    fs.writeFileSync(summary, "");
    const extra = { GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summary, SAER_DEV_AUTH_URL: "http://127.0.0.1:9" };
    assert.doesNotMatch((await w.go(["check", "--no-github"], extra)).stderr, /::error/);
    assert.equal(fs.readFileSync(summary, "utf8"), "");
    const r = await w.go(["check"], extra);
    assert.equal(r.stderr.match(/::error /g).length, 1);
    assert.match(fs.readFileSync(summary, "utf8"), /^## Saer could not check this\n\n> \[!WARNING\]\n> \*\*Connect to the internet.*\*\*\n>\n> Nothing was judged, so this is not a pass\.\n$/);
  });
});

test("SAER_COMMAND says how the person started Saer, for check, init and ci", { skip, timeout: 60000 }, async () => {
  for (const [form, command] of [["npx", "npx saer-cli@latest"], ["project", "npx saer-cli"], ["global", "saer"]]) {
    await machine({ form }, async (w) => {
      for (const a of ["check", "init", "ci"]) await w.go([a]);
      assert.deepEqual(w.calls().map((c) => c.command), [command, command, command]);
      assert.deepEqual([...new Set(w.calls().map((c) => c.release))], [require("../package.json").version], "the version the person installed, for what they read");
    });
  }
});

test("help for the three, in 60 columns, runs nothing; the pages name every option the free engine has", { skip, timeout: 60000 }, async () => {
  await machine({ npm: null }, async (w) => {
    for (const [name, options] of [["check", ["--base", "--staged", "--write-baseline", "--baseline", "--all", "--fail-on", "--config", "--rules", "--json", "--sarif", "--summary", "--comment", "--report", "--no-github", "--read-all"]],
      ["init", ["--yes", "--dry-run", "--github", "--hook", "--no-baseline"]], ["ci", ["--base", "SAER_CI_TOKEN", "saer ci connect"]]]) {
      const r = await w.go([name, "--help"]);
      assert.deepEqual([r.code, r.stderr], [0, ""]);
      for (const o of options) assert.ok(r.stdout.includes(o), `${name} ${o}`);
      assert.ok(Math.max(...r.stdout.split("\n").map((l) => l.length)) <= 60, name);
    }
    assert.deepEqual([w.calls(), w.server.requests], [[], []]);
  });
});
