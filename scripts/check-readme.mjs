#!/usr/bin/env node
// Lints the README that npm shows for saer-cli (packages/saer-cli/README.md by default).
//
//   node scripts/check-readme.mjs [README] [--online] [--max-lines N]
//
// npm renders the README outside the repository, so relative image and link paths do not resolve there. The checks:
//   - length (default 150 lines);
//   - no relative links or images, no <picture>, <source>, <video>, <script>, <iframe> or inline styles;
//   - every image is an absolute https URL; raster formats only (png, gif, webp), except shields.io badges;
//   - every image under this repository's raw.githubusercontent.com/main/docs/assets exists in docs/assets, with
//     size limits (300 KB each, 1.5 MB for a GIF), and every img has alt text;
//   - links to files in this repository (github.com/Sammii-HK/saer-cli/blob|tree/main/...) point at paths that exist;
//   - every #anchor matches a heading;
//   - wording rules: no em dashes, emoji, prices, durations, "free while you try it", "terms to be confirmed";
//   - with --online, every other external URL answers (HEAD, then GET). Asset URLs on raw.githubusercontent.com are
//     reported as pending until the branch with docs/assets is pushed and merged to main.
// Exit 0: clean. 1: a check failed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const online = args.includes('--online');
const mi = args.indexOf('--max-lines');
const maxLines = mi >= 0 ? Number(args[mi + 1]) : 150;
const file = path.resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--max-lines') || path.join(root, 'packages/saer-cli/README.md'));
const text = fs.readFileSync(file, 'utf8');
const lines = text.split('\n');
const REPO = 'Sammii-HK/saer-cli';
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const failures = [];
const notes = [];
const fail = (m) => failures.push(m);

if (lines.length > maxLines) fail(`${lines.length} lines (limit ${maxLines})`);

// Outside fenced code blocks only.
let inFence = false;
const prose = lines.map((l) => { if (/^```/.test(l)) { inFence = !inFence; return ''; } return inFence ? '' : l; }).join('\n');

for (const tag of ['picture', 'source', 'video', 'audio', 'script', 'iframe', 'style']) if (new RegExp(`<${tag}[\\s>]`, 'i').test(prose)) fail(`<${tag}> is stripped or unsafe on npm`);
if (/\sstyle=/.test(prose)) fail('inline style attributes are stripped on npm');

// URLs: html attributes and markdown links/images.
const urls = new Set();
for (const m of prose.matchAll(/\b(?:src|href|srcset)="([^"]+)"/g)) urls.add(m[1]);
for (const m of prose.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) urls.add(m[1]);
const images = [];
for (const m of prose.matchAll(/<img\b[^>]*>/g)) {
  const src = (m[0].match(/\bsrc="([^"]+)"/) || [])[1];
  const alt = (m[0].match(/\balt="([^"]*)"/) || [])[1];
  images.push({ src, alt });
}
for (const m of prose.matchAll(/!\[([^\]]*)\]\(([^)\s]+)/g)) images.push({ src: m[2], alt: m[1] });

for (const u of urls) {
  if (u.startsWith('#') || u.startsWith('mailto:')) continue;
  if (!/^https:\/\//.test(u)) fail(`not an absolute https URL (npm will not resolve it): ${u}`);
}

const assetDir = path.join(root, 'docs/assets');
const usedAssets = new Set();
for (const { src, alt } of images) {
  if (!src) { fail('an <img> has no src'); continue; }
  const ext = path.extname(new URL(src, 'https://x/').pathname).toLowerCase();
  const shields = /^https:\/\/img\.shields\.io\//.test(src);
  if (!shields && !['.png', '.gif', '.webp'].includes(ext)) fail(`image must be png, gif or webp (npm restricts SVG): ${src}`);
  if (!alt || !alt.trim()) fail(`image without alt text: ${src}`);
  if (src.startsWith(RAW)) {
    const rel = src.slice(RAW.length);
    const local = path.join(root, rel);
    usedAssets.add(rel);
    if (!fs.existsSync(local)) { fail(`image not in the repository: ${rel}`); continue; }
    const size = fs.statSync(local).size;
    const limit = ext === '.gif' ? 1.5 * 1024 * 1024 : 300 * 1024;
    if (size > limit) fail(`${rel} is ${(size / 1024).toFixed(0)} KB (limit ${(limit / 1024).toFixed(0)} KB)`);
  } else if (!shields) {
    notes.push(`image hosted elsewhere: ${src}`);
  }
}
void assetDir;

// Links into this repository must point at things that exist.
for (const u of urls) {
  const m = u.match(new RegExp(`^https://github\\.com/${REPO}/(?:blob|tree)/main/([^#?]*)`));
  if (m && m[1] && !fs.existsSync(path.join(root, decodeURIComponent(m[1])))) fail(`link into the repository points at a missing path: ${m[1]}`);
}

// Anchors.
const slug = (h) => h.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
const slugs = new Set(lines.filter((l) => /^#{1,6}\s/.test(l)).map((l) => slug(l.replace(/^#+\s*/, ''))));
for (const u of urls) if (u.startsWith('#') && !slugs.has(u.slice(1))) fail(`anchor with no heading: ${u}`);

// Wording.
const rules = [
  [/—/, 'em dash'],
  [/\p{Extended_Pictographic}/u, 'emoji'],
  [/[$£€]\s?\d|\b\d+\s?(?:\/|per\s)(?:mo|month|year|yr)\b/i, 'a price'],
  [/\b\d+\s?(?:seconds?|secs?|minutes?|mins?|hours?)\b/i, 'a duration'],
  [/free while you try it/i, '"free while you try it"'],
  [/terms to be confirmed/i, '"terms to be confirmed"'],
  [/\btestimonial/i, 'a testimonial'],
];
lines.forEach((l, i) => { for (const [re, what] of rules) if (re.test(l)) fail(`line ${i + 1}: ${what}`); });

if (online) {
  for (const u of urls) {
    if (!/^https:\/\//.test(u)) continue;
    if (u.startsWith(RAW)) { notes.push(`pending push to main: ${u.slice(RAW.length)}`); continue; }
    let status = 0;
    for (const method of ['HEAD', 'GET']) {
      try { status = (await fetch(u, { method, redirect: 'follow', headers: { 'user-agent': 'readme-check' } })).status; } catch { status = 0; }
      if (status && status < 400) break;
    }
    if (!status || status >= 400) {
      if (/npmjs\.com/.test(u) && status === 403) notes.push(`npmjs.com blocks scripts (403): ${u}`);
      else fail(`link does not resolve (${status || 'no answer'}): ${u}`);
    }
  }
}

console.log(`${path.relative(root, file)}: ${lines.length} lines, ${images.length} images, ${urls.size} URLs`);
for (const n of [...new Set(notes)]) console.log(`note: ${n}`);
if (failures.length) { for (const f of failures) console.log(`FAIL: ${f}`); process.exit(1); }
console.log('README check: clean');
