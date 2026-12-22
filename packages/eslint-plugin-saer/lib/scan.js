"use strict";
// Runs the Saer launcher and saves what it returns, with a hash of every file it was run on.

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { buildResults } = require("./build.js");
const { FORMAT, RESULTS, hash, stripBom, toPosix } = require("./results.js");

const INPUT = /\.(?:[cm]?[jt]sx?|css|scss|sass|less|vue|svelte|astro|html|json)$/i;
const SKIP = new Set(["node_modules", ".git", ".saer"]);
const LARGEST = 5 * 1024 * 1024;

class ScanError extends Error {}

/** Finds saer-cli. Never the npm package called "saer", which belongs to someone else, and never a download. */
function findLauncher(root) {
  if (process.env.SAER_BIN) return { file: path.resolve(process.env.SAER_BIN), version: null };
  for (const from of [path.join(root, "package.json"), __filename]) {
    let folder;
    try {
      folder = path.dirname(createRequire(from).resolve("saer-cli/package.json"));
    } catch {
      continue;
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
    const bin = pkg.name === "saer-cli" && (typeof pkg.bin === "string" ? pkg.bin : pkg.bin && pkg.bin.saer);
    if (bin) return { file: path.join(folder, bin), version: pkg.version };
  }
  const installed = path.join(os.homedir(), ".local", "bin", "saer");
  if (fs.existsSync(installed)) return { file: installed, version: null };
  throw new ScanError("Saer is not installed here. Add it with: npm install --save-dev saer-cli@beta");
}

function run(launcher, args, root) {
  const script = /\.[cm]?js$/.test(launcher.file);
  const child = spawnSync(script ? process.execPath : launcher.file, script ? [launcher.file, ...args] : args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    // A lint run is not somebody using Saer by hand, so it is not counted as one.
    env: { ...process.env, SAER_NO_OPEN: "1", SAER_NO_TELEMETRY: "1" },
  });
  if (child.error) throw new ScanError(`Saer could not start: ${child.error.message}`);
  let answer = null;
  try {
    answer = JSON.parse(child.stdout);
  } catch {
    answer = null;
  }
  if (child.status !== 0 || !answer) {
    const said = (answer && (answer.message || (answer.coverage && answer.coverage.statement))) || child.stderr.trim().split("\n").slice(-4).join("\n") || "It gave no reason.";
    throw new ScanError(`saer ${args[0]} did not finish (exit ${child.status}). ${said}`);
  }
  return answer;
}

/** Every file that could change what Saer says: what git tracks or would track, or a plain walk outside git. */
function listInputs(root) {
  let names;
  try {
    names = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).split("\0");
  } catch {
    names = [];
    const walk = (folder) => {
      for (const item of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
        if (SKIP.has(item.name)) continue;
        const name = path.join(folder, item.name);
        if (item.isDirectory()) walk(name);
        else names.push(toPosix(name));
      }
    };
    walk("");
  }
  return [...new Set(names)].filter((name) => INPUT.test(name) && !name.split("/").some((part) => SKIP.has(part))).sort();
}

function statOf(root, name) {
  try {
    const stat = fs.lstatSync(path.join(root, name));
    return stat.isFile() && stat.size <= LARGEST ? { mtimeMs: stat.mtimeMs, size: stat.size } : null;
  } catch {
    return null;
  }
}

function readInputs(root) {
  const inputs = new Map();
  for (const name of listInputs(root)) {
    const stat = statOf(root, name);
    if (!stat) continue;
    const text = stripBom(fs.readFileSync(path.join(root, name), "utf8"));
    inputs.set(name, { ...stat, text, sha256: hash(text) });
  }
  return inputs;
}

function previous(root) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(root, RESULTS), "utf8"));
    return data.format === FORMAT ? data : null;
  } catch {
    return null;
  }
}

function scanProject(folder, { force = false } = {}) {
  const root = fs.realpathSync(folder);
  const launcher = findLauncher(root);
  const plugin = require("../package.json").version;
  const inputs = readInputs(root);
  const before = previous(root);
  // Which launcher and which plugin made the results. Null when we cannot tell, and then we always scan.
  const madeBy = launcher.version && `${launcher.version} ${plugin}`;
  if (!force && madeBy && before && before.madeBy === madeBy) {
    const names = Object.keys(before.files);
    if (names.length === inputs.size && names.every((name) => inputs.has(name) && inputs.get(name).sha256 === before.files[name].sha256)) {
      return { ...before.summary, reused: true };
    }
  }

  const home = path.join(root, path.dirname(RESULTS));
  fs.mkdirSync(home, { recursive: true });
  // These are local results. Keep them out of commits without touching the project's own .gitignore.
  fs.writeFileSync(path.join(home, ".gitignore"), "*\n");
  const scan = run(launcher, ["scan", root, "--free", "--json", "--no-open", "--output", path.join(home, "scan")], root);
  if (scan.schema !== 2 || !Array.isArray(scan.findings)) {
    throw new ScanError("This copy of Saer gives a preview without a list of findings. Install saer-cli with its optional packages (no --omit=optional) and try again.");
  }
  const fix = run(launcher, ["fix", root, "--json"], root);

  // A file saved while the scan ran may not be the file Saer read. Leave it without results until the next scan.
  const files = {};
  const texts = new Map();
  let moved = 0;
  for (const [name, input] of inputs) {
    const now = statOf(root, name);
    const same = now && now.mtimeMs === input.mtimeMs && now.size === input.size;
    if (same) texts.set(name, input.text);
    else moved++;
    files[name] = { sha256: same ? input.sha256 : null, mtimeMs: input.mtimeMs, size: input.size, findings: [] };
  }
  const built = buildResults(scan, fix, texts);
  const byLevel = { high: 0, medium: 0, low: 0, possible: 0 };
  const elsewhere = {};
  for (const [name, { findings, units }] of Object.entries(built.files)) {
    Object.assign(files[name], { findings }, units.length ? { units } : {});
    for (const finding of findings) byLevel[finding.level]++;
    const type = path.extname(name);
    if (findings.length && !/^\.[cm]?[jt]sx?$/.test(type)) elsewhere[type] = (elsewhere[type] || 0) + findings.length;
  }
  const summary = { byLevel, elsewhere, unplaced: built.unplaced, more: built.more, moved, files: inputs.size };
  const body = { format: FORMAT, madeBy, engine: scan.saerVersion, summary, files };
  // The id leaves out file times, so scanning the same code again keeps ESLint's cache.
  const id = hash(JSON.stringify([madeBy, scan.saerVersion, Object.entries(files).map(([name, file]) => [name, file.sha256, file.findings, file.units])]));
  const temporary = path.join(home, `results.${process.pid}.tmp`);
  fs.writeFileSync(temporary, JSON.stringify({ id, ...body }));
  fs.renameSync(temporary, path.join(root, RESULTS));
  return { ...summary, reused: false };
}

module.exports = { ScanError, findLauncher, scanProject };
