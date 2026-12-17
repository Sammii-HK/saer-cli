/**
 * Cloud history: approved numerical summaries of full scans, saved to a Saer cloud project. Opt-in per local folder
 * (`saer cloud connect --project ID`, which stores the reviewed field policy privately in ~/.config/saer/projects/)
 * or per CI runner key (the site sets `summaryPolicy: counts-v1` when the key is created). Code, paths, names, token
 * values and full reports never leave the machine. Contract: lib/cloud.ts, lib/cloud-summary.ts and lib/cloud-http.ts
 * on the site (ten SUMMARY_FIELDS, ≤ 16 KB, stable request ids so a retry never duplicates). Rebuilt from the beta.3
 * hosted launcher.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHash, randomUUID } = require("crypto");
const account = require("../bin/account.js");
const usage = require("./usage.cjs");

const FIELDS = ["colourTokens", "colourDrift", "components", "componentUses", "duplicateComponents", "typographyDrift", "spacingDrift", "radiusDrift", "contrastFailures", "focusFailures"];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const VERSION = /^0\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/;
const count = (v) => (Number.isSafeInteger(v) && v >= 0 && v <= 1e9 ? v : null);
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

/** A full scan's system.json -> the approved summary (version, source and ten counts). */
function summary(scan, source = "cli") {
  if (!VERSION.test(scan.saerVersion || "") || !["cli", "ci"].includes(source)) throw new Error("This is not a supported full Saer snapshot. Run saer scan --full first.");
  const a = scan.analysis?.counts || {}, c = scan.components?.counts || {}, x = scan.accessibility?.counts || {};
  return {
    version: scan.saerVersion, source,
    counts: {
      colourTokens: count(a.declared_colour_tokens), colourDrift: count(a.exact_drift_findings),
      components: count(c.definitions), componentUses: count(c.useSites), duplicateComponents: count(c.exactNameDuplicates),
      typographyDrift: count(scan.typography?.counts?.exactDrift), spacingDrift: count(scan.spacing?.counts?.exactDrift),
      radiusDrift: count(scan.radius?.counts?.exactDrift), contrastFailures: count(x.contrastFailingPairs), focusFailures: count(x.focusFindings),
    },
  };
}

/** The server's own rule (snapshotInput): only version, source and the approved counts. */
function checked(s) {
  if (!s || typeof s !== "object" || Array.isArray(s) || Object.keys(s).some((k) => !["version", "source", "counts"].includes(k)) ||
      typeof s.version !== "string" || s.version.length > 80 || !VERSION.test(s.version) || !["cli", "ci"].includes(s.source) ||
      !s.counts || Array.isArray(s.counts) || typeof s.counts !== "object" || !Object.keys(s.counts).length) {
    throw new Error("Choose a valid Saer summary, not system.json or a full report.");
  }
  for (const [k, v] of Object.entries(s.counts)) {
    if (!FIELDS.includes(k) || (v !== null && count(v) !== v)) throw new Error("Summary contains an unapproved field or value. No upload was made.");
  }
  return s;
}

function readLimited(file, limit) {
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.isSymbolicLink() || st.size > limit) throw new Error("Choose a regular local file within the size limit.");
  return fs.readFileSync(file, "utf8");
}

function stateFolder(project) {
  const dir = path.join(project, ".saer");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("The Saer state folder must be a real directory.");
  return dir;
}

function writeState(file, value) {
  if (fs.existsSync(file)) {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) throw new Error("Saer sync state must be a regular file.");
  }
  const tmp = file + "." + randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
}

/** ~/.config/saer/projects/<sha256(realpath)>.json: the private, reviewed sync policy for one local folder. */
function profileFile(project, create = false) {
  const home = os.homedir();
  const dir = path.join(home, ".config/saer/projects");
  if (create) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (let d = dir; d !== home; d = path.dirname(d)) {
      const st = fs.lstatSync(d);
      if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("The private connection folder must contain real directories.");
    }
    fs.chmodSync(dir, 0o700);
  }
  return path.join(dir, sha256(fs.realpathSync(project)) + ".json");
}

function connection(project) {
  const file = profileFile(project);
  if (!fs.existsSync(file)) return null;
  const p = JSON.parse(readLimited(file, 16384));
  if (p.enabled === false) return null;
  if (typeof p.projectId !== "string" || !UUID.test(p.projectId) || p.policy !== "counts-v1" || JSON.stringify(p.fields) !== JSON.stringify(FIELDS)) {
    throw new Error("Review the summary policy again with saer cloud connect.");
  }
  return p;
}

async function post(projectId, token, entry) {
  const r = await fetch(account.origin() + "/api/cloud/projects/" + projectId + "/scans", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ requestId: entry.id, reviewed: true, summary: checked(entry.summary) }),
  });
  if (!r.ok) throw new Error("Cloud sync was refused. Check access, project limits and your key in the workspace.");
}

/** After a fresh full scan: queue the approved summary (when this folder or runner key has a policy) and send every
 * queued summary. Never fails the scan: an outage leaves the summary pending (at most 20 kept). */
async function afterScan({ cwd = process.cwd(), scanFile = path.join(cwd, ".saer/system.json"), source = "cli", started = 0, log = console.error } = {}) {
  let projectId;
  try {
    if (process.env.SAER_CI_TOKEN !== undefined) {
      const grant = await account.authorization();
      if (grant.summaryPolicy !== "counts-v1") return { status: "disabled" };
      projectId = grant.projectId;
    } else {
      const c = connection(cwd);
      if (!c) return { status: "disabled" };
      projectId = c.projectId;
    }
    if (!UUID.test(projectId || "")) throw new Error("The sync project is not valid.");
    if (!fs.existsSync(scanFile) || fs.statSync(scanFile).mtimeMs < started - 10) return { status: "unchanged" };
    const dir = stateFolder(cwd);
    const raw = readLimited(scanFile, 64 * 1024 * 1024);
    const fingerprint = sha256(raw);
    const s = summary(JSON.parse(raw), source);
    const pendingFile = path.join(dir, "cloud-pending." + projectId + ".json");
    const syncFile = path.join(dir, "cloud-sync.json");
    const pending = fs.existsSync(pendingFile) ? JSON.parse(readLimited(pendingFile, 65536)) : [];
    if (!Array.isArray(pending) || pending.length > 20 || pending.some((e) => !UUID.test(e.id || ""))) throw new Error("The pending sync queue needs review. Local reports are still available.");
    for (const e of pending) checked(e.summary);
    const last = fs.existsSync(syncFile) ? JSON.parse(readLimited(syncFile, 16384)) : {};
    if (last.projectId !== projectId || last.lastQueuedFingerprint !== fingerprint) {
      if (pending.length >= 20) throw new Error("Twenty summaries are waiting to sync. Retry with saer cloud sync; new scan evidence remains local.");
      pending.push({ id: randomUUID(), summary: s });
      writeState(pendingFile, pending);
      writeState(syncFile, { status: "pending", projectId, lastQueuedFingerprint: fingerprint, pending: pending.length });
    }
    const token = account.readSession()?.token;
    if (!token) throw new Error("Sign in again to resume cloud sync.");
    let sent = 0;
    while (pending.length) {
      await post(projectId, token, pending[0]);
      pending.shift();
      writeState(pendingFile, pending);
      sent++;
    }
    writeState(syncFile, { status: "synced", projectId, lastQueuedFingerprint: fingerprint, pending: 0, syncedAt: new Date().toISOString() });
    if (sent) log("Cloud history updated automatically. Your code and full report stayed local.");
    return { status: "synced", uploaded: sent };
  } catch (error) {
    log("Cloud sync is pending: " + error.message + " Local analysis is still available.");
    return { status: "pending" };
  }
}

async function connect(args, project) {
  if (args[0] === "disconnect") {
    writeState(profileFile(project, true), { enabled: false });
    console.log("Automatic sync stopped for this local project. Existing cloud history is kept.");
    return;
  }
  if (!(args.length >= 3 && args[1] === "--project" && UUID.test(args[2]) && (args.length === 3 || (args.length === 4 && args[3] === "--allow-summary-sync")))) {
    throw new Error("Use saer cloud connect --project PROJECT_ID.");
  }
  const token = account.readSession()?.token;
  if (!token && process.env.SAER_CI_TOKEN === undefined) throw new Error("Cloud history needs you to sign in first. Run `saer login`.");
  if (!token || process.env.SAER_CI_TOKEN !== undefined) {
    throw new Error("Use your personal CLI sign-in to connect a local project. CI sync is configured once when creating its runner key.");
  }
  const r = await fetch(account.origin() + "/api/cloud/projects/" + args[2], { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("This project is not available to your account. Check your cloud workspace.");
  console.log(`Automatically sync these numerical summaries after full scans:\n${FIELDS.join(", ")}\nPlus the Saer version and scan source. Code, paths, names and full reports stay local.\nDestination: your Saer cloud project ${args[2]}`);
  if (!args.includes("--allow-summary-sync")) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Review this policy interactively, or explicitly authorise it with --allow-summary-sync.");
    const rl = require("node:readline/promises").createInterface({ input: process.stdin, output: process.stdout });
    let answer;
    try {
      answer = await rl.question("Enable this automatic summary sync? [y/N] ");
    } finally {
      rl.close();
    }
    if (!/^y(?:es)?$/i.test(answer.trim())) {
      console.log("No connection made.");
      return;
    }
  }
  writeState(profileFile(project, true), { enabled: true, projectId: args[2], policy: "counts-v1", fields: FIELDS, approvedAt: new Date().toISOString() });
  console.log("Connected. Future full scans sync automatically; no upload commands needed.");
}

/** Where a `saer scan` command's arguments put the scan: {cwd: the scanned folder, scanFile}. */
function scanLocation(args, cwd = process.cwd()) {
  let target = ".";
  let output = ".saer";
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--output") output = args[++i];
    else if (args[i].startsWith("--output=")) output = args[i].slice(9);
    else if (args[i] === "--name") i++;
    else if (!args[i].startsWith("-")) target = args[i];
  }
  const dir = path.resolve(cwd, target);
  return { cwd: dir, scanFile: path.resolve(dir, output, "system.json") };
}

/** `saer mcp PROJECT` through the launcher: runs the server and, when its scan changes (saer_rescan), keeps approved
 * cloud history and the usage event current. */
async function mcp(launcher, args) {
  const project = path.resolve(args[1] && !args[1].startsWith("-") ? args[1] : process.cwd());
  const scanFile = path.join(project, ".saer/system.json");
  const synced = process.env.SAER_CI_TOKEN !== undefined || fs.existsSync(profileFile(project));
  const counted = process.env.SAER_CI_TOKEN === undefined && Boolean(account.readSession());
  const watching = synced || counted;
  let chain = Promise.resolve();
  let seen = fs.existsSync(scanFile) ? fs.statSync(scanFile).mtimeMs : 0;
  const source = process.env.SAER_CI_TOKEN !== undefined ? "ci" : "cli";
  const changed = () => {
    let now;
    try {
      now = fs.statSync(scanFile).mtimeMs;
    } catch {
      return;
    }
    if (now === seen) return;
    seen = now;
    chain = chain.then(async () => {
      if (synced) await afterScan({ cwd: project, source });
      if (counted) await usage.reportRefresh(scanFile);
    });
  };
  if (watching) fs.watchFile(scanFile, { interval: 1000, persistent: false }, changed);
  let child;
  const forward = (sig) => () => child && child.kill(sig);
  const onInt = forward("SIGINT"), onTerm = forward("SIGTERM");
  process.on("SIGINT", onInt);
  process.on("SIGTERM", onTerm);
  try {
    const code = await new Promise((resolve) => {
      child = require("child_process").spawn(process.execPath, [launcher, ...args], { stdio: "inherit", shell: false });
      child.on("error", () => resolve(1));
      child.on("close", (c) => resolve(c ?? 1));
    });
    if (watching) {
      fs.unwatchFile(scanFile, changed);
      if (code === 0) changed();
      await chain;
    }
    return code;
  } finally {
    if (watching) fs.unwatchFile(scanFile, changed);
    process.removeListener("SIGINT", onInt);
    process.removeListener("SIGTERM", onTerm);
  }
}

async function cloud(args, cwd = process.cwd()) {
  if (["connect", "disconnect"].includes(args[0])) return connect(args, cwd);
  if (args[0] === "sync" && args.length === 1) return afterScan({ cwd });
  if (args[0] === "preview" && (args.length === 1 || (args.length === 3 && args[1] === "--source" && ["cli", "ci"].includes(args[2])))) {
    const dir = path.join(cwd, ".saer");
    if (!fs.existsSync(path.join(dir, "system.json"))) {
      throw new Error(account.readSession()?.token || process.env.SAER_CI_TOKEN !== undefined ? "There is no full scan here to summarise. Run `saer scan --full` first."
        : "Cloud history needs a full scan, which needs you to sign in first. Run `saer login`.");
    }
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error("The scan folder must be a real directory.");
    const s = summary(JSON.parse(readLimited(path.join(dir, "system.json"), 64 * 1024 * 1024)), args[2] || "cli");
    const text = JSON.stringify(s, null, 2) + "\n";
    const file = path.join(dir, "cloud-summary.json");
    if (fs.existsSync(file)) {
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink()) throw new Error("The summary destination must be a regular file.");
    }
    const tmp = file + "." + randomUUID();
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file);
    console.log(text + `Saved locally: .saer/cloud-summary.json\nReview these fields before uploading. Your code and paths are excluded.\nSHA256: ${sha256(text)}\nOpen https://saer.app/cloud to choose a project and review the upload.`);
    return;
  }
  if (args[0] !== "upload") {
    throw new Error("Use saer cloud connect --project PROJECT_ID to review automatic summary sync once, or saer cloud disconnect to stop it. Manual recovery: saer cloud preview, then saer cloud upload --project PROJECT_ID --reviewed SHA256. See saer.app/docs/cloud.");
  }
  const opts = {};
  for (let i = 1; i < args.length; i += 2) {
    if (!["--project", "--reviewed"].includes(args[i]) || !args[i + 1] || opts[args[i]]) throw new Error("Supply one project ID and the SHA256 of the reviewed summary.");
    opts[args[i]] = args[i + 1];
  }
  if (!/^[a-f0-9-]{36}$/i.test(opts["--project"] || "") || !/^[a-f0-9]{64}$/.test(opts["--reviewed"] || "")) throw new Error("A project ID and reviewed summary SHA256 are required.");
  const text = readLimited(path.join(cwd, ".saer/cloud-summary.json"), 16384);
  const digest = sha256(text);
  if (digest !== opts["--reviewed"]) throw new Error("The summary changed since review. Review its new contents and SHA256 before uploading.");
  const s = checked(JSON.parse(text));
  const token = process.env.SAER_PROJECT_TOKEN || account.readSession()?.token;
  if (!token) throw new Error("Sign in or set a project-scoped upload key. Do not paste keys into command arguments.");
  let r;
  try {
    r = await fetch(account.origin() + "/api/cloud/projects/" + opts["--project"] + "/scans", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ requestId: `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`, reviewed: true, summary: s }),
    });
  } catch {
    throw new Error("Could not confirm upload. Retry the same reviewed summary; duplicates are avoided.");
  }
  if (!r.ok) throw new Error("Upload refused. Check your project, active access and key at saer.app/cloud.");
  console.log("Reviewed summary saved. View your history at https://saer.app/cloud");
}

module.exports = { summary, checked, cloud, afterScan, scanLocation, mcp, FIELDS, profileFile, connection };
