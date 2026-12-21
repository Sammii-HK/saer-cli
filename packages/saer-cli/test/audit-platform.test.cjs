// scripts/audit-public.sh --platform-package: a built platform package may hold the compiled engine (engine-bin and the .so and
// .dylib files in it) and nothing else the audit refuses. Planted Python, bytecode, prose notes and compiled files elsewhere
// still fail. Names are not checked here (--no-names); the founder's real denylist stays outside the repository.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const script = path.resolve(__dirname, "../../../scripts/audit-public.sh");
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-audit-pkg-")));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// Spelled in pieces so this file does not trip the repository's own audit.
const PHASE_NOTE = `# Sources\n\n## ${"Phase"} ${"6.6"} notes\n\nfrom ${"phase"}${"6.6"}-notes/lib/x\n`;
const HOME_PATH = `const p = '/${"Users"}/someone/work';\n`;

function pkg(extra = {}) {
  const dir = fs.mkdtempSync(path.join(TMP, "pkg-"));
  const files = {
    "package.json": '{"name":"@lunar-computing/saer-darwin-arm64"}\n',
    "README.md": "# engine package\n",
    "bin/saer-free.cjs": "console.log('free');\n",
    "engine-bin/saer-free": "\u0000\u0001binary\n",
    "engine-bin/_ssl.so": "\u0000\u0001binary\n",
    "engine-bin/libpython3.12.dylib": "\u0000\u0001binary\n",
    "engine-bin/framework_data/tailwindcss_v4.1.17_colors.json": "{}\n",
    ...extra,
  };
  for (const [name, text] of Object.entries(files)) {
    if (text === null) continue;
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const audit = (dir, ...flags) => spawnSync("bash", [script, "--no-names", ...flags, dir], { encoding: "utf8" });

test("a clean platform package passes with --platform-package and fails without it (compiled files are refused by default)", () => {
  const dir = pkg();
  const ok = audit(dir, "--platform-package");
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const plain = audit(dir);
  assert.equal(plain.status, 1);
  assert.match(plain.stdout, /engine-bin/);
});

test("--platform-package still fails on planted Python, bytecode, prose notes and compiled files outside engine-bin", () => {
  const cases = {
    "Python source in engine-bin": { "engine-bin/helper.py": "x = 1\n" },
    "bytecode in engine-bin": { "engine-bin/helper.pyc": "\u0000" },
    "Python source at the root": { "tool.py": "x = 1\n" },
    "a SOURCE.md style note with phase headings": { "engine-bin/framework_data/SOURCE.md": PHASE_NOTE },
    "a prose note at the root": { "NOTES.md": `## ${"Phase"} 11 typography\n` },
    "a home folder path": { "bin/saer-free.cjs": HOME_PATH },
    "the evidence folder name": { "README.md": `see ${"saer"}-${"evidence"} for the data\n` },
    "a shared library outside engine-bin": { "bin/native.dylib": "\u0000" },
    "a held out data folder": { [`${"held"}${"out"}1/data.json`]: "{}\n" },
  };
  for (const [what, files] of Object.entries(cases)) {
    const r = audit(pkg(files), "--platform-package");
    assert.equal(r.status, 1, `${what} must fail: ${r.stdout}${r.stderr}`);
  }
});

test("a markdown note inside engine-bin fails even though engine-bin itself is allowed", () => {
  const r = audit(pkg({ "engine-bin/framework_data/SOURCE.md": "Extracted by hand.\n" }), "--platform-package");
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /SOURCE\.md/);
});
