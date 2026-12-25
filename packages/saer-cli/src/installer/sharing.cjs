/**
 * What a person can show somebody else: the README badge and the pull request comment that `saer init --github` offers, the line in that
 * comment that says how to run the check, and the short text of `saer scan --share`.
 *
 * Nothing here is sent anywhere. The engine writes the workflow, the comment and the summary; this file reads or completes those files on this
 * computer. It holds no rule and judges nothing: every number it prints is one the engine wrote. Whatever it cannot recognise it leaves alone.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { say, typed } = require("./commands.cjs");

const SITE = "https://saer.app";
/** For a teammate who does not have Saer. Never `npx saer`: that is somebody else's package. */
const NPX = "npx saer-cli@latest";
/** The badge says that Saer is in use, not that anything passed. A workflow badge would show the last pull request's result as the project's. */
const BADGE = `[![Checked with Saer](https://img.shields.io/badge/checked_with-Saer-CCF676?labelColor=121416)](${SITE})`;
const WORKFLOW = ".github/workflows/saer.yml";
/** The Action that keeps the comment, at its GitHub Marketplace address. The tag is the one in action/VERSION: a test holds them together. */
const ACTION = "Sammii-HK/saer-action@v1.0.0";

const HOW = "https://github.com/Sammii-HK/saer-cli/blob/main/action/README.md";

/** A name that can go in a command to paste. */
const PLAIN = /^[A-Za-z0-9_][\w./-]*$/;

const regular = (file) => {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
};

/** Writes a file whole or not at all. A link in its place is replaced, never followed. */
function write(file, text) {
  const tmp = path.join(path.dirname(file), `.saer-${process.pid}-${path.basename(file)}.tmp`);
  try {
    fs.writeFileSync(tmp, text, { flag: "wx", mode: 0o644 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// saer init --github, and --comment
// ---------------------------------------------------------------------------------------------------------------------------------------

/** The workflow the engine wrote, with the Action in place of the one command and the permission it needs; null when it is not that workflow. */
function withComment(text) {
  let seen = 0;
  const swap = (from, to) => { text = text.replace(from, (...m) => { seen++; return typeof to === "function" ? to(...m) : to; }); };
  swap("# It needs no account, no secret and no permission beyond reading the code.", "# It needs no account and no secret. It reads the code, and keeps one comment on the pull request up to date.");
  swap("\npermissions:\n  contents: read\n", "\npermissions:\n  contents: read\n  pull-requests: write # only for the comment; a pull request from a fork never gets one\n");
  swap(/\n( +)- run: npx --yes saer-cli@latest check(?: ([\w./@][\w./@-]*))?\n/, (_all, pad, folder) =>
    [`\n${pad}- uses: ${ACTION}`, `${pad}  with:`, ...(folder ? [`${pad}    path: ${folder}`] : []), `${pad}    comment: 'true'`, `${pad}    report: 'false' # 'true' keeps the full HTML report with the run`, ""].join("\n"));
  return seen === 3 && !text.includes("pull_request_target") ? text : null;
}

function workflowFile(args) {
  const folder = path.resolve(args.slice(1).find((a) => !a.startsWith("-")) || ".");
  const r = spawnSync("git", ["-C", folder, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() ? path.join(r.stdout.replace(/\r?\n$/, ""), WORKFLOW) : null;
}

/**
 * `saer init`: what the engine is given, and what is said and done after it. `--comment` is the launcher's own option, and asks for the workflow
 * too. A workflow that was there before is never changed.
 */
function forInit(args) {
  const comment = args.includes("--comment"), dry = args.includes("--dry-run");
  const given = args.filter((a) => a !== "--comment");
  if (comment && !given.includes("--github")) given.push("--github");
  const file = workflowFile(given), folder = given.slice(1).find((a) => !a.startsWith("-"));
  const before = Boolean(file && fs.existsSync(file));
  if (comment && file && !before) {
    console.log(`With --comment, the workflow runs Saer's GitHub Action in place of the npx line:\n${ACTION}\nIt also asks for one more permission, pull-requests: write.\n`);
  }
  return {
    args: given,
    after(code) {
      if (code !== 0 || dry || !file || !regular(file)) return;
      const added = !before;
      if (!added && !given.includes("--github")) return;
      const text = fs.readFileSync(file, "utf8");
      if (!/saer-cli@|Sammii-HK\/saer-/.test(text)) return;      // somebody else's saer.yml
      const lines = [""];
      if (comment && added) {
        const full = withComment(text);
        if (full) write(file, full);
        lines.push(...(full ? ["Pull request comment: on. One comment, changed in place on every push. A pull", "request that never had a problem gets none, and neither does one from a fork."]
          : ["Pull request comment: not added, because the workflow is not the one this", "launcher knows. How to add it:", HOW]));
      } else if (comment) {
        lines.push(...(/^\s*comment: *['"]?true/m.test(text) ? ["Pull request comment: already on."]
          : ["Pull request comment: not added, because the workflow was already here and Saer", "never changes one. How to add it:", HOW]));
      } else if (added) {
        lines.push("Pull request comment: off. Saer can also keep one comment on each pull request,", "with what is new and the fix. That needs pull-requests: write, so it is off", `unless you ask. To have it, delete ${WORKFLOW} and run:`, `${typed()} init ${folder && PLAIN.test(folder) ? folder + " " : ""}--github --comment`);
      }
      lines.push("", "A badge for your README, if you want one. It says that you use Saer, not that a", "check passed:", "", BADGE);
      console.log(lines.join("\n"));
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// the pull request comment
// ---------------------------------------------------------------------------------------------------------------------------------------

const VALUES = new Set(["--base", "--baseline", "--fail-on", "--config", "--sarif", "--summary", "--comment", "--report"]);

/** The value of an option in either form, and the project folder. */
function read(args) {
  const out = { folder: "." };
  for (let i = 1; i < args.length; i++) {
    const [name, ...rest] = args[i].split("=");
    if (VALUES.has(name)) out[name] = args[i].includes("=") ? rest.join("=") : args[++i];
    else if (!args[i].startsWith("-")) out.folder = args[i];
  }
  return out;
}

/** The command that checks this branch on somebody's own computer, or null when a name in it could not be pasted safely. */
function localCommand(args, env = process.env) {
  const given = read(args);
  const base = given["--base"] || env.GITHUB_BASE_REF || "main";
  if (![base, ...(given.folder === "." ? [] : [given.folder])].every((x) => PLAIN.test(x))) return null;
  return [NPX, "check", ...(given.folder === "." ? [] : [given.folder]), ...(["main", "master"].includes(base) ? [] : ["--base", base])].join(" ");
}

/** The engine's comment with how to run the check, above the folded part, and its own name in the last line as a link. */
function completeComment(text, command) {
  if (!text.startsWith("<!-- saer-check ") || text.includes(`<a href="${SITE}">Saer</a>`)) return text;
  const foot = text.lastIndexOf("\n<sub>Saer ");
  if (foot < 0) return text;
  let head = text.slice(0, foot);
  const tail = text.slice(foot).replace("<sub>Saer ", `<sub><a href="${SITE}">Saer</a> `);
  if (command) {
    const fold = head.indexOf("\n<details>\n"), at = fold < 0 ? head.length : fold;
    head = `${head.slice(0, at)}\n**Run it yourself**, on this branch. It is free and needs no account:\n\n\`\`\`sh\n${command}\n\`\`\`\n${head.slice(at)}`;
  }
  return head + tail;
}

/** After `saer check --comment FILE`. A check that could not run keeps the engine's words, and a problem here never changes the verdict. */
function afterCheck(args, code) {
  const file = read(args)["--comment"];
  if (!file || (code !== 0 && code !== 1)) return;
  try {
    if (!regular(file)) return;
    const text = fs.readFileSync(file, "utf8");
    const full = completeComment(text, code === 1 ? localCommand(args) : null);
    if (full !== text) write(path.resolve(file), full);
  } catch {
    // the engine's own comment stands
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// saer scan --share
// ---------------------------------------------------------------------------------------------------------------------------------------

const GROUPS = 8;
const PLACES = 5;
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const n = (many, one, more = `${one}s`) => `${count(many).toLocaleString("en-GB")} ${count(many) === 1 ? one : more}`;
const plain = (text) => String(text ?? "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();
const list = (value) => (Array.isArray(value) ? value : []);

/**
 * A scan's summary.json as a few lines to paste into Slack, a pull request or an issue, or null when there is nothing in it to share. Plain
 * sentences and bullets, because Slack shows headings and tables as signs. It names the kinds of problem and how many. File names are in it only
 * with `paths`, and code and values never are.
 */
function shareText(summary, { paths = false } = {}) {
  if (!(Number(summary?.schema) >= 2) || !summary.counts || !count(summary.scan?.filesRead)) return null;
  const { findings, possible_matches: possible } = summary.counts;
  const levels = ["High", "Medium", "Low"].filter((s) => count(summary.bySeverity?.[s])).map((s) => n(summary.bySeverity[s], s.toLowerCase(), s.toLowerCase()));
  const out = [`Saer, a design system linter, read ${n(summary.scan.filesRead, "source file")} and listed ${n(findings, "finding")}${levels.length ? ` (${levels.join(", ")})` : ""}.`];
  if (summary.coverage?.status === "PARTIAL") out.push("Part of the scan did not finish, so these numbers are not complete.");
  const groups = list(summary.groups);
  if (groups.length) out.push("");
  for (const g of groups.slice(0, GROUPS)) {
    out.push(`- ${plain(g.label)} (${plain(g.severity).toLowerCase()}${g.lowerConfidence ? ", lower confidence" : ""}): ${n(g.places, "place")} in ${g.filesAtLeast ? "at least " : ""}${n(g.files, "file")}`);
    if (!paths) continue;
    const at = [...new Set(list(summary.findings).filter((f) => list(g.rules).includes(f.rule)).map((f) => plain(f.file).replace(/`/g, "'") + (count(f.line) ? `:${f.line}` : "")))];
    out.push(...at.slice(0, PLACES).map((p) => `  - \`${p}\``), ...(at.length > PLACES ? [`  - and ${at.length - PLACES} more`] : []));
  }
  if (groups.length > GROUPS) out.push(`- and ${n(groups.length - GROUPS, "more kind", "more kinds")} of problem`);
  if (count(possible)) out.push("", `Not in that count: ${n(possible, "possible match", "possible matches")} with a design token, for a person to judge.`);
  out.push("", "These come from reading the code. A short list is not proof that the design is consistent or accessible.", "", `Try it on your project, free and with no account: \`${NPX} scan\``, SITE, "");
  return out.join("\n");
}

/** After a free scan with --share: writes share.md beside the report and prints it. Under --json it is only written. */
function afterScan(summaryFile, started, { paths = false, json = false } = {}) {
  const note = (text) => console.error(say(text));
  let text = null;
  try {
    if (fs.statSync(summaryFile).mtimeMs >= started - 1000) text = shareText(JSON.parse(fs.readFileSync(summaryFile, "utf8")), { paths });
  } catch {
    // said below
  }
  if (!text) return note("There is nothing to share: this scan left no result that --share can read.");
  const file = path.join(path.dirname(summaryFile), "share.md");
  try {
    write(file, text);
  } catch (error) {
    return note(`Saer could not write ${file}: ${error.code || error.message}.`);
  }
  const shown = path.relative(process.cwd(), file) || file;
  if (json) return note(`The text to share is in ${shown}. Nothing was uploaded.`);
  console.log(`\nTo share, copy this. It is also in ${shown}, and nothing was uploaded.\n${paths ? "It names files, and holds no code." : "It holds no file names and no code. To add file names: --share=paths"}\n\n${text}`);
}

module.exports = { BADGE, ACTION, withComment, forInit, localCommand, completeComment, afterCheck, shareText, afterScan };
