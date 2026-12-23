"use strict";
// The results file: what `eslint-plugin-saer scan` writes and the rules read. No Saer logic lives here, only places in files.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const FORMAT = 2;
const RESULTS = path.join(".saer", "eslint", "results.json");

const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");
const toPosix = (file) => (path.sep === "/" ? file : file.split(path.sep).join("/"));

/**
 * Is `text` the scanned file, or the scanned file with some of Saer's own edits already made?
 *
 * Returns which fixes are already in the text, or null. It never guesses: it takes Saer's edits back out and accepts the
 * answer only when what is left has the scanned file's exact hash. This is what lets `eslint --fix` make several passes,
 * and what keeps the other findings in place after some have been fixed.
 */
function reconcile(text, entry) {
  if (hash(text) === entry.sha256) return { applied: new Set() };
  const units = entry.units || [];
  if (!units.length) return null;
  const edits = units.flatMap((unit, index) => unit.edits.map((edit) => ({ ...edit, unit: index }))).sort((a, b) => a.start - b.start);
  let attempts = 0;
  const walk = (index, original, shift, parts, chosen) => {
    if (index === edits.length) {
      if (++attempts > 32) return null;
      return hash(parts.join("") + text.slice(original + shift)) === entry.sha256 ? new Set(chosen.flatMap((yes, unit) => (yes ? [unit] : []))) : null;
    }
    const edit = edits[index];
    const at = edit.start + shift;
    const known = chosen[edit.unit];
    const options = [];
    if (known !== false && text.startsWith(edit.after, at)) options.push(true);
    if (known !== true && text.startsWith(edit.before, at)) options.push(false);
    for (const yes of options) {
      if (attempts > 32) return null;
      const next = chosen.slice();
      next[edit.unit] = yes;
      const found = walk(index + 1, edit.start + edit.before.length, shift + (yes ? edit.after.length - edit.before.length : 0),
        [...parts, text.slice(original + shift, at), edit.before], next);
      if (found) return found;
    }
    return null;
  };
  const applied = walk(0, 0, 0, [], units.map(() => undefined));
  return applied && { applied };
}

/** Turns an offset in the scanned file into an offset in the text ESLint holds, given which fixes are already in it. */
function mover(entry, applied) {
  const moves = [...applied].flatMap((unit) => entry.units[unit].edits)
    .map((edit) => [edit.start + edit.before.length, edit.after.length - edit.before.length])
    .sort((a, b) => a[0] - b[0]);
  return (offset) => {
    let moved = offset;
    for (const [end, by] of moves) if (end <= offset) moved += by;
    return moved;
  };
}

/** Every results file above `directory`, nearest first. Checked at most once a second for each folder. */
const located = new Map();
function locate(directory) {
  const now = Date.now();
  const known = located.get(directory);
  if (known && now - known.at < 1000) return known.files;
  const files = [];
  for (let folder = directory; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, RESULTS);
    if (fs.existsSync(candidate)) files.push(candidate);
    if (path.dirname(folder) === folder) break;
  }
  located.set(directory, { at: now, files });
  return files;
}

/** Reads a results file, once for each version of it. Anything unreadable or from another format counts as no results. */
const loaded = new Map();
function load(file) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  const known = loaded.get(file);
  if (known && known.mtimeMs === stat.mtimeMs && known.size === stat.size) return known.results;
  let results = null;
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (data.format === FORMAT && data.files && typeof data.files === "object") {
      results = { id: data.id, root: path.resolve(path.dirname(file), "..", ".."), files: data.files, unavailable: data.unavailable || null, mtimeMs: stat.mtimeMs, checked: null };
    }
  } catch {
    results = null;
  }
  loaded.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, results });
  return results;
}

/**
 * The results that could cover a folder, newest first. There can be more than one: in a monorepo somebody may scan one package
 * today and the whole repository tomorrow, and the older results of the package must not hide the newer ones.
 */
const resultsFor = (directory) => locate(directory).map(load).filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs);

/** How many scanned files are no longer as they were scanned, reading only those whose size or time differs. */
function countChanged(results) {
  return Object.entries(results.files).filter(([name, entry]) => {
    try {
      const file = path.join(results.root, name);
      const stat = fs.statSync(file);
      return !(stat.mtimeMs === entry.mtimeMs && stat.size === entry.size) && !(entry.sha256 && reconcile(stripBom(fs.readFileSync(file, "utf8")), entry));
    } catch {
      return true;
    }
  }).length;
}

/**
 * Is the whole project still as it was scanned? An edit swaps a value for a token, so it is only safe while the files that
 * define the tokens are unchanged. We cannot tell which those are, so any change withholds every fix until the next scan.
 * Files that changed only by Saer's own edits count as unchanged. Checked at most every two seconds.
 */
function projectUnchanged(results) {
  const now = Date.now();
  if (results.checked && now - results.checked.at < 2000) return results.checked.same;
  let same = true;
  for (const [name, entry] of Object.entries(results.files)) {
    try {
      const file = path.join(results.root, name);
      const stat = fs.statSync(file);
      if (stat.mtimeMs === entry.mtimeMs && stat.size === entry.size) continue;
      if (entry.sha256 && reconcile(stripBom(fs.readFileSync(file, "utf8")), entry)) continue;
    } catch {
      // gone, or unreadable: it changed
    }
    same = false;
    break;
  }
  results.checked = { at: Date.now(), same };
  return same;
}

module.exports = { FORMAT, RESULTS, countChanged, hash, mover, projectUnchanged, reconcile, resultsFor, stripBom, toPosix };
