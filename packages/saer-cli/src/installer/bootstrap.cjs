/**
 * The hosted launcher's entry point: the `saer` command saer.app installs. The shell installer at
 * https://saer.app/install checks this file (bundled with the other installer/*.cjs modules, bin/account.js and smol-toml into one `saer.cjs`)
 * against its SHA-256 and runs `saer.cjs self-install`, which puts it at ~/.local/share/saer/saer.cjs behind the
 * ~/.local/bin/saer shim. It installs and updates the verified packages, signs in, runs the interactive workspace and
 * agent setup, keeps approved cloud history and usage events in step with scans, sends the anonymous adoption counts
 * (telemetry.cjs: off with SAER_NO_TELEMETRY=1 or DO_NOT_TRACK=1), and hands every analysis command to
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
const cloud = require("./cloud.cjs");
const usage = require("./usage.cjs");
const telemetry = require("./telemetry.cjs");
const commands = require("./commands.cjs");
const { NPM_MODE, PLATFORM_MESSAGE } = require("./mode.cjs");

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

function requirePlatform() {
  if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error(NPM_MODE ? PLATFORM_MESSAGE : "This beta requires an Apple Silicon Mac");
  if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("Install Node 18 or newer first");
}

/** The full package's signed manifest (`SAERPKG1`) for this request and credential -> its payload; throws otherwise. */
function checkManifest(manifest, nonce, credential, key = manifestKey(), now = Math.floor(Date.now() / 1000)) {
  const [head, body64, sig64, extra] = String(manifest).split(".");
  const raw = Buffer.from(body64 || "", "base64url");
  if (extra !== undefined || head !== "SAERPKG1" || !verify(null, raw, createPublicKey(key), Buffer.from(sig64 || "", "base64url"))) throw new Error("Could not verify the Saer package manifest");
  const m = JSON.parse(raw);
  if (m.aud !== "saer-installer" || m.nonce !== nonce || m.proof !== archive.sha256(credential) || m.platform !== "darwin-arm64" ||
      !/^0\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?$/.test(m.version) || !/^[a-f0-9]{64}$/.test(m.sha256) || !Number.isInteger(m.size) ||
      m.size < 1 || m.size > archive.MAX_BYTES || !Number.isInteger(m.iat) || !Number.isInteger(m.exp) || m.iat > now + 5 ||
      m.iat < now - 600 || m.exp <= now || m.exp > m.iat + 600) throw new Error("Invalid or expired Saer package manifest");
  if (m.launcher && (!/^[a-f0-9]{64}$/.test(m.launcher.sha256) || !Number.isInteger(m.launcher.size) || m.launcher.size < 1 || m.launcher.size > 512 * 1024)) throw new Error("Invalid launcher manifest");
  if (m.rangeSize !== undefined && (!Number.isSafeInteger(m.rangeSize) || m.rangeSize < 1 || m.rangeSize > 2 * 1024 * 1024)) throw new Error("Invalid download range manifest");
  return m;
}

/** The installed full package's launcher (package/bin/saer.js), verified file by file; null when absent or changed. */
function installed() {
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
  requirePlatform();
  return free.installFree({ privateDirectory, refreshLauncher, ...options });
}

/** Signs in if needed, then installs or updates the full package (and the launcher the manifest names). */
async function install() {
  requirePlatform();
  await account.login();
  const token = account.readSession()?.token;
  if (!token) throw new Error("Run saer login to connect your account");
  const nonce = randomBytes(24).toString("base64url");
  console.log("Checking the latest verified package...");
  let r;
  try {
    r = await fetch(account.origin() + "/api/install/manifest", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ nonce, platform: "darwin-arm64" }),
    });
  } catch {
    throw new Error("Could not reach the package service. Check your connection and run saer update again. Your installation has not changed");
  }
  if (!r.ok) throw new Error("Package access is not ready. Check your terms and beta status at saer.app/beta");
  const m = checkManifest(JSON.parse((await body(r, 16384)).toString("utf8")).manifest, nonce, token);
  const id = `${m.version}-${m.sha256}`;
  if (installed() && JSON.parse(fs.readFileSync(path.join(home(), "current.json"), "utf8")).release === id) {
    await refreshLauncher(m);
    console.log(`Saer ${m.version} is already up to date.`);
    return;
  }
  console.log(`Installing Saer ${m.version}...`);
  const bytes = await download(m, token, { progress: (line) => console.log(line) });
  if (bytes.length !== m.size || archive.sha256(bytes) !== m.sha256) throw new Error("Package integrity check failed. Nothing was installed");
  archive.switchRelease(bytes, {
    home: home(), id, releasesDir: "releases", pointer: "current.json", free: false, privateDirectory,
    check: (pkg) => {
      if (pkg.name !== "saer-cli" || pkg.version !== m.version) throw new Error("Package identity does not match its signed manifest");
    },
  });
  await refreshLauncher(m);
  console.log("Saer installed. Run saer scan --full in your project.");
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
 * each call with ACCESS_REQUIRED, so it takes the same 3) and 1 for the rest. `saer ci` has its own wording and exit
 * code 2 (installer/workflow.cjs) and never asks anything.
 */
const SIGN_IN_COMMANDS = new Set(["mcp", "init", "summary", "scan-folder", "wrong", "audit-url", "import-url", "import-design",
  "baseline", "exceptions", "policy", "proposals", "preview", "board", "start", "canvas", "create", "health", "index", "lint-rules", "doctor"]);
const LOGIN = " Run `saer login`.";
const GATES = {
  scan: { reason: "Full reports and exports need premium access.", plain: free.FULL_NEEDS_ACCESS, code: 3 },
  mcp: { reason: "The agent server needs you to sign in first.", code: 3 },
  init: { reason: "First-run setup needs you to sign in first.", plain: "First-run setup needs you to sign in first. Run `saer login`; `saer scan` and `saer fix` work without an account.", code: 1 },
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
  console.error(gate.plain || gate.reason + LOGIN);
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
  console.error(gate.reason);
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
 * is on this machine. Signed in it is the full engine's, which refreshes the full report after a write. A signed-in person
 * whose full engine is missing or changed is told so, and gets the free one.
 */
async function runFix(args) {
  const fix = require("./fix.cjs");
  const full = signedOut() ? null : installed();
  if (full) {
    const started = Date.now();
    process.exitCode = await fix.main(full, args, {
      onFreshScan: async (project) => {
        const ci = process.env.SAER_CI_TOKEN !== undefined;
        const where = { cwd: project, scanFile: path.join(project, ".saer/system.json"), source: ci ? "ci" : "cli", started };
        await cloud.afterScan(where);
        if (!ci) await usage.afterScan(where);
      },
    });
    return;
  }
  if (!signedOut()) console.error("The full engine is missing or its files changed, so saer fix is using the free engine. Run saer login to install the full engine again.");
  let engine = free.installedFree();
  if (!engine) {
    try {
      await installFree({ progress: (line) => console.error(line), closing: false }); // stdout is kept for the result
      engine = free.installedFree();
      if (!engine) throw new Error("The free engine could not be installed. Run saer update, then saer fix again.");
    } catch (error) {
      return refuse(["fix", ...args], error.message);
    }
  }
  process.exitCode = await fix.main(engine, args, { free: true });
}

const supported = () => process.platform === "darwin" && process.arch === "arm64";

/** A run that could not start: one plain message, exit 1, and under --json an object on stdout too. */
function refuse(args, message) {
  if (args.includes("--json")) console.log(JSON.stringify({ status: args[0] === "fix" ? "REFUSED" : "FAILED", message, ...(args[0] === "fix" ? { sourceWritten: false } : {}) }));
  else console.error(`saer: ${message}`);
  process.exitCode = 1;
}

async function main(args) {
  if (!args.length) return require("./interactive.cjs").interactive(__filename, { hasFullEngine: () => !signedOut() && Boolean(installed()) });
  if (args[0] === "version" || args[0] === "-v" || args[0] === "-V") args = ["--version"];
  const wantsHelp = args.slice(1).some((a) => ["--help", "-h"].includes(a));
  if (["--help", "-h", "help"].includes(args[0])) {
    console.log((args[1] && commands.helpFor(args[1])) || commands.HELP());
    return;
  }
  // Help never runs the command it is about, and needs no account and no engine. Signed in, the full engine has longer pages.
  if (wantsHelp && args[0] === "agent") return require("./agent.cjs").agent(["help"], { launcher: __filename, installed });
  if (wantsHelp && !(args[0] === "ci" && args[1] === "connect")) {
    const full = !signedOut() && !args.includes("--free") && installed();
    const page = commands.helpFor(args[0]);
    if (page && (!full || ["fix", "login", "install", "logout", "whoami", "update", "cloud"].includes(args[0]))) {
      console.log(page);
      return;
    }
  }
  if (!commands.COMMANDS.includes(args[0]) && args[0] !== "--version" && !installed()) {
    console.error(commands.unknown(args[0]));
    process.exitCode = 2;
    return;
  }
  // One plain sentence on a machine the engine does not run on, before any question or download. saer ci has its own exit code.
  if ((["scan", "fix"].includes(args[0]) || SIGN_IN_COMMANDS.has(args[0])) && !supported()) return refuse(args, PLATFORM_MESSAGE);
  if (args[0] === "self-install") return selfInstall();
  if (args[0] === "agent" && !installed() && signedOut() && ["codex", "claude", "cursor", "connect", "check"].includes(args.slice(1).filter((a) => a !== "--shared")[0])) {
    return (await needsSignIn("agent", args)) ? retry(args) : undefined;
  }
  if (args[0] === "cloud" && ["connect", "upload"].includes(args[1]) && signedOut()) {
    return (await needsSignIn("cloud", args)) ? retry(args) : undefined;
  }
  if (args[0] === "agent") return require("./agent.cjs").agent(args.slice(1), { launcher: __filename, installed });
  if (args[0] === "cloud") return cloud.cloud(args.slice(1));
  if (args[0] === "ci") {
    const full = installed();
    process.exitCode = await require("./workflow.cjs").ci(__filename, args.slice(1), { packageLauncher: full });
    return;
  }
  if (args[0] === "fix") return runFix(args.slice(1));
  if (args[0] === "login" || args[0] === "install") return installed() ? account.login({ noBrowser: args.includes("--no-browser") || args.includes("--json") }) : install();
  if (args[0] === "update") {
    if (RUNNER.test(process.env.SAER_CI_TOKEN || "")) return install();
    await installFree();
    if (installed() && account.readSession()?.token) await install();
    if (NPM_MODE) console.log("The launcher itself is updated by npm: npm install -g saer-cli@latest");
    return;
  }
  // Someone without an account types `saer scan` first: give them the free scan rather than an error. A signed-in
  // user whose full package is missing or changed still gets the reinstall message below.
  const freeFallback = args[0] === "scan" && !args.includes("--free") && !installed() && !account.readSession()?.token;
  if ((args[0] === "scan" && args.includes("--free")) || freeFallback || (args[0] === "--version" && !installed())) {
    // The free engine has no premium options: --full says what it needs, and the others are taken out (with a note)
    // so the free scan never ends in a raw argument-parser error.
    let dropped = [];
    let freeArgs = args;
    if (args[0] === "scan") {
      const split = free.splitScanArgs(args);
      if (split.full) {
        if (args.includes("--free")) {
          console.error("saer scan: --free and --full cannot be used together.");
          process.exitCode = 2;
          return;
        }
        return (await needsSignIn("scan", args)) ? retry(args) : undefined;
      }
      freeArgs = split.args;
      dropped = split.dropped;
    }
    let preview = free.installedFree();
    if (!preview && !installed()) {
      try {
        await installFree({ progress: (line) => console.error(line), closing: false }); // stdout is kept for the result
      } catch (error) {
        return refuse(args, error.message);
      }
      preview = free.installedFree();
    }
    if (preview) {
      const run = freeFallback ? [...freeArgs, "--free"] : freeArgs;
      if (freeFallback && !args.some((a) => ["--help", "-h", "--json"].includes(a))) {
        console.error("Running the free scan (no account needed).");
      }
      if (dropped.length) console.error(free.droppedNote(dropped));
      // `saer --version` says which launcher and which engine answered: the npm version and the free engine's own version.
      if (run.length === 1 && run[0] === "--version" && typeof __SAER_LAUNCHER_VERSION__ === "string") {
        const v = spawnSync(process.execPath, [preview, "--version"], { encoding: "utf8" });
        if (v.error) throw v.error;
        if (v.status === 0) {
          console.log(`saer-cli ${__SAER_LAUNCHER_VERSION__}\nengine ${String(v.stdout).trim()}`);
          return;
        }
        process.stderr.write(String(v.stderr || ""));
        process.exitCode = v.status ?? 1;
        return;
      }
      const started = Date.now();
      const r = spawnSync(process.execPath, [preview, ...run], { stdio: "inherit" });
      if (r.error) throw r.error;
      process.exitCode = r.status ?? 1;
      if (run[0] === "scan" && (r.status === 0 || r.status === 2)) {
        free.printFindings(run, started);
        telemetry.afterFreeScan(free.summaryFile(run), started);
      }
      return;
    }
  }
  if (args[0] === "logout") return account.logout();
  if (args[0] === "whoami") return account.status();
  const full = installed();
  if (!full) {
    if (signedOut() && SIGN_IN_COMMANDS.has(args[0])) return (await needsSignIn(args[0], args)) ? retry(args) : undefined;
    throw new Error("Saer is not installed or its files changed. Run saer login to install a verified package");
  }
  if (args[0] === "mcp") {
    process.exitCode = await cloud.mcp(full, args);
    return;
  }
  const started = Date.now();
  const r = spawnSync(process.execPath, [full, ...args], { stdio: "inherit" });
  if (r.error) throw r.error;
  process.exitCode = r.status ?? 1;
  if (args[0] === "scan" && (r.status === 0 || r.status === 2) && !args.includes("--free")) {
    const where = { ...cloud.scanLocation(args), source: process.env.SAER_SCAN_SOURCE === "ci" ? "ci" : "cli", started };
    await cloud.afterScan(where);
    if (process.env.SAER_SCAN_SOURCE !== "ci") await usage.afterScan(where);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`saer: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { noPromptReason, checkManifest, bytes: body, installed, privateDirectory, main, HELP: commands.HELP, RUNNER };
