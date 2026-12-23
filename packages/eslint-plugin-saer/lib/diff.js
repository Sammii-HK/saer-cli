"use strict";
// Turns what the launcher prints (a unified diff, or a line and the text to swap) into exact offsets in the scanned file.

/** Splits "--- a/x\n+++ b/x\n@@..." into the hunks of each file. */
function parseDiff(diff) {
  const files = new Map();
  const lines = String(diff || "").split("\n");
  let hunks = null;
  let hunk = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (hunk && (hunk.oldLeft > 0 || hunk.newLeft > 0 || line.startsWith("\\"))) {
      if (line.startsWith("\\")) {
        hunk.lines.push(line);
        continue;
      }
      if (line[0] !== "+") hunk.oldLeft--;
      if (line[0] !== "-") hunk.newLeft--;
      hunk.lines.push(line === "" ? " " : line);
      continue;
    }
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (header && hunks) {
      hunk = { oldStart: Number(header[1]), oldLeft: Number(header[2] ?? 1), newLeft: Number(header[4] ?? 1), lines: [] };
      hunk.oldCount = hunk.oldLeft;
      hunks.push(hunk);
    } else if (line.startsWith("+++ ")) {
      const name = line.slice(4).replace(/\t.*$/, "").replace(/^b\//, "");
      hunks = files.get(name) || [];
      files.set(name, hunks);
      hunk = null;
    }
  }
  return files;
}

/** Applies hunks to `text`. Returns null unless every context and removed line is exactly what the file holds. */
function applyHunks(text, hunks) {
  const source = text.split("\n");
  const out = [];
  let at = 0;
  for (const hunk of hunks) {
    const start = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1;
    if (start < at || start > source.length) return null;
    out.push(...source.slice(at, start));
    at = start;
    for (const line of hunk.lines) {
      if (line.startsWith("\\")) continue;
      if (line[0] === "+") {
        out.push(line.slice(1));
        continue;
      }
      if (source[at] !== line.slice(1)) return null;
      if (line[0] === " ") out.push(source[at]);
      at++;
    }
  }
  return [...out, ...source.slice(at)].join("\n");
}

const lineStarts = (text) => {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
};

/**
 * Gives each of the launcher's edits its offset, by finding the one placement that turns `text` into `result` exactly.
 * Returns null when there is none, and then the file gets no fixes.
 */
function placeEdits(text, result, edits) {
  const starts = lineStarts(text);
  let steps = 0;
  const walk = (index, from, shift) => {
    if (++steps > 5000) return null;
    if (index === edits.length) return text.slice(from) === result.slice(from + shift) ? [] : null;
    const edit = edits[index];
    const first = Math.max(from, starts[edit.line - 1] ?? text.length);
    const lineEnd = starts[edit.line] ?? text.length;
    for (let at = first; at <= lineEnd; at++) {
      if (!text.startsWith(edit.before, at) || !result.startsWith(edit.after, at + shift)) continue;
      if (text.slice(from, at) !== result.slice(from + shift, at + shift)) return null;
      const rest = walk(index + 1, at + edit.before.length, shift + edit.after.length - edit.before.length);
      if (rest) return [{ ...edit, start: at }, ...rest];
    }
    return null;
  };
  return walk(0, 0, 0);
}

/** The smallest single edit that turns `text` into `result`. */
function smallestEdit(text, result) {
  let start = 0;
  while (start < text.length && start < result.length && text[start] === result[start]) start++;
  let end = 0;
  while (end < text.length - start && end < result.length - start && text[text.length - 1 - end] === result[result.length - 1 - end]) end++;
  return { start, before: text.slice(start, text.length - end), after: result.slice(start, result.length - end) };
}

module.exports = { applyHunks, lineStarts, parseDiff, placeEdits, smallestEdit };
