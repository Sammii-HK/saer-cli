/**
 * Unpacking a verified Saer package (a gzip tar the signed manifest named, already checked against its SHA-256 and
 * size) and switching an installation to it. Only regular files and folders under `package/` are accepted: no links,
 * no extended headers, at most 4,096 entries and 128 MiB. A release is unpacked beside the current one and switched in
 * with one rename, so a failure leaves the installation as it was. Rebuilt from the beta.3 launcher.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { createHash, randomBytes } = require("crypto");

const MAX_BYTES = 128 * 1024 * 1024;
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** A gzip tar -> its files written under `dest`; returns {"package/…": sha256}. */
function unpack(tgz, dest, { free = false } = {}) {
  const tar = zlib.gunzipSync(tgz, { maxOutputLength: MAX_BYTES });
  const entries = [];
  const seen = new Set();
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512);
    at += 512;
    if (header.every((b) => b === 0)) break;
    const field = (a, b) => header.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const octal = (a, b) => {
      const v = field(a, b).trim();
      if (!/^[0-7]+$/.test(v)) throw new Error("Invalid package header");
      return parseInt(v, 8);
    };
    const sum = [...header].reduce((acc, b, i) => acc + (i >= 148 && i < 156 ? 32 : b), 0);
    if (sum !== octal(148, 156)) throw new Error("Invalid package checksum");
    const prefix = field(345, 500);
    const name = (prefix ? prefix + "/" : "") + field(0, 100);
    const type = field(156, 157);
    const size = octal(124, 136);
    const mode = octal(100, 108);
    if (!Number.isSafeInteger(size) || size > MAX_BYTES || at + size > tar.length || entries.length >= 4096) throw new Error("Package exceeds limits");
    if (!["", "0", "5"].includes(type)) throw new Error("Package links and extended headers are not permitted");
    const parts = name.replace(/\/$/, "").split("/");
    if (parts[0] !== "package" || parts.some((p) => !p || p === "." || p === ".." || /[\\\x00-\x1f]/.test(p)) || seen.has(name)) throw new Error("Unsafe package path");
    seen.add(name);
    entries.push({ name: parts.join("/"), data: tar.subarray(at, at + size), directory: type === "5", mode: mode & 0o111 ? 0o700 : 0o600 });
    at += Math.ceil(size / 512) * 512;
  }
  const required = free ? ["package/engine-bin/saer-free", "package/bin/saer-free.cjs"] : ["package/engine-bin/saer-engine", "package/bin/saer.js"];
  if (!required.every((r) => entries.some((e) => e.name === r && !e.directory))) throw new Error("Incomplete Saer package");
  const sums = {};
  for (const e of entries) {
    const target = path.join(dest, e.name);
    if (e.directory) fs.mkdirSync(target, { recursive: true, mode: 0o700 });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.writeFileSync(target, e.data, { flag: "wx", mode: e.mode });
      sums[e.name] = sha256(e.data);
    }
  }
  return sums;
}

/** The package.json inside a gzip tar whose SHA-256 has been checked, read without unpacking anything; null when there is none. */
function packageJson(tgz) {
  const tar = zlib.gunzipSync(tgz, { maxOutputLength: MAX_BYTES });
  for (let at = 0; at + 512 <= tar.length;) {
    const field = (a, b) => tar.subarray(at + a, at + b).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(field(124, 136).trim() || "0", 8);
    if (!field(0, 100) || !Number.isSafeInteger(size)) break;
    if (field(0, 100) === "package/package.json" && !field(345, 500)) return JSON.parse(tar.subarray(at + 512, at + 512 + size).toString("utf8"));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}

/** Verifies every file of an installed release against its checksums; returns the path to `entry`, or null. */
function verifiedRelease(home, pointer, releasesDir, pattern, required, entry) {
  try {
    const current = JSON.parse(fs.readFileSync(path.join(home, pointer), "utf8"));
    if (!pattern.test(current.release)) return null;
    const dir = path.join(home, releasesDir, current.release);
    const sums = JSON.parse(fs.readFileSync(path.join(dir, "checksums.json"), "utf8"));
    if (!Object.keys(sums).length || !required.every((r) => sums[r])) return null;
    for (const [name, digest] of Object.entries(sums)) {
      if (!name.startsWith("package/") || name.split("/").some((p) => !p || p === "." || p === "..") || name.includes("\\")) return null;
      const file = path.join(dir, name);
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink() || sha256(fs.readFileSync(file)) !== digest) return null;
    }
    return path.join(dir, entry);
  } catch {
    return null;
  }
}

/** Unpacks `bytes` as release `id` under home/releasesDir, checks its package.json, then points home/pointer at it. */
function switchRelease(bytes, { home, id, releasesDir, pointer, free, check, privateDirectory }) {
  const dir = path.join(home, releasesDir);
  privateDirectory(dir);
  const staging = fs.mkdtempSync(path.join(dir, ".staging-"));
  const final = path.join(dir, id);
  try {
    const sums = unpack(bytes, staging, { free });
    check(JSON.parse(fs.readFileSync(path.join(staging, "package/package.json"), "utf8")));
    fs.writeFileSync(path.join(staging, "checksums.json"), JSON.stringify(sums), { mode: 0o600, flag: "wx" });
    if (fs.existsSync(final)) fs.renameSync(final, final + ".previous-" + randomBytes(6).toString("hex"));
    fs.renameSync(staging, final);
    const tmp = path.join(home, `${pointer}.${process.pid}.json`);
    fs.writeFileSync(tmp, JSON.stringify({ release: id }), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, path.join(home, pointer));
  } finally {
    if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true });
  }
}

module.exports = { unpack, packageJson, verifiedRelease, switchRelease, MAX_BYTES, sha256 };
