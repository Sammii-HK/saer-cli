// The anonymous counts: what is sent and when, that nothing is sent before a person was told, how to stop it, and that a scan or a
// fix is the same whether or not the count arrives. Against a stand-in for saer.app on 127.0.0.1: nothing here reaches the network.
//
//   ESBUILD=/path/to/esbuild node --test test/telemetry.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const { inTerminal, noTerminal } = require("./support/terminal.cjs");
const telemetry = require("../src/installer/telemetry.cjs");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? noTerminal : "the launcher runs only on macOS with Apple Silicon";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-telemetry-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const FIRST = ["free_scan_day", "free_scan_first", "free_use_week"];
const terminal = () => { const said = []; return { isTTY: true, write: (s) => said.push(s), said }; };

/** One computer: a HOME of its own, and a site that records what it is sent and answers with `status`. */
async function computer(fn) {
  const before = process.env.HOME;
  const home = fs.mkdtempSync(path.join(TMP, "home-"));
  process.env.HOME = home;
  const c = { home, status: 204, sent: [], said: [], file: path.join(home, ".local/share/saer/telemetry.json") };
  c.request = async (url, init) => {
    if (c.status === "timeout") throw Object.assign(new Error("late"), { name: "TimeoutError" });
    if (c.status === "offline") throw new TypeError("fetch failed");
    c.sent.push(init.body);
    return new Response(null, { status: c.status });
  };
  /** One free fix at `iso`; returns the events that were sent. */
  c.use = async (iso, { result = { status: "PREVIEW" }, env = {}, err = terminal(), ...more } = {}) => {
    const events = await telemetry.afterFix(result, { env, err, request: c.request, now: new Date(iso), ...more });
    c.said.push(...(err.said || []));
    return events.sort();
  };
  c.state = () => JSON.parse(fs.readFileSync(c.file, "utf8"));
  try { await fn(c); } finally { process.env.HOME = before; }
}

test("ISO weeks at the edges of a year", () => {
  for (const [day, week] of [["2026-12-22", "2026-W52"], ["2026-12-31", "2026-W53"], ["2027-01-03", "2026-W53"], ["2027-01-04", "2027-W01"], ["2024-12-30", "2025-W01"], ["2021-01-03", "2020-W53"]]) {
    assert.equal(telemetry.isoWeek(day), week, day);
  }
});

test("first use, a day, a week and a return: each once, with only its name in the body", async () => {
  await computer(async (c) => {
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), FIRST);
    assert.deepEqual(c.sent.map((b) => Object.keys(JSON.parse(b))), [["event"], ["event"], ["event"]]);
    assert.deepEqual(await c.use("2026-12-22T23:59:59Z"), [], "the same day");
    assert.deepEqual(await c.use("2026-12-23T00:00:01Z"), ["free_scan_day"], "a new UTC day of the same week");
    assert.deepEqual(await c.use("2026-12-28T09:00:00Z"), ["free_scan_day", "free_use_returned", "free_use_week"], "a later week");
    assert.deepEqual(await c.use("2026-12-29T09:00:00Z"), ["free_scan_day"], "a return counts once a week");
    assert.deepEqual(await c.use("2027-01-04T09:00:00Z"), ["free_scan_day", "free_use_returned", "free_use_week"], "over the new year");
    assert.equal(c.said.length, 1, "the notice is printed once");
    assert.equal(c.state().firstWeek, "2026-W52");
    assert.doesNotMatch(fs.readFileSync(c.file, "utf8"), /\d\d:\d\d/, "no time of day is kept");
    assert.equal(fs.statSync(c.file).mode & 0o777, 0o600);
    for (const dir of [".local", ".local/share", ".local/share/saer"]) assert.equal(fs.statSync(path.join(c.home, dir)).mode & 0o777, 0o700, dir);
    assert.deepEqual(fs.readdirSync(path.dirname(c.file)), ["telemetry.json"], "no lock or temporary file is left");
  });
});

test("the first applied fix is counted once; a preview, an undo and a refusal are not one", async () => {
  await computer(async (c) => {
    assert.ok(!(await c.use("2026-12-22T10:00:00Z")).includes("fix_applied_first"));
    assert.deepEqual(await c.use("2026-12-22T11:00:00Z", { result: { status: "RESTORED", sourceWritten: true } }), []);
    assert.deepEqual(await c.use("2026-12-22T11:00:00Z", { result: { status: "APPLIED", sourceWritten: true } }), ["fix_applied_first"]);
    assert.deepEqual(await c.use("2026-12-22T12:00:00Z", { result: { status: "APPLIED", sourceWritten: true } }), []);
  });
});

test("a computer an earlier version counted is not new again, and is told about the wider counts first", async () => {
  await computer(async (c) => {
    fs.mkdirSync(path.dirname(c.file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(c.file, JSON.stringify({ notice: true, firstScan: true, scanDay: "2026-12-10" }), { mode: 0o600 });
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), ["free_scan_day", "free_use_returned", "free_use_week"]);
    assert.equal(c.said.length, 1);
    assert.equal(c.state().firstWeek, "2026-W50");
  });
});

test("a script or an agent is told on its error output and counted; a person is still told at a terminal", async () => {
  await computer(async (c) => {
    const script = () => { const said = []; return { write: (s) => said.push(s), said }; };
    const first = script();
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z", { err: first }), FIRST);
    assert.match(first.said.join(""), /Saer counts anonymous use[^]*telemetry off/);
    const second = script();
    assert.deepEqual(await c.use("2026-12-23T10:00:00Z", { err: second }), ["free_scan_day"]);
    assert.deepEqual(second.said, [], "a script is told once");
    const person = terminal();
    assert.deepEqual(await c.use("2026-12-24T10:00:00Z", { err: person }), ["free_scan_day"]);
    assert.equal(person.said.length, 1, "nobody may have seen what the script was told");
    const later = script();
    await c.use("2026-12-25T10:00:00Z", { err: later });
    assert.deepEqual(later.said, []);
  });
});

test("not told, not sent: a folder or file that cannot be kept", async () => {
  await computer(async (c) => {
    fs.chmodSync(c.home, 0o500);
    try {
      assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), []);
      assert.deepEqual([c.sent, c.said], [[], []], "a notice that cannot be remembered would come back every time, so it is not printed");
    } finally { fs.chmodSync(c.home, 0o700); }
  });
  await computer(async (c) => {
    fs.mkdirSync(path.dirname(c.file), { recursive: true });
    fs.writeFileSync(c.file, "{broken");
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), [], "a file that cannot be read is not a new computer");
  });
  await computer(async (c) => {
    fs.mkdirSync(path.join(c.home, ".local/share"), { recursive: true });
    fs.mkdirSync(path.join(c.home, "elsewhere"));
    fs.symlinkSync(path.join(c.home, "elsewhere"), path.dirname(c.file));
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), [], "a linked folder is not followed");
    assert.deepEqual(fs.readdirSync(path.join(c.home, "elsewhere")), []);
  });
});

test("never in CI, in a container or after an opt-out", async () => {
  await computer(async (c) => {
    for (const name of [...telemetry.CI_VARIABLES, "SAER_NO_TELEMETRY", "DO_NOT_TRACK", "CODESPACES", "REMOTE_CONTAINERS", "KUBERNETES_SERVICE_HOST", "container"]) {
      assert.deepEqual(await c.use("2026-12-22T10:00:00Z", { env: { [name]: "true" } }), [], name);
    }
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z", { env: { CI: "false", GITHUB_ACTIONS: "true" } }), []);
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z", { env: { SAER_CI_TOKEN: "" } }), []);
    assert.equal(telemetry.inContainer({}, (f) => f === "/.dockerenv"), true);
    assert.deepEqual([c.sent, c.said, fs.readdirSync(c.home)], [[], [], []]);
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z", { env: { CI: "false", DO_NOT_TRACK: "0" } }), FIRST);
  });
});

test("refused or never sent: tried again. Out of time: it may have arrived, so it is not counted twice", async () => {
  await computer(async (c) => {
    for (const status of [400, 429, 503, "offline"]) {
      c.status = status;
      assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), FIRST, String(status));
    }
    c.status = "timeout";
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), FIRST);
    c.status = 204;
    c.sent = [];
    assert.deepEqual(await c.use("2026-12-22T10:00:00Z"), []);
    assert.deepEqual(c.sent, []);
  });
});

test("two runs at the same moment count one use between them", async () => {
  await computer(async (c) => {
    await c.use("2026-12-22T10:00:00Z");
    c.sent = [];
    await Promise.all([1, 2, 3].map(() => c.use("2026-12-23T10:00:00Z")));
    assert.deepEqual(c.sent, ['{"event":"free_scan_day"}']);
    fs.writeFileSync(c.file + ".lock", "");
    assert.deepEqual(await c.use("2026-12-24T10:00:00Z"), [], "another run is counting");
    fs.utimesSync(c.file + ".lock", new Date(0), new Date(0));
    assert.deepEqual(await c.use("2026-12-24T10:00:00Z"), ["free_scan_day"], "a lock left behind does not stop the counts for ever");
  });
});

test("the notice: two plain lines that say what is counted and how to stop it", () => {
  assert.equal(telemetry.NOTICE.split("\n").length, 2);
  for (const needed of [/anonymous/, /first use/, /first applied fix/, /day, week and return/, /No code, paths, names or IDs/, /saer telemetry off/, /SAER_NO_TELEMETRY=1/, /saer\.app\/privacy#anonymous-counts/]) assert.match(telemetry.NOTICE, needed);
  assert.doesNotMatch(telemetry.NOTICE + telemetry.HELP, /[\u2013\u2014]/);
  assert.ok(Math.max(...telemetry.HELP.split("\n").map((l) => l.length)) <= 60);
});

const events = (w) => w.server.requests.filter((r) => r.path === "/api/telemetry").map((r) => r.body.event).sort();
const SUMMARY = { FAKE_FREE_SUMMARY: JSON.stringify({ counts: { exact_drift: 0 }, topFindings: [] }) };
const ENGINE = { "bin/saer-free.cjs": [`const fs = require("fs"), a = process.argv.slice(2);
if (a[0] === "fix") console.log(JSON.stringify(a.includes("--write") ? { status: "APPLIED", sourceWritten: true } : a.includes("--bad") ? { status: "REFUSED", sourceWritten: false } : { status: "PREVIEW", sourceWritten: false, counts: { edits: 0, files: 0 } }));
else if (a[0] === "scan") { fs.mkdirSync(".saer", { recursive: true }); fs.writeFileSync(".saer/summary.json", "{}"); console.log(a.includes("--json") ? "{}" : "FREE scan"); }
if (a.includes("--bad")) process.exitCode = 1;
if (a.includes("--cannot")) process.exitCode = 2;
`, 0o644] };

test("the command: scan and fix share one file, the notice comes first, and --json stays one object", { skip, timeout: 90000 }, async () => {
  const w = await world({ launcher: DEV, freeFiles: ENGINE });
  try {
    assert.equal((await inTerminal(w, DEV, ["fix", "--bad"])).code, 1);
    assert.deepEqual(events(w), [], "a refused fix is not a use");
    const agent = await w.run(["scan", "--json"]);
    assert.equal(JSON.parse(agent.stdout).edition, "free", "the result is still one object");
    assert.match(agent.stderr, /Saer counts anonymous use[^]*telemetry off/);
    assert.deepEqual(events(w), FIRST);
    const fix = await inTerminal(w, DEV, ["fix"]);
    assert.equal(fix.code, 0, fix.plain);
    assert.deepEqual(events(w), FIRST, "the fix is the same day's use");
    const write = await w.run(["fix", "--write", "--json"]);
    assert.equal(JSON.parse(write.stdout).status, "APPLIED");
    assert.deepEqual(events(w), [...FIRST, "fix_applied_first"].sort());
    assert.ok(w.server.requests.filter((r) => r.path === "/api/telemetry").every((r) => !r.bearer && Object.keys(r.body).join() === "event"));
  } finally { await w.close(); }
});

test("saer check is a use, run by a script or an agent too; one that could not run is not", { skip, timeout: 60000 }, async () => {
  const w = await world({ launcher: DEV, freeFiles: ENGINE, freeVersion: "0.2.0-free.13" });
  try {
    assert.equal((await w.run(["check", "--cannot"])).code, 2);
    assert.deepEqual(events(w), []);
    const found = await w.run(["check", "--bad"]);
    assert.equal(found.code, 1, found.stderr);
    assert.match(found.stderr, /Saer counts anonymous use/);
    assert.deepEqual(events(w), FIRST);
    assert.equal((await w.run(["check"])).code, 0);
    assert.deepEqual(events(w), FIRST, "once a day");
  } finally { await w.close(); }
});

test("the workspace: /fix says it once and counts it", { skip, timeout: 60000 }, async () => {
  const w = await world({ launcher: DEV, freeFiles: ENGINE });
  try {
    const s = await inTerminal(w, DEV, [], {}, `expect "\\u203a"
send "/fix\\r"
expect "Saer counts anonymous use"
expect "\\u203a"
send "/exit\\r"
expect eof`);
    assert.equal(s.code, 0, s.plain);
    assert.deepEqual(events(w), FIRST);
  } finally { await w.close(); }
});

test("saer telemetry status, off and on: signed out, with no engine and no request; an environment opt-out wins", { skip, timeout: 60000 }, async () => {
  const w = await world({ launcher: DEV });
  try {
    const status = await w.run(["telemetry"]);
    assert.deepEqual([status.code, status.stderr], [0, ""]);
    assert.match(status.stdout, /^Anonymous counts are on, but nothing is sent until Saer has told you/);
    assert.match(status.stdout, /telemetry\.json\n {2}nothing yet/);
    assert.deepEqual(w.tree(), [], "status writes nothing");
    assert.match((await w.run(["telemetry", "off"])).stdout, /are off on this computer/);
    assert.match((await w.run(["telemetry", "status"])).stdout, /^Anonymous counts are off on this computer/);
    assert.deepEqual(w.server.requests, []);
    await inTerminal(w, DEV, ["scan"], SUMMARY);
    assert.deepEqual(events(w), []);
    assert.match((await w.run(["telemetry", "on"], { extra: { DO_NOT_TRACK: "1" } })).stdout, /^Anonymous counts are off here: DO_NOT_TRACK is set/);
    assert.match((await w.run(["telemetry", "on"])).stdout, /^Anonymous counts are on\.[^]*the first use on a computer/);
    await w.run(["scan"], { extra: SUMMARY });
    assert.deepEqual(events(w), FIRST);
    assert.match((await w.run(["telemetry"])).stdout, /First week of use +\d{4}-W\d\d/);
    assert.equal((await w.run(["telemetry", "maybe"])).code, 2);
    assert.match((await w.run(["telemetry", "--help"])).stdout, /saer telemetry \[status \| off \| on\]/);
  } finally { await w.close(); }
});

test("a site that never answers holds a scan up for one short limit at most, and changes nothing it prints", { skip, timeout: 60000 }, async () => {
  const w = await world({ launcher: DEV, freeFiles: ENGINE });
  let asked = 0;
  const silent = http.createServer(() => { asked++; });
  await new Promise((resolve) => silent.listen(0, "127.0.0.1", resolve));
  try {
    await w.run(["update"]);
    await w.run(["telemetry", "on"]);
    const off = await w.run(["scan", "--json"], { extra: { DO_NOT_TRACK: "1" } });
    const started = Date.now();
    const r = await w.run(["scan", "--json"], { extra: { SAER_DEV_AUTH_URL: `http://127.0.0.1:${silent.address().port}` } });
    const took = Date.now() - started;
    assert.deepEqual([r.code, r.stdout, r.stderr], [off.code, off.stdout, off.stderr]);
    assert.equal(asked, 3);
    assert.ok(took < telemetry.TIMEOUT_MS + 2500, `took ${took} ms`);
  } finally { silent.closeAllConnections(); silent.close(); await w.close(); }
});
