/**
 * The free engine: its signed manifest (`SAERFREE1`, from /api/install/free/manifest), download, install and
 * verification. No account is needed. The free package holds a separate engine (the free scan and
 * `saer fix`), so it cannot run premium
 * analysis whatever is done to it. Contract: lib/free-install.ts on the site. Rebuilt from the beta.3 launcher.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createPublicKey, verify, randomBytes } = require("crypto");
const account = require("../bin/account.js");
const archive = require("./archive.cjs");
const platform = require("./platform.cjs");
const { download, body } = require("./download.cjs");
const bundled = require("./bundled.cjs");

const PUBLIC_KEY = '';
const home = () => path.join(os.homedir(), ".local/share/saer");

function manifestKey() {
  const dev = process.env.SAER_DEV_ACCESS_PUBLIC_KEY;
  if (!account.compiled && dev && account.origin().startsWith("http://127.0.0.1:")) return dev;
  return PUBLIC_KEY || account.ACCESS_PUBLIC_KEY;
}

// A computer's clock can be minutes out. Each answer is bound to this request's nonce, so the
// allowance does not let an old one be used again.
const CLOCK_SKEW = 300;

/** The free manifest for this request -> its payload; throws otherwise. */
function checkFreeManifest(manifest, nonce, key = manifestKey(), now = Math.floor(Date.now() / 1000)) {
  const [head, body64, sig64, extra] = String(manifest).split(".");
  const raw = Buffer.from(body64 || "", "base64url");
  if (extra !== undefined || head !== "SAERFREE1" || !verify(null, raw, createPublicKey(key), Buffer.from(sig64 || "", "base64url"))) throw Error("Could not verify the free Saer package manifest");
  const m = JSON.parse(raw);
  if (m.aud !== "saer-free-installer" || m.nonce !== nonce || m.platform !== "darwin-arm64" || !/^0\.[0-9]+\.[0-9]+-free\.[0-9]+$/.test(m.version) ||
      !/^[a-f0-9]{64}$/.test(m.sha256) || !Number.isSafeInteger(m.size) || m.size < 1 || m.size > archive.MAX_BYTES ||
      !Number.isSafeInteger(m.iat) || !Number.isSafeInteger(m.exp) || m.iat > now + CLOCK_SKEW || m.iat < now - 600 || m.exp <= now || m.exp > m.iat + 600 ||
      !Number.isSafeInteger(m.rangeSize) || m.rangeSize < 1 || m.rangeSize > 2 * 1024 * 1024) throw Error("Invalid or expired free Saer manifest");
  if (m.launcher && (!/^[a-f0-9]{64}$/.test(m.launcher.sha256) || !Number.isSafeInteger(m.launcher.size) || m.launcher.size < 1 || m.launcher.size > 512 * 1024)) throw Error("Invalid free launcher manifest");
  return m;
}

/** The downloaded free engine's launcher (package/bin/saer-free.cjs), verified file by file; null otherwise. saer.app serves the free
 * engine for Apple Silicon Macs only, so anywhere else a download in this home folder (one shared with a Mac) is not for this machine. */
function downloadedFree() {
  if (!platform.hasFull()) return null;
  return archive.verifiedRelease(home(), "free-current.json", "free-releases", /^0\.[0-9]+\.[0-9]+-free\.[0-9]+-[a-f0-9]{64}$/,
    ["package/engine-bin/saer-free", "package/bin/saer-free.cjs"], "package/bin/saer-free.cjs");
}

/** The version of the downloaded free engine named by its pointer file, or null. */
function downloadedFreeVersion() {
  try {
    return /^(0\.[0-9]+\.[0-9]+-free\.[0-9]+)-[a-f0-9]{64}$/.exec(JSON.parse(fs.readFileSync(path.join(home(), "free-current.json"), "utf8")).release)?.[1] || null;
  } catch {
    return null;
  }
}

/**
 * The free engine's launcher to run: the verified download, or the engine npm installed beside this launcher in a
 * platform package (bundled.cjs), whichever is newer (the download on a tie). null when neither exists, or when the newer
 * one is older than `from`, and the caller then downloads one.
 */
function installedFree({ from } = {}) {
  const downloaded = downloadedFree();
  const shipped = bundled.bundledFree();
  const best = shipped && !(downloaded && bundled.compareFree(shipped.version, downloadedFreeVersion()) <= 0) ? { entry: shipped.entry, version: shipped.version }
    : { entry: downloaded, version: downloaded && downloadedFreeVersion() };
  return best.entry && !(from && bundled.compareFree(best.version, from) < 0) ? best.entry : null;
}

async function installFree({ privateDirectory, refreshLauncher, request = fetch, progress = console.log, closing = true } = {}) {
  const problem = platform.freeProblem();
  if (problem) throw Error(problem);
  if (!platform.hasFull()) throw Error(NO_LINUX_ENGINE);
  const nonce = randomBytes(24).toString("base64url");
  progress("Checking the free engine package...");
  let r;
  try {
    r = await request(account.origin() + "/api/install/free/manifest", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nonce, platform: "darwin-arm64" }),
    });
  } catch {
    throw Error("Connect to the internet to download the free engine once. After that, free scans and saer fix work offline.");
  }
  const m = checkFreeManifest(JSON.parse((await body(r, 16384)).toString("utf8")).manifest, nonce);
  const id = m.version + "-" + m.sha256;
  if (downloadedFree() && JSON.parse(fs.readFileSync(path.join(home(), "free-current.json"), "utf8")).release === id) {
    if (refreshLauncher) await refreshLauncher(m);
    progress("The free engine is up to date.");
    return;
  }
  const bytes = await download(m, null, { request, progress, free: true });
  if (bytes.length !== m.size || archive.sha256(bytes) !== m.sha256) throw Error("Free package integrity check failed. Your existing installation is unchanged.");
  archive.switchRelease(bytes, {
    home: home(), id, releasesDir: "free-releases", pointer: "free-current.json", free: true, privateDirectory,
    check: (pkg) => {
      if (pkg.name !== "saer-free" || pkg.version !== m.version || pkg.saerEdition !== "free") throw Error("The free package identity does not match its signed manifest");
    },
  });
  if (refreshLauncher) await refreshLauncher(m);
  if (!closing) return;
  progress("Free engine installed. Run saer scan in your project.");
  progress(account.FREE_LINE);
  progress(account.SIGN_IN_ADDS);
}

/** On Linux the engine comes only with the npm install, in a platform package npm picks: there is nothing to download from saer.app. */
const NO_LINUX_ENGINE = "The Saer engine for Linux comes with the npm package, and it is not here. Run npm install -g saer-cli@latest again, with optional packages switched on.";

/**
 * The options of the full `saer scan` that the free engine does not have. Passed to the free engine they end as a raw
 * argparse error, so the launcher takes them out first (`splitScanArgs`). `--full` is the explicit "premium or
 * nothing"; the others only change what a full scan lists, so the free scan runs without them and says so, as the full
 * engine's own fallback does when there is no premium access (engine/scan_cli.py). Keep in step with bin/saer-free.cjs
 * (the free package carries its own copy) and with the options of engine/scan_cli.py.
 */
const PREMIUM_SCAN_FLAGS = new Set(["--full", "--advisories", "--all-tiers", "--all-findings", "--all", "--if-changed",
  "--include-vendored", "--include-experimental", "--no-experimental"]);
const PREMIUM_SCAN_VALUE_FLAGS = new Set(["--design-system-package"]);
const FREE_SCAN_VALUE_FLAGS = new Set(["--output", "--name"]);
const FULL_NEEDS_ACCESS = "Full reports and exports need premium access. Run `saer login`.";

/**
 * `saer scan ...` arguments -> { args: what the free engine understands, dropped: the premium options removed, in
 * order, full: --full was given, share: false, "summary" or "paths" }. `--share` is the launcher's own in a free scan (sharing.cjs). The first argument (`scan`) and everything after a bare `--` are kept as they are.
 */
function splitScanArgs(args) {
  const kept = [args[0]];
  const dropped = [];
  let full = false;
  let share = false;
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      kept.push(...args.slice(i));
      break;
    }
    const name = a.startsWith("--") ? a.split("=")[0] : "";
    if (FREE_SCAN_VALUE_FLAGS.has(name) && !a.includes("=")) {
      kept.push(a);
      if (i + 1 < args.length) kept.push(args[++i]);
    } else if (PREMIUM_SCAN_VALUE_FLAGS.has(name)) {
      dropped.push(name);
      if (!a.includes("=") && i + 1 < args.length) i++;
    } else if (a === "--share" || a === "--share=paths") {
      if (share !== "paths") share = a === "--share" ? "summary" : "paths";
    } else if (PREMIUM_SCAN_FLAGS.has(name) && !a.includes("=")) {
      if (name === "--full") full = true;
      else dropped.push(name);
    } else kept.push(a);
  }
  return { args: kept, dropped, full, share };
}

/** The one stderr line for premium options the free scan ran without. */
function droppedNote(dropped) {
  const list = [...new Set(dropped)];
  return `The free scan ran without ${list.join(", ")}, which ${list.length === 1 ? "needs" : "need"} premium access. Run \`saer login\` for the full scan.`;
}

/** Where a free scan writes summary.json, from the same arguments the free engine reads. */
function summaryFile(args, cwd = process.cwd()) {
  let target = ".";
  let output = ".saer";
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a === "--output") output = args[++i];
    else if (a.startsWith("--output=")) output = a.slice(9);
    else if (a === "--name") i++;
    else if (!a.startsWith("-")) target = a;
  }
  return path.resolve(cwd, target, output, "summary.json");
}

const HEX = /^#[0-9a-f]{6}$/i;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * An older free engine's findings as terminal lines, so the first scan shows what Saer found without opening a file.
 * `colour` adds a 24-bit swatch beside each value.
 */
function findingLines(summary, { colour = false } = {}) {
  // schema 2 (the wide free scan): the engine prints its own first screen and closing line, so there is nothing to add here
  if (Number(summary?.schema) >= 2) return [];
  const found = (summary && Array.isArray(summary.topFindings)) ? summary.topFindings : [];
  const total = Number.isSafeInteger(summary?.counts?.exact_drift) ? summary.counts.exact_drift : found.length;
  if (!found.length) return total === 0 ? ["", "No hard-coded colours found where a token already exists."] : [];
  const lines = ["", `${plural(total, "hard-coded colour", "hard-coded colours")} already ${total === 1 ? "has a token" : "have tokens"}.` +
    (total > found.length ? ` The top ${found.length}:` : ""), ""];
  const width = Math.max(...found.map((f) => String(f.occurrences ?? 0).length));
  for (const f of found) {
    const value = String(f.value || "");
    const swatch = colour && HEX.test(value)
      ? `\x1b[38;2;${parseInt(value.slice(1, 3), 16)};${parseInt(value.slice(3, 5), 16)};${parseInt(value.slice(5, 7), 16)}m██\x1b[0m `
      : "";
    const tokens = Array.isArray(f.useInstead) ? f.useInstead : [];
    const use = tokens.length ? `use ${tokens[0]}` + (tokens.length > 1 ? ` (or ${plural(tokens.length - 1, "other", "others")})` : "") : "";
    lines.push(`  ${swatch}${value.padEnd(8)} ${String(f.occurrences ?? 0).padStart(width)}×  ${use}`);
    const files = Array.isArray(f.files) ? f.files : [];
    if (files[0]) lines.push(`  ${" ".repeat(swatch ? 3 : 0)}${" ".repeat(8 + width + 4)}${files[0]}${files.length > 1 ? ` and ${plural(files.length - 1, "more file", "more files")}` : ""}`);
  }
  lines.push("", account.SIGN_IN_ADDS);
  return lines;
}

/** Prints the findings from the summary.json this run wrote; prints nothing without a fresh, readable summary. */
function printFindings(args, started, { out = process.stdout, env = process.env } = {}) {
  if (args.includes("--json") || args.some((a) => ["--help", "-h", "--version"].includes(a))) return;
  try {
    const file = summaryFile(args);
    if (fs.statSync(file).mtimeMs < started - 1000) return;
    const summary = JSON.parse(fs.readFileSync(file, "utf8"));
    const colour = Boolean(out.isTTY) && env.NO_COLOR === undefined && /truecolor|24bit/i.test(env.COLORTERM || "");
    for (const line of findingLines(summary, { colour })) out.write(require("./commands.cjs").say(line) + "\n");
  } catch {
    // No fresh summary (an older engine, a failed scan, an unreadable file): the engine's own lines stand.
  }
}

module.exports = { checkFreeManifest, installedFree, installFree, findingLines, printFindings, summaryFile, splitScanArgs, droppedNote, FULL_NEEDS_ACCESS };
