/**
 * `saer fix` through the launcher. The free engine has it: no sign-in, and it works offline. A signed-in person with the full
 * engine gets that one, which also refreshes the full report after a write. The engine owns every safety rule (preview
 * by default, a clean git tree, local backups, undo that never overwrites later edits) and the words. This file adds
 * what only a launcher can: a clear message from an engine that is too old, exit codes, and a Ctrl-C that never leaves
 * some files written and others not.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { createHash, randomBytes } = require("crypto");
const commands = require("./commands.cjs");
const { compareFree } = require("./bundled.cjs");

const clean = (s) => String(s ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");

const HELP = `saer fix [folder] [options]

Fixes the findings of your scan that have one certain
repair, and suggests the rest. Free, with no sign-in, and it
works offline.
Nothing is written without --write.

  saer fix                    Preview
  saer fix --write --branch   One commit on a new branch

What it writes
  Labels   tied to the one field each belongs to
  Motion   a reduced-motion fallback where there is none
  Focus    your own focus ring, where one was removed
  Tokens   a value that equals exactly one of your tokens
Only with --matches
  Colours that equal a token. They look the same today, but
  only you know if they mean the same. Read them first
Never written, only suggested
  Button names, alt text, clickable boxes and contrast

Options
  --write           Write the fixes. Needs a clean git tree
  --branch [NAME]   With --write: a new branch, one commit.
                    Nothing is pushed
  --allow-dirty     With --write: allow uncommitted changes.
                    A file that has its own is left alone,
                    unless you add --force
  --file PATH       Only one file
  --changed         Only files changed since the base branch
                    (--base REF)
  --px-to-rem       Also swap a px class value for the equal
                    rem step at 16px: h-[40px] to h-10
  --matches         Also swap colours that equal one token
  --diff            Show every changed line
  --suggestions     Show every suggestion
  --json            Print the result as JSON on stdout

Undo
  git revert the commit, or saer fix --restore BACKUP_ID.
  That is a preview, and prints the command that restores.
  To apply exactly a preview you reviewed, with the same
  options: saer fix --apply --reviewed SHA256

Exit codes
  0    Done, also when there was nothing to fix
  1    Refused or failed. The message says what was written
  2    An option saer fix does not have
  130  Stopped with Ctrl-C: before writing anything, or
       after finishing a write. Never half of one

Run your build and tests afterwards.`;

const TOO_OLD = "The free engine on this machine is older than saer fix. Update it with saer update, or npm install -g saer-cli@latest, then run saer fix again. Nothing was written.";
const HOLDING = "Saer has started writing. It will finish this write, so nothing is left half done, and then stop.";
const EXIT = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

/** The engine's JSON result -> the lines a person reads. */
function lines(r) {
  // the engine's own words and colours; every control character that is not a colour code is taken out
  if (Array.isArray(r.text)) return r.text.map((l) => String(l).replace(/\x1b(?!\[[0-9;]*m)/g, "").replace(/[\x00-\x08\x0a-\x1a\x1c-\x1f\x7f-\x9f]/g, ""));
  const out = [clean(r.status || "FAILED").replace(/_/g, " "), clean(r.message || r.note || "")];
  if (r.counts) out.push(`${r.counts.edits || 0} supported edit(s) in ${r.counts.files || 0} file(s). ${r.counts.manualReviewItems ?? r.manualReviewCount ?? 0} matching context(s) need manual review.`);
  if (r.coverage?.unsupportedSyntaxFiles) out.push(`${r.coverage.unsupportedSyntaxFiles} source file(s) use syntax outside automatic-fix coverage. This is not a finding count.`);
  if (r.reportPolicyNote) out.push(clean(r.reportPolicyNote));
  if (r.status === "PREVIEW" && r.note) out.push(clean(r.note));
  const why = Object.entries(r.manualReasons || {}).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (why.length) out.push("Left alone, by reason:", ...why.map(([reason, n]) => `  ${n} x ${clean(reason)}`));
  if (r.diff) out.push("", clean(r.diff));
  if (r.reviewedSHA) out.push("Reviewed SHA: " + clean(r.reviewedSHA));
  if (r.backupId) out.push("Undo backup: " + clean(r.backupId));
  for (const m of (r.manualReview || []).slice(0, 8)) out.push("Manual review: " + clean(m.file) + ": " + clean(m.reason));
  if (r.rescan) out.push("Post-write scan: " + clean(r.rescan.status));
  if (r.status === "PREVIEW") out.push("Review this diff, then use --apply --reviewed with the SHA above.");
  return out.filter(Boolean);
}

/** True when source was written and the post-write scan of that same project completed fresh. */
function freshWrite(r) {
  return ["APPLIED", "RESTORED"].includes(r.status) && r.sourceWritten === true && r.rescan?.status === "COMPLETED" && (r.rescan.full ?? "COMPLETED") === "COMPLETED" &&
    r.rescan.fresh === true && typeof r.project === "string" && path.isAbsolute(r.project) && r.rescan.project === r.project;
}

/**
 * The backups a run makes. The engine saves one just before it writes the first file, so a new one means that writing has
 * started. Every folder the arguments could name as the project is looked at.
 */
function backupWatch(args, cwd) {
  const bases = [...new Set([cwd, ...args.filter((a) => !a.startsWith("-")).map((a) => path.resolve(cwd, a))])];
  const list = () => bases.flatMap((root) => {
    try {
      return fs.readdirSync(path.join(root, ".saer/fix-backups")).filter((id) => /^[a-f0-9]{32}$/.test(id)).map((id) => ({ root, id }));
    } catch {
      return [];
    }
  });
  const before = new Set(list().map((b) => b.root + b.id));
  return () => list().filter((b) => !before.has(b.root + b.id));
}

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * A write whose engine ended early -> "none" (no file was changed), "all" (every file was), "undone" (some were, and
 * their original bytes are back) or "partial" (one could not be put back). Only a file that still holds exactly what the
 * engine wrote is put back, from the backup the engine made.
 */
function settle({ root, id }) {
  const dir = path.join(root, ".saer/fix-backups", id);
  let files;
  try {
    files = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).files;
  } catch {
    return "none"; // the manifest is complete before the first source file is touched
  }
  const written = [];
  let other = 0;
  for (const f of files) {
    const file = path.join(root, f.relative);
    try {
      if (path.relative(root, file).startsWith("..") || !Number.isInteger(f.n) || !fs.lstatSync(file).isFile()) throw new Error();
      const now = sha(fs.readFileSync(file));
      if (now === f.afterSHA) written.push({ ...f, file });
      else if (now !== f.beforeSHA) other++;
    } catch {
      other++;
    }
  }
  if (!written.length && !other) return "none";
  if (written.length === files.length) return "all";
  for (const f of written) {
    const tmp = path.join(path.dirname(f.file), `.saer-fix-${randomBytes(8).toString("hex")}`);
    try {
      const original = fs.readFileSync(path.join(dir, `before-${f.n}.bin`));
      if (sha(original) !== f.beforeSHA) throw new Error();
      fs.writeFileSync(tmp, original, { flag: "wx", mode: f.mode & 0o777 });
      fs.chmodSync(tmp, f.mode & 0o777);
      fs.renameSync(tmp, f.file);
    } catch {
      fs.rmSync(tmp, { force: true });
      other++;
    }
  }
  return other ? "partial" : "undone";
}

/** The first free engine that finishes a write, and its commit, by itself when it is told to stop, and then skips the scan after it. */
const FINISHES = "0.2.0-free.11";
function finishesItself(entry) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(entry), "../package.json"), "utf8"));
    return compareFree(pkg.saerEngineVersion || pkg.version, FINISHES) >= 0;
  } catch {
    return false;
  }
}

/**
 * What a stop request (Ctrl-C, a closed terminal, a time limit) does to a running engine: it ends at once while it is
 * still reading, and finishes once it is writing. An engine that sees to that itself is only told; an older one is left alone
 * until it is done. The free engine sits behind a small script of its own, so the whole process group is held still while that is
 * decided, then told together.
 */
function stopper({ writing, group, say, told }) {
  let said = false;
  const hold = () => {
    if (!said) say(HOLDING);
    said = true;
  };
  return (child, signal) => {
    if (!group) return writing() ? hold() : child.kill(signal);
    process.kill(-child.pid, "SIGSTOP");
    try {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); // let the stop take effect before looking
      const busy = writing();
      if (busy) hold();
      if (!busy || told) process.kill(-child.pid, "SIGINT");
    } finally {
      process.kill(-child.pid, "SIGCONT");
    }
  };
}

const refused = (status, message) => ({ status, data: { status: "REFUSED", message, sourceWritten: false } });

/** Takes the launcher's own options out of the arguments: --json (always passed) and --text (asked for by the workspace). */
function split(args) {
  const asked = [];
  let text;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--json") continue;
    if (args[i] === "--text") text = args[++i];
    else asked.push(args[i]);
  }
  return { asked, text };
}

/** `free`: `launcher` is the free engine's entry. `text` ("plain" or "colour") asks the engine for its terminal lines too. */
async function command(launcher, args, { cwd = process.cwd(), runner, onFreshScan, free = false, env, say = (line) => console.error(line), ...options } = {}) {
  if (args.includes("--help") || args.includes("-h")) return { status: 0, help: HELP };
  const at = args.indexOf("--reviewed");
  if (at !== -1 && (args[at + 1] === undefined || args[at + 1].startsWith("--"))) return refused(1, "--reviewed needs the SHA a preview printed."); // a usage error: nothing ran
  const { asked, text = options.text } = split(args);
  const run = runner || require("./interactive.cjs").run;
  const made = backupWatch(asked, cwd);
  // a restore writes straight away and makes no backup of its own, so it always finishes
  const restoring = asked.includes("--apply") && asked.some((a) => a === "--restore" || a.startsWith("--restore="));
  const stop = stopper({ writing: () => restoring || made().length > 0, group: free && process.platform !== "win32", told: free && finishesItself(launcher), say });
  const go = (more) => run(launcher, ["fix", ...asked, "--json", ...more], { cwd, capture: true, timeoutMs: 900 * 1000, forwardSignals: true, stop, env, maxBytes: 256 * 1024 * 1024 });
  let r = await go(text ? ["--text", text] : []);
  if (text && !r.interrupted && !r.stdout && /unrecognized arguments:.*--text/.test(r.stderr || "")) r = await go([]); // an engine from before these lines
  const status = r.interrupted ? EXIT[r.interrupted] || 130 : r.status;
  if (!r.interrupted && !String(r.stdout).trim()) {
    if (free && r.status === 3) return refused(1, TOO_OLD); // every free engine answers 3 to a command it does not have
    const usage = r.status === 2 && /error: (.+)/.exec(clean(r.stderr));
    if (usage) return refused(2, `${usage[1]}. Nothing was written. saer fix --help lists the options. If yours is there, this engine is older than it: run saer update.`);
  }
  let data;
  try {
    data = JSON.parse(r.stdout);
  } catch {
    /* no complete result: settled below */
  }
  if (!data || (r.interrupted && data.sourceWritten === "unknown")) {
    const backup = made()[0];
    const left = backup ? settle(backup) : restoring ? "partial" : "none";
    const about = backup ? { backupId: backup.id } : {};
    if (left === "partial") {
      data = { status: "FAILED", message: "The fix operation returned no complete result. Source may have changed if it was interrupted. Inspect the project and preserved backups before retrying.", sourceWritten: "unknown", ...about };
    } else if (left === "all") {
      data = { status: "FAILED", message: "Every edit was written, but Saer stopped before its last checks. Look at the changes, or undo them with saer fix --restore and the backup ID.", sourceWritten: true, ...about };
    } else {
      data = { status: r.interrupted ? "CANCELLED" : "FAILED", sourceWritten: false,
        message: (r.interrupted ? "Stopped." : "The fix operation returned no complete result.") + (left === "undone" ? " The files already written have their original contents back." : " No source file was changed.") };
    }
    return { status: status || 1, data, stderr: r.interrupted ? "" : r.stderr };
  }
  if (r.status === 0 && freshWrite(data) && onFreshScan) {
    try {
      await onFreshScan(data.project);
    } catch {
      data.workflowSync = "unconfirmed";
    }
  }
  return { status, data, stderr: r.interrupted ? "" : r.stderr };
}

async function main(launcher, args, { onFreshScan, onDone, free, edition, reason } = {}) {
  const json = args.includes("--json");
  const tty = Boolean(process.stderr.isTTY) && !json && !args.includes("--help") && !args.includes("-h");
  const wait = () => process.stderr.write("  Scanning, then checking each fix...");
  if (tty) wait();
  const r = await command(launcher, args, {
    onFreshScan, free, text: json ? undefined : require("./brand.cjs").colourOn() ? "colour" : "plain",
    env: { ...(process.stdout.columns ? { COLUMNS: String(process.stdout.columns) } : {}), ...commands.engineEnv(args) },
    say: (line) => process.stderr.write((tty ? "\r\x1b[K" : "") + line + "\n"),
  });
  if (tty) process.stderr.write("\r\x1b[K");
  if (r.help) console.log(r.help);
  else if (json) console.log(JSON.stringify({ ...r.data, ...(edition ? { edition } : {}), ...(reason ? { editionReason: reason } : {}) }));
  else console.log(lines(r.data).map((l) => (Array.isArray(r.data.text) ? l : commands.say(l))).join("\n")); // the engine already wrote its own
  if (r.stderr) console.error(clean(r.stderr));
  if (r.status === 0 && r.data && onDone) onDone(r.data);
  return r.status;
}

module.exports = { HELP, TOO_OLD, lines, freshWrite, settle, command, main };
