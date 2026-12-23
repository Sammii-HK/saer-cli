// The free check's Action: its scripts, run as GitHub runs them, with a stand-in for saer and one for GitHub's API.
//
//   node --test action/test/action.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ACTION = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ACTION, f), "utf8");
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-action-")));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const SARIF = { runs: [{ results: [{ baselineState: "new", level: "error" }, { baselineState: "new", level: "warning" }, { baselineState: "unchanged", level: "error" }] }] };
/** A saer that writes down its arguments, writes the files the real one writes, and exits with $CODE. */
const SAER = `#!/bin/sh
printf '%s\\n' "$*" >"$CALLS"
[ -z "$SILENT" ] || { [ -z "$SAYS_WHY" ] || printf '## Saer could not check this\\n' >>"$GITHUB_STEP_SUMMARY"; exit "$CODE"; }
while [ $# -gt 0 ]; do
  case "$1" in --sarif) printf '%s' '${JSON.stringify(SARIF)}' >"$2" ;; --comment) echo '<!-- saer-check main -->' >"$2" ;; --report=*) mkdir "\${1#--report=}" ;; esac
  shift
done
exit "$CODE"
`;

function start(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: TMP, env: { PATH: process.env.PATH, ...env } });
    let out = "";
    for (const s of [child.stdout, child.stderr]) s.on("data", (c) => (out += c));
    child.on("close", (code) => resolve({ code, out }));
  });
}

async function run(env = {}) {
  const work = fs.mkdtempSync(path.join(TMP, "run-"));
  const at = (name) => path.join(work, name);
  fs.writeFileSync(at("saer"), SAER, { mode: 0o755 });
  for (const f of ["out", "sum", "calls"]) fs.writeFileSync(at(f), "");
  const r = await start("bash", [path.join(ACTION, "run.sh")], { GITHUB_OUTPUT: at("out"), GITHUB_STEP_SUMMARY: at("sum"), CALLS: at("calls"), RUNNER_TEMP: work, SAER_PATH: at("saer"), CODE: "0", ...env });
  const outputs = Object.fromEntries(fs.readFileSync(at("out"), "utf8").trim().split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  return { ...r, outputs, summary: fs.readFileSync(at("sum"), "utf8"), called: fs.readFileSync(at("calls"), "utf8").trim() };
}

test("passed, failed and could not run: exit code, outputs, and every input passed on", async () => {
  for (const [CODE, status] of [["0", "passed"], ["1", "failed"], ["2", "could_not_run"], ["7", "could_not_run"]]) {
    const r = await run({ CODE });
    const code = Math.min(Number(CODE), 2);
    assert.deepEqual([r.code, r.outputs.status, r.outputs["exit-code"]], [code, status, String(code)], r.out);
    assert.equal(r.outputs["new-problems"], code === 2 ? undefined : "1");
    assert.equal(Boolean(r.outputs.sarif), code !== 2);
    assert.ok(r.outputs["report-dir"]);
  }
  const r = await run({ SAER_PROJECT: "apps/web", SAER_BASE: "develop", SAER_BASELINE: "b.json", SAER_CONFIG: "c.json", SAER_FAIL_ON: "high", SAER_REPORT: "false" });
  assert.match(r.called, /^check apps\/web --sarif \S+ --comment \S+ --base=develop --baseline=b\.json --config=c\.json --fail-on=high$/);
});

test("a saer that stopped before it checked anything is never a pass, and the reason is said once", async () => {
  for (const CODE of ["0", "1", "2"]) {
    for (const SAYS_WHY of ["", "1"]) {
      const r = await run({ CODE, SILENT: "1", SAYS_WHY });
      assert.deepEqual([r.code, r.outputs.status], [2, "could_not_run"]);
      assert.equal(r.summary.match(/## Saer could not check this/g).length, 1);
      assert.equal(/::error/.test(r.out), !SAYS_WHY);
      assert.match(fs.readFileSync(r.outputs["comment-file"], "utf8"), /^<!-- saer-check main -->\n[\s\S]*not a pass/);
    }
  }
  for (const env of [{ SAER_PATH: "/no/such" }, { SAER_PATH: "", SAER_TEST_MACHINE: "Darwin x86_64" }, { SAER_PATH: "", SAER_TEST_MACHINE: "Linux x86_64" }, { SAER_PROJECT: "-x" }]) {
    const r = await run(env);
    assert.deepEqual([r.code, r.outputs.status, r.called], [2, "could_not_run", ""], JSON.stringify(env));
    assert.match(r.summary, /not a pass/);
  }
});

test("Linux on x64 and arm64 and Apple silicon Macs run it with npx; any other machine is refused and told which runner to use", async () => {
  const bin = fs.mkdtempSync(path.join(TMP, "npx-"));
  fs.writeFileSync(path.join(bin, "npx"), `#!/bin/sh\nshift 3\nexec "$STAND_IN" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "saer"), SAER, { mode: 0o755 });
  const env = { PATH: `${bin}:${process.env.PATH}`, STAND_IN: path.join(bin, "saer"), SAER_PATH: "", SAER_VERSION: "0.0.0", SAER_CACHE: bin };
  for (const machine of ["Linux x86_64", "Linux aarch64", "Darwin arm64"]) {
    for (const [CODE, status] of [["0", "passed"], ["1", "failed"], ["2", "could_not_run"]]) {
      const r = await run({ ...env, CODE, SAER_TEST_MACHINE: machine });
      assert.deepEqual([r.code, r.outputs.status], [Number(CODE), status], `${machine}\n${r.out}`);
      assert.match(r.called, /^check \. --sarif /);
    }
  }
  for (const machine of ["Darwin x86_64", "Linux armv7l", "MINGW64_NT-10.0 x86_64"]) {
    const r = await run({ ...env, SAER_TEST_MACHINE: machine });
    assert.deepEqual([r.code, r.outputs.status, r.called], [2, "could_not_run", ""], machine);
    assert.match(r.summary, /Use runs-on: ubuntu-latest/);
  }
  assert.match(read("examples/saer.yml"), /\n    runs-on: ubuntu-latest\n/);
});

test("a workflow written for v0.1.0 passes a runner key: it stops, names the Team Action, and the key goes nowhere", async () => {
  const r = await run({ SAER_TEAM_TOKEN: "true" });
  assert.deepEqual([r.code, r.called], [2, ""]);
  assert.match(r.summary, /Sammii-HK\/saer-cli\/action\/team/);
  const yml = read("action.yml");
  assert.deepEqual(yml.match(/.*inputs\.token\b.*/g).map((l) => l.trim().split(" #")[0]), ["SAER_TEAM_TOKEN: ${{ inputs.token != 'unset' }}"], "only whether it was passed");
  assert.match(yml, /\n {2}token:\n.*\n {4}default: unset\n/);
});

/** Just enough of GitHub's comments API. */
async function hub(comments, refuse, fn) {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      let said = {};
      if (req.method === "GET") said = comments.slice((url.searchParams.get("page") - 1) * 100, url.searchParams.get("page") * 100);
      else if (refuse) res.statusCode = refuse;
      else if (req.method === "POST") comments.push({ id: 900 + comments.length, user: { type: "Bot" }, body: JSON.parse(body).body });
      else comments.find((c) => url.pathname.endsWith("/" + c.id)).body = JSON.parse(body).body;
      res.end(JSON.stringify(said));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const say = async (status, text) => {
    const file = path.join(TMP, "comment.md");
    fs.writeFileSync(file, text);
    return start(process.execPath, [path.join(ACTION, "comment.cjs")], { GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: "a/b", SAER_TOKEN: "t", SAER_PULL: "7", SAER_STATUS: status, SAER_COMMENT_FILE: file });
  };
  try { await fn(say); } finally { server.close(); }
}

test("one comment for each project, changed in place; none for a clean pull request; a person's comment is never touched", async () => {
  const mark = "<!-- saer-check main -->\n";
  const comments = Array.from({ length: 130 }, (_, id) => ({ id, user: { type: "User" }, body: mark + "pasted by a person" }));
  await hub(comments, 0, async (say) => {
    assert.match((await say("passed", mark + "fine")).out, /no comment was added/);
    assert.equal(comments.length, 130);
    for (const [status, text] of [["failed", mark + "one"], ["failed", mark + "two"], ["passed", mark + "fine"], ["failed", "<!-- saer-check apps/web -->\nother"]]) await say(status, text);
  });
  assert.deepEqual(comments.slice(130).map((c) => c.body), [mark + "fine", "<!-- saer-check apps/web -->\nother"]);
  assert.ok(comments.slice(0, 130).every((c) => c.body.endsWith("person")));
});

test("a token that can only read is a warning, and the result stands", async () => {
  await hub([], 403, async (say) => {
    const r = await say("failed", "<!-- saer-check main -->\nx");
    assert.equal(r.code, 0);
    assert.match(r.out, /^::warning .*pull-requests: write/);
  });
});

test("pinned, asks for little, and the example is one job that uses this Action", () => {
  const uses = [...read("action.yml").matchAll(/uses: (.*)/g)].map((m) => m[1]);
  assert.ok(uses.length && uses.every((u) => /^actions\/[\w-]+@[0-9a-f]{40} # v[\d.]+$/.test(u)), uses.join("\n"));
  assert.ok([...read("action.yml").matchAll(/run: (.*)/g)].every((m) => !m[1].includes("${{")), "an input is never pasted into a script");
  assert.match(read("action.yml"), /head\.repo\.full_name == github\.repository/);
  const example = read("examples/saer.yml");
  assert.deepEqual(example.split("\njobs:\n")[1].match(/^ {2}[\w-]+:$/gm), ["  check:"]);
  assert.match(example, /uses: Sammii-HK\/saer-cli\/action@action-v\d+\.\d+\.\d+ /);
  // Tags that start with v are releases of the launcher. Only the old v0.1.0 was ever one of this Action; "ref" is a placeholder.
  for (const f of ["README.md", "examples/saer.yml", "team/README.md", "team/examples/saer.yml"])
    for (const [, tag] of read(f).matchAll(/Sammii-HK\/saer-cli\/action(?:\/team)?@([\w.-]+)/g)) assert.match(tag, /^(action-v\d+\.\d+\.\d+|v0\.1\.0|ref)$/, f);
  assert.match(example, /\npermissions:\n {2}contents: read\n/);
  for (const f of ["action.yml", "examples/saer.yml"]) assert.doesNotMatch(read(f), /pull_request_target/);
});

test("every example in the repository names the one Action version written in action/VERSION", () => {
  const version = read("VERSION").trim();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const root = path.resolve(ACTION, "..");
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (["node_modules", ".git", "dist"].includes(e.name) ? [] : files(path.join(dir, e.name))) : /\.(md|ya?ml)$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const used = [], wrong = [];
  for (const file of files(root)) {
    const text = fs.readFileSync(file, "utf8"), name = path.relative(root, file);
    for (const [, ref] of text.matchAll(/Sammii-HK\/saer-cli(?:\/[\w-]+)*@([\w.-]*\w)/g)) {
      if (ref === "ref" || ref === "v0.1.0") continue; // a stand-in for any ref, and the old Team check, whose tag stays
      (ref === `action-v${version}` ? used : wrong).push(`${name}: ${ref}`);
    }
    for (const [tag] of text.matchAll(/action-v\d[\w.-]*\w/g)) if (tag !== `action-v${version}`) wrong.push(`${name}: ${tag}`);
  }
  assert.deepEqual(wrong, [], `not action-v${version}`);
  assert.ok(new Set(used.map((u) => u.split(":")[0])).size >= 4, "the free and the Team check, each in its README and its example");
});
