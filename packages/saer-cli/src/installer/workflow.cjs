/**
 * `saer ci` through the launcher, and `saer ci connect`.
 *
 * `saer ci` (what the GitHub workflow template runs): a full scan first, as its own step, so approved cloud history
 * follows the scan exactly as in beta.3; then the check itself (the package's `saer ci --no-scan`, engine/guard_cli.py),
 * which reports the cloud history state in its JSON and job summary; then, for a completed check, the optional
 * `ci_check_completed` usage event. Exit codes are the check's: 0 pass, 1 fail, 2 could not complete.
 *
 * `saer ci connect`: creates a CI runner key for this repository's Saer cloud project through the site's project API
 * and stores it as the repository's SAER_CI_TOKEN Actions secret with the GitHub CLI, piped on stdin, so the key is
 * never shown, pasted or written to disk.
 */
"use strict";

const { spawnSync } = require("child_process");
const account = require("../bin/account.js");
const usage = require("./usage.cjs");
const { PLATFORM_MESSAGE } = require("./mode.cjs");

const VALUE_FLAGS = new Set(["--base", "--format", "--sarif", "--markdown", "--config", "--fail-on", "--output", "--max-files", "--history"]);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** The project folder and --output from `saer ci` arguments. */
function location(args) {
  let project = ".";
  let output = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--output") output = args[++i];
    else if (a.startsWith("--output=")) output = a.slice(9);
    else if (a === "--files") while (args[i + 1] && !args[i + 1].startsWith("-")) i++;
    else if (VALUE_FLAGS.has(a)) i++;
    else if (!a.startsWith("-")) project = a;
  }
  return { project, output };
}

function cloudState(stderr) {
  if (stderr.includes("Cloud history updated automatically.")) return "synced";
  if (stderr.includes("Cloud sync is pending:")) return "pending";
  return "off-or-unchanged";
}

const wantsJson = (args) => args.includes("--json") || args.includes("--format=json") || (args.includes("--format") && args[args.indexOf("--format") + 1] === "json");

function fail(args, message, { reason, bare } = {}) {
  const base = args.includes("--base") ? args[args.indexOf("--base") + 1] : "";
  if (wantsJson(args)) console.log(JSON.stringify({ status: "CI_FAILED", ...(reason ? { reason } : {}), message, ci: { exitCode: 2 } }));
  else {
    if (args.includes("--github") || process.env.GITHUB_ACTIONS === "true") {
      try {
        require("./github.cjs").emitFailure(message, base);
      } catch {
        console.error("Saer could not write the GitHub summary.");
      }
    }
    console.error(require("./commands.cjs").say(bare ? message : "Saer CI could not check this change: " + message));
  }
  return 2;
}

/** `launcher` runs the scan (so the launcher's cloud history step follows it); `packageLauncher` (the installed full
 * package's bin/saer.js) runs the check itself. */
async function ci(launcher, args, { cwd = process.cwd(), packageLauncher } = {}) {
  if (args[0] === "connect") return connect(args.slice(1), { cwd });
  if (process.platform !== "darwin" || process.arch !== "arm64") return fail(args, `Nothing was checked. ${PLATFORM_MESSAGE}`, { reason: "PLATFORM", bare: true });
  // Nobody is signed in (and this is not a CI job with a runner key): say that, not that files changed.
  if (!packageLauncher && process.env.SAER_CI_TOKEN === undefined && !account.readSession()?.token) {
    return fail(args, "Nothing was checked, so this is not a pass. saer ci needs an account, and nobody is signed in here. On your own machine, run saer login. In a CI job, set SAER_CI_TOKEN: saer ci connect creates it.", { reason: "SIGN_IN_REQUIRED", bare: true });
  }
  if (!packageLauncher) return fail(args, "Saer is not installed or its files changed. Run saer login (or saer update with SAER_CI_TOKEN in CI) to install a verified package.");
  const { run } = require("./interactive.cjs");
  const direct = args.some((a) => ["--help", "-h", "--history", "--no-scan"].includes(a) || a.startsWith("--history="));
  let cloudSync = "off-or-unchanged";
  if (!direct) {
    const { project, output } = location(args);
    // On your own machine an unchanged project keeps its scan; a CI job always scans, so cloud history follows it.
    const reuse = process.env.SAER_CI_TOKEN === undefined && !args.includes("--rescan") ? ["--if-changed"] : [];
    const scan = await run(launcher, ["scan", project, "--full", "--json", "--no-open", ...reuse, ...(output ? ["--output", output] : [])],
      { cwd, capture: true, env: { SAER_SCAN_SOURCE: "ci" }, timeoutMs: 1800 * 1000 });
    if (scan.status !== 0 && scan.status !== 2) {
      const reason = (scan.stderr || "").trim().split("\n").filter((l) => l && !/^Cloud sync is pending/.test(l)).pop() ||
        "CI requires the signed-in beta installation, network access and a supported Mac.";
      return fail(args, "Full scan could not complete. " + reason);
    }
    cloudSync = cloudState(scan.stderr || "");
    if (cloudSync === "pending") console.error("Cloud sync is pending. Local CI findings are still authoritative.");
  }
  const r = await run(packageLauncher, ["ci", ...args, ...(direct ? [] : ["--no-scan"])],
    { cwd, inherit: true, env: { SAER_CI_CLOUD_SYNC: cloudSync }, timeoutMs: 1800 * 1000 });
  if (!direct && (r.status === 0 || r.status === 1)) await usage.record("ci_check_completed");
  return r.status;
}

// ---------------------------------------------------------------------------------------------------------------
// saer ci connect
// ---------------------------------------------------------------------------------------------------------------

const CONNECT_HELP = `saer ci connect [--project PROJECT_ID] [--repo OWNER/NAME] [--history] [--yes]

Creates a CI runner key for this repository's Saer cloud project and stores it as the repository's SAER_CI_TOKEN
Actions secret with the GitHub CLI (gh). The key is piped straight to gh: it is never shown, pasted or saved.

  --project ID    The cloud project (default: the project named owner/name, else the one project named after the
                  repository, else a new project named owner/name; the same choice saer.app/cloud makes)
  --repo O/N      The GitHub repository (default: the one gh finds for this folder)
  --history       Also save each CI run's approved summary counts to cloud history (off unless you ask)
  --yes           Do not ask for confirmation (required without a terminal)

Needs your personal sign-in (saer login) and gh signed in with access to the repository's secrets.`;

// --- the same rules as saer.app's connect flow (packages/saer-web/lib/ci-connect.ts), so the two never disagree ---
const NAME_LIMIT = 80;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_NAME = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_HOSTS = ["github.com", "www.github.com"];

/** owner/name, a github.com address (https, http, bare or SSH) or a deeper page of it -> {owner, name, fullName}. */
function parseRepository(input) {
  const raw = String(input ?? "").trim();
  if (!raw || /\s/.test(raw)) return null;
  let path;
  const ssh = raw.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/](.+)$/i);
  if (ssh) {
    if (!GITHUB_HOSTS.includes(ssh[1].toLowerCase())) return null;
    path = ssh[2];
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^(?:www\.)?github\.com(?:[/:]|$)/i.test(raw) || /^[^/]+\.[a-z]{2,}\//i.test(raw)) {
    let url;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw);
    } catch {
      return null;
    }
    if (!GITHUB_HOSTS.includes(url.hostname.toLowerCase())) return null;
    path = url.pathname;
  } else {
    const parts = raw.replace(/^\/+|\/+$/g, "").split("/");
    if (parts.length !== 2) return null;
    path = parts.join("/");
  }
  const [owner = "", rawName = ""] = path.replace(/^\/+/, "").split("/");
  const name = rawName.replace(/\.git$/i, "");
  if (!OWNER.test(owner) || !REPO_NAME.test(name) || name === "." || name === "..") return null;
  return { owner, name, fullName: `${owner}/${name}` };
}

const projectNameFor = (repo) => repo.fullName.slice(0, NAME_LIMIT);

/** The repository's existing project: named owner/name (or its GitHub address), ignoring case; failing that, the one
 * project named after the repository alone. Two projects with the bare name are ambiguous, so neither is chosen. */
function matchProject(projects, repo) {
  const full = repo.fullName.toLowerCase();
  const short = projectNameFor(repo).toLowerCase();
  const exact = projects.find((p) => {
    const name = String(p.name || "").trim().toLowerCase();
    if (name === full || name === short) return true;
    const parsed = parseRepository(p.name);
    return Boolean(parsed) && parsed.fullName.toLowerCase() === full;
  });
  if (exact) return { project: exact, by: "repository" };
  const named = projects.filter((p) => String(p.name || "").trim().toLowerCase() === repo.name.toLowerCase());
  return named.length === 1 ? { project: named[0], by: "name" } : null;
}

const shortDate = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

/** "GitHub Actions: acme/website, 12 Nov 2026", within the 80-character label limit with the date kept. */
function keyLabel(repo, date) {
  const prefix = "GitHub Actions: ", suffix = `, ${shortDate(date)}`;
  const room = NAME_LIMIT - prefix.length - suffix.length;
  const name = repo.fullName.length > room ? repo.fullName.slice(0, room - 1) + "…" : repo.fullName;
  return prefix + name + suffix;
}

function gh(args, { input, cwd } = {}) {
  return spawnSync("gh", args, { cwd, input, encoding: "utf8", env: { ...process.env, GH_PROMPT_DISABLED: "1" }, timeout: 60000, maxBuffer: 1024 * 1024 });
}

async function api(route, token, body) {
  let r;
  try {
    r = await fetch(account.origin() + route, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Could not reach saer.app. Check your connection; no key was created.");
  }
  let data = {};
  try {
    data = await r.json();
  } catch {
    data = {};
  }
  return { ok: r.ok, status: r.status, data };
}

const KEY_ERRORS = {
  ci_terms_required: "CI keys need the current beta terms. Accept them at saer.app/beta, then retry.",
  token_limit: "This project already has five active keys. Revoke one at saer.app/cloud, then retry.",
  project_limit: "Your account already has ten cloud projects. Pass --project with an existing one.",
  active_access_required: "Your premium access has ended. Review it at saer.app/beta.",
  premium_access_required: "Your premium access has ended or was revoked. CI and cloud history need Pro: saer.app/billing. No key was created.",
  project_not_found: "That cloud project is not available to your account.",
  sign_in_required: "Your sign-in has expired. Run saer login, then retry.",
};

async function connect(args, { cwd = process.cwd(), log = console.log } = {}) {
  if (args.includes("--help") || args.includes("-h")) {
    log(CONNECT_HELP);
    return 0;
  }
  const opts = { project: null, repo: null, history: false, yes: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--project" && args[i + 1]) opts.project = args[++i];
    else if (args[i] === "--repo" && args[i + 1]) opts.repo = args[++i];
    else if (args[i] === "--history") opts.history = true;   // data sharing is opt-in, never on by default
    else if (args[i] === "--no-history") opts.history = false;
    else if (args[i] === "--yes") opts.yes = true;
    else {
      console.error("saer ci connect: unknown option " + args[i] + "\n\n" + CONNECT_HELP);
      return 2;
    }
  }
  try {
    if (process.env.SAER_CI_TOKEN !== undefined) throw new Error("Run saer ci connect on your own machine with your personal sign-in, not inside a CI job.");
    if (opts.project && !UUID.test(opts.project)) throw new Error("--project takes a cloud project ID from saer.app/cloud.");
    if (opts.repo && !parseRepository(opts.repo)) throw new Error("--repo takes OWNER/NAME or the repository's GitHub address.");
    const session = account.readSession()?.token;
    if (!session) throw new Error("Sign in first with saer login. No key was created.");
    const version = gh(["--version"], { cwd });
    if (version.error || version.status !== 0) throw new Error("Install the GitHub CLI (gh, https://cli.github.com) and run gh auth login, then retry. No key was created.");
    if (gh(["auth", "status"], { cwd }).status !== 0) throw new Error("The GitHub CLI is not signed in. Run gh auth login, then retry. No key was created.");
    let target = opts.repo ? parseRepository(opts.repo) : null;
    if (!target) {
      const view = gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], { cwd });
      target = view.status === 0 ? parseRepository((view.stdout || "").trim()) : null;
      if (!target) throw new Error("Could not find this folder's GitHub repository. Pass --repo OWNER/NAME. No key was created.");
    }
    const repo = target.fullName;
    let project = opts.project;
    let projectLabel = project ? `cloud project ${project}` : null;
    if (!project) {
      const list = await api("/api/cloud/projects", session);
      if (!list.ok || !Array.isArray(list.data?.projects)) throw new Error(KEY_ERRORS[list.data?.error] || "Could not read your cloud projects. No key was created.");
      const match = matchProject(list.data.projects, target);
      if (match) {
        project = match.project.id;
        projectLabel = `your cloud project ${match.project.name}`;
      } else projectLabel = `a new cloud project named ${projectNameFor(target)}`;
    }
    log(`This creates a CI runner key for ${projectLabel} and stores it as the SAER_CI_TOKEN Actions secret of ${repo}.`);
    log(opts.history ? "CI runs will also save the approved scan summary counts to cloud history." :
      "CI runs will not save anything to cloud history (add --history to turn that on).");
    log("The key goes straight to GitHub; it is never shown or saved on this machine.");
    if (!opts.yes) {
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Confirm interactively, or pass --yes. No key was created.");
      const rl = require("node:readline/promises").createInterface({ input: process.stdin, output: process.stdout });
      let answer;
      try {
        answer = await rl.question("Create and store the key? [y/N] ");
      } finally {
        rl.close();
      }
      if (!/^y(?:es)?$/i.test(answer.trim())) {
        log("Nothing was created.");
        return 0;
      }
    }
    if (!project) {
      const made = await api("/api/cloud/projects", session, { name: projectNameFor(target) });
      if (!made.ok || !UUID.test(made.data?.project?.id || "")) throw new Error(KEY_ERRORS[made.data?.error] || "Could not create a cloud project. No key was created.");
      project = made.data.project.id;
      log(`Created cloud project ${made.data.project.name} (${project}).`);
    }
    const label = keyLabel(target, new Date());
    const key = await api(`/api/cloud/projects/${project}/tokens`, session, { label, scope: "ci:run", summarySync: opts.history });
    const token = key.data?.token;
    if (!key.ok || typeof token !== "string" || !/^saer_run_[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new Error(KEY_ERRORS[key.data?.error] || "The runner key could not be created. Nothing was stored.");
    }
    const stored = gh(["secret", "set", "SAER_CI_TOKEN", "--repo", repo, "--app", "actions"], { cwd, input: token });
    if (stored.error || stored.status !== 0) {
      const why = String(stored.stderr || stored.stdout || (stored.error && stored.error.message) || "").split(token).join("[key]").trim().split("\n").pop();
      throw new Error(`The key was created but GitHub did not store it (${why || "gh failed"}). Revoke the key "${label}" at saer.app/cloud, then retry.`);
    }
    log(`Stored SAER_CI_TOKEN in ${repo}. Key "${label}" ${key.data.expiresAt ? "expires " + String(key.data.expiresAt).slice(0, 10) : "lasts while your paid access does"}; revoke it at saer.app/cloud.`);
    log(require("./commands.cjs").say("Next: add the workflow (saer init writes it, or copy https://saer.app/install/saer-github.yml to .github/workflows/saer.yml) and open a pull request."));
    return 0;
  } catch (error) {
    console.error("saer ci connect: " + require("./commands.cjs").say(error.message));
    return 1;
  }
}

module.exports = { ci, connect, location, cloudState, CONNECT_HELP, parseRepository, matchProject, keyLabel, projectNameFor };
