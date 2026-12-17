"use strict";
/**
 * How the interactive workspace looks in a terminal: one palette (the site's, from design-system/tokens.json),
 * word wrapping that never splits a word, and a highlighter that colours a line by what it says.
 *
 * Colour follows the meaning, never decoration:
 *   lime      commands to type, and anything clean (OK, COMPLETED, FRESH, zero findings)
 *   lavender  headings, and states that are not settled (UNRESOLVED, UNKNOWN, PARTIAL, experimental)
 *   red       drift, failures and errors
 *   dim       labels, metadata and hints
 * Hex colours get a swatch of themselves. NO_COLOR, TERM=dumb and output that is not a terminal get plain text,
 * with the same words and layout, so nothing depends on colour to be understood.
 */

const RGB = {
  lime: [204, 246, 118], // green-400
  lavender: [169, 159, 236], // lavender-400
  red: [255, 138, 128], // red-300
  cream: [246, 245, 239], // cream-50
  dim: [149, 155, 154], // grey-300
};
const ANSI256 = { lime: 191, lavender: 147, red: 210, cream: 255, dim: 247 };

function truecolour() {
  return /truecolor|24bit/i.test(process.env.COLORTERM || "") ||
    ["iTerm.app", "vscode", "WezTerm", "ghostty", "Hyper", "tmux", "Apple_Terminal"].includes(process.env.TERM_PROGRAM || "");
}

const ESC = /\x1b\[[0-9;]*m/g;
/** Visible width of a string that may carry colour codes. */
const width = (s) => Array.from(String(s).replace(ESC, "")).length;

function palette(on = true) {
  const tc = truecolour();
  const fg = (name) => (s) => (on ? `\x1b[38;${tc ? "2;" + RGB[name].join(";") : "5;" + ANSI256[name]}m${s}\x1b[39m` : String(s));
  const hexFg = (hex) => {
    const v = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16));
    return tc ? `\x1b[38;2;${v.join(";")}m` : `\x1b[38;5;${to256(v)}m`;
  };
  return {
    on,
    lime: fg("lime"),
    lavender: fg("lavender"),
    red: fg("red"),
    cream: fg("cream"),
    dim: fg("dim"),
    bold: (s) => (on ? `\x1b[1m${s}\x1b[22m` : String(s)),
    /** A small square in the colour itself, before its hex. */
    swatch: (hex) => (on && /^#[0-9a-f]{6}$/i.test(hex) ? `${hexFg(hex)}■\x1b[39m ` : ""),
  };
}

function to256([r, g, b]) {
  if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) return r < 8 ? 16 : r > 248 ? 231 : Math.round(((r - 8) / 247) * 24) + 232;
  const q = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40));
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

/** Wrap plain text to `cols`, between words only, keeping its own spacing; continuation lines get `hang` spaces. */
function wrap(text, cols, hang = 0) {
  const str = String(text);
  const lead = (str.match(/^\s*/) || [""])[0];
  const parts = str.slice(lead.length).match(/\S+|\s+/g) || [];
  const out = [];
  const pad = lead + " ".repeat(hang);
  let line = lead;
  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      line += part;
      continue;
    }
    if (line.trim() && width(line + part) > cols) {
      out.push(line.trimEnd());
      line = pad + part;
    } else line += part;
  }
  out.push(line.trimEnd());
  return out;
}

const GOOD = /\b(OK|COMPLETED|FRESH|COMPUTED|PASS|PASSED|READY|CLEAN)\b/g;
const UNSURE = /\b(UNRESOLVED|UNKNOWN|PARTIAL|STALE|INSUFFICIENT_EVIDENCE|EXPERIMENTAL|experimental|inferred)\b/g;
const BAD = /\b(DRIFT|FAIL|FAILED|ERROR|BLOCKED|DENIED)\b/g;
const PROBLEM_KEY = /(drift|fail|duplicate|conflict|unresolved|off scale|dead|overridden|unused|below|without)/i;

/**
 * Colour one already-wrapped line by what it says. `kind` hints at its role: "heading", "name", "hint" or none.
 * Works on plain text and returns text with colour codes (or the same text when colour is off).
 */
function paint(line, p, kind) {
  if (!p.on) return line;
  const states = (t) => t.replace(GOOD, (m) => p.lime(m)).replace(UNSURE, (m) => p.lavender(m)).replace(BAD, (m) => p.red(m));
  const commands = (t) => t.replace(/(^|[\s(·])(\/[a-z][a-z-]*)(?=$|[\s.,;)·])/g, (_, pre, cmd) => pre + p.lime(cmd));
  // A heading: lavender and bold, with any trailing state (COMPLETED, PARTIAL...) in its own colour.
  if (kind === "heading") {
    const m = line.match(/^(\s*)(.*?)(\s{2,}\S+)?$/);
    return m[1] + p.bold(p.lavender(m[2])) + (m[3] ? states(m[3]) : "");
  }
  if (kind === "name") return p.bold(p.cream(line));
  // A hint is dim, with its commands still lime.
  if (kind === "hint") return line.split(/(\/[a-z][a-z-]*)/).map((seg, i) => (i % 2 ? p.lime(seg) : p.dim(seg))).join("");
  // A row: its name first, bold, then its state.
  if (kind === "row") {
    const m = line.match(/^(\s*)(.+?)(\s{2,})(.*)$/);
    if (m) return m[1] + p.bold(p.cream(m[2])) + m[3] + states(m[4]);
  }
  // Plain text first gets its commands, hexes and states, then labels recede.
  let s = line;
  const lead = s.match(/^(\s+)([A-Z][\w ]{1,30}?)(\s{2,})(?=\S)/); // "  Label  value"
  if (lead) s = s.slice(lead[0].length);
  // Counts: a problem count above zero is red, a zero recedes.
  s = s.replace(/([A-Za-z][A-Za-z0-9 ]{1,30}?):\s(\d+)/g, (m, key, n) =>
    PROBLEM_KEY.test(key) ? (Number(n) > 0 ? `${p.dim(key + ":")} ${p.red(n)}` : p.dim(m)) : `${p.dim(key + ":")} ${n}`);
  s = s.replace(/#[0-9a-fA-F]{6}\b/g, (hex) => p.swatch(hex) + hex);
  s = commands(states(s));
  s = s.replace(/↳/g, p.lime("↳"));
  return lead ? lead[1] + p.dim(lead[2]) + lead[3] + s : s;
}

/**
 * A titled section: a lime bar and the title, a quiet rule, then the body wrapped to the terminal and painted.
 * Body entries are strings, or { text, kind, hang } for a role or a hanging indent.
 */
function section(title, body, { columns = 80, p = palette(false), tone = "lime" } = {}) {
  const cols = Math.max(40, Math.min(100, columns - 2));
  const bar = p[tone] ? p[tone]("▌") : "▌";
  const out = ["", `${bar} ${p.bold(title)}`, p.dim("  " + "─".repeat(Math.max(8, Math.min(cols - 2, 72))))];
  for (const entry of body) {
    const e = typeof entry === "string" ? { text: entry } : entry;
    if (e.raw) {
      out.push(e.raw);
      continue;
    }
    for (const raw of String(e.text ?? "").split("\n")) {
      const text = "  " + raw;
      if (!raw.trim()) {
        out.push("");
        continue;
      }
      const hang = e.hang ?? (raw.match(/^\s*(↳ |• )/) ? 2 : 0);
      for (const l of wrap(text, cols, hang)) out.push(paint(l, p, e.kind));
    }
  }
  out.push("");
  return out.join("\n");
}

/** Sentence-case words from a camelCase or snake_case key: "tokensInUse" -> "Tokens in use". */
function label(key) {
  const s = String(key).replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/_/g, " ").toLowerCase().trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

module.exports = { palette, section, wrap, paint, label, width, truecolour };
