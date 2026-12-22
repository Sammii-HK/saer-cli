#!/usr/bin/env node
/**
 * Draws docs/assets/hero-*.svg from real Saer output: scan, fix, then the diff.
 *   node hero.mjs CAPTURES OUT_DIR
 * It also writes npm-scan.svg and npm-fix.svg to CAPTURES: the same three steps as two still tiles of one height, side by
 * side in npm's column and one above the other on a phone. shots.mjs turns them into PNG, because npm gets no SVG.
 * CAPTURES is what capture.sh wrote. Every output line is found in those files (a missing line stops the script), and
 * "..." marks lines left out. Only the pane titles, the notes beside them and the typed commands are written here.
 *
 * With nothing moving, the picture is the finished state: that is the first frame, the last frame, and what people see
 * who ask for less movement. The movement plays three times and then rests.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [captures, out] = process.argv.slice(2);
if (!out) throw new Error("usage: hero.mjs CAPTURES OUT_DIR");
const FONT = JSON.parse(readFileSync(new URL("glyphs.json", import.meta.url), "utf8"));
const read = (name) => readFileSync(join(captures, name), "utf8").split("\n");

const THEMES = {
  dark: { pane: "#121416", edge: "#33383C", head: "#1A1D20", fg: "#F6F5EF", muted: "#A9ACA5", accent: "#CCF676", chip: "#CCF676", chipInk: "#121416", caret: "#CCF676", high: "#FFB4A6", minus: "#FFB4A6", minusBg: "#2C1C1B", minusHi: "#5C2D28", plus: "#D9F99B", plusBg: "#1E2617", plusHi: "#41561F" },
  light: { pane: "#FBFAF6", edge: "#D3D2C7", head: "#F1F0E8", fg: "#121416", muted: "#5A5D57", accent: "#465A00", chip: "#CCF676", chipInk: "#121416", caret: "#465A00", high: "#9B2C1A", minus: "#8F2717", minusBg: "#FBE9E4", minusHi: "#F5C6BA", plus: "#3B4C00", plusBg: "#EEF8D6", plusHi: "#CFEE8E" },
};
const LAYOUTS = {
  wide: { w: 1080, size: 15, line: 21, pad: 20, gap: 14, head: 42, cols: 2, diffLine: 25 },
  narrow: { w: 320, size: 11.2, line: 16.5, pad: 12, gap: 10, head: 32, cols: 1, diffLine: 16.5 },
};
LAYOUTS.npm = { ...LAYOUTS.narrow, w: 318 };

/** The lines from the one that starts with `start` (after its indent), `count` of them. */
function pick(lines, start, count = 1) {
  const i = lines.findIndex((l) => l.trimStart().startsWith(start));
  if (i < 0) throw new Error(`hero: "${start}" is not in the real output`);
  return lines.slice(i, i + count);
}
/** From the line that starts with `start` up to and including the one that starts with `end`. */
function span(lines, start, end) {
  const i = lines.findIndex((l) => l.trimStart().startsWith(start));
  const n = lines.slice(i).findIndex((l) => l.trimStart().startsWith(end));
  if (i < 0 || n < 0) throw new Error(`hero: "${i < 0 ? start : end}" is not in the real output`);
  return lines.slice(i, i + n + 1);
}

function scanRows(size) {
  const s = read(`scan-${size === "npm" ? "narrow" : size}.txt`);
  const finding = span(s, "High    Label", "<label");
  const hand = size === "wide" ? [...pick(s, "Spacing written by hand", 4), "  ..."] : [];
  if (size === "npm")
    return [
      "",
      ...pick(s, "10 findings in", 3),
      "  ...",
      ...finding,
      "",
      ...span(s, "High    No accessible name", "hidden text child"),
      "  ...",
      ...pick(s, "Spacing written by hand", 4),
      "  ...",
      ...pick(s, "Possible matches"),
      ...pick(s, "#c0362c", 2),
    ];
  return [
    "",
    ...pick(s, "10 findings in"),
    ...(size === "wide" ? pick(s, "6 high") : []),
    "  ...",
    ...finding,
    "  ...",
    ...hand,
    ...pick(s, "Possible matches"),
    ...pick(s, "#c0362c", 2),
  ];
}
function fixRows(size) {
  const f = read(`fix-${size === "npm" ? "narrow" : size}.txt`);
  const files = size === "wide" ? ["  ...", ...pick(f, "src/", 3), ""] : ["  ..."];
  return ["", ...span(f, "2 labels tied", "in 3 files"), ...pick(f, "Findings in your scan"), ...files, ...(size === "wide" ? pick(f, "Branch") : []), ...pick(f, "Undo"), ...(size === "wide" ? ["  ...", ...pick(f, "Run your build", 2)] : [])];
}
const COMMANDS = {
  scan: ["npx saer-cli@latest scan"],
  fix: { wide: ["npx saer-cli@latest fix --matches --write --branch"], narrow: ["npx saer-cli@latest fix --matches \\", "    --write --branch"] },
};
COMMANDS.fix.npm = COMMANDS.fix.narrow;

/** Changed line pairs of the real diff, without the shared indent. */
const PAIRS = ['<form className="grid', "<label className=\"text-sm\">Your name", '{full ? <p className="notice'];
function diffPairs() {
  const d = read("fix.diff");
  return PAIRS.map((start) => {
    const i = d.findIndex((l) => l[0] === "-" && l.slice(1).trimStart().startsWith(start));
    if (i < 0) throw new Error(`hero: "${start}" is not a removed line of the real diff`);
    const tail = start.includes("<form") ? "<form" : start.includes("<label") ? "Your name</label>" : "This class is full.";
    const j = d.findIndex((l, k) => k > i && l[0] === "+" && l.includes(tail));
    if (j < 0) throw new Error(`hero: no added line for "${start}"`);
    return [d[i].slice(1).trim(), d[j].slice(1).trim()];
  });
}

const n2 = (v) => String(Math.round(v * 100) / 100);
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

function draw(size, themeName) {
  const L = LAYOUTS[size];
  const C = THEMES[themeName];
  const cw = L.size * 0.602;
  const used = new Set();
  const body = [];
  const css = [];
  const key = (face, ch) => `${face[0]}${ch.codePointAt(0).toString(36)}`;

  /** Text as outlines, at a baseline. */
  function text(str, x, y, fill, face = "mono", fontSize = L.size) {
    let at = 0;
    const marks = [];
    for (const ch of str) {
      const g = FONT[face][ch];
      if (!g) throw new Error(`hero: no outline for "${ch}" in ${face}`);
      if (g[1]) {
        used.add(`${face}\u0000${ch}`);
        marks.push(`<use href="#${key(face, ch)}"${at ? ` x="${at}"` : ""}/>`);
      }
      at += g[0];
    }
    return marks.length ? `<g transform="translate(${n2(x)} ${n2(y)}) scale(${n2(fontSize) / 1000})" fill="${fill}">${marks.join("")}</g>` : "";
  }
  const widthOf = (str, face, fontSize) => [...str].reduce((a, ch) => a + FONT[face][ch][0], 0) * (fontSize / 1000);

  // The clock. Seconds in one pass; everything is complete until CLEAR, then the story plays and rests complete.
  const T = 16;
  const CLEAR = 3.2;
  const pc = (s) => `${n2((s / T) * 100)}%`;
  let serial = 0;
  /** A group that is there at the start, goes at CLEAR and comes back at `at`. */
  function appears(at, inner) {
    const id = `r${serial++}`;
    css.push(`@keyframes ${id}{0%,${pc(CLEAR)}{opacity:1}${pc(CLEAR + 0.35)},${pc(at)}{opacity:0}${pc(at + 0.18)},100%{opacity:1}}.${id}{animation-name:${id}}`);
    return `<g class="a ${id}">${inner}</g>`;
  }
  /** A command, typed by sliding a cover off it, with the block caret at the edge. */
  function typed(cmd, x, y, at, secs, first) {
    const id = `t${serial++}`;
    const w = cmd.length * cw;
    const x0 = first ? x + 2 * cw : x;
    const steps = cmd.length;
    css.push(
      `@keyframes ${id}{0%,${pc(CLEAR)}{transform:translateX(${n2(w)}px) scaleX(0)}${pc(CLEAR + 0.35)}{transform:none;animation-timing-function:step-end}${pc(at)}{transform:none;animation-timing-function:steps(${steps})}${pc(at + secs)},100%{transform:translateX(${n2(w)}px) scaleX(0)}}.${id}{animation-name:${id}}`,
      `@keyframes c${id}{0%,${pc(at - 0.4)}{opacity:0;transform:none;animation-timing-function:step-end}${pc(at - 0.39)}{opacity:1;transform:none}${pc(at)}{opacity:1;transform:none;animation-timing-function:steps(${steps})}${pc(at + secs)}{opacity:1;transform:translateX(${n2(w)}px)}${pc(at + secs + 0.25)}{opacity:0;transform:translateX(${n2(w)}px)}100%{opacity:0}}.c${id}{animation-name:c${id}}`,
    );
    const top = y - L.size * 0.98;
    const h = L.size * 1.3;
    return `${first ? text("$", x, y, C.accent, "bold") : ""}${text(cmd, x0, y, C.fg, "bold")}<g transform="translate(${n2(x0)} ${n2(top)})"><rect class="a cover ${id}" width="${n2(w + 1)}" height="${n2(h)}" fill="${C.pane}"/><rect class="a caret c${id}" x="1" y="1.5" width="${n2(cw * 0.86)}" height="${n2(h - 3)}" rx="1.5" fill="${C.caret}"/></g>`;
  }

  function pane(n, title, note, x, y, w, h) {
    const r = 10;
    const chip = L.head * 0.52;
    const cy = y + L.head / 2;
    const ts = L.size * 1.16;
    const ns = L.size * 0.9;
    body.push(
      `<rect x="${n2(x + 0.5)}" y="${n2(y + 0.5)}" width="${n2(w - 1)}" height="${n2(h - 1)}" rx="${r}" fill="${C.pane}" stroke="${C.edge}"/>`,
      `<path d="M${n2(x + 1)} ${n2(y + L.head)}V${n2(y + r)}a${r - 1} ${r - 1} 0 0 1 ${r - 1} -${r - 1}H${n2(x + w - r)}a${r - 1} ${r - 1} 0 0 1 ${r - 1} ${r - 1}V${n2(y + L.head)}z" fill="${C.head}"/>`,
      `<rect x="${n2(x + L.pad)}" y="${n2(cy - chip / 2)}" width="${n2(chip)}" height="${n2(chip)}" rx="4" fill="${C.chip}"/>`,
      text(String(n), x + L.pad + chip / 2 - widthOf(String(n), "bold", L.size) / 2, cy + L.size * 0.36, C.chipInk, "bold"),
      text(title, x + L.pad + chip + 10, cy + ts * 0.34, C.fg, "sans", ts),
      text(note, x + w - L.pad - widthOf(note, "sans", ns), cy + ns * 0.34, C.muted, "sans", ns),
    );
  }

  /** One output line, coloured by what it is. */
  function output(line, x, y) {
    const segs = [];
    const add = (re, fill, face) => {
      const m = line.match(re);
      if (m && m[1]) segs.push([m.index + m[0].indexOf(m[1]), m[1], fill, face]);
    };
    if (/^\s*\.\.\.$/.test(line)) return text(line, x, y, C.muted);
    if (/^\s*(\d+ findings in|Findings in your scan)/.test(line)) return text(line, x, y, C.accent, "bold");
    add(/^\s*(High)\s/, C.high, "bold");
    add(/^\s*(Medium)\s/, C.high, "mono");
    add(/^\s*(#[0-9a-f]{6})\s/, C.accent, "bold");
    add(/^\s*(Possible matches)/, C.fg, "bold");
    add(/^\s*(Branch|Undo)\s/, C.fg, "bold");
    add(/^\s*src\/\S+\s+(\+\d+ -\d+)$/, C.accent, "mono");
    const path = /^\s*src\//.test(line) ? C.muted : C.fg;
    const rest = [...line];
    for (const [i, t] of segs) rest.fill(" ", i, i + t.length);
    return text(rest.join(""), x, y, /not in the count/.test(line) ? C.muted : path) + segs.map(([i, t, fill, face]) => text(t, x + i * cw, y, fill, face)).join("");
  }

  const half = L.cols === 2 ? (L.w - L.gap) / 2 : L.w;
  const scan = scanRows(size);
  const fix = fixRows(size);
  const fixCmd = COMMANDS.fix[size];
  const heightOf = (rows) => L.head + rows * L.line + L.pad * 1.35;
  const hFix = heightOf(fixCmd.length + fix.length);
  // The diff is laid out first: on npm the scan tile is as tall as the other two steps together.
  const max = Math.floor((L.w - L.pad * 2) / cw) - 2;
  const wrap = (words) => {
    const units = [];
    for (const w of words) {
      if (!units.length || /^\s/.test(w.t) || /^\s/.test(units.at(-1)[0].t)) units.push([w]);
      else units.at(-1).push(w);
    }
    const rows = [[]];
    let n = 0;
    for (const u of units) {
      const size = u.reduce((a, w) => a + w.t.length, 0);
      if (n + size > max && u[0].t.trim()) rows.push([]), (n = 0);
      rows.at(-1).push(...u);
      n += size;
    }
    return rows;
  };
  const words = (a, b) => {
    const cut = (s) => s.match(/\s+|[">]+|[^\s">]+/g);
    const other = new Set(cut(b));
    return cut(a).map((t) => ({ t, hi: /[^\s">]/.test(t) && !other.has(t) }));
  };
  const blocks = diffPairs()
    .filter((_, i) => size === "wide" || i !== 1)
    .map(([a, b]) => [wrap(words(a, b)), wrap(words(b, a))]);
  const rows = blocks.flat(2).length;
  const between = size === "wide" ? 8 : 7;
  const hDiff = L.head + L.pad * 1.3 + rows * L.diffLine + (blocks.length - 1) * between;
  const hScan = size === "npm" ? hFix + L.gap + hDiff : heightOf(1 + scan.length);
  if (hScan < heightOf(1 + scan.length)) throw new Error("hero: the npm scan tile holds more lines than fit");
  const top = Math.max(hScan, hFix);
  const y1 = 0;
  const y2 = L.cols === 2 ? 0 : hScan + L.gap;
  const x2 = L.cols === 2 ? half + L.gap : 0;
  const y3 = L.cols === 2 ? top + L.gap : y2 + hFix + L.gap;
  const first = L.head + L.pad * 0.6 + L.size * 0.98;

  // 1. Scan
  pane(1, "Scan", "free, no account", 0, y1, half, L.cols === 2 ? top : hScan);
  let y = y1 + first;
  let clock = 4.1;
  body.push(typed(COMMANDS.scan[0], L.pad, y, clock, 1.0, true));
  clock += 1.35;
  for (const line of scan) {
    y += L.line;
    if (line) body.push(appears((clock += 0.09), output(line.slice(2), L.pad, y)));
  }
  // 2. Fix
  pane(2, "Fix", "a new branch, never pushed", x2, y2, half, L.cols === 2 ? top : hFix);
  y = y2 + first;
  clock += 0.9;
  const start2 = clock;
  fixCmd.forEach((c, i) => {
    if (i) y += L.line;
    body.push(typed(c, x2 + L.pad, y, clock + (i ? 0.05 : 0), 1.5 * (c.length / 52), i === 0));
    clock += 1.5 * (c.length / 52);
  });
  clock = Math.max(clock, start2 + 1.5) + 0.35;
  for (const line of fix) {
    y += L.line;
    if (line) body.push(appears((clock += 0.09), output(line.slice(2), x2 + L.pad, y)));
  }
  // 3. Diff
  pane(3, "Read the diff", size === "wide" ? "src/features/booking/BookingForm.tsx" : "BookingForm.tsx", 0, y3, L.w, hDiff);
  let top3 = y3 + L.head + L.pad * 0.65;
  clock += 0.8;
  const added = clock;
  blocks.forEach((pair, b) => {
    pair.forEach((side, s) => {
      const minus = s === 0;
      let g = "";
      for (const [i, row] of side.entries()) {
        const base = top3 + L.diffLine * 0.5 + L.size * 0.34;
        g += `<rect x="1" y="${n2(top3)}" width="${n2(L.w - 2)}" height="${n2(L.diffLine + 0.3)}" fill="${minus ? C.minusBg : C.plusBg}"/>`;
        if (!i) g += text(minus ? "-" : "+", L.pad, base, minus ? C.minus : C.plus, "bold");
        let x = L.pad + 2 * cw;
        for (const w of row) {
          const ww = w.t.length * cw;
          if (w.hi) g += `<rect x="${n2(x - 1.5)}" y="${n2(top3 + L.diffLine * 0.12)}" width="${n2(ww + 2.5)}" height="${n2(L.diffLine * 0.76)}" rx="3" fill="${minus ? C.minusHi : C.plusHi}"/>`;
          g += text(w.t, x, base, C.fg);
          x += ww;
        }
        top3 += L.diffLine;
      }
      body.push(minus ? g : appears(added + b * 0.35, g)); // the code as it was stays; the fix arrives
    });
    top3 += between;
  });
  const H = Math.ceil(y3 + hDiff);
  const label =
    "Saer on Quillfold, a made-up booking app. Scan: 10 findings in 4 files, and 2 possible colour matches. Fix: 10 findings before, 3 now, as one commit on a new branch. Diff: spacing, a corner and a red written by hand become the app's own tokens.";
  const defs = [...used].map((u) => {
    const [face, ch] = u.split("\u0000");
    return `<path id="${key(face, ch)}" d="${FONT[face][ch][1]}"/>`;
  });
  const svg = (from, height) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${n2(from)} ${L.w} ${n2(height)}" width="${L.w}" height="${n2(height)}" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<style>.cover{transform:scaleX(0)}.caret{opacity:0}@media (prefers-reduced-motion:no-preference){.a{animation-duration:${T}s;animation-iteration-count:3;animation-timing-function:linear}${css.join("")}}</style>
<defs>${defs.join("")}</defs>
${body.join("\n")}
</svg>
`;
  return size === "npm" ? [svg(0, hScan), svg(y2, hScan)] : svg(0, H);
}

for (const size of ["wide", "narrow"])
  for (const theme of ["dark", "light"]) {
    const file = join(out, `hero-${size === "wide" ? "" : "small-"}${theme}.svg`);
    const svg = draw(size, theme);
    writeFileSync(file, svg);
    console.log(`${file}  ${Math.round(svg.length / 1024)} KB`);
  }

const tiles = draw("npm", "light");
["npm-scan.svg", "npm-fix.svg"].forEach((name, i) => writeFileSync(join(captures, name), tiles[i]));
