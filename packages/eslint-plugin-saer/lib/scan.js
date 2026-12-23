"use strict";
// Runs the Saer launcher and saves what it returns, with a hash of every file it was run on.

const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { buildResults } = require("./build.js");
const { FORMAT, RESULTS, hash, stripBom, toPosix } = require("./results.js");

const INPUT = /\.(?:[cm]?[jt]sx?|css|scss|sass|less|pcss|postcss|vue|svelte|astro|html?|mdx|json)$/i;
const SKIP = new Set(["node_modules", ".git", ".saer"]);
const LARGEST = 5 * 1024 * 1024;

const NEEDS = "0.2.0-beta.14";
const INSTALL = "npm install --save-dev saer-cli@latest";

/** Saer could not scan. `code` is the launcher's own when it gave one; PLATFORM means nobody can fix it on this computer. */
class ScanError extends Error {
  constructor(message, code = "FAILED") {
    super(message);
    this.code = code;
  }
}

/** Is this version of saer-cli older than the first one with the check this plugin reads? */
function tooOld(version) {
  const parts = (text) => {
    const [, major, minor, patch, beta] = /^(\d+)\.(\d+)\.(\d+)(?:-\D*(\d+)?)?/.exec(text) || [];
    return [major, minor, patch, text.includes("-") ? beta || 0 : Infinity].map(Number);
  };
  const [have, need] = [parts(version), parts(NEEDS)];
  const at = have.findIndex((part, index) => part !== need[index]);
  return at !== -1 && have[at] < need[at];
}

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
  throw new ScanError(`saer-cli is not installed here. Add it with: ${INSTALL}`, "NOT_INSTALLED");
}

/** Runs the launcher -> { answer, status, stderr }. `answer` is null when it printed no JSON. `stop` ends it early. */
function run(launcher, args, root) {
  const script = /\.[cm]?js$/.test(launcher.file);
  const child = spawn(script ? process.execPath : launcher.file, script ? [launcher.file, ...args] : args, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    // A lint run is not somebody using Saer by hand, so it is not counted as one.
    env: { ...process.env, SAER_NO_OPEN: "1", SAER_NO_TELEMETRY: "1" },
  });
  const out = { stdout: [], stderr: [] };
  for (const name of ["stdout", "stderr"]) child[name].on("data", (part) => out[name].push(part));
  const done = new Promise((resolve) => {
    child.on("error", (error) => resolve({ answer: null, status: null, stderr: error.message }));
    child.on("close", (status) => {
      let answer = null;
      try {
        answer = JSON.parse(Buffer.concat(out.stdout).toString("utf8"));
      } catch {
        answer = null;
      }
      resolve({ answer, status, stderr: Buffer.concat(out.stderr).toString("utf8").trim() });
    });
  });
  return { done, stop: () => child.kill() };
}

const lastLines = (text) => text.split("\n").slice(-3).join("\n") || "It gave no reason.";

/** The answer of `saer check`, or the launcher's own reason for not having one. */
function checked({ answer, status, stderr }) {
  if (!answer || typeof answer.schema !== "string" || !answer.schema.startsWith("saer-check/")) {
    if (/unknown command/i.test(stderr)) throw new ScanError(`This copy of Saer is too old for ESLint, which needs saer-cli ${NEEDS} or newer. Update it with: ${INSTALL}`, "TOO_OLD");
    throw new ScanError(`saer check did not finish${status === null ? "" : ` (exit ${status})`}. ${lastLines(stderr)}`);
  }
  if (answer.schema !== "saer-check/1") throw new ScanError("This copy of Saer is newer than this plugin understands. Update it with: npm install --save-dev eslint-plugin-saer@latest", "TOO_NEW");
  if (answer.error || (status !== 0 && status !== 1)) {
    const error = answer.error || {};
    const engine = /^ENGINE_(?:TOO_OLD|UNAVAILABLE)$/.test(error.code) ? "The engine comes with saer-cli as an optional package, so check that your install did not leave optional packages out." : "";
    throw new ScanError([error.message || lastLines(stderr), engine || error.next].filter(Boolean).join(" "), error.code);
  }
  return answer;
}

/**
 * Whether the free scan found design tokens. `saer check` does not say. In beta.14 the answer looks only at one kind of token, so
 * the message built on it must not claim that there are none at all. Null when it cannot tell.
 */
async function findTokens(launcher, root) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "eslint-plugin-saer-"));
  try {
    const { answer } = await run(launcher, ["scan", root, "--free", "--json", "--no-open", "--output", folder], root).done;
    return answer && answer.scan && typeof answer.scan.tokensFound === "boolean" ? answer.scan.tokensFound : null;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** `saer check` names files from the top of the git repository. This gives the name from `root`, or null for a file outside it. */
function namer(root) {
  let prefix = "";
  try {
    prefix = execFileSync("git", ["rev-parse", "--show-prefix"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    // Not in git: the names are from `root` already.
  }
  return (name) => (prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name);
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

/** Writes the results file in one step, so that ESLint never reads half of one. */
function save(root, data) {
  const home = path.join(root, path.dirname(RESULTS));
  fs.mkdirSync(home, { recursive: true });
  // These are local results. Keep them out of commits without touching the project's own .gitignore.
  fs.writeFileSync(path.join(home, ".gitignore"), "*\n");
  const temporary = path.join(home, `results.${process.pid}.tmp`);
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, path.join(root, RESULTS));
}

/**
 * Scans the project and saves the results. When Saer cannot scan, the reason is saved too, unless there are good results to
 * keep, so that ESLint can say why it shows nothing.
 */
async function scanProject(folder, options = {}) {
  let root;
  try {
    root = fs.realpathSync(folder);
    if (!fs.statSync(root).isDirectory()) throw new Error("not a folder");
  } catch {
    throw new ScanError(`There is no folder ${folder}.`, "NO_FOLDER");
  }
  try {
    return await scan(root, options);
  } catch (error) {
    if (!(error instanceof ScanError)) throw error;
    const before = previous(root);
    if (!before || before.unavailable) save(root, { id: hash(`${error.code} ${error.message}`), format: FORMAT, unavailable: { code: error.code, message: error.message }, files: {} });
    throw error;
  }
}

async function scan(root, { force = false } = {}) {
  const launcher = findLauncher(root);
  if (launcher.version && tooOld(launcher.version)) {
    throw new ScanError(`saer-cli ${launcher.version} is too old for ESLint, which needs ${NEEDS} or newer. Update it with: ${INSTALL}`, "TOO_OLD");
  }
  const plugin = require("../package.json").version;
  const inputs = readInputs(root);
  const old = previous(root);
  const before = old && !old.unavailable ? old : null;
  // Which launcher and which plugin made the results. Null when we cannot tell, and then we always scan.
  const madeBy = launcher.version && `${launcher.version} ${plugin}`;
  if (!force && madeBy && before && before.madeBy === madeBy) {
    const names = Object.keys(before.files);
    if (names.length === inputs.size && names.every((name) => inputs.has(name) && inputs.get(name).sha256 === before.files[name].sha256)) {
      return { ...before.summary, reused: true };
    }
  }

  // Two runs: what is wrong, and the edits for it. With no findings there is nothing to edit, so a first scan asks one thing at a
  // time, which also downloads a missing engine only once. After a scan that found something, both start together.
  const planFixes = () => run(launcher, ["fix", root, "--json"], root);
  let fixing = before && before.summary.found ? planFixes() : null;
  let check;
  try {
    check = checked(await run(launcher, ["check", root, "--all", "--json", "--no-github"], root).done);
  } catch (error) {
    if (fixing) fixing.stop();
    throw error;
  }
  const lists = [check.problems, check.warnings, check.possibleMatches];
  if (!lists.every(Array.isArray)) throw new ScanError("Saer's answer has no list of findings. Update both packages: npm install --save-dev eslint-plugin-saer@latest saer-cli@latest");
  const found = lists.flat().length;
  if (found && !fixing) fixing = planFixes();
  const planned = fixing ? await fixing.done : null;
  const fix = planned && planned.status === 0 && planned.answer;

  // No finding about a token can mean a tidy project or one with no tokens to compare with. Only the second needs saying.
  const tokens = lists.flat().some((finding) => (finding.tokens || []).length) || (before && before.summary.tokens === true) || (await findTokens(launcher, root));

  const name = namer(root);
  const renamed = (list) => (list || []).map((one) => ({ ...one, file: name(one.file) }));
  const named = { problems: renamed(check.problems), warnings: renamed(check.warnings), possibleMatches: renamed(check.possibleMatches) };

  // A file saved while the scan ran may not be the file Saer read. Leave it without results until the next scan.
  const files = {};
  const texts = new Map();
  let moved = 0;
  for (const [file, input] of inputs) {
    const now = statOf(root, file);
    const same = now && now.mtimeMs === input.mtimeMs && now.size === input.size;
    if (same) texts.set(file, input.text);
    else moved++;
    files[file] = { sha256: same ? input.sha256 : null, mtimeMs: input.mtimeMs, size: input.size, findings: [] };
  }
  const built = buildResults(named, fix, texts);
  const byLevel = { problem: 0, warning: 0, possible: 0 };
  const elsewhere = {};
  for (const [file, { findings, units }] of Object.entries(built.files)) {
    Object.assign(files[file], { findings }, units.length ? { units } : {});
    for (const finding of findings) byLevel[finding.level]++;
    const type = path.extname(file);
    if (findings.length && !/^\.[cm]?[jt]sx?$/.test(type)) elsewhere[type] = (elsewhere[type] || 0) + findings.length;
  }
  const summary = {
    byLevel, found, elsewhere, tokens, moved, unplaced: built.unplaced, files: inputs.size, noFixes: Boolean(found && !fix),
    ignored: (check.ignored || []).length,
    withoutReason: renamed(check.ignoredWithoutReason).map(({ file, line }) => `${file}:${line}`),
    notChecked: (check.notChecked || []).length,
  };
  // The id leaves out file times, so scanning the same code again keeps ESLint's cache.
  const id = hash(JSON.stringify([madeBy, check.saerVersion, Object.entries(files).map(([file, one]) => [file, one.sha256, one.findings, one.units])]));
  save(root, { id, format: FORMAT, madeBy, engine: check.saerVersion, summary, files });
  return { ...summary, reused: false };
}

module.exports = { ScanError, findLauncher, scanProject, tooOld };
