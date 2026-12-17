/**
 * `saer fix` through the launcher: runs the engine's reviewed-fix command (engine/fix_cli.py) and, after a write
 * that ended in a fresh post-write scan, keeps approved cloud history and the usage event current. Rebuilt from the
 * beta.3 hosted launcher. The engine owns every safety rule (preview by default, writes only with --apply and the
 * reviewed SHA, local backups, undo that never overwrites later edits).
 */
"use strict";

const path = require("path");

const clean = (s) => String(s ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");

const HELP = `saer fix [project] [--file relative/path] [--changed [--base REF]] [--px-to-rem] [--json]

Preview exact value-to-token edits. Source is never changed by default.
Apply the exact reviewed preview: saer fix [project] --apply --reviewed SHA256
Preview an undo: saer fix [project] --restore BACKUP_ID
Apply that reviewed undo with --restore BACKUP_ID --apply --reviewed SHA256.

With no scope: same-file plain CSS. With --file or --changed (every file changed since the base branch) also TSX:
a Tailwind arbitrary value becomes a named class only when this project's own scale renders it identically
(h-[40px] to h-10, a px value to a rem step, only with --px-to-rem, on the preview and on apply), and an
inline style value becomes var(--token) only when a global CSS variable holds exactly it. Anything else is left alone
with the reason. Pass the same scope again with --apply.
Run your build, tests and visual checks after applying. In the workspace, use /fix or /undo BACKUP_ID.`;

/** The engine's JSON result -> the lines a person reads. */
function lines(r) {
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
  return ["APPLIED", "RESTORED"].includes(r.status) && r.sourceWritten === true && r.rescan?.status === "COMPLETED" &&
    r.rescan.fresh === true && typeof r.project === "string" && path.isAbsolute(r.project) && r.rescan.project === r.project;
}

async function command(launcher, args, { cwd = process.cwd(), runner, onFreshScan } = {}) {
  if (args.includes("--help") || args.includes("-h")) return { status: 0, help: HELP };
  const sha = args.indexOf("--reviewed");
  if (sha !== -1 && (args[sha + 1] === undefined || args[sha + 1].startsWith("--"))) {
    // a usage error: nothing ran, so do not say source may have changed
    return { status: 1, data: { status: "REFUSED", message: "--reviewed needs the SHA a preview printed.", sourceWritten: false } };
  }
  const run = runner || require("./interactive.cjs").run;
  const r = await run(launcher, ["fix", ...args.filter((a) => a !== "--json"), "--json"], { cwd, capture: true, timeoutMs: 900 * 1000, forwardSignals: true });
  let data;
  try {
    data = JSON.parse(r.stdout);
  } catch {
    return {
      status: r.status || 1,
      data: { status: "FAILED", message: "The fix operation returned no complete result. Source may have changed if it was interrupted. Inspect the project and preserved backups before retrying.", sourceWritten: "unknown" },
      stderr: r.stderr,
    };
  }
  if (r.status === 0 && freshWrite(data) && onFreshScan) {
    try {
      await onFreshScan(data.project);
    } catch {
      data.workflowSync = "unconfirmed";
    }
  }
  return { status: r.status, data, stderr: r.stderr };
}

async function main(launcher, args, { onFreshScan } = {}) {
  const r = await command(launcher, args, { onFreshScan });
  if (r.help) console.log(r.help);
  else if (args.includes("--json")) console.log(JSON.stringify(r.data));
  else console.log(lines(r.data).join("\n"));
  if (r.stderr) console.error(clean(r.stderr));
  return r.status;
}

module.exports = { HELP, lines, freshWrite, command, main };
