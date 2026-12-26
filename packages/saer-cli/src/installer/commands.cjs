/**
 * What `saer --help`, `saer <command> --help`, a mistyped command and `saer` without a terminal say. All of it works signed out,
 * offline and with no engine installed, fits 60 columns, and runs nothing.
 */
"use strict";

const { wordmark } = require("./brand.cjs");
const { NPM_MODE, inNpxCache, inProject } = require("./mode.cjs");

const FORMS = ["npx saer-cli@latest", "npx saer-cli", "saer"];
/**
 * The command as this person has to type it. npx and an install in a project put no `saer` on the PATH. Never `npx saer`: without
 * saer-cli in the project that is somebody else's package. The workspace's own runs keep the form the workspace was started with.
 */
function typed(file = __filename, cwd = process.cwd(), env = process.env) {
  if (FORMS.includes(env.SAER_COMMAND)) return env.SAER_COMMAND;
  if (!NPM_MODE) return "saer";
  return inNpxCache(file) ? FORMS[0] : inProject(file, cwd) ? FORMS[1] : FORMS[2];
}
/** What the engine is told about this run: how to write the commands in its next steps, and that a person reads what it prints. */
const engineEnv = (args = [], env = process.env) => ({
  SAER_COMMAND: typed(),
  // the version this person installed, for the reports and comments they read
  ...(typeof __SAER_LAUNCHER_VERSION__ === "string" ? { SAER_RELEASE: __SAER_LAUNCHER_VERSION__ } : {}),
  // the workspace holds the terminal for the fix it runs, and asks for the text to show there
  SAER_STDOUT_TTY: process.stdout.isTTY || (env.SAER_STDOUT_TTY === "1" && args.includes("--text")) ? "1" : "",
});

/** What each command that needs an account does. The free ones have a page of their own below. */
const ACCOUNT = {
  agent: "Connect a coding agent: claude, codex or cursor.",
  mcp: "Run the agent server for a project folder.",
  cloud: "Keep a history of scan summaries: saer cloud connect.",
  "audit-url": "Audit a live website's public CSS and HTML.",
  "scan-folder": "Scan every repository one level below a folder.",
  baseline: "Record today's findings, so only new ones fail.",
  exceptions: "List every standing exception and its reason.",
  policy: "Show the policy your checks follow.",
  proposals: "Review the components your agents propose.",
  summary: "Print the latest full scan as JSON.",
  wrong: "Record a finding as wrong. Nothing is sent.",
  health: "Show the project's health score.",
  index: "Print your components as one page for agents.",
  "lint-rules": "Print suggested ESLint rules for your components.",
  create: "Write a design system into a project.",
  start: "Scan, add the preview route and open your library.",
  preview: "Add the preview route to your project.",
  board: "Photograph a journey's screens as artboards.",
  canvas: "Open the design board.",
  "import-url": "Make screens from a site's public pages.",
  "import-design": "Make screens from a design export.",
  doctor: "Check whether this machine can run the full engine.",
};
const UPKEEP = {
  login: "Sign in, and install the full engine. Add --no-browser to\nget an address and a code to use on any device.",
  install: "The same as saer login.",
  logout: "Sign out of this machine.",
  whoami: "Show who is signed in, and what they can use.",
  update: "Get the latest engine.",
};
/** `init` and `ci` are the free check for someone signed out, and do more with an account (check.cjs). */
const FREE = ["scan", "check", "fix", "init", "ci", "telemetry"];
const COMMANDS = [...FREE, ...Object.keys(ACCOUNT), ...Object.keys(UPKEEP), "help", "version", "self-install"];

const NAMED = new RegExp(`(?<![\\w@./-])saer (?=(?:${COMMANDS.join("|")})\\b)`, "g");
/** A sentence with its `saer <command>` written the way this person has to type it. */
const say = (text, command = typed()) => (command === "saer" ? text : String(text).replace(NAMED, command + " "));

/** Under npx, or in a project, `saer` alone is not a command: say so once, above a page that uses the short form. */
const short = (page, command = typed()) => (command === "saer" ? page : `Type ${command} where this page says saer.\n\n${page}`);

const HELP = () => `${wordmark()}  your design system, understood

Free, no account
  saer scan [folder]    Scan a project, write a report
  saer fix [folder]     Preview the certain fixes
  saer check            Fail only on new problems
  saer init             Add that check to a project
  saer                  Open the workspace
  saer telemetry        See or stop the anonymous counts

With an account
  saer login            Sign in, get the full engine
  saer scan --full      What to act on first, components
  saer agent claude     Connect claude, codex or cursor
  saer ci --base main   Check a change by team policy
  saer ci connect       Give this repository its CI key
  saer audit-url URL    Audit a live website
  saer whoami, logout, update

One command:  saer scan --help
Every command:  https://saer.app/docs/cli
Exit codes:  0 done, 1 failed, 2 incomplete, 3 no access
Node 18 or newer, on an Apple Silicon Mac or Linux.
On Linux: everything free. An account needs the Mac.${NPM_MODE ? "\nInstalled with npm: update this launcher with\n  npm install -g saer-cli@latest" : ""}`;

const SCAN_HELP = `saer scan [folder] [--json] [--output FOLDER] [--open]
                   [--share]

Reads your code on this machine and lists what drifts from
your design system, with static accessibility checks. Free,
with no account. Your source is not changed or uploaded.

  folder            The project (default: this folder)
  --json            Print the result as JSON on stdout.
                    Progress goes to stderr
  --output FOLDER   Where the report goes (default: .saer)
  --name NAME       The name shown on the report
  --open            Open the report when the scan ends.
                    Nothing opens unless you ask
  --share           Also print a short text to paste into
                    Slack or a pull request, and keep it
                    in .saer/share.md. No file names, no
                    code, and nothing is uploaded
  --share=paths     The same, with file names and lines
  --full            The full scan. Needs saer login

Writes .saer/report.html, report.md and summary.json.

Exit codes
  0  The scan finished, with or without findings
  1  It could not scan. The message says why
  2  It read too little to trust the numbers, or found
     no front-end files
  3  --full needs an account

Saer counts anonymous use, with no code, names or paths,
and tells you first. saer telemetry off stops it.

Next: saer fix previews the certain fixes.`;

/** `saer <command> --help` for the commands the launcher answers itself, or null. */
function helpFor(command) {
  if (command === "scan") return SCAN_HELP;
  if (command === "fix") return require("./fix.cjs").HELP;
  if (["check", "init", "ci"].includes(command)) return require("./check.cjs").HELP[command];
  if (command === "telemetry") return require("./telemetry.cjs").HELP;
  if (Object.hasOwn(ACCOUNT, command)) return `saer ${command}\n\n${ACCOUNT[command]}\n\nNeeds an account: saer login.\nDetails: https://saer.app/docs/cli`;
  if (Object.hasOwn(UPKEEP, command)) return `saer ${command}\n\n${UPKEEP[command]}`;
  return null;
}

/** How many single-letter slips (a wrong, missing, extra or swapped letter) lie between two words. */
function slips(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** The command nearest to a mistyped one, or null when none is close. */
function nearest(word) {
  const w = word.toLowerCase().replace(/^-+/, "");
  const [best] = COMMANDS.filter((c) => c !== "self-install").map((c) => [slips(w, c), c]).sort((a, b) => a[0] - b[0]);
  return best[0] <= (w.length <= 3 ? 1 : 2) ? best[1] : null;
}

function unknown(word, command = typed()) {
  const shown = word.replace(/[\x00-\x1f\x7f-\x9f]/g, "").slice(0, 60);
  const near = nearest(word);
  return `saer: ${JSON.stringify(shown)} is not a Saer command.${near ? ` Did you mean ${command} ${near}?` : ""}\nSee every command: ${command} --help`;
}

/** `saer` where nobody can type back: the commands to run, and nothing else. */
function start(command = typed()) {
  const rows = [["scan", "Scan this project, write a report"], ["fix", "Preview the certain fixes"], ["--help", "Every command"]];
  const width = command.length + 9;
  return `${wordmark()}  your design system, understood\n\nStart in your project folder:\n\n${rows.map(([c, what]) => `  ${`${command} ${c}`.padEnd(width)}${what}`).join("\n")}\n\nNo account needed. Your code stays on your machine.`;
}

module.exports = { typed, engineEnv, say, short, COMMANDS, HELP, SCAN_HELP, helpFor, nearest, unknown, start };
