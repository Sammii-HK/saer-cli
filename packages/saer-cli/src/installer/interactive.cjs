/**
 * The interactive workspace: `saer` in a terminal. Slash commands over the same access-controlled analysis coding
 * agents use (each answer comes from a local MCP tool call), plus scans, CI, reviewed fixes and account commands.
 * Rebuilt for 0.2.0-beta.4 from the beta.3 hosted launcher, with the rolling branch's first-run flow as `/init` and
 * its palette swatches in `/overview`.
 *
 * Every command runs the launcher itself in a child process (`node <launcher> …`), so the workspace behaves exactly
 * like the commands typed in a shell. Engine output is stripped of control characters and capped (100 lines, 4 MB).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { createInterface } = require("node:readline/promises");
const { spawn } = require("child_process");
const term = require("./term.cjs");
const { typed } = require("./commands.cjs");

const COMMANDS = {
  "/scan": "Scan this project · optional project folder",
  "/init": "First run: scan, connect agents, guard pull requests",
  "/overview": "See the system, coverage and top issues",
  "/tokens": "Explore tokens · /tokens colour brand",
  "/components": "Find reusable components · /components button",
  "/component": "Inspect one component · /component Button",
  "/recommend": "Find what fits your task · /recommend add a save dialog",
  "/check": "Check a file · /check src/App.tsx",
  "/changes": "Check changed lines and review token changes",
  "/ci": "Run a CI check · /ci main",
  "/report": "Open your latest local report",
  "/fix": "Preview the certain fixes, then approve",
  "/undo": "Review and restore a fix backup · /undo BACKUP_ID",
  "/cloud": "Review scan summaries and project history",
  "/preview": "Prepare a local summary for review",
  "/project": "Switch project folder",
  "/status": "Check your beta access",
  "/login": "Connect your account",
  "/update": "Get the latest engine",
  "/docs": "Read the everyday guide",
  "/agent": "Connect your coding agent",
  "/feedback": "Share feedback",
  "/bug": "Report a bug",
  "/help": "Browse commands",
  "/exit": "Back to your terminal",
};
/** The commands by what you are doing, for the welcome screen and /help. */
const GROUPS = [
  ["Discover", ["/scan", "/overview", "/init"]],
  ["Explore", ["/tokens", "/components", "/component"]],
  ["Build", ["/recommend"]],
  ["Verify", ["/check", "/changes", "/ci"]],
  ["Improve", ["/fix", "/undo", "/report"]],
  ["Project", ["/project", "/cloud", "/preview", "/agent"]],
  ["Account", ["/status", "/login", "/update"]],
  ["Help", ["/docs", "/feedback", "/bug", "/help", "/exit"]],
];
/** The same for someone who is not signed in: what works now first, then what an account adds. */
const FREE_GROUPS = [
  ["Discover", ["/scan", "/report"]],
  ["Improve", ["/fix", "/undo"]],
  ["Project", ["/project", "/update"]],
  ["Help", ["/docs", "/feedback", "/bug", "/help", "/exit"]],
  ["Account", ["/login", "/status", "/init", "/overview", "/tokens", "/components", "/component", "/recommend", "/check", "/changes", "/ci", "/cloud", "/preview", "/agent"]],
];
/** One line per command, grouped: the group name in the left column, the command in lime, then what it does. */
function commandRows(groups, short = false) {
  const rows = [];
  for (const [name, cmds] of groups) {
    cmds.forEach((c, i) => {
      const what = COMMANDS[c].split(" · ")[0];
      const example = short ? "" : (COMMANDS[c].split(" · ")[1] || "");
      rows.push({ group: i === 0 ? name : "", cmd: c, what, example });
    });
  }
  return rows;
}
const clean = (s) => String(s ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
const words = (s) => clean(s).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
const unquote = (s) => s.replace(/^(["'])([\s\S]*)\1$/, "$2");

/** One typed line -> what to do (`full`: the full engine is there, so /scan leaves the choice to `saer scan`, which says so when it is the free one): {args} (a launcher command), {tool, input}, {fix}, {url}, {report}, {project}, … */
function commandFor(line, { full = true } = {}) {
  const m = line.trim().match(/^(\/\S+)(?:\s+([\s\S]*))?$/);
  if (!m) return { error: "Start with a slash command. Tab completes commands; /help shows the menu." };
  const [, cmd, rest = ""] = m;
  if (cmd === "/scan" || cmd === "/free") {
    const target = unquote(rest);
    return target.startsWith("-") ? { error: "Enter a project folder, not flags. For advanced options use saer scan --help in your shell." }
      : { args: ["scan", ...(target ? [target] : []), ...(cmd === "/scan" && full ? [] : ["--free"])] };
  }
  if (cmd === "/project") return rest ? { project: unquote(rest) } : { error: "Use /project followed by a folder path. Your source files will not be changed." };
  if (cmd === "/ci") return rest ? { args: ["ci", "--base", rest] } : { error: "Choose the comparison branch or commit: /ci main. CI refreshes the full scan before checking changes." };
  if (cmd === "/tokens") {
    const [domain = "colour", ...query] = rest.split(/\s+/).filter(Boolean);
    return { tool: "saer_tokens", input: { domain, ...(query.length ? { query: query.join(" ") } : {}), limit: 10 } };
  }
  if (cmd === "/components") return { tool: "saer_components", input: { ...(rest ? { query: rest } : {}), limit: 8 } };
  if (cmd === "/component") return rest ? { tool: "saer_component", input: { name_or_ref: rest } } : { error: "Use /component Button or paste a component reference from /components." };
  if (cmd === "/recommend") return rest ? { tool: "saer_recommend", input: { task: rest, limit: 5 } } : { error: "Describe your UI task after /recommend. Saer matches local evidence; it does not generate code." };
  if (cmd === "/check") return rest ? { tool: "saer_check_file", input: { path: unquote(rest) } } : { error: "Use /check followed by a file path relative to the project." };
  if (cmd === "/agent") {
    if (!rest) return { agentMenu: true };
    return ["codex", "claude", "cursor"].includes(rest) ? { args: ["agent", rest] } : { error: "Choose /agent codex, /agent claude or /agent cursor." };
  }
  if (cmd === "/fix") {
    const file = unquote(rest);
    return file.startsWith("-") ? { error: "Use /fix or /fix path/to/style.css. This always previews before asking to apply." } : { fix: file ? { file } : {} };
  }
  if (cmd === "/undo") return /^[a-f0-9]{32}$/.test(rest) ? { fix: { restore: rest } } : { error: "Use /undo followed by the backup ID printed after a fix. You will review the reverse diff first." };
  if (rest) return { error: "This command does not take extra arguments. Use /help for examples." };
  if (cmd === "/init") return { init: true };
  if (cmd === "/preview") return { args: ["cloud", "preview"] };
  if (cmd === "/overview") return { tool: "saer_overview", input: {}, palette: true };
  if (cmd === "/changes") return { tool: "saer_check_changes", input: {} };
  if (cmd === "/report") return { report: true };
  const account = { "/status": ["whoami"], "/login": ["login"], "/update": ["update"], "/logout": ["logout"] }[cmd];
  if (account) return { args: account };
  const page = { "/cloud": "/cloud", "/docs": "/docs/everyday-use", "/feedback": "/feedback", "/bug": "/feedback?category=bug" }[cmd];
  if (page) return { url: "https://saer.app" + page };
  if (cmd === "/help") return { help: true };
  if (cmd === "/exit" || cmd === "/quit") return { exit: true };
  return { error: "Unknown command. Type /help or press Tab to find one." };
}

/** A rounded panel, wrapped to the terminal's width. */
function panel(title, body, columns = 80) {
  const width = Math.max(24, Math.min(96, columns - 4));
  const lines = [];
  for (const block of body) {
    for (const raw of clean(block).split("\n")) {
      const chars = Array.from(raw || " ");
      while (chars.length) lines.push(chars.splice(0, width - 4).join(""));
    }
  }
  const rule = "─".repeat(width - 2);
  return ["╭" + rule + "╮", ...[title, "", ...lines].map((l) => "│ " + Array.from(clean(l)).slice(0, width - 4).join("").padEnd(width - 4) + " │"), "╰" + rule + "╯"].join("\n");
}

const relPath = (s) => typeof s === "string" && s && !s.startsWith("/") && !s.includes("\\") && !s.split("/").some((p) => p === ".." || !p) && !/[\x00-\x1f\x7f]/.test(s);
const short = (s) => {
  const v = clean(s).replace(/[\r\n\t]+/g, " ");
  return v.length > 200 ? v.slice(0, 199) + "…" : v;
};

/** The token-change advisory (`tokenImpact`) as bounded terminal lines. */
function tokenReviewLines(result) {
  const t = result?.tokenImpact;
  if (!t || !Array.isArray(t.changes)) return [];
  const changes = t.changes.filter((c) => c && relPath(c.file) && typeof c.name === "string");
  if (!changes.length && t.status !== "PARTIAL") return [];
  const out = [`TOKEN CHANGES TO REVIEW · advisory · coverage ${short(t.status || "unknown")}`,
    "Observed CSS references only. Runtime, cascade and fallback effects are unknown.",
    "Unchanged consumers were not re-judged; CI exit policy is unchanged."];
  for (const c of changes.slice(0, 3)) {
    const line = c.after?.[0]?.line || c.before?.[0]?.line;
    out.push("", `${short(c.name)} · ${short(c.change || "declaration changed")}`, `  Definition: ${short(c.file)}${Number.isSafeInteger(line) && line > 0 ? ":" + line : ""}`);
    const n = c.consumers?.referencesObserved;
    out.push(`  ${Number.isSafeInteger(n) && n >= 0 ? n : "Unknown number of"} literal CSS reference${n === 1 ? "" : "s"} observed${n === 0 ? "; this does not establish zero impact" : ""}.`);
    const all = Array.isArray(c.consumers?.locations) ? c.consumers.locations : [];
    const locs = all.filter((l) => l && relPath(l.file));
    for (const l of locs.slice(0, 3)) {
      const via = Array.isArray(l.via) ? l.via.slice(0, 3).map((v) => short(v).slice(0, 80)) : [];
      out.push(`  ↳ ${short(l.file)}:${Number.isSafeInteger(l.line) && l.line > 0 ? l.line : "?"}${via.length > 1 ? " via " + via.join(" → ") : ""}${(l.via?.length || 0) > 3 ? " → … (longer alias chain)" : ""}`);
    }
    if (c.consumers?.locationsTruncated || locs.length > 3 || locs.length < all.length) out.push("  More locations are omitted from this bounded view.");
    if (c.consumers?.aliasDepthLimited) out.push("  Alias tracing reached its depth limit.");
  }
  if (changes.length > 3 || t.changesTruncated) out.push("", "More declaration changes are omitted from this bounded view.");
  const limits = Array.isArray(t.notChecked) ? t.notChecked : [];
  for (const l of limits.slice(0, 3)) out.push("  Limit: " + (relPath(l.file) ? short(l.file) + ": " : "") + short(l.reason || "context not checked"));
  if (limits.length > 3 || t.notCheckedTruncated) out.push("  More coverage limits are omitted from this view.");
  if (t.status === "PARTIAL") out.push("This is partial context, not a complete impact check.");
  out.push("", "Next: inspect the cited files, then run affected component/page tests or visual checks.");
  return out.map(clean);
}

/** A tool's structured answer -> readable lines (overview, token and component lists, or a capped tree).
 *  Lines are strings, or {text, kind} where kind is "heading" or "name" (term.cjs paints by role). */
function formatResult(r) {
  const L = term.label;
  const PROBLEM = /(drift|fail|duplicate|conflict|unresolved|offscale|off_scale|dead|overridden|unused|below|without)/i;
  const counts = (c) => Object.entries(c || {}).map(([k, v]) => `${L(k)}: ${v ?? "unknown"}`).join(" \u00B7 ");
  if (Array.isArray(r.domains)) {
    const out = [`Status ${r.status} \u00B7 snapshot ${r.scan?.freshness?.state || "UNKNOWN"} \u00B7 saer ${r.scan?.saerVersion || "unknown version"}`, ""];
    if (r.guidance) {
      out.push({ text: "Your next move", kind: "heading" }, { text: clean(r.guidance.title), kind: "name" }, clean(r.guidance.statement));
      for (const a of (r.guidance.nextActions || []).slice(0, 3)) out.push("  \u21B3 " + clean(a.title) + " \u00B7 " + clean(a.next));
      if (r.guidance.proposal?.path) out.push("  Review in /report \u00B7 " + clean(r.guidance.proposal.path) + " \u00B7 nothing applied");
      out.push("");
    }
    out.push({ text: "Foundations", kind: "heading" });
    const clear = [];
    for (const d of r.domains) {
      const issues = (d.topIssues || []).slice(0, 2);
      const problems = Object.entries(d.counts || {}).some(([k, v]) => PROBLEM.test(k) && Number(v) > 0);
      if (!problems && !issues.length && /COMPLETED|OK/.test(String(d.status))) {
        clear.push(L(d.domain));
        continue;
      }
      out.push({ text: `  ${L(d.domain)}  ${d.status}`, kind: "row" }, "    " + counts(d.counts));
      for (const issue of issues) out.push("    \u21B3 " + clean(issue));
    }
    if (clear.length) out.push(`  No drift in ${clear.join(", ")}: COMPLETED`);
    for (const key of ["components", "accessibility"]) {
      const sct = r[key] || {};
      out.push("", { text: `${L(key)}  ${sct.status || "UNKNOWN"}`, kind: "heading" });
      if (sct.counts) out.push("  " + counts(sct.counts));
      for (const issue of (sct.topIssues || []).slice(0, 3)) out.push("  \u21B3 " + clean(issue));
      if (sct.statement) out.push("  " + clean(sct.statement));
    }
    const drift = r.domains.find((d) => (d.counts?.exactDrift || 0) > 0);
    out.push("", { text: "Next step", kind: "heading" }, r.scan?.freshness?.state !== "FRESH" ? "Refresh this snapshot with /scan before deciding what to change."
      : drift ? `Start with /tokens ${drift.domain}, then inspect the cited file and token before changing it.`
        : "Use /recommend with your next UI task. Inspect /component before reuse; run /changes before finishing.");
    return out.map((l) => (typeof l === "string" ? clean(l) : l));
  }
  if (Array.isArray(r.tokens) || Array.isArray(r.components)) {
    const isTokens = Array.isArray(r.tokens);
    const items = isTokens ? r.tokens : r.components;
    const out = [`Status ${r.status} \u00B7 showing ${items.length} of ${r.total ?? items.length}`];
    if (r.message) out.push(clean(r.message));
    const flag = (f) => clean(f).replace(/_/g, " ").replace(/:/g, ": ");
    /** "  Label         value": labels in one column so the values line up. */
    const kv = (k, v) => "  " + k.padEnd(Math.max(k.length + 2, 14)) + v;
    for (const it of items) {
      out.push("", { text: clean(it.name || it.component || it.ref || "Unnamed evidence"), kind: "name" });
      if (isTokens) {
        const use = it.use || {};
        if (use.cssVariable) out.push(kv("CSS variable", clean(use.cssVariable)));
        if (use.classes?.length) out.push(kv("Classes", use.classes.map(clean).join(" \u00B7 ")));
        for (const [mode, value] of Object.entries(it.values || {})) out.push(kv(L(clean(mode)), value == null ? "UNKNOWN" : clean(value)));
        if (it.epistemicState) out.push(kv("Evidence", clean(it.epistemicState)));
      } else {
        out.push(kv("Source", clean(it.at || it.ref || "unknown")));
        out.push(kv("Uses", `${it.uses ?? "unknown"} \u00B7 ${clean(it.standing || it.match || "inspect before reuse")}`));
        if (it.import) out.push(kv("Import", clean(it.import)));
        if (it.choice) out.push(kv("Role", clean(it.choice)));
      }
      for (const f of [...(it.flags || []), ...(it.caveats || [])]) out.push(kv("Review", flag(f)));
    }
    for (const k of ["note", "constraintNote", "excludedRequests", "assumptions", "evidence"]) {
      if (r[k]) out.push("", L(k) + ": " + (typeof r[k] === "string" ? clean(r[k]) : JSON.stringify(r[k])));
    }
    return out.map((l) => (typeof l === "string" ? clean(l) : l));
  }
  const out = [];
  const review = tokenReviewLines(r);
  if (review.length) {
    out.push(...(r.status === "NO_CHANGES" ? ["Changed-line policy: no eligible added or changed lines.", "CSS token context still needs review."]
      : [`Changed-line result: ${short(r.verdict || r.status || "unknown")}`]), "", ...review, "", "CHANGED-LINE DETAILS");
    r = { ...r };
    delete r.tokenImpact;
    if (r.status === "NO_CHANGES") {
      delete r.status;
      delete r.message;
    }
  }
  const walk = (value, depth, key) => {
    if (out.length >= 100 || value == null) return;
    const indent = "  ".repeat(depth);
    if (typeof value !== "object") {
      out.push(indent + (key ? words(key) + ": " : "• ") + clean(value));
      return;
    }
    if (key) out.push(indent + words(key));
    if (depth >= 4) {
      out.push(indent + "  More detail available in /report or /component.");
      return;
    }
    let entries = Array.isArray(value) ? value.slice(0, 8).map((v, i) => [String(i + 1), v]) : Object.entries(value);
    if (depth === 0 && value.name) {
      const order = ["status", "name", "at", "fit", "requiredProps", "dataFrom", "propsNotes", "flags", "props", "variants", "examples"];
      entries = entries.sort((a, b) => (order.includes(a[0]) ? order.indexOf(a[0]) : 99) - (order.includes(b[0]) ? order.indexOf(b[0]) : 99));
    }
    for (const [k, v] of entries) walk(v, depth + 1, k);
    if (Array.isArray(value) && value.length > 8 && out.length < 100) out.push(indent + `  … ${value.length - 8} more. Narrow the query or open /report.`);
  };
  walk(r, 0, "");
  return out.length >= 100 ? [...out.slice(0, 100), "View capped at 100 lines. Narrow the query or open /report for the full evidence."] : out;
}

/**
 * Runs `node <launcher> …args` and resolves {status, stdout, stderr, interrupted}; output over `maxBytes` or a timeout stops it.
 * With `forwardSignals` a Ctrl-C, SIGTERM or closed terminal is passed on and named in `interrupted`. `stop(child, signal)` says how
 * the child is stopped (default: the signal is sent to it).
 */
function run(launcher, args, { input, cwd = process.cwd(), capture = false, onProgress, env, timeoutMs = 300 * 1000, forwardSignals = false, inherit = false, maxBytes = 4 * 1024 * 1024, stop = (child, signal) => child.kill(signal) } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [launcher, ...args], {
      cwd, env: { ...process.env, ...env }, stdio: inherit ? "inherit" : ["pipe", "pipe", "pipe"], shell: false,
      detached: forwardSignals && process.platform !== "win32",
    });
    let interrupted = null;
    const end = (sig) => {
      try {
        stop(child, sig);
      } catch {
        /* gone */
      }
    };
    const forwarded = [];
    if (forwardSignals) {
      for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
        const h = () => {
          interrupted = interrupted || sig;
          end(sig);
        };
        process.on(sig, h);
        forwarded.push([sig, h]);
      }
    }
    const release = () => {
      for (const [sig, h] of forwarded) process.removeListener(sig, h);
    };
    if (inherit) {
      child.on("error", (e) => { release(); resolve({ status: 1, stdout: "", stderr: clean(e.message) }); });
      child.on("close", (code) => { release(); resolve({ status: code ?? 1, stdout: "", stderr: "", interrupted }); });
      return;
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    let stdout = "";
    let stderr = "";
    let total = 0;
    let overflow = false;
    const take = (chunk, isErr) => {
      total += chunk.length;
      if (total > maxBytes) {
        overflow = true;
        end("SIGTERM");
        return;
      }
      if (isErr) stderr += chunk;
      else stdout += chunk;
      if (!capture && onProgress) onProgress(chunk);
    };
    child.stdout.on("data", (c) => take(c, false));
    child.stderr.on("data", (c) => take(c, true));
    const timer = setTimeout(() => end("SIGTERM"), timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      release();
      resolve({ status: 1, stdout, stderr: clean(e.message) });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      release();
      resolve({ status: code ?? 1, stdout, stderr: overflow ? "The answer exceeded the display limit; narrow your query." : signal ? "The operation was interrupted or timed out. No clean verdict was produced." : stderr, interrupted });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input || "");
  });
}

/** One MCP tool call through `node <launcher> mcp <project>` -> its structuredContent. */
async function callTool(launcher, name, input, project) {
  const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }) + "\n";
  const r = await run(launcher, ["mcp", project], { input: request, cwd: project, capture: true });
  if (r.status !== 0) throw new Error(r.stderr || "Could not complete analysis. Run /scan and try again.");
  const reply = r.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 1);
  if (reply?.error) throw new Error(reply.error.message);
  if (!reply?.result?.structuredContent) throw new Error("The analysis returned no readable result. Use /bug if this continues.");
  return reply.result.structuredContent;
}

/** The palette as colour swatches (truecolour, else 256 colours; nothing without colour). */
function paletteLines(palette, colour) {
  if (!colour || !Array.isArray(palette) || !palette.length) return [];
  const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.replace("#", "").slice(i, i + 2), 16));
  const truecolour = /truecolor|24bit/i.test(process.env.COLORTERM || "") || ["iTerm.app", "vscode", "WezTerm", "ghostty", "Hyper", "tmux"].includes(process.env.TERM_PROGRAM || "");
  const to256 = ([r, g, b]) => {
    if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) return r < 8 ? 16 : r > 248 ? 231 : Math.round(((r - 8) / 247) * 24) + 232;
    const q = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40));
    return 16 + 36 * q(r) + 6 * q(g) + q(b);
  };
  const swatch = (hex) => `\x1b[${truecolour ? "48;2;" + rgb(hex).join(";") : "48;5;" + to256(rgb(hex))}m   \x1b[49m`;
  const valid = palette.filter((p) => /^#[0-9a-f]{6}$/i.test(p.hex || "")).slice(0, 24);
  if (!valid.length) return [];
  return ["  " + valid.map((p) => swatch(p.hex)).join(" "), "  " + valid.slice(0, 6).map((p) => `${String(p.name).replace(/^--/, "")} ${p.hex}`).join(" · ") + (valid.length > 6 ? ` · +${valid.length - 6}` : "")];
}

function openUrl(target) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? null : "xdg-open";
  if (!opener) return Promise.resolve(false);
  return new Promise((resolve) => {
    const child = spawn(opener, [target], { stdio: "ignore", shell: false });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  });
}

async function interactive(launcher, { hasFullEngine = () => true } = {}) {
  const ci = String(process.env.CI ?? "").trim().toLowerCase();
  if (!process.stdin.isTTY || !process.stdout.isTTY || !["", "0", "false"].includes(ci)) {
    console.log(require("./commands.cjs").start());
    return;
  }
  const colour = !process.env.NO_COLOR && process.env.TERM !== "dumb";
  const p = term.palette(colour);
  const green = p.lime;
  const grey = p.dim;
  const columns = () => process.stdout.columns || 80;
  let project = process.cwd();
  const show = (title, body, tone = "lime") => console.log(term.section(title, body, { columns: columns(), p, tone }));
  const home = () => project.replace(require("os").homedir(), "~");
  /** The command table: group, command, what it does (and an example on /help). */
  const table = (rows) => {
    const narrow = columns() < 72;
    return rows.map((r) => ({
      raw: narrow
        ? `  ${p.lime(r.cmd.padEnd(13))}${r.what}`
        : `  ${p.lavender(r.group.padEnd(10))}${p.lime(r.cmd.padEnd(13))}${r.what}${r.example ? p.dim("  " + r.example) : ""}`,
    }));
  };
  function welcome() {
    const scanned = fs.existsSync(path.join(project, ".saer/system.json"));
    const full = hasFullEngine();
    const state = full ? (scanned ? `${p.lime("\u25CF")} Scanned \u00B7 start with ${p.lime("/overview")}` : `${p.lavender("\u25CB")} Not scanned yet \u00B7 run ${p.lime("/scan")}, or ${p.lime("/init")} for guided setup`)
      : fs.existsSync(path.join(project, ".saer/report.html")) ? `${p.lime("\u25CF")} Scanned \u00B7 ${p.lime("/report")} opens it, ${p.lime("/fix")} previews fixes`
        : `${p.lavender("\u25CB")} Not scanned yet \u00B7 run ${p.lime("/scan")}`;
    console.log([
      "",
      `  ${require("./brand.cjs").wordmark(process.stdout)}  ${p.dim("your design system, understood")}`,
      "",
      `  ${p.dim("Project".padEnd(10))}${p.bold(home())}`,
      `  ${p.dim("Scan".padEnd(10))}${state}`,
      "",
      ...table(commandRows(full ? GROUPS.slice(0, 5).map(([g, c]) => [g, c.filter((x) => !["/init", "/ci", "/report"].includes(x))])
        : [["Discover", ["/scan", "/report"]], ["Improve", ["/fix", "/undo"]], ["Go deeper", ["/login", "/docs"]]], true)).map((r) => r.raw),
      "",
      p.dim(columns() < 72 ? "  Tab completes \u00B7 /help \u00B7 /exit" : `  Tab completes \u00B7 \u2191 history \u00B7 ${"/help"} every command \u00B7 ${"/exit"} leave`),
      p.dim(`  ${full ? "Local analysis. No model credits." : "No account needed."} Your code stays on your Mac.`),
      "",
    ].join("\n"));
  }
  welcome();
  const rl = createInterface({
    input: process.stdin, output: process.stdout, historySize: 100,
    completer: (line) => {
      const all = Object.keys(COMMANDS);
      const hits = all.filter((c) => c.startsWith(line));
      return [hits.length ? hits : all, line];
    },
  });
  let closed = false;
  rl.on("close", () => {
    closed = true;
  });
  try {
    while (!closed) {
      let line;
      try {
        line = await rl.question(`${green("saer")} ${grey(path.basename(project))} ${green("\u203A")} `);
      } catch (error) {
        if (closed) break;
        throw error;
      }
      if (!line.trim()) continue;
      const c = commandFor(line, { full: hasFullEngine() });
      if (c.exit) break;
      if (c.error) {
        show("Let’s try that again", [c.error], "red");
        continue;
      }
      if (c.help) {
        show("Every command", [...table(commandRows(hasFullEngine() ? GROUPS : FREE_GROUPS)), "", ...(hasFullEngine() ? [] : [{ text: "From /status down, commands need an account: /login.", kind: "hint" }]), { text: "Tab completes a command. Add a folder, file or question after it where the example shows one.", kind: "hint" }]);
        continue;
      }
      if (c.agentMenu) {
        show("Connect your coding agent", ["Choose /agent codex, /agent claude or /agent cursor.", "Saer checks access and refreshes the local scan if needed, then saves a project connection.", "Open a new agent session once and approve Saer if asked. No credentials are copied."]);
        continue;
      }
      if (c.project) {
        try {
          const next = fs.realpathSync(path.resolve(project, c.project));
          if (!fs.statSync(next).isDirectory()) throw new Error();
          project = next;
          welcome();
        } catch {
          show("Could not switch project", ["That folder does not exist or cannot be opened."]);
        }
        continue;
      }
      rl.pause();
      if (c.init) {
        await run(launcher, ["init", project], { cwd: project, inherit: true, env: { SAER_COMMAND: typed() }, timeoutMs: 1800 * 1000 });
        if (!closed) rl.resume();
        continue;
      }
      let frame = 0;
      const frames = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
      const started = Date.now();
      const spinner = setInterval(() => process.stdout.write("\r  " + green(frames[frame++ % frames.length]) + " " + grey(`${c.tool ? "Reading your project" : "Working"} \u00B7 ${Math.floor((Date.now() - started) / 1000)}s`) + "\x1b[K"), 80);
      const stopSpinner = () => {
        clearInterval(spinner);
        process.stdout.write("\r\x1b[K");
      };
      try {
        if (c.fix) {
          const fix = require("./fix.cjs");
          const args = ["fix", "--json", "--text", colour ? "colour" : "plain", ...(c.fix.file ? ["--file", c.fix.file] : []), ...(c.fix.restore ? ["--restore", c.fix.restore] : [])];
          const long = { cwd: project, capture: true, timeoutMs: 900 * 1000, maxBytes: 256 * 1024 * 1024, env: { COLUMNS: String(columns()), SAER_COMMAND: typed(), SAER_STDOUT_TTY: "1" } };
          const r = await run(launcher, args, long);
          let data;
          try {
            data = JSON.parse(r.stdout);
          } catch {
            throw new Error(r.stderr || "No complete fix preview was returned. No apply request was made.");
          }
          stopSpinner();
          if (Array.isArray(data.text)) console.log(fix.lines(data).join("\n") + "\n");
          else {
            show("Review your changes", fix.lines({ ...data, diff: undefined }));
            if (data.diff) console.log(clean(data.diff));
          }
          if (r.stderr.trim()) console.log(grey(clean(r.stderr).trim()) + "\n");
          // the run itself had no terminal to say this in, so the first time it is said, and counted, here
          const count = (done) => done.edition === "free" && require("./telemetry.cjs").afterFix(done);
          if (r.status === 0) count(data);
          if (r.status === 0 && ["PREVIEW", "RESTORE_PREVIEW"].includes(data.status) && /^[a-f0-9]{64}$/.test(data.reviewedSHA) && data.sourceWritten === false && data.counts?.edits > 0) {
            rl.resume();
            let answer;
            try {
              const every = Array.isArray(data.text) && data.diff ? ", or d for every changed line" : "";
              const question = green(`${c.fix.restore ? "Restore" : "Apply"} exactly these changes? [y/N${every}] `);
              while (/^d(?:iff)?$/i.test((answer = await rl.question(question)).trim()) && every) console.log(clean(data.diff));
            } finally {
              rl.pause();
            }
            if (!/^y(?:es)?$/i.test(answer?.trim() || "")) show("Left as-is", ["No source changes were requested."]);
            else {
              console.log(grey("Applying the reviewed changes, then rescanning. Large projects can take a few minutes."));
              const applied = await run(launcher, [...args, "--apply", "--reviewed", data.reviewedSHA], long);
              let result;
              try {
                result = JSON.parse(applied.stdout);
              } catch {
                throw new Error("No complete apply result was returned. Inspect the source and backups before retrying; do not assume it was unchanged.");
              }
              if (Array.isArray(result.text)) console.log(fix.lines(result).join("\n") + "\n");
              else show(applied.status === 0 ? "Changes complete" : "Check the result before continuing", fix.lines(result));
              if (applied.status === 0) count(result);
              if (applied.status === 0) console.log(grey(`Next: inspect your UI, run its build and tests, then ${hasFullEngine() ? "/changes" : "/scan"}.`
                + (!c.fix.restore && /^[a-f0-9]{32}$/.test(result.backupId) ? ` To take these changes back: /undo ${result.backupId}` : "")));
            }
          }
        } else if (c.url || c.report) {
          const target = c.url || path.join(project, ".saer/report.html");
          if (c.report && !fs.existsSync(target)) throw new Error("No report in this project yet. Run /scan first.");
          stopSpinner();
          const opened = await openUrl(target);
          show(opened ? "Opened for you" : "Open this page", [target]);
        } else if (c.tool) {
          const result = await callTool(launcher, c.tool, c.input, project);
          let swatches = [];
          if (c.palette && result.status === "OK") {
            const s = await run(launcher, ["summary", project], { cwd: project, capture: true, timeoutMs: 120 * 1000 });
            try {
              swatches = paletteLines(JSON.parse(s.stdout).palette, colour);
            } catch {
              swatches = [];
            }
          }
          stopSpinner();
          show(term.label(c.tool.replace("saer_", "")), formatResult(result));
          if (swatches.length) console.log(swatches.join("\n") + "\n");
          console.log(term.paint("  Next: /component Name for evidence \u00B7 /changes before you finish \u00B7 /report for the full report", p, "hint") + "\n");
        } else {
          const args = [...c.args];
          if (args[0] === "scan" && !args[1]?.match(/^[^-]/)) args.splice(1, 0, project);
          if (args[0] === "scan") args.push("--no-open");
          // the free scan draws its own live progress and first screen, at this terminal's width and in colour
          const drawsItself = args[0] === "scan" && args.includes("--free");
          if (drawsItself) stopSpinner();
          const r = await run(launcher, args, { cwd: project, capture: true, inherit: drawsItself, env: { SAER_COMMAND: typed() } });
          stopSpinner();
          if (!drawsItself) show(r.status === 0 ? "Done" : "Could not complete that", [r.stdout, r.stderr].filter(Boolean), r.status === 0 ? "lime" : "red");
          if (args[0] === "scan" && r.status === 0 && args[1]) {
            try {
              project = fs.realpathSync(path.resolve(project, args[1]));
            } catch {
              /* keep the current project */
            }
          }
          if (args[0] === "scan" && r.status === 0) {
            console.log(term.paint(args.includes("--free") || /this is the free scan/.test(r.stderr) ? "  Next: /report opens the report \u00B7 /fix previews the certain fixes" : "  Next: /overview \u00B7 /tokens colour \u00B7 /recommend your task \u00B7 /report", p, "hint") + "\n");
          }
        }
      } catch (error) {
        stopSpinner();
        show("Needs your attention", [error.message, "Use /docs for help or /bug to report this."], "red");
      } finally {
        clearInterval(spinner);
        if (!closed) rl.resume();
      }
    }
  } finally {
    rl.close();
  }
  console.log(grey(`\nYour work stays here. Run ${typed()} whenever you want to return.\n`));
}

module.exports = { interactive, commandFor, COMMANDS, GROUPS, panel, formatResult, tokenReviewLines, callTool, run, paletteLines };
