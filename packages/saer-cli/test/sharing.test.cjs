// What a person can show somebody else: the badge and the pull request comment of `saer init --github`, the line that says how to run the
// check, and the text of `saer scan --share`. The engine is a stand-in that writes the files the real one writes.
//
//   ESBUILD=/path/to/esbuild node --test test/sharing.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const { ENGINE_FROM } = require("../src/installer/bundled.cjs");
const sharing = require("../src/installer/sharing.cjs");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the launcher runs only on macOS with Apple Silicon";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-sharing-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

/** The workflow as the engine writes it (free engine 0.2.0-free.16). */
const FLOW = (folder = "") => `# The free Saer check: a pull request fails only when it brings in a new design token or accessibility problem.
# It needs no account, no secret and no permission beyond reading the code. Change it as you like.
name: Saer

on:
  pull_request:

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2 # the pull request and the commit it is compared with
          persist-credentials: false
      - run: npx --yes saer-cli@latest check${folder && " " + folder}
`;
const FAILED = `<!-- saer-check main -->
## Saer: 1 new problem to fix

- **Label not tied to a field** in \`src/New.jsx:1\`<br>Tie it to its field with for and id, or wrap the field in it.

<details>
<summary><b>Give it to your coding agent</b>: copy this prompt</summary>

A prompt.

</details>

<sub>Saer 0.2.0-free.16. Compared with main. Nothing was sent to Saer.</sub>
`;
const CLEAN = "<!-- saer-check main -->\n## Saer: nothing new to fix\n\n<sub>Saer 0.2.0-free.16. Compared with main. Nothing was sent to Saer.</sub>\n";
const SUMMARY = {
  schema: 2, counts: { findings: 1203, possible_matches: 2 }, bySeverity: { High: 3, Medium: 1200, Low: 0 }, scan: { filesRead: 40, notChecked: ["1 file too large to read: src/secret-name.css"] },
  coverage: { status: "COMPLETED" },
  groups: [{ label: "Label not tied to a field", severity: "High", places: 3, files: 2, rules: ["label"] }, { label: "Colour close to a token", severity: "Medium", lowerConfidence: true, places: 1200, files: 9, filesAtLeast: true, rules: ["near"] }],
  findings: [...Array.from({ length: 7 }, (_, i) => ({ rule: "label", file: "src/secret-name.jsx", line: i + 1, value: "secretValue()", message: "secretValue()" })), { rule: "near", file: "a`\n@all.css", line: 0, value: "#123456" }],
};

const ENGINE = `const fs = require("fs"), path = require("path");
const args = process.argv.slice(2), env = process.env;
fs.appendFileSync(env.CALLS, JSON.stringify(args) + "\\n");
if (args[0] === "init" && args.includes("--github") && !args.includes("--dry-run") && !fs.existsSync(".github/workflows/saer.yml")) {
  fs.mkdirSync(".github/workflows", { recursive: true });
  fs.writeFileSync(".github/workflows/saer.yml", env.FLOW);
}
if (args[0] === "check" && env.COMMENT) fs.writeFileSync(args[args.indexOf("--comment") + 1], env.COMMENT);
if (args[0] === "scan" && env.SUMMARY) { fs.mkdirSync(".saer", { recursive: true }); fs.writeFileSync(".saer/summary.json", env.SUMMARY); }
console.log(args.includes("--json") ? '{"a":1}' : "ENGINE");
process.exitCode = Number(env.CODE || 0);
`;

async function machine(fn, { signedIn = false } = {}) {
  const w = await world({ launcher: DEV });
  try {
    const modules = path.join(w.dir, "prefix/lib/node_modules"), key = `saer-${process.platform}-${process.arch}`;
    const launcher = path.join(modules, "saer-cli/dist/saer.cjs"), pkg = path.join(modules, "@lunar-computing", key);
    fs.mkdirSync(path.dirname(launcher), { recursive: true });
    fs.copyFileSync(DEV, launcher);
    for (const d of ["bin", "engine-bin"]) fs.mkdirSync(path.join(pkg, d), { recursive: true });
    fs.writeFileSync(path.join(pkg, "bin/saer-free.cjs"), ENGINE);
    fs.writeFileSync(path.join(pkg, "engine-bin/saer-free"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: `@lunar-computing/${key}`, version: "0.0.1", saerEdition: "free", saerBuilt: true, saerEngineVersion: ENGINE_FROM }));
    if (signedIn) w.signIn();
    execFileSync("git", ["init", "-q", w.proj]);
    const calls = path.join(w.dir, "calls.log");
    w.calls = () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
    w.at = (f) => path.join(w.proj, f);
    w.go = (args, extra = {}) => w.run(args, { command: [process.execPath, launcher], extra: { CALLS: calls, FLOW: FLOW(), SAER_NO_TELEMETRY: "1", ...extra } });
    await fn(w);
  } finally { await w.close(); }
}
const flow = (w) => fs.readFileSync(w.at(".github/workflows/saer.yml"), "utf8");

test("init --github prints the badge and offers the comment, writes no README, and leaves the workflow as the engine wrote it", { skip, timeout: 60000 }, async () => {
  await machine(async (w) => {
    fs.writeFileSync(w.at("README.md"), "# Mine\n");
    const r = await w.go(["init", "--yes", "--github"]);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.split("\n").includes(sharing.BADGE), "on a line of its own, to copy");
    assert.match(r.stdout, /not that a\ncheck passed/);
    assert.match(r.stdout, /comment: off[\s\S]*pull-requests: write[\s\S]*saer init --github --comment/);
    assert.ok(r.stdout.split("\n").every((l) => l.length <= 80 || l === sharing.BADGE), "80 columns");
    assert.equal(fs.readFileSync(w.at("README.md"), "utf8"), "# Mine\n");
    assert.equal(flow(w), FLOW());
    fs.rmSync(w.at(".github"), { recursive: true });
    fs.mkdirSync(w.at("apps/web"), { recursive: true });
    assert.match((await w.go(["init", "apps/web", "--yes", "--github"])).stdout, /saer init apps\/web --github --comment/);
    assert.ok((await w.go(["init", "--yes", "--github"])).stdout.includes(sharing.BADGE), "asked again, the badge is there again");
    assert.ok(!(await w.go(["init", "--yes"])).stdout.includes("badge"), "not asked for");
  });
  await machine(async (w) => {
    for (const [args, extra] of [[["init", "--github", "--dry-run"], {}], [["init", "--github", "--yes"], { CODE: "2" }]]) assert.ok(!(await w.go(args, extra)).stdout.includes("badge"), args.join(" "));
  });
});

test("the badge links to saer.app and claims no result", () => {
  assert.match(sharing.BADGE, /^\[!\[Checked with Saer\]\(https:\/\/img\.shields\.io\/badge\/checked_with-Saer-[^)]+\)\]\(https:\/\/saer\.app\)$/);
  assert.doesNotMatch(sharing.BADGE, /pass|clean|accessible|badge\.svg/i);
});

test("init --comment: the Action, one more permission, and never for a workflow that was there before", { skip, timeout: 60000 }, async () => {
  for (const signedIn of [false, true]) await machine(async (w) => {
    const r = await w.go(["init", "--yes", "--comment"], { FLOW: FLOW("apps/web") });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(w.calls(), [["init", "--yes", "--github"]], "the engine is not given an option it does not have");
    assert.ok(r.stdout.indexOf("pull-requests: write") < r.stdout.indexOf("ENGINE"), "said before anything is written");
    const text = flow(w);
    assert.match(text, /\npermissions:\n  contents: read\n  pull-requests: write #/);
    assert.ok(text.endsWith(`      - uses: ${sharing.ACTION}\n        with:\n          path: apps/web\n          comment: 'true'\n          report: 'false' # 'true' keeps the full HTML report with the run\n`), text);
    assert.doesNotMatch(text, /pull_request_target|no permission beyond|saer-cli@latest/);
    assert.match(text, /\non:\n  pull_request:\n/);
    assert.match((await w.go(["init", "--yes", "--comment"])).stdout, /already on/);
    assert.equal(flow(w), text);
  }, { signedIn });
  await machine(async (w) => {
    await w.go(["init", "--yes", "--github"]);
    assert.match((await w.go(["init", "--yes", "--github", "--comment"])).stdout, /not added, because the workflow was already here/);
    assert.equal(flow(w), FLOW());
  });
  await machine(async (w) => {
    const other = FLOW().replace("npx --yes saer-cli@latest check", "npx --yes saer-cli@latest check --all");
    assert.match((await w.go(["init", "--yes", "--comment"], { FLOW: other })).stdout, /not added, because the workflow is not the one/);
    assert.equal(flow(w), other, "a workflow it does not know is left whole, not half changed");
  });
});

test("the workflow names the Action version in action/VERSION", () => {
  assert.equal(sharing.ACTION, `Sammii-HK/saer-cli/action@action-v${fs.readFileSync(path.resolve(__dirname, "../../../action/VERSION"), "utf8").trim()}`);
});

test("check --comment: how to run it on a failed check, one link, and nothing added to a check that could not run", { skip, timeout: 60000 }, async () => {
  await machine(async (w) => {
    const said = async (COMMENT, CODE, args = [], extra = {}) => {
      assert.equal((await w.go(["check", "--comment", "c.md", ...args], { COMMENT, CODE, ...extra })).code, Number(CODE));
      return fs.readFileSync(w.at("c.md"), "utf8");
    };
    const failed = await said(FAILED, "1");
    assert.match(failed, /^<!-- saer-check main -->\n/, "the marker stays first");
    assert.match(failed, /wrap the field in it\.\n\n\*\*Run it yourself\*\*.*\n\n```sh\nnpx saer-cli@latest check\n```\n\n<details>/);
    assert.equal(failed.match(/saer\.app/g).length, 1);
    assert.match(await said(FAILED, "1", ["apps/web", "--fail-on", "high"], { GITHUB_BASE_REF: "develop" }), /\nnpx saer-cli@latest check apps\/web --base develop\n/);
    assert.doesNotMatch(await said(FAILED, "1", [], { GITHUB_BASE_REF: "x`$(id)" }), /Run it yourself/, "a branch name nobody should paste");
    const clean = await said(CLEAN, "0");
    assert.doesNotMatch(clean, /Run it yourself/);
    assert.match(clean, /<sub><a href="https:\/\/saer\.app">Saer<\/a> 0\.2\.0/);
    for (const [text, code] of [[FAILED, "2"], ["not a comment\n", "1"]]) assert.equal(await said(text, code), text);
  });
  assert.equal(sharing.completeComment(sharing.completeComment(FAILED, "x"), "x"), sharing.completeComment(FAILED, "x"));
});

test("scan --share: numbers and kinds of problem, no file name, no code; =paths adds the names and still no code", { skip, timeout: 60000 }, async () => {
  await machine(async (w) => {
    const r = await w.go(["scan", "--share"], { SUMMARY: JSON.stringify(SUMMARY) });
    assert.equal(r.code, 0, r.stderr);
    const text = fs.readFileSync(w.at(".saer/share.md"), "utf8");
    assert.ok(r.stdout.endsWith(text + "\n") && /nothing was uploaded/.test(r.stdout), r.stdout);
    assert.match(text, /read 40 source files and listed 1,203 findings \(3 high, 1,200 medium\)/);
    assert.match(text, /\n- Label not tied to a field \(high\): 3 places in 2 files\n- Colour close to a token \(medium, lower confidence\): 1,200 places in at least 9 files\n/);
    assert.match(text, /not proof that the design is consistent or accessible/);
    assert.match(text, /npx saer-cli@latest scan/);
    assert.doesNotMatch(text, /secret|\.css|\.jsx|#123456/);
    assert.doesNotMatch(r.stderr, /needs premium access/);
    assert.deepEqual(w.calls().at(-1), ["scan", "--free"], "the engine is not given an option it does not have");
    assert.deepEqual(w.server.requests, []);

    await w.go(["scan", "--share=paths"], { SUMMARY: JSON.stringify(SUMMARY) });
    const named = fs.readFileSync(w.at(".saer/share.md"), "utf8");
    assert.match(named, /\n  - `src\/secret-name\.jsx:5`\n  - and 2 more\n/);
    assert.match(named, /\n  - `a' @all\.css`\n/, "a file name cannot leave its code span");
    assert.doesNotMatch(named, /secretValue|#123456/);

    const json = await w.go(["scan", "--json", "--share"], { SUMMARY: JSON.stringify(SUMMARY) });
    assert.deepEqual([JSON.parse(json.stdout).a, /share\.md/.test(json.stderr)], [1, true]);
    fs.rmSync(w.at(".saer"), { recursive: true });
    await w.go(["scan"], { SUMMARY: JSON.stringify(SUMMARY) });
    assert.ok(!fs.existsSync(w.at(".saer/share.md")), "only when asked");
  });
});

test("scan --share shares nothing when the scan read nothing or is an old one, and says when it is partial", { skip, timeout: 60000 }, async () => {
  await machine(async (w) => {
    for (const s of [{ ...SUMMARY, scan: { filesRead: 0 } }, { counts: { exact_drift: 0 }, topFindings: [] }]) {
      const r = await w.go(["scan", "--share"], { SUMMARY: JSON.stringify(s) });
      assert.match(r.stderr, /nothing to share/);
      assert.ok(!fs.existsSync(w.at(".saer/share.md")));
    }
    fs.writeFileSync(w.at(".saer/summary.json"), JSON.stringify(SUMMARY));
    fs.utimesSync(w.at(".saer/summary.json"), 1000, 1000);
    assert.match((await w.go(["scan", "--share"], { CODE: "2" })).stderr, /nothing to share/, "a scan that failed does not share the one before it");
  });
  assert.match(sharing.shareText({ ...SUMMARY, coverage: { status: "PARTIAL" } }), /not complete/);
});
