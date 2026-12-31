/**
 * The hosted launcher's entry point: the `saer` command saer.app installs. The shell installer at
 * https://saer.app/install checks this file (bundled with the other installer/*.cjs modules, bin/account.js and smol-toml into one `saer.cjs`)
 * against its SHA-256 and runs `saer.cjs self-install`, which puts it at ~/.local/share/saer/saer.cjs behind the
 * ~/.local/bin/saer shim. It installs and updates the verified packages, signs in, runs the interactive workspace and
 * agent setup, keeps approved cloud history and usage events in step with scans, sends the anonymous adoption counts
 * (telemetry.cjs: off with saer telemetry off, SAER_NO_TELEMETRY=1 or DO_NOT_TRACK=1), and hands every analysis command to
 * the installed full package (or the free engine). The site builds it with scripts/build-installer.mjs (and this
 * repository with release/build-hosted.sh); every signed manifest names its SHA-256 and size.
 *
 * Rebuilt for 0.2.0-beta.4 from the launcher the beta.3 site served; the on-disk layout is unchanged, so a beta.3
 * installation updates in place with `saer update`.
 *
 * This copy is the npm package's (see mode.cjs): npm puts `saer` on the PATH, so `self-install` does nothing here and the
 * launcher file is never replaced from the manifest. The sources are otherwise those of the hosted launcher at the
 * commit named in packages/saer-cli/UPSTREAM.md.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { createPublicKey, verify, randomBytes } = require("crypto");
const account = require("../bin/account.js");
const archive = require("./archive.cjs");
const { download, body } = require("./download.cjs");
const free = require("./free.cjs");
const check = require("./check.cjs");
const cloud = require("./cloud.cjs");
const usage = require("./usage.cjs");
const telemetry = require("./telemetry.cjs");
const commands = require("./commands.cjs");
const gated = require("./gated.cjs");
const platform = require("./platform.cjs");
const { NPM_MODE } = require("./mode.cjs");
const { say } = commands;

const PUBLIC_KEY = '';
const RUNNER = /^saer_run_[A-Za-z0-9_-]{43}$/;
const SHIM_MARK = "# Saer account installer";
const home = () => path.join(os.homedir(), ".local/share/saer");

function manifestKey() {
  const dev = process.env.SAER_DEV_ACCESS_PUBLIC_KEY;
  if (!account.compiled && dev && account.origin().startsWith("http://127.0.0.1:")) return dev;
  return PUBLIC_KEY || account.ACCESS_PUBLIC_KEY;
}

function privateDirectory(dir) {
  if (!fs.existsSync(dir)) {
    privateDirectory(path.dirname(dir));
    fs.mkdirSync(dir, { mode: 0o700 });
  }
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("Saer installation folders must be real directories");
}

/** `problem` says why this machine cannot run the engine about to be installed: the full one, or platform.freeProblem() for the free one. */
function requirePlatform(problem = platform.fullProblem()) {
  if (problem) throw new Error(problem);
  if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("Install Node 18 or newer first");
}

// A computer's clock can be minutes out. Each answer is bound to this request's nonce, so the
// allowance does not let an old one be used again.
const CLOCK_SKEW = 300;

/** The full package's signed manifest (`SAERPKG1`) for this request and credential -> its payload; throws otherwise. */
function checkManifest(manifest, nonce, credential, key = manifestKey(), now = Math.floor(Date.now() / 1000)) {
  const [head, body64, sig64, extra] = String(manifest).split(".");
  const raw = Buffer.from(body64 || "", "base64url");
  if (extra !== undefined || head !== "SAERPKG1" || !verify(null, raw, createPublicKey(key), Buffer.from(sig64 || "", "base64url"))) throw new Error("Could not verify the Saer package manifest");
  const m = JSON.parse(raw);
  if (m.aud !== "saer-installer" || m.nonce !== nonce || m.proof !== archive.sha256(credential) || m.platform !== "darwin-arm64" ||
      !/^0\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?$/.test(m.version) || !/^[a-f0-9]{64}$/.test(m.sha256) || !Number.isInteger(m.size) ||
      m.size < 1 || m.size > archive.MAX_BYTES || !Number.isInteger(m.iat) || !Number.isInteger(m.exp) || m.iat > now + CLOCK_SKEW ||
      m.iat < now - 600 || m.exp <= now || m.exp > m.iat + 600) throw new Error("Invalid or expired Saer package manifest");
  if (m.launcher && (!/^[a-f0-9]{64}$/.test(m.launcher.sha256) || !Number.isInteger(m.launcher.size) || m.launcher.size < 1 || m.launcher.size > 512 * 1024)) throw new Error("Invalid launcher manifest");
  if (m.rangeSize !== undefined && (!Number.isSafeInteger(m.rangeSize) || m.rangeSize < 1 || m.rangeSize > 2 * 1024 * 1024)) throw new Error("Invalid download range manifest");
  return m;
}

/** The installed full package's launcher (package/bin/saer.js), verified file by file; null when absent or changed, or when the full
 * engine is not built for this machine (a home folder shared with a Mac can hold one). */
function installed() {
  if (!platform.hasFull()) return null;
  return archive.verifiedRelease(home(), "current.json", "releases", /^[a-zA-Z0-9.-]+-[a-f0-9]{64}$/, ["package/bin/saer.js"], "package/bin/saer.js");
}

/** Replaces this launcher when the signed manifest names a different one (fetched and checked against it). */
async function refreshLauncher(m) {
  // npm owns the launcher file: it is updated with `npm install -g saer-cli@latest`, never replaced from here.
  if (NPM_MODE || !m.launcher) return;
  privateDirectory(home());
  const file = path.join(home(), "saer.cjs");
  if (fs.existsSync(file)) {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) throw new Error("The launcher must be a regular file.");
    if (archive.sha256(fs.readFileSync(file)) === m.launcher.sha256) return;
  }
  const r = await fetch(account.origin() + "/install/saer.cjs?v=" + m.launcher.sha256, { redirect: "error", signal: AbortSignal.timeout(30000) });
  const bytes = await body(r, m.launcher.size);
  if (bytes.length !== m.launcher.size || archive.sha256(bytes) !== m.launcher.sha256) throw new Error("Launcher integrity check failed. Your launcher has not changed.");
  const tmp = file + "." + process.pid;
  fs.writeFileSync(tmp, bytes, { mode: 0o700, flag: "wx" });
  fs.renameSync(tmp, file);
}

async function installFree(options = {}) {
  requirePlatform(platform.freeProblem());
  return free.installFree({ privateDirectory, refreshLauncher, ...options });
}

/** Signs in if needed, then installs or updates the full package (and the launcher the manifest names). */
async function install() {
  requirePlatform();
  try { await account.login(); }
  catch (error) { if (error.code === "access_revoked") gated.removeLocalLicence(); throw error; }
  const token = account.readSession()?.token;
  if (!token) throw new Error("Run saer login to connect your account");
  const nonce = randomBytes(24).toString("base64url");
  console.log("Checking the latest verified package...");
  let r;
  try {
    r = await fetch(account.origin() + "/api/install/manifest", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, // gate: this launcher can fetch a licence for an engine that needs one (gated.cjs). A site that has no such engine ignores it.
      body: JSON.stringify({ nonce, platform: "darwin-arm64", gate: 1 }),
    });
  } catch {
    throw new Error("Could not reach the package service. Check your connection and run saer update again. Your installation has not changed");
  }
  if (!r.ok) {
    let refusal = null;
    try { refusal = (await r.json()).error; } catch { /* the plain message below */ }
    if (refusal === "access_revoked") throw new Error("This account's access to Saer has been withdrawn. See saer.app/beta.");
    if (refusal === "gated_delivery_paused") throw new Error("Saer is briefly not handing out engines. Your installation has not changed; try saer update later.");
    throw new Error("Package access is not ready. Check your terms and your access at saer.app/beta");
  }
  const m = checkManifest(JSON.parse((await body(r, 16384)).toString("utf8")).manifest, nonce, token);
  const id = `${m.version}-${m.sha256}`;
  if (installed() && JSON.parse(fs.readFileSync(path.join(home(), "current.json"), "utf8")).release === id) {
    await refreshLauncher(m);
    await syncLicence(token);
    console.log(`Saer ${m.version} is already up to date.`);
    return;
  }
  console.log(`Installing Saer ${m.version}...`);
  const bytes = await download(m, token, { progress: (line) => console.log(line) });
  if (bytes.length !== m.size || archive.sha256(bytes) !== m.sha256) throw new Error("Package integrity check failed. Nothing was installed");
  // An engine that needs a licence gets it first: if that fails, the engine already here stays and keeps working.
  const ring = gated.ringOf(archive.packageJson(bytes));
  const licence = ring ? available(await gated.prepare({ token, bundle: { version: m.version, sha256: m.sha256 }, ring })) : null;
  archive.switchRelease(bytes, {
    home: home(), id, releasesDir: "releases", pointer: "current.json", free: false, privateDirectory,
    check: (pkg) => {
      if (pkg.name !== "saer-cli" || pkg.version !== m.version) throw new Error("Package identity does not match its signed manifest");
    },
  });
  if (licence) licence.write();
  await refreshLauncher(m);
  console.log(say("Saer installed. Run saer scan --full in your project."));
}

function available(licence) {
  if (licence.status === "unavailable") throw new Error("Saer's licence service is not available just now. Your installation has not changed; run saer update again later. The free scan and saer fix work without it.");
  return licence;
}

/** The installed full engine's release and licence keys, from its own package.json. Null for an engine that needs no licence: two small
 * files are read, nothing is asked of the site and nothing is written. */
function licensed() {
  let release;
  try { release = JSON.parse(fs.readFileSync(path.join(home(), "current.json"), "utf8")).release; } catch { return null; }
  if (typeof release !== "string" || !/^[a-zA-Z0-9.-]+-[a-f0-9]{64}$/.test(release)) return null;
  const ring = gated.installedRing(path.join(home(), "releases", release, "package/bin/saer.js"));
  return ring && { ring, bundle: { version: release.slice(0, -65), sha256: release.slice(-64) } };
}

/** For an engine that needs a licence: renews one that is due, or fetches the licence and its data when they are not here. */
async function syncLicence(token) {
  const need = licensed();
  if (!need || !token || !installed()) return;
  if ((await gated.refresh({ token, ...need })) === "missing") available(await gated.prepare({ token, ...need })).write();
}

/** Before the full engine runs. Returns what went wrong in one sentence, or null; it never stops a command, because the engine refuses by itself. */
async function renewLicence() {
  try {
    await syncLicence(account.readSession()?.token);
    return null;
  } catch (error) {
    return error.message;
  }
}

/** `saer self-install` (run by https://saer.app/install): the launcher, the shim, PATH, then the free engine. */
async function selfInstall() {
  if (NPM_MODE) {
    console.error("saer self-install is for the saer.app installer. This copy was installed with npm and is already on your PATH, so nothing was written.");
    process.exitCode = 1;
    return;
  }
  requirePlatform();
  privateDirectory(home());
  fs.chmodSync(home(), 0o700);
  const target = path.join(home(), "saer.cjs");
  const tmp = target + "." + process.pid;
  fs.writeFileSync(tmp, fs.readFileSync(__filename), { flag: "wx", mode: 0o700 });
  fs.renameSync(tmp, target);
  const bin = path.join(os.homedir(), ".local/bin");
  privateDirectory(bin);
  const shim = path.join(bin, "saer");
  let st;
  try {
    st = fs.lstatSync(shim);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (st && (!st.isFile() || st.isSymbolicLink() || !fs.readFileSync(shim, "utf8").includes(SHIM_MARK))) throw new Error("An existing saer command occupies ~/.local/bin. Nothing there was overwritten");
  const shimTmp = shim + "." + process.pid;
  fs.writeFileSync(shimTmp, `#!/bin/sh\n${SHIM_MARK}\nexec node "$HOME/.local/share/saer/saer.cjs" "$@"\n`, { mode: 0o700, flag: "wx" });
  fs.renameSync(shimTmp, shim);
  const p = require("./path.cjs").configurePath();
  if (RUNNER.test(process.env.SAER_CI_TOKEN || "")) {
    console.log("Saer launcher installed for CI. Run saer update to install the protected runner engine.");
    return;
  }
  await installFree();
  telemetry.afterSelfInstall();
  console.log(`\n${require("./brand.cjs").wordmark()}  installed\n`);
  console.log(p.ready ? "Saer is ready. Run saer scan in your project, or saer to open the workspace."
    : p.restart ? "Open a new Terminal tab, then run saer scan in your project."
      : "Add ~/.local/bin to your command path, or run ~/.local/bin/saer scan directly.");
}

/** True without a personal sign-in and outside CI: the full package is not there because nobody has signed in yet
 * (a signed-in launcher with no package, or a CI job with a runner key, still gets the reinstall message). */
const signedOut = () => process.env.SAER_CI_TOKEN === undefined && !account.readSession()?.token;

/**
 * Premium commands asked for while signed out (with only the free engine installed, or no package after a sign-out).
 * Each says plainly that it needs sign-in and uses the exit code the full engine gives for the same thing: 3 for
 * premium access (`saer scan --full`; the agent server has no code of its own, as the full engine answers
 * each call with ACCESS_REQUIRED, so it takes the same 3) and 1 for the rest. `saer check`, `saer init` and `saer ci`
 * are not here: signed out, the free engine answers them (installer/check.cjs).
 */
const SIGN_IN_COMMANDS = new Set(["mcp", "summary", "scan-folder", "wrong", "audit-url", "import-url", "import-design",
  "baseline", "exceptions", "policy", "proposals", "preview", "board", "start", "canvas", "create", "health", "index", "lint-rules", "doctor"]);
const LOGIN = " Run `saer login`.";
const GATES = {
  scan: { reason: "Full reports and exports need premium access.", plain: free.FULL_NEEDS_ACCESS, code: 3 },
  mcp: { reason: "The agent server needs you to sign in first.", code: 3 },
  agent: { reason: "Agent tools need you to sign in first.", plain: "Agent tools need you to sign in first. Run `saer login`; `saer scan` and `saer fix` work without an account.", code: 1 },
  cloud: { reason: "Cloud history needs you to sign in first.", code: 1 },
};

/** Why this run must not ask a question, or null when a person is at a terminal: no terminal on either side, CI,
 * SAER_NO_OPEN or SAER_NO_PROMPT set, a runner key, or machine-readable output. */
function noPromptReason(args, env = process.env, tty = Boolean(process.stdin.isTTY && process.stdout.isTTY)) {
  if (!tty) return "not a terminal";
  const ci = String(env.CI === undefined ? "" : env.CI).trim().toLowerCase();
  if (ci !== "" && ci !== "0" && ci !== "false") return "CI is set";
  if (env.SAER_NO_OPEN !== undefined && env.SAER_NO_OPEN !== "") return "SAER_NO_OPEN is set";
  if (env.SAER_NO_PROMPT !== undefined && env.SAER_NO_PROMPT !== "") return "SAER_NO_PROMPT is set";
  if (env.SAER_CI_TOKEN !== undefined) return "a runner key is set";
  if (args.includes("--json") || args.includes("--format=json") || (args.includes("--format") && args[args.indexOf("--format") + 1] === "json")) return "machine-readable output";
  return null;
}

/** One line answered at the terminal; an end of input counts as no answer, so it never waits for ever. */
function ask(question) {
  return new Promise((resolve) => {
    const rl = require("node:readline").createInterface({ input: process.stdin, output: process.stdout });
    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      rl.close();
      resolve(answer);
    };
    rl.on("close", () => finish(null));
    rl.question(question, (answer) => finish(answer));
  });
}

function printGate(command, args) {
  const gate = GATES[command] || { plain: `saer ${command} needs you to sign in first.${LOGIN}`, code: 1 };
  console.error(say(gate.plain || gate.reason + LOGIN));
  process.exitCode = gate.code;
}

/**
 * A signed-out person asked for something that needs sign-in. In an interactive terminal: the one-line reason, then
 * "Sign in now? [Y/n]"; yes runs the `saer login` flow and returns true, so the caller runs the
 * original command again. Anywhere else, or on no: the plain message, the same exit code as before, and false.
 */
async function needsSignIn(command, args) {
  const gate = GATES[command] || { reason: `saer ${command} needs you to sign in first.`, code: 1 };
  if (noPromptReason(args)) {
    printGate(command, args);
    return false;
  }
  console.error(say(gate.reason));
  const answer = await ask("Sign in now? [Y/n] ");
  if (answer === null || /^\s*n/i.test(answer)) {
    if (answer === null) console.error("");
    printGate(command, args);
    return false;
  }
  if (installed()) await account.login();
  else await install();
  return Boolean(account.readSession()?.token);
}

/** Runs `main` again for the original command after a sign-in that just succeeded. */
async function retry(args) {
  return main(args);
}

/**
 * `saer fix` is free. Signed out it is the free engine's, with no question asked, and nothing is fetched unless no free engine
 * is on this machine. With access it is the full engine's, which refreshes the full report after a write. Everyone else gets the
 * free one, and a signed-in person is told why.
 */
const UNCHECKED = (what) => `Saer could not check your access just now, so this is the free ${what}, not the full one. Your sign-in is unchanged: try again when you are online.`;

/**
 * Which edition of `saer scan` or `saer fix` this person gets now: {edition, reason, note}. Signed out, a sign-in or access that
 * has ended, an engine that is missing and a service that cannot be reached all give the free one. `note` is the one line that says so.
 */
async function editionFor(what) {
  if (signedOut()) return { edition: "free", reason: "signed-out", note: what === "scan" ? "Running the free scan (no account needed)." : null };
  if (!platform.hasFull()) return { edition: "free", reason: "platform", note: `The full engine does not run on Linux yet, so this is the free ${what}.` };
  if (!installed()) {
    return { edition: "free", reason: "full-engine-missing", note: `The full engine is missing or its files changed, so ${what === "scan" ? "this is the free scan" : "this is the free engine's fix"}. Run saer login to install the full engine again.` };
  }
  const access = await account.fullAccess();
  if (access.state === "granted") {
    const problem = await renewLicence(), need = licensed();
    if (!need || gated.holds(need.ring, need.bundle.version)) return { edition: "full" };
    return { edition: "free", reason: "licence-unavailable", note: `${problem || "The full engine's licence on this machine could not be used. Run saer update."} This is the free ${what}.` };
  }
  if (access.state === "unchecked") return { edition: "free", reason: "access-unchecked", note: UNCHECKED(what) };
  const why = process.env.SAER_CI_TOKEN !== undefined ? ["The runner key in SAER_CI_TOKEN was refused", "Create a new one with saer ci connect."]
    : access.reason === "sign_in_required" ? ["Your sign-in has ended", "saer login brings the full one back."]
      : access.reason === "installation_limit" ? ["Your account is connected to another machine", "Review it at saer.app/beta."]
        : ["Your access to the full engine has ended", "Review it at saer.app/beta."];
  return { edition: "free", reason: "access-ended", note: `${why[0]}, so this is the free ${what}. ${why[1]}` };
}

/** Runs an engine. Under `saer scan --json` the result also says which edition ran, and why it was the free one. */
function runEngine(entry, args, { edition, reason }) {
  const json = args[0] === "scan" && args.includes("--json") && !args.some((a) => ["--help", "-h"].includes(a));
  const r = spawnSync(process.execPath, [entry, ...args], { env: { ...process.env, ...commands.engineEnv(args) }, stdio: ["inherit", json ? "pipe" : "inherit", "inherit"], encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (json && r.stdout) {
    let out = r.stdout;
    try {
      const data = JSON.parse(out);
      if (data && typeof data === "object" && !Array.isArray(data)) out = JSON.stringify({ ...data, edition, ...(reason ? { editionReason: reason } : {}) }) + "\n";
    } catch {
      /* not one object: passed on as it is */
    }
    process.stdout.write(out);
  }
  return r.status ?? 1;
}

/** The full engine has one --share, a copy of its report. `--share=paths` belongs to the free scan's text. */
const forFull = (args) => args.map((a) => (a === "--share=paths" ? "--share" : a));

/** A command of the full engine, then the cloud history and usage steps that follow a full scan. */
async function runFull(args, full = installed()) {
  if (!full) throw new Error("Saer is not installed or its files changed. Run saer login to install a verified package");
  const started = Date.now();
  const status = runEngine(full, args, { edition: "full" });
  process.exitCode = status;
  if (args[0] === "scan" && (status === 0 || status === 2) && !args.includes("--free")) {
    const where = { ...cloud.scanLocation(args), source: process.env.SAER_SCAN_SOURCE === "ci" ? "ci" : "cli", started };
    await cloud.afterScan(where);
    if (process.env.SAER_SCAN_SOURCE !== "ci") await usage.afterScan(where);
  }
  return status;
}

/** `saer --version`: which launcher and which engine answered. They have their own numbers, so both are always named. */
function printVersions(engine) {
  const v = spawnSync(process.execPath, [engine, "--version"], { encoding: "utf8" });
  if (v.error) throw v.error;
  if (v.status === 0) return console.log(`saer-cli ${__SAER_LAUNCHER_VERSION__}\nengine ${String(v.stdout).trim()}`);
  process.stderr.write(String(v.stderr || ""));
  process.exitCode = v.status ?? 1;
}

/** The free scan (or the free engine's version). The free engine if there is one, else the full engine's own free scan, else a download. */
async function runFree(args, split, { reason, note }) {
  let engine = free.installedFree() || installed();
  if (!engine) {
    try {
      await installFree({ progress: (line) => console.error(say(line)), closing: false }); // stdout is kept for the result
    } catch (error) {
      return refuse(args, error.message, "ENGINE_UNAVAILABLE");
    }
    engine = free.installedFree();
    if (!engine) return refuse(args, "The free engine could not be installed. Run saer update, then try again.", "ENGINE_UNAVAILABLE");
  }
  const run = args[0] === "scan" && !split.args.includes("--free") ? ["scan", "--free", ...split.args.slice(1)] : split.args;
  if (note) console.error(say(note));
  if (split.dropped.length) console.error(say(free.droppedNote(split.dropped)));
  if (run.length === 1 && run[0] === "--version" && typeof __SAER_LAUNCHER_VERSION__ === "string") return printVersions(engine);
  const started = Date.now();
  const status = runEngine(engine, run, { edition: "free", reason });
  process.exitCode = status;
  if (run[0] === "scan" && (status === 0 || status === 2)) {
    free.printFindings(run, started);
    if (split.share) require("./sharing.cjs").afterScan(free.summaryFile(run), started, { paths: split.share === "paths", json: run.includes("--json") });
    telemetry.afterFreeScan(free.summaryFile(run), started);
  }
}

async function runFix(args) {
  const fix = require("./fix.cjs");
  const pick = await editionFor("fix");
  const full = pick.edition === "full" && installed();
  if (full) {
    const started = Date.now();
    process.exitCode = await fix.main(full, args, {
      edition: "full",
      onFreshScan: async (project) => {
        const ci = process.env.SAER_CI_TOKEN !== undefined;
        const where = { cwd: project, scanFile: path.join(project, ".saer/system.json"), source: ci ? "ci" : "cli", started };
        await cloud.afterScan(where);
        if (!ci) await usage.afterScan(where);
      },
    });
    return;
  }
  if (pick.note) console.error(say(pick.note));
  let engine = free.installedFree();
  if (!engine) {
    try {
      await installFree({ progress: (line) => console.error(say(line)), closing: false }); // stdout is kept for the result
      engine = free.installedFree();
      if (!engine) throw new Error("The free engine could not be installed. Run saer update, then saer fix again.");
    } catch (error) {
      return refuse(["fix", ...args], error.message, "ENGINE_UNAVAILABLE");
    }
  }
  process.exitCode = await fix.main(engine, args, {
    free: true, edition: "free", reason: pick.reason,
    onDone: (result) => telemetry.afterFix(result),
  });
}

const AGENT_ACTIONS = ["codex", "claude", "cursor", "connect", "check"];
const agentAction = (args) => args[0] === "agent" && AGENT_ACTIONS.includes(args.slice(1).filter((a) => a !== "--shared")[0]);
/** Commands that need the full engine or an account that is only of use with it. `saer ci` is not here: it refuses with its own exit code. */
const needsFull = (args) => SIGN_IN_COMMANDS.has(args[0]) || ["login", "install"].includes(args[0]) || agentAction(args) ||
  (args[0] === "scan" && args.includes("--full") && !args.includes("--free")) || (args[0] === "cloud" && ["connect", "upload"].includes(args[1]));

/** A run that could not start: one plain message, exit 1. Under --json an object on stdout instead, in the shape the engine's own errors have. */
function refuse(args, message, reason) {
  if (args.includes("--json")) console.log(JSON.stringify(args[0] === "fix" ? { status: "REFUSED", reason, message, sourceWritten: false } : { access: "free", status: "FAILED", reason, message }));
  else console.error(`saer: ${say(message)}`);
  process.exitCode = 1;
}

async function main(args) {
  if (!args.length) return require("./interactive.cjs").interactive(__filename, { hasFullEngine: () => !signedOut() && Boolean(installed()) });
  if (args[0] === "version" || args[0] === "-v" || args[0] === "-V") args = ["--version"];
  const wantsHelp = args.slice(1).some((a) => ["--help", "-h"].includes(a));
  if (["--help", "-h", "help"].includes(args[0])) {
    console.log(commands.short((args[1] && commands.helpFor(args[1])) || commands.HELP()));
    return;
  }
  // Help never runs the command it is about, and needs no account and no engine. Signed in, the full engine has longer pages.
  if (wantsHelp && args[0] === "agent") return require("./agent.cjs").agent(["help"], { launcher: __filename, installed });
  if (wantsHelp && !(args[0] === "ci" && args[1] === "connect")) {
    const full = !signedOut() && !args.includes("--free") && installed();
    const page = commands.helpFor(args[0]);
    if (page && (!full || ["check", "fix", "login", "install", "logout", "whoami", "update", "cloud", "telemetry"].includes(args[0]))) {
      console.log(commands.short(page));
      return;
    }
  }
  if (!commands.COMMANDS.includes(args[0]) && args[0] !== "--version" && !installed()) {
    console.error(commands.unknown(args[0]));
    process.exitCode = 2;
    return;
  }
  // Before anything that signs in, renews or counts: the free check answers from this machine alone.
  // Where the full setup cannot run (Linux), saer init is the free one for everybody. saer ci never changes sides like that.
  if (check.isFree(args, signedOut() || (args[0] === "init" && !platform.hasFull()))) {
    const status = await check.run(args, { install: installFree, problem: platform.freeProblem() });
    process.exitCode = status;
    if (args[0] === "check") await telemetry.afterCheck(status);
    return;
  }
  // One plain sentence on a machine the engine does not run on, before any question or download. saer ci has its own exit code.
  const problem = needsFull(args) ? platform.fullProblem() : ["scan", "fix", "--version"].includes(args[0]) ? platform.freeProblem() : null;
  if (problem) return refuse(args, problem, "PLATFORM");
  if (args[0] === "self-install") return selfInstall();
  if (args[0] === "telemetry") {
    process.exitCode = telemetry.command(args.slice(1));
    return;
  }
  if (agentAction(args) && !installed() && signedOut()) {
    return (await needsSignIn("agent", args)) ? retry(args) : undefined;
  }
  if (args[0] === "cloud" && ["connect", "upload"].includes(args[1]) && signedOut()) {
    return (await needsSignIn("cloud", args)) ? retry(args) : undefined;
  }
  if (args[0] === "agent") return require("./agent.cjs").agent(args.slice(1), { launcher: __filename, installed });
  if (args[0] === "cloud") return cloud.cloud(args.slice(1));
  if (args[0] === "ci") {
    const full = installed(), problem = full && (await renewLicence());
    if (problem) console.error(`saer: ${say(problem)}`);
    process.exitCode = await require("./workflow.cjs").ci(__filename, args.slice(1), { packageLauncher: full });
    return;
  }
  if (args[0] === "fix") return runFix(args.slice(1));
  if (args[0] === "login" || args[0] === "install") return installed() ? account.login({ noBrowser: args.includes("--no-browser") || args.includes("--json") }) : install();
  if (args[0] === "update") {
    if (!platform.hasFull()) {
      requirePlatform(platform.freeProblem());
      console.log("On Linux the engine comes with the launcher. npm updates both: npm install -g saer-cli@latest");
      return;
    }
    if (RUNNER.test(process.env.SAER_CI_TOKEN || "")) return install();
    await installFree({ progress: (line) => console.log(say(line)) });
    if (installed() && account.readSession()?.token) await install();
    if (NPM_MODE) console.log("The launcher itself is updated by npm: npm install -g saer-cli@latest");
    return;
  }
  if (args[0] === "scan" || (args[0] === "--version" && !installed())) {
    // Plain `saer scan` always scans. It is the full scan when this person has access to it now, and otherwise the free one with a
    // line that says why. --full means the full scan or nothing. The free engine has no premium options: they are taken out (with
    // a note) so the free scan never ends in a raw argument-parser error.
    const split = args[0] === "scan" ? free.splitScanArgs(args) : { args, dropped: [], full: false };
    const explicit = args.includes("--free");
    if (split.full && explicit) {
      console.error("saer scan: --free and --full cannot be used together.");
      process.exitCode = 2;
      return;
    }
    if (split.full && !installed() && signedOut()) return (await needsSignIn("scan", args)) ? retry(args) : undefined;
    let pick = { edition: explicit || args[0] === "--version" ? "free" : "full" };
    if (args[0] === "scan" && !explicit && !split.full && !wantsHelp) pick = await editionFor("scan");
    if (pick.edition === "full" && !split.full && !wantsHelp) {
      // --full, so the engine cannot fall back by itself if access changes between the two checks
      const status = await runFull(["scan", "--full", ...forFull(args.slice(1))]);
      if (status !== 3) return;
      process.exitCode = 0;
      pick = { edition: "free", reason: "access-unchecked", note: UNCHECKED("scan") };
    }
    if (pick.edition === "free") return runFree(args, split, pick);
  }
  if (args[0] === "logout") {
    await account.logout();
    return gated.removeLocalLicence();
  }
  if (args[0] === "whoami") return account.status();
  const full = installed();
  if (!full) {
    if (signedOut() && SIGN_IN_COMMANDS.has(args[0])) return (await needsSignIn(args[0], args)) ? retry(args) : undefined;
    throw new Error("Saer is not installed or its files changed. Run saer login to install a verified package");
  }
  if (args.length === 1 && args[0] === "--version" && typeof __SAER_LAUNCHER_VERSION__ === "string") return printVersions(full);
  const lapsed = await renewLicence();
  if (lapsed) console.error(`saer: ${say(lapsed)}`);
  if (args[0] === "mcp") {
    process.exitCode = await cloud.mcp(full, args);
    return;
  }
  await runFull(args[0] === "scan" ? forFull(args) : args, full);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`saer: ${say(error.message)}`);
    process.exitCode = 1;
  });
}

module.exports = { noPromptReason, checkManifest, bytes: body, installed, privateDirectory, main, HELP: commands.HELP, RUNNER };
