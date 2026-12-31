// Which edition `saer scan` and `saer fix` run when a full engine is on the machine. Signed out, sign-in expired or access ended:
// the free one, with one line and never a wall. Access that could not be checked is told apart from access that ended. --json names the edition.
//
//   ESBUILD=/path/to/esbuild node --test test/edition.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");

const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the launcher runs only on macOS with Apple Silicon";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-edition-")));
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(TMP, "saer.cjs")); });
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const stub = (name) => `const a = process.argv.slice(2);
if (a.includes("--full") && process.env.ENGINE_REFUSES) { process.exitCode = 3; }
else if (a.includes("--json")) console.log(JSON.stringify({ engine: "${name}", args: a, status: "PREVIEW", sourceWritten: false }));
else console.log("${name} " + a.join(" "));
`;

/** Both engines installed by a real sign-in, then `fn`. */
async function installed(fn) {
  const w = await world({ launcher: DEV, freeFiles: { "bin/saer-free.cjs": [stub("FREE"), 0o644] }, fullStub: "#!/usr/bin/env node\n" + stub("FULL") });
  w.session = path.join(w.home, ".config/saer/session.json");
  try {
    await w.run(["update"]);
    w.signIn();
    assert.match((await w.run(["login"])).stdout, /installed/i);
    await fn(w);
  } finally { await w.close(); }
}

/** One case for scan and fix, in text and JSON: the free engine, exit 0, exactly the lines of `note` on stderr. */
async function isFree(w, reason, scanNote, fixNote, extra) {
  extra = { DO_NOT_TRACK: "1", ...extra }; // the counts are off, so the one line is the only line; counting is telemetry.test.cjs
  const text = await w.run(["scan"], { extra });
  assert.equal(text.code, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /^FREE scan --free/);
  assert.match(text.stderr.trim(), scanNote);
  assert.equal(text.stderr.trim().split("\n").length, 1, "one quiet line: " + text.stderr);
  assert.doesNotMatch(text.stderr, /\[Y\/n\]|--free/);
  const scan = await w.run(["scan", "--json"], { extra });
  const s = JSON.parse(scan.stdout);
  assert.deepEqual([scan.code, s.engine, s.edition, s.editionReason], [0, "FREE", "free", reason]);
  const fix = await w.run(["fix", "--json"], { extra });
  const f = JSON.parse(fix.stdout);
  assert.deepEqual([fix.code, f.engine, f.edition, f.editionReason], [0, "FREE", "free", reason]);
  if (fixNote) assert.match(fix.stderr.trim(), fixNote);
  else assert.equal(fix.stderr, "");
}

test("with access: the full engine, asked for --full so that it cannot fall back unsaid", { skip, timeout: 60000 }, async () => {
  await installed(async (w) => {
    fs.mkdirSync(path.join(w.proj, "sub"));
    const r = await w.run(["scan", "sub", "--advisories"]);
    assert.deepEqual([r.code, r.stdout.trim(), r.stderr], [0, "FULL scan --full sub --advisories", ""]);
    const s = JSON.parse((await w.run(["scan", "--json"])).stdout);
    assert.deepEqual([s.engine, s.edition, s.editionReason], ["FULL", "full", undefined]);
    const f = JSON.parse((await w.run(["fix", "--json"])).stdout);
    assert.deepEqual([f.engine, f.edition], ["FULL", "full"]);
    assert.match((await w.run(["scan", "--free"])).stdout, /^FREE scan --free/, "asked for by name");
  });
});

test("signed out with the full engine left from an earlier sign-in: the free one, no wall, no access request", { skip, timeout: 60000 }, async () => {
  await installed(async (w) => {
    await w.run(["logout"]);
    assert.ok(!fs.existsSync(w.session) && w.tree().some((f) => /releases\/.*bin\/saer\.js$/.test(f)));
    const asked = () => w.server.paths().filter((p) => p !== "/api/telemetry").length; // the anonymous count is not an access request
    const before = asked();
    await isFree(w, "signed-out", /^Running the free scan \(no account needed\)\.$/, null);
    assert.equal(asked(), before);
    assert.equal((await w.run(["scan", "--full"])).stdout.includes("FREE"), false, "--full is never the free scan");
  });
});

test("sign-in expired, access ended, or connected elsewhere: the free one, and one line that says which", { skip, timeout: 90000 }, async () => {
  await installed(async (w) => {
    for (const [answer, scan, fix] of [
      ["sign_in_required", /^Your sign-in has ended, so this is the free scan\. saer login /, /^Your sign-in has ended, so this is the free fix\./],
      ["premium_access_required", /^Your access to the full engine has ended, so this is the free scan\./, /has ended, so this is the free fix\./],
      ["installation_limit", /^Your account is connected to another machine, so this is the free scan\./, /another machine, so this is the free fix\./],
    ]) {
      w.server.setAccess(answer);
      await isFree(w, "access-ended", scan, fix);
    }
    assert.ok(fs.existsSync(w.session), "the sign-in file is left alone");
  });
});

test("a network error or an outage is not called access ended: it says which scan ran and that the sign-in is unchanged", { skip, timeout: 90000 }, async () => {
  const scan = /^Saer could not check your access just now, so this is the free scan, not the full one\. Your sign-in is unchanged/;
  const fix = /^Saer could not check your access just now, so this is the free fix, not the full one\./;
  await installed(async (w) => {
    for (const answer of ["outage", "hang-up"]) {
      w.server.setAccess(answer);
      await isFree(w, "access-unchecked", scan, fix);
    }
    w.server.setAccess(null);
    await isFree(w, "access-unchecked", scan, fix, { SAER_DEV_AUTH_URL: "http://127.0.0.1:9" });
    assert.match((await w.run(["scan"])).stdout, /^FULL/, "back to the full scan as soon as it can be checked");
    const raced = await w.run(["scan", "--json"], { extra: { ENGINE_REFUSES: "1" } });
    assert.deepEqual([raced.code, JSON.parse(raced.stdout).edition, JSON.parse(raced.stdout).editionReason], [0, "free", "access-unchecked"], "the engine's own check failed after the launcher's passed");
  });
});

test("signed in with the full engine missing: the free scan, and how to get the full one back", { skip, timeout: 60000 }, async () => {
  await installed(async (w) => {
    fs.rmSync(path.join(w.home, ".local/share/saer/current.json"));
    await isFree(w, "full-engine-missing", /^The full engine is missing or its files changed, so this is the free scan\. Run saer login /, /this is the free engine's fix/);
  });
});
