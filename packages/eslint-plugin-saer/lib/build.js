"use strict";
// Joins the launcher's two answers, `saer scan --json` and `saer fix --json`, into one list of places for each file.
// It decides nothing about the code: a finding or an edit that cannot be tied to an exact place is left out and counted.

const { applyHunks, lineStarts, parseDiff, placeEdits, smallestEdit } = require("./diff.js");

const LEVELS = { High: "high", Medium: "medium", Low: "low" };

const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);
const say = (finding) => [
  sentence(finding.message || finding.label),
  finding.fix ? sentence(finding.fix) : "",
  finding.lowerConfidence ? "Lower confidence: look before you change it." : "",
  `[${finding.rule}]`,
].filter(Boolean).join(" ");

/** The part of a line to underline: the line without its indent. */
function lineRange(text, starts, line) {
  if (!Number.isInteger(line) || line < 1 || line > starts.length) return null;
  const end = (starts[line] ?? text.length + 1) - 1;
  const content = text.slice(starts[line - 1], end);
  const start = starts[line - 1] + (content.length - content.trimStart().length);
  return { start, end: Math.max(start, starts[line - 1] + content.trimEnd().length) };
}

/** The only place `value` is written in the file, or null when there is none or more than one. */
function onlyPlace(text, value) {
  const at = value ? text.indexOf(value) : -1;
  return at === -1 || text.indexOf(value, at + 1) !== -1 ? null : { start: at, end: at + value.length };
}

/** Edits to one file, as offsets, or [] if they do not reproduce the launcher's own diff exactly. */
function exactEdits(text, diffs, name, edits) {
  const hunks = diffs.get(name);
  const mine = edits.filter((edit) => edit.file === name);
  if (!hunks || !mine.length) return [];
  const result = applyHunks(text, hunks);
  return (result !== null && placeEdits(text, result, mine)) || [];
}

function buildResults(scan, fix, texts) {
  const files = {};
  const list = (name) => (files[name] = files[name] || { findings: [], units: [] });
  const findings = scan.findings || [];
  const possible = (scan.possibleMatches && scan.possibleMatches.matches) || [];
  let unplaced = 0;
  let more = 0; // places the scan counted and never located: said out loud, so the list is not taken for the whole

  const starts = new Map();
  const startsOf = (name) => {
    if (!starts.has(name)) starts.set(name, lineStarts(texts.get(name)));
    return starts.get(name);
  };

  // 1. Each finding, on the line the scan gave.
  const placed = new Map(); // finding -> its entry
  const shown = new Map(); // finding -> how many places it has here
  for (const finding of findings) {
    const text = texts.get(finding.file);
    const level = LEVELS[finding.severity];
    const range = text !== undefined && level ? lineRange(text, startsOf(finding.file), finding.line) : null;
    if (!range) {
      unplaced++;
      continue;
    }
    const entry = { level, rule: finding.rule, line: finding.line, ...range, text: say(finding) };
    placed.set(finding, entry);
    shown.set(finding, 1);
    list(finding.file).findings.push(entry);
  }

  // 2. Saer's certain edits, tied to the finding each one settles.
  const diffs = parseDiff(fix && fix.diff);
  const names = new Set(((fix && fix.edits) || []).map((edit) => edit.file));
  for (const name of names) {
    const text = texts.get(name);
    if (text === undefined) continue;
    const edits = exactEdits(text, diffs, name, fix.edits);
    const properties = new Set(edits.filter((edit) => edit.before === "").map((edit) => edit.property));

    // A swap names the token it uses, and so does its finding.
    for (const edit of edits.filter((one) => one.before !== "")) {
      const same = findings.filter((finding) => placed.has(finding) && (finding.tokens || []).some((token) => edit.after === token || edit.after.endsWith(`:${token}`)));
      const here = same.find((finding) => finding.file === name && finding.line === edit.line && placed.get(finding).unit === undefined);
      const source = here || same.find((finding) => finding.file === name && finding.occurrences > 1) || same.find((finding) => finding.occurrences > 1);
      if (!source) continue;
      const target = list(name);
      const unit = target.units.push({ edits: [plain(edit)] }) - 1;
      const range = { start: edit.start, end: edit.start + edit.before.length };
      if (here) Object.assign(placed.get(here), range, { unit });
      // The scan gives one line for a value written several times. The edits say where the others are.
      else {
        const { level, rule } = placed.get(source);
        const text = say({ ...source, message: `${source.label}: ${edit.before}`, fix: `Use ${edit.after}` });
        target.findings.push({ level, rule, line: edit.line, ...range, text, unit });
        shown.set(source, shown.get(source) + 1);
      }
    }

    // Edits that only add text. When some of them are not on a finding's line (an import, an id) they only work together.
    for (const property of properties) {
      const added = edits.filter((edit) => edit.before === "" && edit.property === property);
      const about = findings.filter((finding) => finding.file === name && placed.has(finding) && !(finding.tokens || []).length && finding.rule.includes(property));
      const on = (edit) => about.find((finding) => finding.line === edit.line);
      if (!about.length) continue;
      const target = list(name);
      if (added.every(on)) {
        for (const finding of new Set(added.map(on))) {
          placed.get(finding).unit = target.units.push({ edits: added.filter((edit) => on(edit) === finding).map(plain) }) - 1;
        }
        continue;
      }
      const settled = added.some(on) ? new Set(added.map(on).filter(Boolean)) : about.length === 1 ? new Set(about) : new Set();
      if (!settled.size) continue;
      const unit = target.units.push({ edits: added.map(plain) }) - 1;
      for (const finding of settled) placed.get(finding).unit = unit;
    }
  }

  // 3. Edits a person has to agree to: offered as suggestions, never made by --fix.
  for (const suggestion of (fix && fix.suggestions) || []) {
    const text = texts.get(suggestion.file);
    const finding = findings.find((one) => placed.has(one) && !placed.get(one).suggest && one.file === suggestion.file && one.line === suggestion.line && one.rule === suggestion.rule);
    if (!finding || text === undefined || !suggestion.diff) continue;
    const hunks = parseDiff(suggestion.diff).get(suggestion.file);
    const result = hunks && applyHunks(text, hunks);
    if (typeof result === "string" && result !== text) placed.get(finding).suggest = { text: sentence(suggestion.why || "Use Saer's suggestion"), edits: [smallestEdit(text, result)] };
  }

  // 4. Possible matches. The scan gives no line, so use Saer's own edit, or the value if the file holds it once.
  const matches = (fix && fix.matches) || {};
  const matchDiffs = parseDiff(matches.diff);
  const matchEdits = new Map();
  for (const name of new Set((matches.edits || []).map((edit) => edit.file))) {
    if (texts.has(name)) matchEdits.set(name, exactEdits(texts.get(name), matchDiffs, name, matches.edits));
  }
  const matchLevels = new Map(((scan.possibleMatches && scan.possibleMatches.rules) || []).map((rule) => [rule.rule, rule.lowerConfidence]));
  for (const match of possible) {
    let found = 0;
    const base = { level: "possible", rule: match.rule, text: say({ ...match, lowerConfidence: match.lowerConfidence ?? matchLevels.get(match.rule) }) };
    if (match.match === "exact") {
      for (const [name, edits] of matchEdits) {
        if (name !== match.file && !(match.occurrences > 1)) continue;
        for (const edit of edits.filter((one) => one.before.includes(match.value) && (match.tokens || []).some((token) => one.after.includes(token)))) {
          list(name).findings.push({ ...base, start: edit.start, end: edit.start + edit.before.length, suggest: { text: `Replace ${edit.before} with ${edit.after}.`, edits: [plain(edit)] } });
          found++;
        }
      }
    }
    const text = texts.get(match.file);
    const range = !found && text !== undefined ? lineRange(text, startsOf(match.file), match.line) || onlyPlace(text, match.value) : null;
    if (range) {
      list(match.file).findings.push({ ...base, ...range });
      found++;
    }
    if (found) more += Math.max(0, (match.occurrences || 1) - found);
    else unplaced++;
  }

  for (const file of Object.values(files)) file.findings.sort((a, b) => a.start - b.start || a.end - b.end);
  for (const [finding, count] of shown) more += Math.max(0, (finding.occurrences || 1) - count);
  return { files, unplaced, more };
}

const plain = ({ start, before, after }) => ({ start, before, after });

module.exports = { buildResults };
