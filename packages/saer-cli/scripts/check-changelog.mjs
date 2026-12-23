#!/usr/bin/env node
// Fails when CHANGELOG.md does not describe the version in package.json, or breaks the changelog's own rules.
//
//   node scripts/check-changelog.mjs            checks this package's CHANGELOG.md against its package.json
//   node scripts/check-changelog.mjs --release  the same, and the version's section must open with "Released 23 December 2026."
//
// Rules: one "## X.Y.Z" section per version, newest first (the next version may sit on top as "## X.Y.Z (unreleased)", with no
// date, until package.json reaches it: then the marker must go); the section for package.json's version exists and is not
// an unedited draft; inside a section only the headings Added, Changed, Fixed and Known limits, in that order; no
// em or en dashes and no spaced hyphens used as dashes; no prices or currency amounts; no web addresses or
// repository names.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const HEADINGS = ["Added", "Changed", "Fixed", "Known limits"];

function cmp(a, b) {
  const x = SEMVER.exec(a), y = SEMVER.exec(b);
  for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] < +y[i] ? -1 : 1;
  if (!x[4] && !y[4]) return 0;
  if (!x[4]) return 1;
  if (!y[4]) return -1;
  const p = x[4].split("."), q = y[4].split(".");
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const pn = /^\d+$/.test(p[i]), qn = /^\d+$/.test(q[i]);
    if (pn && qn && +p[i] !== +q[i]) return +p[i] < +q[i] ? -1 : 1;
    if (pn !== qn) return pn ? -1 : 1;
    if (!pn && !qn && p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/** Splits the changelog into [{ version, title, body }] in file order. */
export function sections(text) {
  const out = [];
  const re = /^## (.+)$/gm;
  let m, last = null;
  while ((m = re.exec(text))) {
    if (last) last.body = text.slice(last.end, m.index);
    last = { title: m[1].trim(), version: m[1].trim().split(/\s/)[0], end: re.lastIndex, body: "" };
    out.push(last);
  }
  if (last) last.body = text.slice(last.end);
  return out;
}

/** Every problem found, as strings. An empty list means the changelog passes. `release` also asks for the date it goes out. */
export function checkChangelog(text, version, { release = false } = {}) {
  const problems = [];
  const marker = " (unreleased)";
  if (!SEMVER.test(version)) problems.push(`package.json version "${version}" is not semver`);
  if (!/^# Changelog\s*$/m.test(text)) problems.push('the file must start with the heading "# Changelog"');
  const list = sections(text);
  if (!list.length) problems.push("no version sections found");
  const seen = new Set();
  list.forEach((s, i) => {
    if (!SEMVER.test(s.version)) { problems.push(`section "${s.title}" does not start with a version`); return; }
    const next = i === 0 && s.title === s.version + marker;
    if (next && SEMVER.test(version) && cmp(s.version, version) <= 0) problems.push(`${s.version} is still marked unreleased; remove "${marker.trim()}" from its heading`);
    if (s.title !== s.version && !next) problems.push(`section "${s.title}": the heading is the bare version, so "## ${s.version}"`);
    if (seen.has(s.version)) problems.push(`version ${s.version} has two sections`);
    seen.add(s.version);
    const prev = list[i - 1];
    if (prev && SEMVER.test(prev.version) && cmp(prev.version, s.version) <= 0) problems.push(`${prev.version} must come above ${s.version} (newest first)`);
    const heads = [...s.body.matchAll(/^### (.+)$/gm)].map((h) => h[1].trim());
    for (const h of heads) if (!HEADINGS.includes(h)) problems.push(`${s.version}: heading "${h}" is not one of ${HEADINGS.join(", ")}`);
    const order = heads.filter((h) => HEADINGS.includes(h)).map((h) => HEADINGS.indexOf(h));
    if (order.some((n, j) => j && n <= order[j - 1])) problems.push(`${s.version}: headings must be in the order ${HEADINGS.join(", ")}, each once`);
    if (/^\s*DRAFT\b|DRAFT from commit subjects/m.test(s.body)) problems.push(`${s.version}: still a draft; edit it and remove the draft note`);
    if (!heads.length) problems.push(`${s.version}: no Added, Changed, Fixed or Known limits headings`);
  });
  if (SEMVER.test(version) && !seen.has(version)) problems.push(`no "## ${version}" section for the version in package.json`);
  if (release && !/^\s*Released \d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d\. /.test(list.find((s) => s.version === version)?.body ?? ""))
    problems.push(`${version}: the section must open with its date, "Released 23 December 2026."`);
  const newest = list[0]?.title.endsWith(marker) ? list[1] : list[0];
  if (SEMVER.test(version) && newest && newest.version !== version && seen.has(version)) problems.push(`the newest section is ${newest.version}, but package.json says ${version}`);
  text.split("\n").forEach((line, i) => {
    const at = `line ${i + 1}`;
    if (/[–—]/.test(line)) problems.push(`${at}: an em or en dash; use a comma, colon or full stop`);
    if (/\S +- +\S/.test(line.replace(/`[^`]*`/g, ""))) problems.push(`${at}: a spaced hyphen used as a dash`);
    if (/[$£€]\s?\d|\b\d+\s?(USD|GBP|EUR)\b/i.test(line)) problems.push(`${at}: a price or amount; the changelog states none`);
    if (/https?:\/\/|github\.com|Sammii/i.test(line)) problems.push(`${at}: a web address or repository name`);
  });
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const problems = checkChangelog(fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8"), pkg.version, { release: process.argv.includes("--release") });
  if (problems.length) {
    console.error(`CHANGELOG.md does not pass for ${pkg.version}:\n  ` + problems.join("\n  "));
    process.exit(1);
  }
  console.log(`CHANGELOG.md ok: a section for ${pkg.version}, newest first, headings and wording rules met.`);
}
