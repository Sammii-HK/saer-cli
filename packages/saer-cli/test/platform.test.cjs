// Linux in the launcher: which machines it accepts, what each refused one is told, and what works on Linux (everything free: scan,
// fix, check, init and the free ci, with the engine from the platform package) and what does not yet (everything that needs the full engine). Linux is imitated with
// support/fake-platform.cjs and stand-in packages: this proves the launcher's choices, not that a Linux engine runs.
//
//   ESBUILD=/path/to/esbuild node --test test/platform.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { world, esbuild, buildDev } = require("./support/world.cjs");
const { freeProblem, fullProblem, linuxLibc, FULL_MESSAGE, FREE_PLATFORMS } = require("../src/installer/platform.cjs");
const bundled = require("../src/installer/bundled.cjs");

const skip = esbuild() ? false : "no esbuild (set ESBUILD or run npm install)";
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "saer-platform-test-")));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const glibc = (version) => () => ({ family: "glibc", version });
const on = (platform, arch, libc) => ({ platform, arch, libc });

test("the free engine: Apple Silicon and Linux on x64 and arm64 with glibc 2.28 or newer", () => {
  assert.equal(freeProblem(on("darwin", "arm64")), null);
  for (const arch of ["x64", "arm64"]) for (const v of ["2.28", "2.31", "2.39", "3.0"]) assert.equal(freeProblem(on("linux", arch, glibc(v))), null, `${arch} ${v}`);
  assert.equal(freeProblem(on("linux", "x64", () => ({ family: "unknown" }))), null, "an unreadable C library is not a refusal");
  assert.deepEqual(FREE_PLATFORMS.slice().sort(), Object.keys(bundled.PLATFORMS).sort(), "one platform package for each");
});

test("every other machine is told what Saer runs on and what to do", () => {
  for (const [machine, says] of [
    [on("linux", "x64", () => ({ family: "musl" })), /uses musl, as Alpine does\. Use a Debian or Ubuntu image instead, for example node:22-bookworm-slim\.$/],
    [on("linux", "arm64", glibc("2.27")), /This one has glibc 2\.27\. Ubuntu 20\.04/],
    [on("linux", "x64", glibc("1.99")), /glibc 1\.99/],
    [on("linux", "ia32", glibc("2.36")), /This machine is linux on ia32\.$/],
    [on("darwin", "x64"), /It does not run on Intel Macs\.$/],
    [on("win32", "x64"), /On Windows, use it inside WSL 2 with Ubuntu\.$/],
    [on("win32", "arm64"), /WSL 2/],
    [on("freebsd", "x64"), /This machine is freebsd on x64\.$/],
  ]) {
    const text = freeProblem(machine);
    assert.match(text, /^Saer's beta runs on Apple Silicon Macs and on Linux \(x64 and arm64, glibc 2\.28 or newer\)\. /);
    assert.match(text, says);
    assert.equal(fullProblem(machine), text, "the full engine gives the same reason there");
  }
});

test("the full engine: Apple Silicon only, and Linux is told what it does have", () => {
  assert.equal(fullProblem(on("darwin", "arm64")), null);
  assert.equal(fullProblem(on("linux", "x64", glibc("2.36"))), FULL_MESSAGE);
});

test("linuxLibc reads glibc from Node's report, and musl from its loader", () => {
  const none = () => false;
  assert.deepEqual(linuxLibc({ header: () => ({ glibcVersionRuntime: "2.35" }), exists: none }), { family: "glibc", version: "2.35" });
  assert.deepEqual(linuxLibc({ header: () => ({}), exists: (f) => f === "/lib/ld-musl-aarch64.so.1" }), { family: "musl" });
  assert.deepEqual(linuxLibc({ header: () => { throw Error("no report"); }, exists: none }), { family: "unknown" });
});

const ENGINE = `const fs = require("fs");
const a = process.argv.slice(2);
if (a[0] === "scan" && a.includes("--json")) console.log(JSON.stringify({ access: "free" }));
else console.log("LINUX " + a.join(" "));
if (process.env.STAND_IN_EXIT) process.exitCode = Number(process.env.STAND_IN_EXIT);
`;

/** Runs `fn(run, w)` with the launcher on imitated Linux; `engine` installs a stand-in platform package beside it. */
async function linux({ engine = true, version = bundled.ENGINE_FROM, signedIn = false, machine = "linux/x64" }, fn) {
  const dir = fs.mkdtempSync(path.join(TMP, "launcher-"));
  const launcher = buildDev(path.join(dir, "saer.cjs"));
  if (engine) {
    const name = bundled.PLATFORMS[machine.split("/").slice(0, 2).join("-")];
    const pkg = path.join(dir, "node_modules", name);
    for (const d of ["bin", "engine-bin"]) fs.mkdirSync(path.join(pkg, d), { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name, version: "1.0.0", saerEdition: "free", saerBuilt: true, saerEngineVersion: version }));
    fs.writeFileSync(path.join(pkg, "bin/saer-free.cjs"), ENGINE);
    fs.writeFileSync(path.join(pkg, "engine-bin/saer-free"), "stand-in", { mode: 0o755 });
  }
  const w = await world({ launcher });
  try {
    if (signedIn) w.signIn();
    const nodeArgs = ["--require", path.join(__dirname, "support/fake-platform.cjs")];
    await fn((args, extra = {}) => w.run(args, { nodeArgs, extra: { SAER_TEST_PLATFORM: machine, SAER_NO_TELEMETRY: "1", ...extra } }), w);
  } finally { await w.close(); }
}

test("Linux with its platform package: scan and --version run that engine, with nothing downloaded or written to HOME", { skip, timeout: 180000 }, async () => {
  for (const machine of ["linux/x64", "linux/arm64", "linux/x64/2.28"]) {
    await linux({ machine }, async (run, w) => {
      const scan = await run(["scan"]);
      assert.deepEqual([scan.code, scan.stdout.trim()], [0, "LINUX scan --free"], scan.stderr);
      assert.match((await run(["--version"])).stdout, /engine LINUX --version/);
      assert.deepEqual(w.server.requests, []);
      assert.deepEqual(w.tree(), []);
    });
  }
});

test("Linux: what needs the full engine is refused in one sentence, before any question, sign-in or download", { skip, timeout: 180000 }, async () => {
  for (const signedIn of [false, true]) {
    await linux({ signedIn }, async (run, w) => {
      for (const args of [["login"], ["install"], ["scan", "--full"], ["mcp", "."], ["agent", "claude"], ["agent", "connect"], ["cloud", "connect"], ["audit-url", "https://example.com"]]) {
        const r = await run(args);
        assert.deepEqual([r.code, r.stdout, r.stderr.trim()], [1, "", "saer: " + FULL_MESSAGE], args.join(" "));
      }
      const ci = await run(["ci", "--base", "main"], { SAER_CI_TOKEN: "saer_run_" + "a".repeat(43) });
      assert.deepEqual([ci.code, ci.stderr.trim()], [2, "Nothing was checked. " + FULL_MESSAGE], "never a pass");
      const json = JSON.parse((await run(["ci", "--json"], { SAER_CI_TOKEN: "" })).stdout);
      assert.deepEqual([json.status, json.reason, json.ci.exitCode], ["CI_FAILED", "PLATFORM", 2]);
      for (const args of [["--help"], ["agent", "--help"], ["scan", "--help"], ["login", "--help"]]) assert.equal((await run(args)).code, 0, args.join(" "));
      const update = await run(["update"]);
      assert.equal(update.code, 0, update.stderr);
      assert.match(update.stdout, /npm install -g saer-cli@latest/);
      assert.deepEqual(w.server.requests, []);
    });
  }
});

test("Linux: check, init and ci signed out run the free engine and pass on its exit code; nothing is downloaded or written to HOME", { skip, timeout: 180000 }, async () => {
  for (const machine of ["linux/x64", "linux/arm64", "linux/x64/2.28"]) {
    await linux({ machine }, async (run, w) => {
      for (const args of [["check"], ["check", "--base", "main"], ["init", "--yes", "--github"], ["ci", "--base", "main"]]) {
        for (const code of machine === "linux/x64" ? [0, 1, 2] : [1]) {
          const r = await run(args, { STAND_IN_EXIT: String(code) });
          assert.deepEqual([r.code, r.stdout.trim()], [code, "LINUX " + args.join(" ")], r.stderr);
        }
      }
      assert.deepEqual(w.server.requests, []);
      assert.deepEqual(w.tree(), []);
    });
  }
});

test("Linux, signed in: check and init are still the free ones, and saer ci is the Team check, refused with exit 2", { skip, timeout: 180000 }, async () => {
  await linux({ signedIn: true }, async (run) => {
    for (const args of [["check"], ["init", "--yes"]]) {
      const r = await run(args);
      assert.deepEqual([r.code, r.stdout.trim()], [0, "LINUX " + args.join(" ")], r.stderr);
    }
    const ci = await run(["ci", "--base", "main"]);
    assert.deepEqual([ci.code, ci.stdout, ci.stderr.trim()], [2, "", "Nothing was checked. " + FULL_MESSAGE]);
  });
});

test("Linux with no engine, or one older than saer check: exit 2 from check, init and ci, never 1", { skip, timeout: 180000 }, async () => {
  for (const [options, says] of [[{ engine: false }, /The Saer engine for Linux comes with the npm package, and it is not here/], [{ version: "0.2.0-free.12" }, /The Saer engine for Linux comes with the npm package/]]) {
    await linux(options, async (run, w) => {
      for (const args of [["check"], ["init"], ["ci"]]) {
        const r = await run(args);
        assert.deepEqual([r.code, r.stdout], [2, ""], args.join(" "));
        assert.match(r.stderr, says);
      }
      assert.deepEqual(w.server.requests, []);
    });
  }
});

test("Linux, signed in or with a runner key: the scan is the free one and says why", { skip, timeout: 180000 }, async () => {
  await linux({ signedIn: true }, async (run) => {
    const r = await run(["scan", "--json"]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { access: "free", edition: "free", editionReason: "platform" });
    assert.equal(r.stderr.trim(), "The full engine does not run on Linux yet, so this is the free scan.");
  });
});

test("Linux without its platform package: says how to get it, and never fetches the Mac engine", { skip, timeout: 180000 }, async () => {
  await linux({ engine: false }, async (run, w) => {
    for (const args of [["scan"], ["fix"], ["--version"]]) {
      const r = await run(args);
      assert.equal(r.code, 1, args.join(" "));
      assert.match(r.stderr, /^saer: The Saer engine for Linux comes with the npm package, and it is not here\. Run npm install -g saer-cli@latest again/m);
    }
    assert.deepEqual(w.server.requests, []);
  });
});
