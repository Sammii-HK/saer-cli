// The changelog rules: the package version has a section, newest first, plain wording. Also the places that must
// carry the changelog: the package's files list and the README.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const pkgDir = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
const text = fs.readFileSync(path.join(pkgDir, "CHANGELOG.md"), "utf8");
const load = () => import("../scripts/check-changelog.mjs");

test("the changelog has a section for the version in package.json and passes every rule", async () => {
  const { checkChangelog } = await load();
  assert.deepEqual(checkChangelog(text, pkg.version), []);
});

test("the changelog ships in the package and the README links to it", () => {
  assert.ok(pkg.files.includes("CHANGELOG.md"));
  assert.match(fs.readFileSync(path.join(pkgDir, "README.md"), "utf8"), /\]\(CHANGELOG\.md\)|\/CHANGELOG\.md\)/);
  assert.match(pkg.scripts.test, /changelog\.test\.cjs/, "wired to the package test script");
  assert.match(pkg.scripts.prepublishOnly, /check-changelog/, "and checked again before a publish");
});

test("the check fails when the version has no section", async () => {
  const { checkChangelog } = await load();
  const problems = checkChangelog(text, "0.9.0");
  assert.ok(problems.some((p) => p.includes('no "## 0.9.0" section')), problems.join("\n"));
  assert.ok(checkChangelog(text, pkg.version.replace(/\d+$/, (n) => +n + 1)).length > 0, "the next version has no section yet");
});

test("the check fails when the newest section is not the package version", async () => {
  const { checkChangelog } = await load();
  const problems = checkChangelog(text, "0.1.0");
  assert.ok(problems.some((p) => /newest section is/.test(p)), problems.join("\n"));
});

test("the next version may sit on top marked unreleased, and the marker must go once package.json reaches it", async () => {
  const { checkChangelog } = await load();
  const doc = (first) => `# Changelog\n\n## ${first}\n\n### Added\n\n* new\n\n## 1.0.0\n\n### Added\n\n* a thing\n`;
  assert.deepEqual(checkChangelog(doc("1.1.0 (unreleased)"), "1.0.0"), []);
  assert.ok(checkChangelog(doc("1.1.0 (unreleased)"), "1.1.0").some((p) => /still marked unreleased/.test(p)));
  assert.deepEqual(checkChangelog(doc("1.1.0"), "1.1.0"), []);
  assert.ok(checkChangelog(doc("1.1.0"), "1.0.0").some((p) => /newest section is 1\.1\.0/.test(p)), "unmarked, it is refused as before");
  assert.ok(checkChangelog(doc("0.9.0 (unreleased)"), "1.0.0").length > 0, "an older version cannot be unreleased");
});

test("a release needs its date at the top of its section, and the versions before it have theirs", async () => {
  const { checkChangelog, sections } = await load();
  const doc = (body) => `# Changelog\n\n## 1.0.0\n\n${body}### Added\n\n* a thing\n`;
  assert.deepEqual(checkChangelog(doc("Released 23 December 2026. A thing.\n\n"), "1.0.0", { release: true }), []);
  for (const body of ["", "A thing.\n\n", "Released soon.\n\n"]) assert.ok(checkChangelog(doc(body), "1.0.0", { release: true }).some((p) => /open with its date/.test(p)), body);
  assert.deepEqual(checkChangelog(doc("A thing.\n\n"), "1.0.0"), [], "asked for only when releasing");
  assert.match(sections(text)[1].body, /^\s*Released \d{1,2} [A-Z][a-z]+ 20\d\d\. /, "the last release");
});

test("the check fails on a draft, wrong order, wrong headings and wording rules", async () => {
  const { checkChangelog } = await load();
  const doc = (body) => `# Changelog\n\n${body}`;
  const ok = "## 1.0.0\n\n### Added\n\n* a thing\n";
  assert.deepEqual(checkChangelog(doc(ok), "1.0.0"), []);
  const bad = (body, re) => assert.ok(checkChangelog(doc(body), "1.0.0").some((p) => re.test(p)), `${re}: ${checkChangelog(doc(body), "1.0.0").join(" | ")}`);
  bad("## 1.0.0\n\nDRAFT from commit subjects since tag v0.1.0.\n\n### Added\n\n* x\n", /still a draft/);
  bad("## 0.9.0\n\n### Added\n\n* x\n\n## 1.0.0\n\n### Added\n\n* x\n", /must come above/);
  bad("## 1.0.0\n\n### Fixed\n\n* x\n\n### Added\n\n* y\n", /order/);
  bad("## 1.0.0\n\n### Notes\n\n* x\n", /not one of/);
  bad("## 1.0.0\n\n### Added\n\n* a thing — and more\n", /em or en dash/);
  bad("## 1.0.0\n\n### Added\n\n* a thing - and more\n", /spaced hyphen/);
  bad("## 1.0.0\n\n### Added\n\n* costs $5 a month\n", /price/);
  bad("## 1.0.0\n\n### Added\n\n* see https://example.com\n", /web address/);
  bad("## 1.0.0\n\n### Added\n\n* see the Sammii-HK repository\n", /repository name/);
  bad("## 1.0.0 (release candidate)\n\n### Added\n\n* x\n", /bare version/);
  assert.deepEqual(checkChangelog(doc("## 1.0.0\n\n### Added\n\n* use `saer scan --free` and a well-known name\n"), "1.0.0"), [], "hyphens in flags and compound words are fine");
});
