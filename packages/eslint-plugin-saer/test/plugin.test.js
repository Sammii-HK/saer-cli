"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const PACKAGE = path.join(__dirname, "..");
const SAMPLE = path.join(__dirname, "sample");
const LAUNCHER = path.join(SAMPLE, "launcher.js");
const FORM = "src/features/booking/BookingForm.tsx";
const SUMMARY = "src/features/booking/Summary.tsx";
const CARD = "src/features/classes/ClassCard.tsx";
const CSS = "src/styles/globals.css";
const VERSIONS = { 8: "eslint-8", 9: "eslint-9", 10: "eslint" };

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "eslint-plugin-saer-")));
process.on("exit", () => fs.rmSync(temporary, { recursive: true, force: true }));

let count = 0;
function project({ scan = true, sample = "", extra = "" } = {}) {
  const root = path.join(temporary, `p${++count}`);
  fs.cpSync(path.join(SAMPLE, "project"), root, { recursive: true });
  fs.symlinkSync(path.join(PACKAGE, "node_modules"), path.join(root, "node_modules"));
  fs.writeFileSync(path.join(root, "eslint.config.cjs"), `
const saer = require(${JSON.stringify(PACKAGE)});
const config = [
  { ignores: ["eslint.config.cjs"] },
  { files: ["**/*.{ts,tsx}"], languageOptions: { parser: require("@typescript-eslint/parser"), parserOptions: { ecmaFeatures: { jsx: true } } } },
  saer.configs[process.env.CONFIG || "recommended"],
  ${extra}
];
if (process.env.WITH_CSS) config.push({ files: ["**/*.css"], plugins: { css: require("@eslint/css").default }, language: "css/css", languageOptions: { tolerant: true } });
module.exports = config;
`);
  if (scan) assert.equal(scanIn(root, { SAMPLE: sample }).status, 0);
  return root;
}
const env = (more) => ({ ...process.env, SAER_BIN: LAUNCHER, ...more });
const scanIn = (root, more, args = []) => spawnSync(process.execPath, [path.join(PACKAGE, "bin/eslint-plugin-saer.js"), "scan", root, ...args], { cwd: root, encoding: "utf8", env: env(more) });
function lint(root, { version = 10, args = [], more = {} } = {}) {
  const folder = path.dirname(require.resolve(`${VERSIONS[version]}/package.json`));
  const files = more.WITH_CSS ? ["."] : ["src/**/*.tsx"];
  const child = spawnSync(process.execPath, [path.join(folder, "bin/eslint.js"), "-f", "json", ...args, ...files], { cwd: root, encoding: "utf8", env: env(more) });
  let results = [];
  try {
    results = JSON.parse(child.stdout);
  } catch {
    assert.fail(`eslint ${version} printed no JSON: ${child.stderr}${child.stdout}`);
  }
  const all = results.flatMap((file) => file.messages.map((message) => ({ file: path.relative(root, file.filePath), ...message })));
  return { status: child.status, stderr: child.stderr, all, results, places: all.map((one) => `${one.file}:${one.line}:${one.column} ${one.ruleId}`) };
}
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");
const write = (root, file, text) => fs.writeFileSync(path.join(root, file), text);

const EXPECTED = [
  `${FORM}:6:27 saer/problem`, `${FORM}:6:41 saer/problem`, `${FORM}:6:67 saer/problem`, `${FORM}:9:9 saer/problem`, `${FORM}:10:9 saer/warning`, `${FORM}:13:9 saer/problem`,
  `${SUMMARY}:9:9 saer/problem`, `${SUMMARY}:16:7 saer/warning`, `${CARD}:3:25 saer/problem`, `${CARD}:4:7 saer/warning`,
];
const UNFIXED = [`${SUMMARY}:9:9 saer/problem`, `${SUMMARY}:16:7 saer/warning`, `${CARD}:4:7 saer/warning`];

for (const version of [8, 9, 10]) {
  test(`ESLint ${version}: shows each finding in its place, and --fix makes exactly Saer's edits`, () => {
    const root = project();
    assert.deepEqual(lint(root, { version }).places, EXPECTED);
    assert.deepEqual(lint(root, { version, args: ["--fix"] }).places, UNFIXED);
    const { applyHunks, parseDiff } = require("../lib/diff.js");
    const diffs = parseDiff(JSON.parse(read(SAMPLE, "fix.json")).diff);
    for (const file of [FORM, CARD]) assert.equal(read(root, file), applyHunks(read(SAMPLE, `project/${file}`), diffs.get(file)));
    // The next run still knows the fixed files, without another scan.
    const again = lint(root, { version });
    assert.deepEqual(again.places, UNFIXED);
    assert.equal(again.stderr, "");
  });

  test(`ESLint ${version}: a changed file shows nothing, says so, and keeps its disable comments`, () => {
    const root = project();
    const changed = read(root, SUMMARY).replace("        <button", "        {/* eslint-disable-next-line saer/problem -- the icon is labelled by its row */}\n        <button");
    write(root, SUMMARY, changed);
    const { places, stderr, all } = lint(root, { version, args: ["--fix", "--report-unused-disable-directives"] });
    assert.ok(!places.some((place) => place.startsWith(SUMMARY)), places.join("\n"));
    assert.ok(all.length > 0);
    assert.equal(read(root, SUMMARY), changed);
    assert.match(stderr, /1 of 9 files changed since the last scan/);
  });
}

test("ESLint 10 and 9 show and fix findings in CSS files", () => {
  for (const version of [9, 10]) {
    const root = project();
    const more = { WITH_CSS: "1" };
    assert.ok(lint(root, { version, more }).places.includes(`${CSS}:19:3 saer/warning`));
    assert.ok(!lint(root, { version, more, args: ["--fix"] }).places.some((place) => place.startsWith(CSS)));
    assert.match(read(root, CSS), /prefers-reduced-motion/);
  }
});

test("no scan: the lint passes and says why, and strict fails once", () => {
  const root = project({ scan: false });
  const plain = lint(root);
  assert.deepEqual([plain.status, plain.places], [0, []]);
  assert.match(plain.stderr, /nothing from Saer is shown here, and that is not a clean result\. There is no scan yet/);
  const strict = lint(root, { more: { CONFIG: "strict" } });
  assert.equal(strict.status, 1);
  assert.deepEqual(strict.all.map((one) => one.ruleId), ["saer/current"]);
});

test("strict: what fails saer check is an error, possible matches are shown with a suggestion, a changed file is an error", () => {
  const root = project();
  write(root, CARD, `${read(root, CARD)}\n`);
  const { status, all } = lint(root, { more: { CONFIG: "strict" } });
  assert.equal(status, 1);
  assert.ok(all.filter((one) => one.ruleId === "saer/problem").every((one) => one.severity === 2));
  assert.deepEqual(all.filter((one) => one.file === CARD).map((one) => one.ruleId), ["saer/current"]);
  assert.deepEqual(all.filter((one) => one.ruleId === "saer/possible-match").map((one) => [one.file, one.line, one.fix]), [[FORM, 17, undefined], [SUMMARY, 14, undefined]]);
});

test("a change anywhere withholds fixes and suggestions, but not the findings of unchanged files", () => {
  const root = project();
  const before = lint(root).all;
  assert.ok(before.find((one) => one.file === SUMMARY && one.line === 9).suggestions.length === 1);
  write(root, CSS, read(root, CSS).replace("@theme", "/* new */ @theme"));
  const after = lint(root).all;
  assert.equal(after.length, before.length);
  assert.ok(after.every((one) => !one.fix && !one.suggestions));
});

test("a possible match is offered as a suggestion only, with Saer's own edit", () => {
  const root = project();
  const match = lint(root, { more: { CONFIG: "strict" } }).all;
  // CONFIG=strict and the same results: the FORM match carries the exact swap.
  const found = match.find((one) => one.file === FORM && one.ruleId === "saer/possible-match");
  assert.equal(found.suggestions[0].fix.text, "text-danger");
  assert.equal(read(root, FORM).slice(...found.suggestions[0].fix.range), "text-[#c0362c]");
});

test("disabling works: by comment, by rule, and by Saer's own rule name", () => {
  const root = project({ extra: `{ settings: { saer: { ignore: ["a11y.*"] } } }, { files: ["**/ClassCard.tsx"], rules: { "saer/problem": "off" } },` });
  assert.deepEqual(lint(root).places, EXPECTED.slice(0, 3));
  // A comment that was there when the project was scanned.
  const { hash, RESULTS } = require("../lib/results.js");
  const second = project();
  const text = read(second, CARD).replace("    <article", "    // eslint-disable-next-line saer/problem\n    <article");
  write(second, CARD, text);
  const results = JSON.parse(read(second, RESULTS));
  const entry = results.files[CARD];
  const by = text.length - fs.readFileSync(path.join(SAMPLE, "project", CARD), "utf8").length;
  entry.sha256 = hash(text);
  for (const one of [...entry.findings, ...entry.units[0].edits]) { one.start += by; if (one.end) one.end += by; }
  write(second, RESULTS, JSON.stringify(results));
  assert.deepEqual(lint(second).places.filter((place) => place.startsWith(CARD)), [`${CARD}:5:7 saer/warning`]);
});

test("fixes: false shows findings and never edits", () => {
  const root = project({ extra: "{ settings: { saer: { fixes: false } } }," });
  assert.deepEqual(lint(root, { args: ["--fix"] }).places, EXPECTED);
});

test("eslint --cache does not hide a new scan", () => {
  const root = project({ scan: false });
  assert.equal(lint(root, { args: ["--cache"] }).all.length, 0);
  scanIn(root);
  assert.deepEqual(lint(root, { args: ["--cache"] }).places, EXPECTED);
  assert.deepEqual(lint(root, { args: ["--cache"] }).places, EXPECTED);
});

test("Windows line endings and a byte order mark do not move a finding", () => {
  const root = project({ scan: false });
  write(root, SUMMARY, `\ufeff${read(root, SUMMARY)}`);
  write(root, CARD, read(root, CARD).replace(/\n/g, "\r\n"));
  scanIn(root);
  const { places } = lint(root);
  assert.ok(places.includes(`${SUMMARY}:16:7 saer/warning`) && places.includes(`${CARD}:4:7 saer/warning`));
});

test("the scan command: free, uncounted, kept out of git", () => {
  const root = project({ scan: false });
  const log = path.join(root, "calls.txt");
  scanIn(root, { SAMPLE_LOG: log });
  const calls = read(root, "calls.txt").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(calls.map((call) => call.args[0]), ["check", "fix"]);
  assert.ok(calls[0].args.includes("--all") && !calls[1].args.includes("--write"));
  assert.ok(calls.every((call) => call.telemetry === "1"));
  assert.equal(read(root, ".saer/eslint/.gitignore"), "*\n");
});

test("the scan command skips the scan when no file changed, and only then", () => {
  const root = project({ scan: false });
  // npm puts the real saer-cli in this package's node_modules, as its peer. The project gets its own folder with the stand-in.
  fs.unlinkSync(path.join(root, "node_modules"));
  const folder = path.join(root, "node_modules/saer-cli");
  fs.mkdirSync(folder, { recursive: true });
  write(folder, "package.json", JSON.stringify({ name: "saer-cli", version: "0.2.0-beta.14", bin: { saer: "saer.cjs" } }));
  write(folder, "saer.cjs", `process.argv[1] = ${JSON.stringify(LAUNCHER)}; require(${JSON.stringify(LAUNCHER)});`);
  const log = path.join(temporary, "reuse.txt");
  const calls = (args) => {
    fs.writeFileSync(log, "");
    assert.equal(scanIn(root, { SAER_BIN: "", SAMPLE_LOG: log }, args).status, 0);
    return fs.readFileSync(log, "utf8").split("\n").filter(Boolean).length;
  };
  assert.deepEqual([calls(), calls(), calls(["--force"])], [2, 0, 2]);
  write(root, "src/New.tsx", "export const a = 1;\n");
  assert.deepEqual([calls(), calls()], [2, 0]);
  write(root, CSS, `${read(root, CSS)}\n`);
  assert.deepEqual([calls(), calls()], [2, 0]);
});

test("when Saer cannot scan, one message says why, the lint still runs, and nothing looks clean", () => {
  for (const [sample, reason, strictStatus] of [
    ["unsupported", /does not run on this system yet/, 0], ["no-engine", /Connect to the internet.*did not leave optional packages out/, 1], ["crash", /something broke/, 1],
    ["old", /too old for ESLint/, 1], ["newer", /newer than this plugin understands/, 1],
  ]) {
    const root = project({ scan: false });
    const { status, stdout, stderr } = scanIn(root, { SAMPLE: sample });
    assert.deepEqual([status, stdout, stderr.trim().split("\n").length], [0, "", 1], stderr);
    assert.match(stderr, reason);
    assert.match(stderr, /not a clean result/);
    assert.equal(scanIn(root, { SAMPLE: sample }, ["--required"]).status, 2);
    const run = lint(root);
    assert.deepEqual([run.status, run.places, run.stderr.trim().split("\n").length], [0, [], 1]);
    assert.match(run.stderr, reason);
    // strict asks for results, so it fails once, but not on a computer Saer does not support.
    const strict = lint(root, { more: { CONFIG: "strict" } });
    assert.deepEqual([strict.status, strict.all.length], [strictStatus, strictStatus], sample);
    assert.match(strict.stderr, reason);
    // The next good scan replaces the reason.
    assert.equal(scanIn(root).status, 0);
    assert.deepEqual(lint(root).places, EXPECTED);
    // And a scan that fails later keeps the good results.
    scanIn(root, { SAMPLE: sample });
    assert.deepEqual(lint(root).places, EXPECTED);
  }
});

test("saer-cli that is missing or too old is named, with the command that adds it", () => {
  const { findLauncher, tooOld } = require("../lib/scan.js");
  assert.deepEqual(["0.1.0", "0.2.0-beta.13", "0.2.0-beta.14", "0.2.0-beta.15", "0.2.0", "0.3.0-beta.1", "1.0.0"].map(tooOld), [true, true, false, false, false, false, false]);
  const home = process.env.HOME;
  const bin = process.env.SAER_BIN;
  process.env.HOME = temporary;
  delete process.env.SAER_BIN;
  try {
    let message = "";
    try {
      findLauncher(temporary);
    } catch (error) {
      message = error.message;
    }
    // This package's own development install may hold saer-cli, and then it is found.
    assert.ok(!message || /not installed here.*npm install --save-dev saer-cli@latest/.test(message), message);
  } finally {
    process.env.HOME = home;
    if (bin !== undefined) process.env.SAER_BIN = bin;
  }
});

test("a mistyped command, option or folder is refused with exit 2", () => {
  const root = project({ scan: false });
  assert.equal(scanIn(root, {}, ["--nope"]).status, 2);
  const missing = spawnSync(process.execPath, [path.join(PACKAGE, "bin/eslint-plugin-saer.js"), "scan", "nowhere"], { cwd: root, encoding: "utf8", env: env() });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /There is no folder nowhere/);
});

test("a project with no tokens is told what was not checked", () => {
  const root = project({ scan: false });
  const first = scanIn(root, { SAMPLE: "no-tokens" });
  assert.equal(first.status, 0);
  assert.match(first.stdout, /No design tokens for colours were found/);
  assert.ok(!/No design tokens/.test(scanIn(root, { SAMPLE: "clean" }, ["--force"]).stdout), "a tidy project with tokens is not told that");
});

test("what the scan left out is said", () => {
  const root = project({ scan: false });
  const { stdout } = scanIn(root, { SAMPLE: "left-out" });
  assert.match(stdout, /1 left out by a saer-ignore comment/);
  assert.match(stdout, /1 saer-ignore comment with no reason, so not used: src\/App\.tsx:3/);
  const noFix = project({ scan: false });
  assert.match(scanIn(noFix, { SAMPLE: "no-fix" }).stdout, /could not plan its fixes/);
  const { places, all } = lint(noFix);
  const lines = (list) => list.map((place) => place.replace(/:\d+ /, " "));
  assert.deepEqual(lines(places), lines(EXPECTED));
  assert.ok(all.every((one) => !one.fix));
});

test("a package inside a repository: names from the top of the repository still find their files", () => {
  const top = path.join(temporary, "mono");
  const root = path.join(top, "apps/web");
  fs.cpSync(project({ scan: false }), root, { recursive: true });
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: top }).status, 0);
  const { stdout } = scanIn(root, { SAMPLE_PREFIX: "apps/web/" });
  assert.match(stdout, /7 problems, 4 warnings and 2 possible matches/);
  assert.ok(!/exact place/.test(stdout), stdout);
  assert.deepEqual(lint(root).places, EXPECTED);
});

test("old results of one package do not hide newer results of the whole repository", () => {
  const { RESULTS } = require("../lib/results.js");
  const root = project();
  const nested = path.join(root, "src/features");
  const stale = JSON.parse(read(root, RESULTS));
  stale.files = { "classes/ClassCard.tsx": { sha256: "0".repeat(64), mtimeMs: 1, size: 1, findings: [] } };
  fs.mkdirSync(path.join(nested, path.dirname(RESULTS)), { recursive: true });
  write(nested, RESULTS, JSON.stringify(stale));
  assert.deepEqual(lint(root).places, EXPECTED);
});

test("a file outside every scan is counted, and the rest is still shown", () => {
  const { RESULTS } = require("../lib/results.js");
  const root = project();
  fs.mkdirSync(path.join(root, "src/features", path.dirname(RESULTS)), { recursive: true });
  const results = JSON.parse(read(root, RESULTS));
  results.files = Object.fromEntries(Object.entries(results.files).filter(([name]) => name.startsWith("src/features/")).map(([name, entry]) => [name.slice("src/features/".length), entry]));
  write(root, path.join("src/features", RESULTS), JSON.stringify(results));
  fs.rmSync(path.join(root, ".saer"), { recursive: true });
  const { places, stderr } = lint(root);
  assert.deepEqual(places, EXPECTED);
  assert.match(stderr, /^Saer: 6 of 9 files changed since the last scan or were not in it/);
});

test("ESLint in several threads says one thing once, and a cached run still says it", () => {
  const root = project({ scan: false });
  const lines = (args, more) => lint(root, { args, more }).stderr.split("\n").filter((line) => line.startsWith("Saer:"));
  assert.equal(lines(["--concurrency", "2"]).length, 1);
  assert.equal(lint(root, { args: ["--concurrency", "2"], more: { CONFIG: "strict" } }).all.length, 1);
  for (let time = 0; time < 2; time++) assert.match(lines(["--cache"]).join(), /There is no scan yet/);
  scanIn(root);
  assert.deepEqual(lines(["--cache"]), []);
  write(root, CARD, `${read(root, CARD)}\n`);
  assert.match(lines(["--concurrency", "2"]).join(), /^Saer: 1 of 9 files changed/);
  lines(["--cache"]);
  assert.match(lines(["--cache"]).join(), /^Saer: 1 file in this project changed/);
});

test("the npm package called saer is never run", () => {
  const { findLauncher } = require("../lib/scan.js");
  const root = path.join(temporary, "stranger");
  fs.mkdirSync(path.join(root, "node_modules/saer"), { recursive: true });
  write(root, "package.json", "{}");
  write(root, "node_modules/saer/package.json", JSON.stringify({ name: "saer", bin: "x.js" }));
  const home = process.env.HOME;
  process.env.HOME = root;
  try {
    let found = null;
    try {
      found = findLauncher(root).file;
    } catch (error) {
      assert.match(error.message, /saer-cli/);
    }
    assert.ok(!found || !found.includes(`${path.sep}saer${path.sep}`));
  } finally {
    process.env.HOME = home;
  }
});

test("a file saved during the scan has no results", () => {
  const root = project({ sample: "saved-meanwhile" });
  assert.ok(!lint(root).places.some((place) => place.startsWith(CARD)));
});

test("edits that do not reproduce Saer's own diff are not offered", () => {
  const root = project({ sample: "wrong-diff" });
  const { all } = lint(root);
  assert.equal(all.filter((one) => one.fix).length, 0);
  assert.ok(all.some((one) => one.file === FORM));
});

test("any subset of fixes is recognised exactly, and any other change is not", () => {
  const { reconcile, mover, RESULTS } = require("../lib/results.js");
  const root = project();
  const entry = JSON.parse(read(root, RESULTS)).files[FORM];
  const source = read(root, FORM);
  let seed = 7;
  const random = (limit) => (seed = (seed * 48271) % 2147483647) % limit;
  for (let set = 0; set < 1 << entry.units.length; set++) {
    const applied = new Set(entry.units.map((_, unit) => unit).filter((unit) => set & (1 << unit)));
    const edits = [...applied].flatMap((unit) => entry.units[unit].edits).sort((a, b) => b.start - a.start);
    let text = source;
    for (const edit of edits) text = text.slice(0, edit.start) + edit.after + text.slice(edit.start + edit.before.length);
    const found = reconcile(text, entry);
    assert.deepEqual([...found.applied].sort(), [...applied].sort());
    const move = mover(entry, found.applied);
    for (const finding of entry.findings) {
      if (!applied.has(finding.unit)) assert.equal(text.split("\n")[text.slice(0, move(finding.start)).split("\n").length - 1].trim().slice(0, 6), source.split("\n")[finding.line ? finding.line - 1 : 16].trim().slice(0, 6));
    }
    for (let change = 0; change < 20; change++) {
      const at = random(text.length);
      assert.equal(reconcile(`${text.slice(0, at)}~${text.slice(at)}`, entry), null);
      if (text[at] !== "~") assert.equal(reconcile(`${text.slice(0, at)}~${text.slice(at + 1)}`, entry), null);
    }
  }
});

test("the package holds no Saer rule, message or value of its own", () => {
  const check = JSON.parse(read(SAMPLE, "check.json"));
  const code = ["lib", "bin"].flatMap((folder) => fs.readdirSync(path.join(PACKAGE, folder)).map((file) => read(PACKAGE, `${folder}/${file}`))).join("\n");
  for (const { rule, label, fix } of [...check.problems, ...check.warnings, ...check.possibleMatches]) {
    for (const secret of [rule, label, fix].filter(Boolean)) assert.ok(!code.includes(secret), secret);
  }
  assert.ok(!/\b(?:a11y|contrast|radius|spacing)\b/i.test(code), "the code names something Saer checks");
  assert.deepEqual(require("../package.json").dependencies, undefined);
});
