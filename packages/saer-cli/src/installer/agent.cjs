/**
 * `saer agent codex|claude|cursor`: connect a coding agent to this project's local Saer MCP server, once. Rebuilt for
 * 0.2.0-beta.4 from the beta.3 hosted launcher.
 *
 * Before anything is written, a real MCP session with the local server confirms the required tools, active premium
 * access and a fresh scan (refreshing a missing or stale one). The connection is project-scoped (`.codex/config.toml`
 * inside a marked block, `.mcp.json`, `.cursor/mcp.json`) with absolute Node and launcher paths and no credential.
 * Other servers and settings are preserved; an entry Saer did not create, or one edited since, is never replaced or
 * removed. A private receipt and a backup of the previous file go to ~/.config/saer/agent-connections/. A newly
 * created file is added to the repository's local Git exclude list.
 *
 * `--shared` writes the portable form instead (`saer mcp .`, no absolute path), to be committed so every worktree and
 * clone has it. `saer agent hook install` adds an optional pre-commit check, only after consent.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHash, randomBytes } = require("crypto");
const { spawn, spawnSync } = require("child_process");
const toml = require("smol-toml");

const CLIENTS = { codex: ".codex/config.toml", claude: ".mcp.json", cursor: ".cursor/mcp.json" };
const BEGIN = "# Saer project connection: begin";
const END = "# Saer project connection: end";
const MAX_CONFIG = 256 * 1024;
const TOOLS = Object.freeze(["saer_overview", "saer_tokens", "saer_components", "saer_component", "saer_recommend", "saer_value", "saer_check", "saer_check_file", "saer_check_changes", "saer_propose_component", "saer_proposals", "saer_plan_journey", "saer_journeys", "saer_design_components", "saer_designs", "saer_save_design", "saer_save_direction", "saer_save_version", "saer_place_layer", "saer_component_code", "saer_rescan"]);
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const canonical = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

function client(name) {
  if (!Object.hasOwn(CLIENTS, name)) throw new Error("Choose codex, claude or cursor. Example: saer agent connect codex");
  return name;
}

function realProject(dir) {
  const real = fs.realpathSync(dir);
  if (!fs.statSync(real).isDirectory() || /[\x00-\x1f\x7f]/.test(real)) throw new Error("Choose a real project folder.");
  return real;
}

/** Every folder between `root` and `file` must be a real directory (created when `create`). */
function safeParents(root, file, create = false) {
  const rel = path.relative(root, path.dirname(file));
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Configuration must stay inside its chosen folder.");
  let at = root;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    if (!fs.existsSync(at)) {
      if (!create) return;
      fs.mkdirSync(at, { mode: 0o700 });
    }
    const st = fs.lstatSync(at);
    if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("Configuration folders must be real directories. Nothing was changed.");
  }
}

function readConfig(file) {
  let st;
  try {
    st = fs.lstatSync(file);
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size > MAX_CONFIG) throw new Error("Configuration must be a regular file under 256 KB. Nothing was changed.");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    return fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

/** Replaces `file` only if it still holds `expected`, through a temporary file and one rename. */
function replaceConfig(root, file, expected, text) {
  safeParents(root, file, true);
  if (readConfig(file) !== expected) throw new Error("Configuration changed during setup. Retry; that newer edit was preserved.");
  const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600;
  const tmp = file + ".saer-" + randomBytes(6).toString("hex");
  try {
    fs.writeFileSync(tmp, text, { flag: "wx", mode });
    safeParents(root, file);
    if (readConfig(file) !== expected) throw new Error("Configuration changed during setup. Retry; that newer edit was preserved.");
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

function parseConfig(text, kind) {
  if (!text.trim()) return {};
  let value;
  try {
    value = kind === "codex" ? toml.parse(text, { integersAsBigInt: "asNeeded", unsafeKeyBehaviour: "throw" }) : JSON.parse(text);
  } catch {
    throw new Error("Existing agent configuration could not be read safely. Nothing was changed.");
  }
  if (!isObject(value)) throw new Error("Existing agent configuration must be an object. Nothing was changed.");
  return value;
}

/** The Node executable to write into configuration: the stable Homebrew path when it is this same Node. */
function nodePath() {
  for (const candidate of ["/opt/homebrew/bin/node", "/usr/local/bin/node"]) {
    try {
      if (fs.realpathSync(candidate) === fs.realpathSync(process.execPath)) return candidate;
    } catch {
      /* not installed there */
    }
  }
  return process.execPath;
}

function entryFor(kind, launcher, project) {
  // Run through npx, the launcher's own file is in npx's temporary cache and would not outlast it. Otherwise (a global
  // npm install, the hosted launcher) the file is a stable path.
  const base = require("./mode.cjs").NPM_MODE && require("./mode.cjs").inNpxCache(launcher)
    ? { command: "npx", args: ["-y", "saer-cli", "mcp", project] }
    : { command: nodePath(), args: [path.resolve(launcher), "mcp", project] };
  return kind === "codex" ? { ...base, cwd: project, startup_timeout_sec: 30, tool_timeout_sec: 180 } : { type: "stdio", ...base };
}

/** The entry to commit: no absolute path. `saer` comes from PATH; the server reads the folder it is started in. */
function sharedEntry(kind) {
  // Cursor does not promise a working directory for project servers; it does expand ${workspaceFolder}.
  const args = ["mcp", kind === "cursor" ? "${workspaceFolder}" : "."];
  return kind === "codex" ? { command: "saer", args, startup_timeout_sec: 30, tool_timeout_sec: 180 } : { type: "stdio", command: "saer", args };
}

function codexBlock(entry) {
  return [BEGIN, "[mcp_servers.saer]", ...Object.entries(entry).map(([k, v]) => `${k} = ${JSON.stringify(v)}`), END, ""].join("\n");
}

const EXCLUDE_NOTE = "# Saer local agent connection";

/** Git facts about `file` for the repository's local exclude list, or null (no git, not a repository, outside it). */
function ignoreContext(project, file) {
  const git = ["/usr/bin/git", "/opt/homebrew/bin/git", "/usr/local/bin/git"].find((g) => fs.existsSync(g));
  if (!git) return null;
  const env = { PATH: "/usr/bin:/bin", HOME: os.homedir(), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: os.devNull, GIT_TERMINAL_PROMPT: "0" };
  const run = (args) => spawnSync(git, ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=" + os.devNull, ...args], { cwd: project, env, encoding: "utf8", timeout: 30000, maxBuffer: 16384 });
  const top = run(["rev-parse", "--show-toplevel"]);
  const common = run(["rev-parse", "--git-common-dir"]);
  if (top.status !== 0 || common.status !== 0) return null;
  const root = fs.realpathSync(top.stdout.trim());
  const gitDir = fs.realpathSync(path.resolve(project, common.stdout.trim()));
  const rel = path.relative(root, file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const pattern = "/" + Array.from(rel.split(path.sep).join("/")).map((ch) => ("\\#!*?[] ".includes(ch) ? "\\" + ch : ch)).join("");
  return { run, gitDir, rel, pattern, exclude: path.join(gitDir, "info/exclude") };
}

/** Adds a newly created connection file to .git/info/exclude (never a file Git already tracks). */
function excludeFromGit(project, file) {
  try {
    const g = ignoreContext(project, file);
    if (!g || g.run(["ls-files", "--error-unmatch", "--", g.rel]).status === 0) return false;
    safeParents(g.gitDir, g.exclude);
    const text = readConfig(g.exclude);
    if (!text.split(/\r?\n/).includes(g.pattern)) {
      replaceConfig(g.gitDir, g.exclude, text, text + (text && !text.endsWith("\n") ? "\n" : "") + EXCLUDE_NOTE + "\n" + g.pattern + "\n");
    }
    return true;
  } catch {
    return false;
  }
}

/** Takes back the exclude lines Saer added, so a shared file can be committed. True when Git still ignores it. */
function includeInGit(project, file) {
  try {
    const g = ignoreContext(project, file);
    if (!g) return false;
    safeParents(g.gitDir, g.exclude);
    const text = readConfig(g.exclude);
    const next = text.split(EXCLUDE_NOTE + "\n" + g.pattern + "\n").join("");
    if (next !== text) replaceConfig(g.gitDir, g.exclude, text, next);
    return g.run(["check-ignore", "-q", "--", g.rel]).status === 0;
  } catch {
    return false;
  }
}

function blockSpan(text, receipt) {
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start < 0 || end < start || text.indexOf(BEGIN, start + 1) >= 0 || text.indexOf(END, end + 1) >= 0) throw new Error("The Saer configuration block changed. Nothing was overwritten.");
  const finish = end + END.length + (text[end + END.length] === "\n" ? 1 : 0);
  if (sha256(text.slice(start, finish)) !== receipt.blockHash) throw new Error("The Saer configuration block changed. Nothing was overwritten.");
  return { start, finish };
}

/** Where one client's connection for `dir` stands: its file, current entry and whether Saer owns that entry. */
function state(dir, kind, home = os.homedir()) {
  const project = realProject(dir);
  kind = client(kind);
  const file = path.join(project, CLIENTS[kind]);
  safeParents(project, file);
  const raw = readConfig(file);
  const config = parseConfig(raw, kind);
  const key = kind === "codex" ? "mcp_servers" : "mcpServers";
  if (config[key] !== undefined && !isObject(config[key])) throw new Error("The MCP configuration is not a server map. Nothing was changed.");
  const servers = config[key] || {};
  const entry = Object.hasOwn(servers, "saer") ? servers.saer : null;
  const directory = path.join(home, ".config/saer/agent-connections");
  const receiptFile = path.join(directory, sha256(project) + "-" + kind + ".json");
  safeParents(home, receiptFile);
  let receipt;
  try {
    receipt = JSON.parse(readConfig(receiptFile) || "null");
  } catch {
    throw new Error("The private connection receipt could not be read. Existing configuration was preserved.");
  }
  const managed = Boolean(entry && receipt?.v === 1 && receipt.project === project && receipt.client === kind && sha256(canonical(entry)) === receipt.entryHash);
  const shared = Boolean(entry && canonical(entry) === canonical(sharedEntry(kind)));
  return { project, kind, file, raw, config, key, entry, directory, receiptFile, receipt, managed, shared, home };
}

/** Writes (or with `disconnect`, removes) Saer's entry for one client; `shared` writes the portable entry. */
function configure(kind, launcher, dir, options = {}) {
  const s = state(dir, kind, options.home);
  const disconnect = options.disconnect === true;
  const created = !fs.existsSync(s.file);
  if (disconnect && !s.entry) return { changed: false, connected: false, file: s.file };
  if (disconnect && s.shared && !s.managed) throw new Error(`The shared Saer entry in ${CLIENTS[kind]} belongs to the project. It was preserved; remove it in the file if you mean to remove it for everyone.`);
  // a shared entry is already a connection: never swap a committed file for this machine's absolute paths
  if (s.shared && !disconnect) return { changed: false, connected: true, shared: true, file: s.file, gitIgnored: options.shared ? includeInGit(s.project, s.file) : false };
  if (s.entry && !s.managed) throw new Error("A custom Saer connection already exists. It was preserved. Review it in your agent settings before replacing it.");
  const entry = options.shared ? sharedEntry(s.kind) : entryFor(kind, launcher, s.project);
  if (s.entry && canonical(s.entry) === canonical(entry) && !disconnect) return { changed: false, connected: true, file: s.file };
  let text;
  let block;
  if (kind === "codex") {
    if (s.managed) {
      const span = blockSpan(s.raw, s.receipt);
      block = disconnect ? "" : codexBlock(entry);
      text = s.raw.slice(0, span.start) + block + s.raw.slice(span.finish);
    } else {
      if (s.raw.includes(BEGIN) || s.raw.includes(END)) throw new Error("An unrecognised Saer block already exists. Nothing was changed.");
      block = codexBlock(entry);
      text = s.raw + (s.raw && !s.raw.endsWith("\n") ? "\n" : "") + "\n" + block;
    }
  } else {
    const servers = { ...(s.config[s.key] || {}) };
    if (disconnect) delete servers.saer;
    else servers.saer = entry;
    text = JSON.stringify({ ...s.config, [s.key]: servers }, null, 2) + "\n";
  }
  parseConfig(text, kind);
  safeParents(s.home, s.receiptFile, true);
  fs.chmodSync(s.directory, 0o700);
  const backup = path.join(s.directory, sha256(s.project) + "-" + kind + "-" + Date.now() + "-" + randomBytes(4).toString("hex") + ".backup");
  fs.writeFileSync(backup, s.raw, { mode: 0o600, flag: "wx" });
  const receipt = { v: 1, project: s.project, client: kind, entryHash: sha256(canonical(entry)), ...(block ? { blockHash: sha256(block) } : {}), backup };
  replaceConfig(s.home, s.receiptFile, readConfig(s.receiptFile), JSON.stringify(receipt) + "\n");
  replaceConfig(s.project, s.file, s.raw, text);
  if (options.shared && !disconnect) {
    if (created) fs.chmodSync(s.file, 0o644);
    return { changed: true, connected: true, shared: true, file: s.file, backup, gitExcluded: false, gitIgnored: includeInGit(s.project, s.file) };
  }
  return { changed: true, connected: !disconnect, file: s.file, backup, gitExcluded: !disconnect && created ? excludeFromGit(s.project, s.file) : false };
}

/** A real MCP session with the local server: tools, access and a fresh scan (refreshed when `refresh`). */
function probe(launcher, dir, { timeout = 180000, refresh = true, onProgress = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(nodePath(), [path.resolve(launcher), "mcp", realProject(dir)], { cwd: dir, stdio: ["pipe", "pipe", "pipe"], shell: false });
    let buffer = "";
    let bytes = 0;
    let nextId = 0;
    let finished = false;
    let tools = [];
    let refreshed = false;
    let result;
    const waiting = new Map();
    const timer = setTimeout(() => finish(new Error("Agent connection timed out. Your existing configuration was preserved.")), timeout);
    function finish(error, value) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.stdin.end();
      if (error) {
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 2000).unref();
      }
      for (const w of waiting.values()) w.reject(new Error("Connection closed."));
      waiting.clear();
      if (error) reject(error);
      else resolve(value);
    }
    function request(method, params = {}) {
      return new Promise((ok, fail) => {
        const id = ++nextId;
        waiting.set(id, { resolve: ok, reject: fail });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });
    }
    child.on("error", () => finish(new Error("Could not start Saer. Run saer login to check your installation.")));
    child.on("close", (code) => {
      if (!finished) finish(result && code === 0 ? null : new Error("Saer stopped before the connection check completed. Run saer login, then retry."), result);
    });
    child.stdin.on("error", () => {});
    child.stderr.on("data", (d) => {
      bytes += d.length;
      if (bytes > 4 * 1024 * 1024) finish(new Error("The connection returned too much output. Nothing was configured."));
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      bytes += Buffer.byteLength(d);
      buffer += d;
      if (bytes > 4 * 1024 * 1024) {
        finish(new Error("The connection returned too much output. Nothing was configured."));
        return;
      }
      while (buffer.includes("\n")) {
        const at = buffer.indexOf("\n");
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          finish(new Error("Saer returned an invalid protocol message. Nothing was configured."));
          return;
        }
        const w = waiting.get(msg.id);
        if (w) {
          waiting.delete(msg.id);
          if (msg.error) w.reject(new Error("Saer could not complete the connection check. Run saer login, then retry."));
          else w.resolve(msg.result);
        }
      }
    });
    (async () => {
      await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "saer-connect", version: "1" } });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      const list = await request("tools/list");
      if (!Array.isArray(list?.tools) || list.tools.some((t) => !t || typeof t.name !== "string" || !t.name.trim())) throw new Error("Saer returned an invalid tool list. Run saer update and retry; no connection was saved.");
      tools = list.tools.map((t) => t.name);
      if (new Set(tools).size !== tools.length) throw new Error("Saer returned an invalid tool list. Run saer update and retry; no connection was saved.");
      if (!TOOLS.every((t) => tools.includes(t))) throw new Error("Required Saer tools are missing. Run saer update and retry; no connection was saved.");
      const callTool = async (name) => {
        const r = await request("tools/call", { name, arguments: {} });
        if (r?.structuredContent?.status === "ACCESS_REQUIRED") throw new Error("Agent tools need an active trial or Pro. Full scans stay free; continue with Pro at saer.app/billing, or run saer whoami to check your access.");
        if (r?.isError || !r?.structuredContent) throw new Error("Saer could not read this project. Run saer scan --full to inspect the problem.");
        return r.structuredContent;
      };
      let overview = await callTool("saer_overview");
      if (refresh && (overview.status === "NO_SCAN" || overview.scan?.freshness?.state !== "FRESH")) {
        onProgress("Refreshing your local design-system scan...");
        const r = await callTool("saer_rescan");
        if (r.status !== "OK" || ![0, 2].includes(r.exitCode)) throw new Error("The full scan did not complete. Run saer scan --full; no connection was saved.");
        refreshed = true;
        overview = await callTool("saer_overview");
      }
      const empty = refreshed && overview.status === "OK" && overview.scan?.freshness?.state === "UNKNOWN" &&
        overview.scan.freshness.reason === "no source file found in the scanned packages" && overview.components?.counts?.definitions === 0;
      if (overview.status !== "OK" || (overview.scan?.freshness?.state !== "FRESH" && !empty)) throw new Error("A fresh full scan is needed. Run saer scan --full; no connection was saved.");
      result = { tools: tools.length, refreshed, fresh: !empty, empty };
      child.stdin.end();
    })().catch((error) => finish(error));
  });
}

const HOOK_MARK = "# Saer pre-commit check";
const SOURCES = ["tsx", "ts", "jsx", "js", "mjs", "cjs", "mdx", "css", "scss"];
const shellQuote = (s) => "'" + s.split("'").join("'\\''") + "'";

/** The hook. `folder` is the project inside the repository, so the same file works in every worktree. */
function hookScript(folder) {
  const body = `# Remove with: saer agent hook uninstall
top=$(git rev-parse --show-toplevel) || exit 1
unset GIT_DIR GIT_WORK_TREE
cd "$top"/${shellQuote(folder || ".")} 2>/dev/null || exit 0
git diff --cached --quiet --diff-filter=ACMR -- ${SOURCES.map((e) => `'*.${e}'`).join(" ")} && exit 0
unset GIT_INDEX_FILE GIT_PREFIX
PATH="$PATH:$HOME/.local/bin"
if ! command -v saer >/dev/null 2>&1; then
  echo "saer: not found on PATH, so the design-system check did not run. Commit stopped." >&2
  exit 2
fi
saer ci . --base HEAD
status=$?
[ "$status" -eq 0 ] && exit 0
echo "saer: commit stopped (1: new design-system drift, 2: the check could not complete)." >&2
exit "$status"
`;
  return `#!/bin/sh\n${HOOK_MARK} ${sha256(body)}\n${body}`;
}

function ownHook(text) {
  const m = /^#!\/bin\/sh\n# Saer pre-commit check ([0-9a-f]{64})\n([\s\S]*)$/.exec(text);
  return Boolean(m && sha256(m[2]) === m[1]);
}

/** Where this repository's pre-commit hook lives (shared by its worktrees), honouring core.hooksPath. */
function hookState(dir) {
  const project = realProject(dir);
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE"]) delete env[k];
  const run = (args) => {
    const r = spawnSync("git", ["-c", "core.fsmonitor=false", ...args], { cwd: project, env, encoding: "utf8", timeout: 30000 });
    if (r.status !== 0) throw new Error("Run this inside a git repository. Nothing was changed.");
    return r.stdout.replace(/\n$/, "");
  };
  const resolve = (p) => {
    let at = path.resolve(project, p);
    const tail = [];
    while (!fs.existsSync(at) && path.dirname(at) !== at) {
      tail.unshift(path.basename(at));
      at = path.dirname(at);
    }
    return path.join(fs.realpathSync(at), ...tail);
  };
  const top = resolve(run(["rev-parse", "--show-toplevel"]));
  const common = resolve(run(["rev-parse", "--git-common-dir"]));
  const hooks = resolve(run(["rev-parse", "--git-path", "hooks"]));
  const inside = (base) => hooks === base || hooks.startsWith(base + path.sep);
  const file = path.join(hooks, "pre-commit");
  let text = null;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return { file, text, folder: path.relative(top, project).split(path.sep).join("/"), local: inside(common) || inside(top), tracked: inside(top) && !inside(common) };
}

async function hook(args, { cwd, log, confirm }) {
  const yes = args.includes("--yes");
  const [action = "status", ...extra] = args.filter((a) => a !== "--yes");
  if (extra.length || !["install", "uninstall", "status"].includes(action)) throw new Error("Use saer agent hook install [--yes], uninstall or status.");
  const s = hookState(cwd);
  const ours = s.text !== null && ownHook(s.text);
  if (action === "status") {
    log(`pre-commit: ${ours ? "Saer check installed" : s.text === null ? "not installed" : "another hook, preserved"} (${s.file})`);
    return;
  }
  if (action === "uninstall") {
    if (s.text === null) return log("No pre-commit hook to remove.");
    if (!ours) throw new Error(`${s.file} is not an unedited Saer hook. It was preserved.`);
    fs.unlinkSync(s.file);
    return log("Removed the Saer pre-commit check.");
  }
  if (!s.local) throw new Error(`core.hooksPath points outside this repository (${path.dirname(s.file)}), where a hook would affect other projects. Nothing was written.`);
  const script = hookScript(s.folder);
  if (s.text === script) return log("The Saer pre-commit check is already installed.");
  if (s.text !== null && !ours) throw new Error(`A pre-commit hook already exists at ${s.file}. It was preserved. To add the check, put this line in it:\n  saer ci . --base HEAD || exit $?`);
  log(`This writes ${s.file}:\n\n${script}\nIt runs on commits in every worktree that uses this hooks folder. \`git commit --no-verify\` skips it.`);
  if (s.tracked) log("That folder is in the working tree: commit the file for other checkouts to have it.");
  if (!yes && !(await confirm("Install it? [y/N] "))) {
    log(require("./commands.cjs").say("Nothing was written. Run saer agent hook install --yes to install it."));
    return;
  }
  fs.mkdirSync(path.dirname(s.file), { recursive: true });
  fs.writeFileSync(s.file, script, s.text === null ? { flag: "wx", mode: 0o755 } : {});
  fs.chmodSync(s.file, 0o755);
  log("Installed the Saer pre-commit check.");
}

/** A yes from a person at a terminal; anything else (a pipe, an agent, CI) is a no. */
function askTerminal(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return Promise.resolve(false);
  const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => {
    rl.close();
    resolve(/^y(es)?$/i.test(a.trim()));
  }));
}

/** The design-system packages the project names (saer.config.json `designSystem.packages`) and, from the last scan, what Saer read
 * of each; or the scan's suggestion to name one. Only config and scan files are read; empty without either. */
function designSystemLines(project) {
  const lines = [];
  let names = [];
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(project, "saer.config.json"), "utf8"));
    const pk = cfg && cfg.designSystem && cfg.designSystem.packages;
    if (Array.isArray(pk)) names = pk.filter((x) => typeof x === "string");
  } catch {
    /* no config, or not JSON */
  }
  let system = null;
  try {
    system = JSON.parse(fs.readFileSync(path.join(project, ".saer", "system.json"), "utf8"));
  } catch {
    /* no scan yet */
  }
  const sec = system && system.components && system.components.designSystemPackages;
  if (names.length) {
    const read = new Map(((sec && sec.packages) || []).map((p) => [p.name, p]));
    const bits = names.map((n) => {
      const p = read.get(n);
      return p ? `${n}${p.version ? "@" + p.version : ""} (${p.status}${typeof p.components === "number" ? ", " + p.components + " components" : ""})` : `${n} (not in the last scan: run saer scan)`;
    });
    lines.push(`Design-system packages: ${bits.join(", ")}. Agents get their components, props, variants and import lines (saer_components, saer_component, saer_recommend).`);
  } else if (system && Array.isArray(system.sourceNotices)) {
    const n = system.sourceNotices.find((x) => x && (x.id === "design_system_package_candidate" || x.id === "design_system_package_pnp"));
    if (n && n.message) lines.push(n.message);
  }
  return lines;
}

async function agent(args, { launcher, installed, cwd = process.cwd(), home = os.homedir(), log = console.log, confirm = askTerminal } = {}) {
  if (args[0] === "hook") return hook(args.slice(1), { cwd, log, confirm });
  const shared = args.includes("--shared");
  args = args.filter((a) => a !== "--shared");
  let command = args[0] || "help";
  let kind = args[1];
  if (Object.hasOwn(CLIENTS, command)) {
    if (args.length !== 1) throw new Error("Use saer agent followed by codex, claude or cursor, without extra arguments.");
    kind = command;
    command = "connect";
  }
  if (command === "help" || command === "--help" || command === "-h") {
    log(`Connect once from your project folder:

saer agent codex
saer agent claude
saer agent cursor

Saer checks access, refreshes the local scan if needed and saves a project connection. Restart your agent once and approve the connection if asked.

Git worktrees and teammates: add --shared for an entry with no absolute paths, then commit the file.

saer agent claude --shared
saer agent hook install        Optional pre-commit check (asks first)
saer agent hook status
saer agent hook uninstall

saer agent status
saer agent check codex
saer agent disconnect codex

No credentials are written to agent configuration. Cloud sync remains a separate opt-in.`);
    return;
  }
  if (command === "status") {
    if (args.length > 1) throw new Error("Use saer agent status without extra arguments.");
    for (const k of Object.keys(CLIENTS)) {
      try {
        const s = state(cwd, k, home);
        log(`${k}: ${s.shared ? "connected (shared)" : s.managed ? "connected" : s.entry ? "custom connection, preserved" : "not connected"}`);
      } catch {
        log(`${k}: configuration needs review; unchanged`);
      }
    }
    for (const l of designSystemLines(cwd)) log(l);
    return;
  }
  if (!["connect", "check", "disconnect"].includes(command) || !kind || args.length > 2) throw new Error("Use saer agent connect, check or disconnect followed by codex, claude or cursor.");
  client(kind);
  const project = realProject(cwd);
  const s = state(project, kind, home);
  if (command === "disconnect") {
    const r = configure(kind, launcher, project, { home, disconnect: true });
    log(r.changed ? "Saer disconnected for this project. Other servers and local reports were preserved." : "No Saer connection to remove.");
    return;
  }
  if (process.env.SAER_CI_TOKEN !== undefined) throw new Error("Connect your personal coding agent outside a CI job, using saer login.");
  if (s.entry && !s.managed && !s.shared) throw new Error("A custom Saer connection already exists. It was preserved. Review it in your agent settings.");
  if (command === "check" && !s.managed && !s.shared) throw new Error(`No managed connection yet. Run saer agent ${kind}.`);
  if (!installed()) {
    // Same wording and exit code as the full engine gives without premium access; a signed-in launcher with no
    // package still hears that the engine is missing.
    if (!require("../bin/account.js").readSession()?.token) throw new Error("Agent tools need you to sign in first. Run `saer login`; `saer scan` and `saer fix` work without an account.");
    throw new Error("Run saer login to install the verified engine first.");
  }
  log("Checking the local Saer connection...");
  const p = await probe(launcher, project, { onProgress: log });
  if (command === "check") {
    log(`Ready: ${p.tools} tools, active access and ${p.empty ? "a verified empty project" : "a fresh project scan"}. Your agent may need a new session to load configuration.`);
    for (const l of designSystemLines(project)) log(l);
    return;
  }
  const r = configure(kind, launcher, project, { home, shared });
  log(`${r.changed ? "Connected" : "Already connected"}: ${kind} · ${p.tools} tools · ${p.empty ? "no interface source yet" : "fresh local scan"}.`);
  if (p.empty) log("Your agent can start from this empty state. There are no existing components to reuse yet.");
  for (const l of designSystemLines(project)) log(l);
  log(`Saved in ${CLIENTS[kind]}. No sign-in credentials were copied.`);
  if (r.gitExcluded) log("The new connection file is excluded from local Git commits, so other worktrees will not have it. Use --shared for one you can commit.");
  if (r.shared) {
    log(`Commit ${CLIENTS[kind]} so every worktree and clone has it. It runs \`saer\` from PATH.`);
    if (r.gitIgnored) log(`Git still ignores ${CLIENTS[kind]} (see .gitignore or your global excludes): remove that rule or use git add -f.`);
    if (!(process.env.PATH || "").split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, "saer")))) log("`saer` is not on this shell's PATH: add it (" + (require("./mode.cjs").NPM_MODE ? "npm's global bin folder, see npm prefix -g" : "usually ~/.local/bin") + "), or your agent cannot start the server.");
  }
  log("Open a new agent session and approve Saer if asked. Ask it to inspect existing components and tokens, then check changes before finishing.");
}

module.exports = { agent, designSystemLines, configure, state, probe, entryFor, sharedEntry, hookScript, canonical, CLIENTS, TOOLS };
