// Nothing opens a browser unless asked: sign-in opens a page only for a person at a terminal (never in CI, with no terminal,
// SAER_NO_OPEN, --no-browser or --json), and a free scan never calls an opener. A recording `open` and `xdg-open` sit first on
// PATH; every run below must leave them uncalled. Also: the launcher adds nothing under the wide free scan's own first screen.
//
//   ESBUILD=/path/to/esbuild node --test test/never-opens.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const account = require("../src/bin/account.js");
const free = require("../src/installer/free.cjs");

const skip = esbuild() ? false : "no esbuild (set ESBUILD or run npm install)";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-never-opens-")));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test("sign-in opens a browser only for a person at a terminal: never in CI, with no terminal, SAER_NO_OPEN, --no-browser or --json", () => {
  assert.equal(account.browserSkipReason({}, false, true), null);
  assert.equal(account.browserSkipReason({ CI: "0" }, false, true), null);
  assert.equal(account.browserSkipReason({ CI: "false" }, false, true), null);
  assert.match(account.browserSkipReason({ CI: "true" }, false, true), /CI/);
  assert.match(account.browserSkipReason({ CI: "1" }, false, true), /CI/);
  assert.match(account.browserSkipReason({}, false, false), /no terminal/);
  assert.match(account.browserSkipReason({ SAER_NO_OPEN: "1" }, false, true), /SAER_NO_OPEN/);
  assert.match(account.browserSkipReason({}, true, true), /--no-browser/);
});

test("under the wide free scan (schema 2) the launcher adds no line of its own, not even when nothing was found", () => {
  assert.deepEqual(free.findingLines({ schema: 2, counts: { exact_drift: 0 }, topFindings: [], findings: [] }), []);
  assert.deepEqual(free.findingLines({ schema: 2, counts: { exact_drift: 3 }, topFindings: [], findings: [{}] }), []);
  // an older colour only engine (no schema) still gets its line
  assert.ok(free.findingLines({ counts: { exact_drift: 0 }, topFindings: [] }).join("\n").includes("No hard-coded colours found"));
});

async function withFakeOpeners(fn) {
  const buildDir = fs.mkdtempSync(path.join(TMP, "launcher-"));
  const launcher = buildDev(path.join(buildDir, "saer.cjs"));
  const bin = path.join(buildDir, "fakebin");
  const calls = path.join(buildDir, "opener-calls.log");
  fs.mkdirSync(bin);
  for (const name of ["open", "xdg-open"]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $@" >> ${calls}\n`, { mode: 0o755 });
  }
  const w = await world({ launcher });
  try {
    await fn(w, { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "") });
  } finally { await w.close(); }
}

test("saer login prints the address and code and calls no opener without a terminal, with --no-browser, --json, CI or SAER_NO_OPEN", { skip, timeout: 120000 }, async () => {
  await withFakeOpeners(async (w, { PATH, calls }) => {
    await w.run(["--version"], { extra: { PATH } }); // the free preview first, as a new user would
    const cases = [
      { args: ["login"], extra: {}, why: /no terminal/ },
      { args: ["login", "--no-browser"], extra: {}, why: /--no-browser or --json/ },
      { args: ["login", "--json"], extra: {}, why: /--no-browser or --json/ },
      { args: ["login"], extra: { CI: "true" }, why: /no terminal|CI run/ },
      { args: ["login"], extra: { SAER_NO_OPEN: "1" }, why: /no terminal|SAER_NO_OPEN/ },
    ];
    for (const c of cases) {
      fs.rmSync(path.join(w.home, ".config/saer/session.json"), { force: true }); // each case signs in afresh
      const r = await w.run(c.args, { extra: { PATH, ...c.extra } });
      assert.equal(r.code, 0, `${c.args.join(" ")} ${JSON.stringify(c.extra)}: ${r.stdout}${r.stderr}`);
      assert.match(r.stdout, /To sign in, open this address in any browser:/);
      assert.match(r.stdout, /Check that the page shows this code: /);
      assert.match(r.stdout, c.why);
      assert.match(r.stdout, /Nothing is saved until you approve/);
    }
    assert.equal(calls(), "", "no opener was called");
  });
});

test("a free scan, with and without a report, never calls an opener", { skip }, async () => {
  await withFakeOpeners(async (w, { PATH, calls }) => {
    for (const args of [["scan", "--free"], ["scan", "--free", "--json"], ["scan"]]) {
      const r = await w.run(args, { extra: { PATH, FAKE_FREE_SUMMARY: JSON.stringify({ schema: 2, counts: { exact_drift: 0, findings: 0 }, topFindings: [], findings: [] }) } });
      assert.ok([0, 2].includes(r.code), `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    }
    assert.equal(calls(), "", "no opener was called");
  });
});
