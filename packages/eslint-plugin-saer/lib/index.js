"use strict";
// Shows the results of the last Saer scan as ESLint problems. It has no checks of its own: every message, severity, place
// and edit below was returned by the Saer launcher and saved by the `eslint-plugin-saer scan` command.

const path = require("node:path");
const { isMainThread, threadId } = require("node:worker_threads");
const { countChanged, mover, projectUnchanged, reconcile, resultsFor, toPosix } = require("./results.js");
const pkg = require("../package.json");

const COMMAND = "npx eslint-plugin-saer scan";
const DOCS = "https://github.com/Sammii-HK/saer-cli/tree/main/packages/eslint-plugin-saer#rules";

// Said once, on stderr, when the run ends: silence would look like a clean result. ESLint can lint in several threads, which
// share their environment and nothing else, so each thread leaves its count there and the main thread speaks for all of them.
const unseen = { none: new Set(), changed: new Set(), read: new Set(), quiet: false, reason: "" };
const NOTE = `SAER_ESLINT_${process.pid}_`;
function remember() {
  if (!isMainThread) process.env[`${NOTE}${threadId}`] = JSON.stringify([unseen.none.size, unseen.changed.size, unseen.read.size, unseen.quiet, unseen.reason]);
}
/** `eslint --cache` does not lint a file it knows, so nothing notices that the file has no current results. Look at them all instead. */
function cachedRun() {
  if (!process.argv.some((arg) => arg === "--cache" || arg.startsWith("--cache-"))) return "";
  const [newest] = resultsFor(process.cwd());
  if (!newest) return nothing("");
  if (newest.unavailable) return nothing(newest.unavailable.message);
  const changed = countChanged(newest);
  return changed ? `Saer: ${changed} ${changed === 1 ? "file" : "files"} in this project changed since the last scan. Run ${COMMAND}, then lint again.\n` : "";
}
const nothing = (reason) => `Saer: nothing from Saer is shown here, and that is not a clean result. ${reason ? `The scan could not run: ${reason}` : `There is no scan yet. Run ${COMMAND}, then lint again.`}\n`;
if (isMainThread) {
  process.once("exit", () => {
    let [none, changed, read, quiet, reason] = [unseen.none.size, unseen.changed.size, unseen.read.size, unseen.quiet, unseen.reason];
    for (const key of Object.keys(process.env).filter((name) => name.startsWith(NOTE) && name !== FIRST)) {
      const one = JSON.parse(process.env[key]);
      none += one[0];
      changed += one[1];
      read += one[2];
      quiet = quiet || one[3];
      reason = reason || one[4];
    }
    if (quiet) return;
    if (none && none === read) process.stderr.write(nothing(reason));
    else if (none + changed) process.stderr.write(`Saer: ${none + changed} of ${read} files changed since the last scan or were not in it, so their findings are not shown. Run ${COMMAND}, then lint again.\n`);
    else process.stderr.write(cachedRun());
  });
}
const FIRST = `${NOTE}FIRST`;

/**
 * What Saer knows about the text ESLint is linting. Kept for the last text, because every rule asks the same question.
 * `status` is "current", "changed" (scanned, but not this text) or "none" (no results at all, with the reason when a scan gave one).
 */
let last = {};
function stateOf(filename, text) {
  const all = resultsFor(path.dirname(filename));
  if (last.filename === filename && last.text === text && last.newest === all[0] && last.count === all.length) return last.state;
  let state = { status: "none", unavailable: all.length ? all[0].unavailable : null };
  for (const results of all) {
    if (results.unavailable) continue;
    const entry = results.files[toPosix(path.relative(results.root, filename))];
    const match = entry && entry.sha256 ? reconcile(text, entry) : null;
    if (match) {
      state = { status: "current", results, entry, applied: match.applied, move: mover(entry, match.applied) };
      break;
    }
    state = { status: "changed" };
  }
  last = { filename, text, newest: all[0], count: all.length, state };
  return state;
}

const ignores = (patterns, rule) => patterns.some((pattern) =>
  new RegExp(`^${String(pattern).split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(rule));

/** The two ways ESLint counts columns: from 0 in JavaScript, from 1 in its other languages. */
function locator(text, firstColumn) {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: offset - starts[low] + firstColumn };
  };
}

/** Where a disable comment for this rule takes effect, for each such comment in the file. */
function disabledPlaces(sourceCode, ruleId, firstColumn) {
  const comments = typeof sourceCode.getAllComments === "function" ? sourceCode.getAllComments() : sourceCode.comments || [];
  const places = [];
  for (const comment of comments) {
    const found = /^\s*eslint-disable(-next-line|-line)?(?=\s|$)([\s\S]*)$/.exec(comment.value || "");
    if (!found) continue;
    const names = found[2].split(/\s-{2,}\s/)[0].split(",").map((name) => name.trim()).filter(Boolean);
    if (names.length && !names.includes(ruleId)) continue;
    if (found[1] === "-next-line") places.push({ line: comment.loc.end.line + 1, column: firstColumn });
    else if (found[1] === "-line") places.push(comment.loc.start);
    else places.push(comment.loc.end);
  }
  return places;
}

function whole(create) {
  return (context) => {
    const filename = context.filename || context.getFilename();
    const physical = context.physicalFilename || (context.getPhysicalFilename && context.getPhysicalFilename()) || filename;
    // A block cut out of another file by a processor, or text with no file: Saer has nothing to say about it.
    if (filename !== physical || !path.isAbsolute(filename)) return {};
    const sourceCode = context.sourceCode || context.getSourceCode();
    const settings = (context.settings && context.settings.saer) || {};
    const run = (firstColumn) => () => {
      const state = stateOf(filename, sourceCode.text);
      unseen.quiet = settings.quiet === true;
      unseen.read.add(filename);
      if (state.status !== "current") unseen[state.status].add(filename);
      if (state.unavailable) unseen.reason = state.unavailable.message;
      remember();
      create({ context, sourceCode, settings, state, firstColumn, filename });
    };
    return { Program: run(0), StyleSheet: run(1) };
  };
}

function findingRule(level, description) {
  return {
    meta: {
      type: "suggestion",
      docs: { description, url: DOCS },
      fixable: "code",
      hasSuggestions: true,
      schema: [],
      messages: {
        finding: "{{text}}",
        suggestion: "{{text}}",
        held: "This disable comment is kept: Saer has no current results for this file, so it cannot tell whether the comment is still needed.",
      },
    },
    create: whole(({ context, sourceCode, settings, state, firstColumn }) => {
      if (state.status !== "current") {
        // ESLint reports a disable comment that hides nothing, and --fix deletes it. With no current results we cannot know
        // that it hides nothing, so give it something to hide. The comment hides this report, so nobody sees it.
        for (const loc of disabledPlaces(sourceCode, context.id, firstColumn)) context.report({ loc, messageId: "held" });
        return;
      }
      const { entry, applied, move } = state;
      const findings = entry.findings.filter((finding) => finding.level === level && !applied.has(finding.unit) && !ignores(settings.ignore || [], finding.rule));
      if (!findings.length) return;
      const toLoc = locator(sourceCode.text, firstColumn);
      const mayEdit = settings.fixes !== false && findings.some((finding) => finding.unit !== undefined || finding.suggest) && projectUnchanged(state.results);
      const make = (edits) => (fixer) => edits.map((edit) => {
        const start = move(edit.start);
        return fixer.replaceTextRange([start, start + edit.before.length], edit.after);
      });
      for (const finding of findings) {
        const report = {
          loc: { start: toLoc(move(finding.start)), end: toLoc(move(finding.end)) },
          messageId: "finding",
          data: { text: finding.text },
        };
        if (mayEdit && finding.unit !== undefined) report.fix = make(entry.units[finding.unit].edits);
        // A suggestion that overlaps a fix already made no longer has the text it was written for.
        const usable = mayEdit && finding.suggest && finding.suggest.edits.every((edit) => {
          const start = move(edit.start);
          return sourceCode.text.slice(start, start + edit.before.length) === edit.before && move(edit.start + edit.before.length) === start + edit.before.length;
        });
        if (usable) report.suggest = [{ messageId: "suggestion", data: { text: finding.suggest.text }, fix: make(finding.suggest.edits) }];
        context.report(report);
      }
    }),
  };
}

const current = {
  meta: {
    type: "problem",
    docs: { description: "Require current Saer results for every linted file", url: DOCS },
    schema: [],
    messages: {
      none: `There are no Saer results for this project. Run ${COMMAND}, then lint again. This is said once, not for every file.`,
      unavailable: "There are no Saer results for this project, because the scan could not run: {{reason}} This is said once, not for every file.",
      changed: `This file changed since the last Saer scan or was not in it, so its findings are not shown. Run ${COMMAND}, then lint again.`,
    },
  },
  create: whole(({ context, state, firstColumn, filename }) => {
    if (state.status === "current") return;
    // Saer does not run on this computer yet, and nobody can change that here. The note when the run ends says so.
    if (state.unavailable && state.unavailable.code === "PLATFORM") return;
    if (state.status === "none") {
      process.env[FIRST] = process.env[FIRST] || filename;
      if (process.env[FIRST] !== filename) return;
    }
    context.report({ loc: { line: 1, column: firstColumn }, messageId: state.unavailable ? "unavailable" : state.status, data: { reason: state.unavailable ? state.unavailable.message : "" } });
  }),
};

const plugin = {
  meta: { name: pkg.name, version: pkg.version, namespace: "saer" },
  rules: {
    problem: findingRule("problem", "Show what fails saer check"),
    warning: findingRule("warning", "Show what saer check warns about"),
    "possible-match": findingRule("possible", "Show values that match a design token, where only a person knows if they mean the same"),
    current,
  },
  configs: {},
};

// `eslint --cache` reuses a file's old problems until the file or the config changes. The results' id is part of the config,
// so a new scan empties that cache.
const base = { plugins: { saer: plugin }, settings: { saer: { results: resultsFor(process.cwd()).map((results) => results.id).join(" ") || "none" } } };
Object.assign(plugin.configs, {
  recommended: {
    ...base,
    name: "saer/recommended",
    rules: { "saer/problem": "warn", "saer/warning": "warn" },
  },
  strict: {
    ...base,
    name: "saer/strict",
    rules: { "saer/problem": "error", "saer/warning": "warn", "saer/possible-match": "warn", "saer/current": "error" },
  },
});

module.exports = plugin;
