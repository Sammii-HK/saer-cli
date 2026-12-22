"use strict";
// Joins the launcher's two answers, `saer check --all --json` and `saer fix --json`, into one list of places for each file.
// It decides nothing about the code: a finding or an edit that cannot be tied to an exact place is left out and counted.

const { applyHunks, lineStarts, parseDiff, placeEdits, smallestEdit } = require("./diff.js");

/** The three lists `saer check` returns, and the ESLint rule that shows each. */
const LISTS = { problems: "problem", warnings: "warning", possibleMatches: "possible" };

const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);
const say = (finding) => [sentence(finding.message || finding.label), finding.fix ? sentence(finding.fix) : "", `[${finding.rule}]`].filter(Boolean).join(" ");
const plain = ({ start, before, after }) => ({ start, before, after });

/** What to underline: the finding's value when its line holds it once, or else the line without its indent. */
function placeOf(text, starts, finding) {
  const { line, value } = finding;
  if (!Number.isInteger(line) || line < 1 || line > starts.length) return null;
  const from = starts[line - 1];
  const content = text.slice(from, (starts[line] ?? text.length + 1) - 1);
  const wanted = typeof value === "string" ? value.replace(/^<([\w.-]+)>$/, "<$1") : "";
  const at = wanted ? content.indexOf(wanted) : -1;
  if (at !== -1 && content.indexOf(wanted, at + 1) === -1) return { start: from + at, end: from + at + wanted.length };
  const start = from + (content.length - content.trimStart().length);
  return { start, end: Math.max(start, from + content.trimEnd().length) };
}

/** Does the text an edit writes use this token, as a whole name? */
function uses(after, token) {
  const at = token ? after.indexOf(token) : -1;
  return at !== -1 && !/[\w-]/.test(after[at + token.length] || "") && !/\w/.test(after[at - 1] || "");
}

/** Edits to one file, as offsets, or [] if they do not reproduce the launcher's own diff exactly. */
function exactEdits(text, diffs, name, edits) {
  const hunks = diffs.get(name);
  const mine = edits.filter((edit) => edit.file === name);
  if (!hunks || !mine.length) return [];
  const result = applyHunks(text, hunks);
  return (result !== null && placeEdits(text, result, mine)) || [];
}

function buildResults(check, fix, texts) {
  const files = {};
  const list = (name) => (files[name] = files[name] || { findings: [], units: [] });
  const starts = new Map();
  let unplaced = 0;

  // 1. Each finding, on the line the check gave.
  const placed = [];
  for (const [key, level] of Object.entries(LISTS)) {
    for (const finding of check[key] || []) {
      const text = texts.get(finding.file);
      if (text !== undefined && !starts.has(finding.file)) starts.set(finding.file, lineStarts(text));
      const place = text === undefined ? null : placeOf(text, starts.get(finding.file), finding);
      if (!place) {
        unplaced++;
        continue;
      }
      const entry = { level, rule: finding.rule, line: finding.line, ...place, text: say(finding) };
      list(finding.file).findings.push(entry);
      placed.push({ finding, entry });
    }
  }
  /** The findings an edit that swaps a value could settle: on its line, about the token it uses. */
  const settledBy = (name, edit, possible) => placed.find(({ finding, entry }) => (entry.level === "possible") === possible && finding.file === name &&
    finding.line <= edit.line && edit.line <= (finding.endLine || finding.line) && (finding.tokens || []).some((token) => uses(edit.after, token)));

  // 2. Saer's certain edits, tied to the finding each one settles. An edit with no finding here is left out: ESLint would have
  // no message to put it on, and a finding can be missing because somebody left it out on purpose.
  const diffs = parseDiff(fix && fix.diff);
  for (const name of new Set(((fix && fix.edits) || []).map((edit) => edit.file))) {
    const text = texts.get(name);
    if (text === undefined || !files[name]) continue;
    const { units } = files[name];
    const edits = exactEdits(text, diffs, name, fix.edits);

    const swaps = new Map();
    for (const edit of edits.filter((one) => one.before !== "")) {
      const found = settledBy(name, edit, false);
      if (found) swaps.set(found.entry, [...(swaps.get(found.entry) || []), plain(edit)]);
    }
    for (const [entry, own] of swaps) {
      entry.unit = units.push({ edits: own }) - 1;
      if (own.length === 1) Object.assign(entry, { start: own[0].start, end: own[0].start + own[0].before.length });
    }

    // Edits that only add text. When some of them are not on a finding's line (an import, an id) they only work together.
    for (const property of new Set(edits.filter((edit) => edit.before === "").map((edit) => edit.property))) {
      const added = edits.filter((edit) => edit.before === "" && edit.property === property);
      const about = placed.filter(({ finding, entry }) => finding.file === name && entry.level !== "possible" && !(finding.tokens || []).length && finding.rule.includes(property));
      const on = (edit) => about.find(({ finding }) => finding.line === edit.line);
      if (!about.length) continue;
      if (added.every(on)) {
        for (const found of new Set(added.map(on))) found.entry.unit = units.push({ edits: added.filter((edit) => on(edit) === found).map(plain) }) - 1;
        continue;
      }
      const settled = added.some(on) ? new Set(added.map(on).filter(Boolean)) : about.length === 1 ? new Set(about) : new Set();
      if (!settled.size) continue;
      const unit = units.push({ edits: added.map(plain) }) - 1;
      for (const found of settled) found.entry.unit = unit;
    }
  }

  // 3. Edits a person has to agree to: offered as suggestions, never made by --fix.
  for (const suggestion of (fix && fix.suggestions) || []) {
    const text = texts.get(suggestion.file);
    const found = placed.find(({ finding, entry }) => !entry.suggest && finding.file === suggestion.file && finding.line === suggestion.line && finding.rule === suggestion.rule);
    if (!found || text === undefined || !suggestion.diff) continue;
    const hunks = parseDiff(suggestion.diff).get(suggestion.file);
    const result = hunks && applyHunks(text, hunks);
    if (typeof result === "string" && result !== text) found.entry.suggest = { text: sentence(suggestion.why || "Use Saer's suggestion"), edits: [smallestEdit(text, result)] };
  }

  // 4. Possible matches: Saer's own swap, also as a suggestion.
  const matches = (fix && fix.matches) || {};
  const matchDiffs = parseDiff(matches.diff);
  for (const name of new Set((matches.edits || []).map((edit) => edit.file))) {
    if (!texts.has(name)) continue;
    const swaps = new Map();
    for (const edit of exactEdits(texts.get(name), matchDiffs, name, matches.edits)) {
      const found = settledBy(name, edit, true);
      if (found) swaps.set(found.entry, [...(swaps.get(found.entry) || []), edit]);
    }
    for (const [entry, own] of swaps) {
      entry.suggest = { text: `Replace ${[...new Set(own.map((edit) => `${edit.before} with ${edit.after}`))].join(" and ")}.`, edits: own.map(plain) };
      if (own.length === 1) Object.assign(entry, { start: own[0].start, end: own[0].start + own[0].before.length });
    }
  }

  for (const file of Object.values(files)) file.findings.sort((a, b) => a.start - b.start || a.end - b.end);
  return { files, unplaced };
}

module.exports = { buildResults };
