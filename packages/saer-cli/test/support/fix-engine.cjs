// A stand-in for a free engine that has `saer fix`. Like the real package it is two processes: bin/saer-free.cjs starts the
// engine and waits for it. The engine swaps "red" for "blue" in a.css and b.css, makes the same backup the real one does,
// answers an interrupt the way the real one does, and can be slowed down while it reads or while it writes.
"use strict";

const ENTRY = `"use strict";
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
if (!["scan", "fix", "--version"].includes(args[0])) { console.error("not here. Use saer login for full access."); process.exit(3); }
const r = spawnSync(process.execPath, [require("node:path").join(__dirname, "../engine-bin/engine.cjs"), ...args], { stdio: "inherit" });
process.exitCode = r.status ?? 1;
`;

const ENGINE = `"use strict";
const fs = require("fs"), path = require("path"), { createHash } = require("crypto");
const args = process.argv.slice(2);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, Number(ms || 0)));
const env = process.env;
if (env.FIX_LOG) fs.appendFileSync(env.FIX_LOG, JSON.stringify(args) + "\\n");
if (env.FIX_ENV) fs.appendFileSync(env.FIX_ENV, [env.SAER_COMMAND, env.SAER_STDOUT_TTY].join("|") + "\\n");
const say = (o, code = 0) => { process.stdout.write(JSON.stringify(o) + "\\n"); process.exitCode = code; };
const known = ["fix", "--json", "--write", "--branch", "--matches", "--suggestions", "--diff", "--px-to-rem", "--changed", "--allow-dirty", "--force", "--apply", "--file", "--base", "--text", "--reviewed", "--restore"];
if (args[0] === "scan" && env.SCAN_ANSWER) { const [code, out] = JSON.parse(env.SCAN_ANSWER); console.log(JSON.stringify(out)); process.exit(code); }
if (args[0] !== "fix") { console.log("ENGINE " + args.join(" ")); process.exit(0); }
const bad = args.filter((a) => a.startsWith("--") && !known.includes(a));
if (bad.length) { console.error("usage: saer fix [project]\\nsaer fix: error: unrecognized arguments: " + bad.join(" ")); process.exit(2); }
let writing = false, stopped = false;
process.on("SIGINT", () => { if (env.FIX_FINISHES && writing) return void (stopped = true); if (env.FIX_FINISHES) { say({ status: "CANCELLED", sourceWritten: false, message: "Stopped. No source file was changed." }); process.exit(130); } say({ status: "FAILED", sourceWritten: "unknown", message: "interrupted" }, 1); process.exit(1); });
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const text = value("--text") ? { text: ["TEXT " + value("--text")] } : {};
const root = process.cwd();
(async () => {
  if (env.FIX_READING) fs.writeFileSync(env.FIX_READING, "");
  await wait(env.FIX_SLOW_READ);
  if (value("--restore")) {
    const dir = path.join(root, ".saer/fix-backups", value("--restore"));
    if (args.includes("--apply")) for (const f of JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"))).files) fs.writeFileSync(path.join(root, f.relative), fs.readFileSync(path.join(dir, "before-" + f.n + ".bin")));
    return say(args.includes("--apply") ? { status: "RESTORED", sourceWritten: true, ...text } : { status: "RESTORE_PREVIEW", sourceWritten: false, reviewedSHA: "b".repeat(64), counts: { edits: 2, files: 2 }, diff: "-blue\\n+red", ...text });
  }
  const files = ["a.css", "b.css"].filter((f) => fs.existsSync(f) && fs.readFileSync(f, "utf8").includes("red"));
  if (!files.length) return say({ status: "NO_SAFE_FIXES", sourceWritten: false, counts: { edits: 0, files: 0 }, ...text });
  if (!args.includes("--write") && !args.includes("--apply")) return say({ status: "PREVIEW", sourceWritten: false, reviewedSHA: "a".repeat(64), counts: { edits: files.length, files: files.length }, diff: "-red\\n+blue", ...text });
  if (args.includes("--apply") && value("--reviewed") !== "a".repeat(64)) return say({ status: "REFUSED", sourceWritten: false, message: "stale" }, 1);
  const id = "0123456789abcdef".repeat(2), dir = path.join(root, ".saer/fix-backups", id);
  fs.mkdirSync(dir, { recursive: true });
  const manifest = { files: [] };
  files.forEach((f, i) => {
    const before = fs.readFileSync(f), after = Buffer.from(before.toString().replace("red", "blue"));
    fs.writeFileSync(path.join(dir, "before-" + (i + 1) + ".bin"), before);
    manifest.files.push({ n: i + 1, relative: f, beforeSHA: sha(before), afterSHA: sha(after), mode: fs.statSync(f).mode & 0o7777 });
  });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  writing = true;
  for (const f of files) {
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("red", "blue"));
    if (env.FIX_DIE) process.kill(process.pid, "SIGKILL");
    await wait(env.FIX_SLOW_WRITE);
  }
  if (!stopped) await wait(env.FIX_SLOW_RESCAN);
  say({ status: "APPLIED", sourceWritten: true, backupId: id, rescan: { status: stopped ? "STOPPED" : "COMPLETED" }, ...text }, stopped ? 130 : 0);
})();
`;

/** The files of the stand-in package, for world({ freeFiles }) and for a platform package folder. */
const files = { "bin/saer-free.cjs": [ENTRY, 0o644], "engine-bin/engine.cjs": [ENGINE, 0o644] };
module.exports = { files };
