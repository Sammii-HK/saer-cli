#!/usr/bin/env node
/**
 * Writes glyphs.json: the outlines of the characters the SVG pictures use. An SVG shown through <img> cannot load a font,
 * so the text is drawn as outlines and looks the same everywhere. Run it only to change a font or add a character:
 *   node glyphs.mjs MONO_REGULAR.ttf MONO_BOLD.ttf SANS_MEDIUM.woff
 * Today: Meslo LG L Regular and Bold (Apache 2.0) and Jost Medium (OFL, fonts/OFL-Jost.txt).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");

function tables(file) {
  const b = readFileSync(file);
  const woff = b.toString("latin1", 0, 4) === "wOFF";
  const count = b.readUInt16BE(woff ? 12 : 4);
  const out = {};
  for (let i = 0; i < count; i++) {
    const at = woff ? 44 + i * 20 : 12 + i * 16;
    const tag = b.toString("latin1", at, at + 4);
    const offset = b.readUInt32BE(at + (woff ? 4 : 8));
    const packed = b.readUInt32BE(at + (woff ? 8 : 12));
    const data = b.subarray(offset, offset + packed);
    out[tag] = woff && packed < b.readUInt32BE(at + 12) ? inflateSync(data) : data;
  }
  return out;
}

function glyphIndex(cmap, code) {
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const t = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4));
    if (t.readUInt16BE(0) !== 4) continue;
    const n = t.readUInt16BE(6) / 2;
    for (let s = 0; s < n; s++) {
      if (t.readUInt16BE(14 + s * 2) < code) continue;
      const start = t.readUInt16BE(16 + n * 2 + s * 2);
      if (start > code) return 0;
      const delta = t.readUInt16BE(16 + n * 4 + s * 2);
      const rangeAt = 16 + n * 6 + s * 2;
      const range = t.readUInt16BE(rangeAt);
      if (!range) return (code + delta) & 0xffff;
      const g = t.readUInt16BE(rangeAt + range + (code - start) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
  }
  return 0;
}

/** Contours of a glyph as lists of {x, y, on}. */
function contours(f, id) {
  const long = f.head.readInt16BE(50);
  const at = (i) => (long ? f.loca.readUInt32BE(i * 4) : f.loca.readUInt16BE(i * 2) * 2);
  if (at(id) === at(id + 1)) return [];
  const g = f.glyf.subarray(at(id), at(id + 1));
  const n = g.readInt16BE(0);
  let p = 10;
  if (n < 0) {
    const all = [];
    for (let flags = 0x20; flags & 0x20; ) {
      flags = g.readUInt16BE(p);
      const child = g.readUInt16BE(p + 2);
      const wide = flags & 1;
      const dx = wide ? g.readInt16BE(p + 4) : g.readInt8(p + 4);
      const dy = wide ? g.readInt16BE(p + 6) : g.readInt8(p + 5);
      p += wide ? 8 : 6;
      const f2 = () => ((p += 2), g.readInt16BE(p - 2) / 16384);
      let [a, b, c, d] = [1, 0, 0, 1];
      if (flags & 8) a = d = f2();
      else if (flags & 0x40) [a, d] = [f2(), f2()];
      else if (flags & 0x80) [a, b, c, d] = [f2(), f2(), f2(), f2()];
      for (const k of contours(f, child)) all.push(k.map((q) => ({ x: a * q.x + c * q.y + dx, y: b * q.x + d * q.y + dy, on: q.on })));
    }
    return all;
  }
  const ends = Array.from({ length: n }, (_, i) => g.readUInt16BE(p + i * 2));
  p += n * 2;
  p += 2 + g.readUInt16BE(p);
  const total = ends.at(-1) + 1;
  const flags = [];
  while (flags.length < total) {
    const v = g[p++];
    flags.push(v);
    if (v & 8) for (let r = g[p++]; r > 0; r--) flags.push(v);
  }
  const axis = (short, same) => {
    let v = 0;
    return flags.map((fl) => {
      if (fl & short) v += fl & same ? g[p++] : -g[p++];
      else if (!(fl & same)) (v += g.readInt16BE(p)), (p += 2);
      return v;
    });
  };
  const xs = axis(2, 16);
  const ys = axis(4, 32);
  return ends.map((e, i) => Array.from({ length: e - (i ? ends[i - 1] : -1) }, (_, k) => (i ? ends[i - 1] + 1 : 0) + k).map((q) => ({ x: xs[q], y: ys[q], on: flags[q] & 1 })));
}

/** SVG path in thousandths of an em, y down, baseline at 0. */
function path(list, em) {
  const r = (v) => Math.round((v * 1000) / em);
  const pt = (q) => `${r(q.x)} ${r(-q.y)}`;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: 1 });
  return list
    .map((c) => {
      const pts = c.flatMap((q, i) => (q.on || c[(i + 1) % c.length].on ? [q] : [q, mid(q, c[(i + 1) % c.length])]));
      const s = pts.findIndex((q) => q.on);
      const o = [...pts.slice(s), ...pts.slice(0, s), pts[s]];
      let d = `M${pt(o[0])}`;
      for (let i = 1; i < o.length; i++) d += o[i].on ? `L${pt(o[i])}` : `Q${pt(o[i])} ${pt(o[++i])}`;
      return `${d}Z`;
    })
    .join("");
}

function font(file) {
  const f = tables(file);
  const em = f.head.readUInt16BE(18);
  const metrics = f.hhea.readUInt16BE(34);
  const out = {};
  for (const ch of ASCII) {
    const id = glyphIndex(f.cmap, ch.codePointAt(0));
    if (!id) continue;
    out[ch] = [Math.round((f.hmtx.readUInt16BE(Math.min(id, metrics - 1) * 4) * 1000) / em), path(contours(f, id), em)];
  }
  return out;
}

const [mono, bold, sans] = process.argv.slice(2);
if (!sans) throw new Error("usage: glyphs.mjs MONO_REGULAR.ttf MONO_BOLD.ttf SANS_MEDIUM.woff");
writeFileSync(new URL("glyphs.json", import.meta.url), JSON.stringify({ mono: font(mono), bold: font(bold), sans: font(sans) }, null, 0).replace(/\],"/g, '],\n"') + "\n");
