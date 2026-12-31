/**
 * The commands the free engine answers for the free check: `saer check` for everyone, signed in or not, and `saer init` and `saer ci` for
 * someone signed out. This file only picks the engine and passes the arguments on; the check itself is the engine's.
 *
 * Exit codes: 0 nothing new, 1 new problems, 2 could not run. Whatever keeps the engine from answering (no engine, another kind of computer,
 * a failed download, a signal) is a 2, because a 1 would read as "new problems". Nothing here contacts saer.app, except to download an engine
 * when none on this machine is new enough. stdout is the engine's: everything said here goes to stderr.
 */
"use strict";

const { spawnSync } = require("child_process");
const free = require("./free.cjs");
const { ENGINE_FROM } = require("./bundled.cjs");
const { engineEnv, say, typed } = require("./commands.cjs");
const sharing = require("./sharing.cjs");

/** Is this the free engine's to answer? `init --comment` is about the free workflow, so it always is. A job with SAER_CI_TOKEN set, even to nothing, asked for the Team check: `signedOut` is false there. */
const isFree = (args, signedOut) => args[0] === "check" || (args[0] === "init" && args.includes("--comment")) || (signedOut && (args[0] === "init" || (args[0] === "ci" && args[1] !== "connect")));

/** Could not run: said once in words, once for GitHub when it runs there, and as the engine's own JSON shape under --json. */
function cannot(args, message, code, next = "") {
  const text = say([message, next].filter(Boolean).join(" "));
  if (args[0] === "init") {
    console.error(`saer: ${text} Nothing was written.`);
    return 2;
  }
  if (process.env.GITHUB_ACTIONS === "true" && !args.includes("--no-github")) {
    const github = require("./github.cjs");
    try {
      github.emit(github.checkFailure(text), console.error);
    } catch {
      console.error("Saer could not write the GitHub summary.");
    }
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify({ schema: "saer-check/1", status: "could_not_run", exitCode: 2, error: { code, message: say(message), next: say(next) },
      problems: [], warnings: [], possibleMatches: [], known: [], ignored: [], ignoredWithoutReason: [], notChecked: [] }));
  }
  console.error(`Saer could not check this: ${text}\nNothing was checked, so this is not a pass.`);
  return 2;
}

/** Runs it and returns the exit code. `install` downloads the free engine; `problem` says why the free engine does not run on this machine. */
async function run(args, { install, problem = null }) {
  if (problem) return cannot(args, problem, "PLATFORM");
  let engine = free.installedFree({ from: ENGINE_FROM });
  if (!engine) {
    try {
      await install({ progress: (line) => console.error(say(line)), closing: false });
    } catch (error) {
      return cannot(args, error.message, "ENGINE_UNAVAILABLE");
    }
    engine = free.installedFree({ from: ENGINE_FROM });
    if (!engine) {
      return cannot(args, `saer ${args[0]} needs a newer engine than the one here.`, "ENGINE_TOO_OLD",
        typed() === "saer" ? "Get it with npm install -g saer-cli@latest." : typed() === "npx saer-cli" ? "Get it with npm install --save-dev saer-cli@latest." : "Run the same command again later.");
    }
  }
  const init = args[0] === "init" ? sharing.forInit(args) : null;
  const r = spawnSync(process.execPath, [engine, ...(init ? init.args : args)], { stdio: "inherit", env: { ...process.env, ...engineEnv(args) } });
  if (r.status === 0 || r.status === 1 || r.status === 2) {
    if (init) init.after(r.status);
    else sharing.afterCheck(args, r.status);
    return r.status;
  }
  return cannot(args, "The engine stopped before it could answer.", "ENGINE_STOPPED", "Run saer update, then try again.");
}

const CHECK_HELP = `saer check [folder]

Fails only when a change brings in a new design token or
accessibility problem. Older problems never fail it. Free,
with no account. Your code stays on this machine.
Saer counts anonymous use; saer telemetry off stops it.

What counts as new
  --base REF        Compare with this branch, tag or commit
                    (default: the pull request's target,
                    else main)
  --staged          Judge only what the next commit holds
  --write-baseline  Accept what is here today, in a file
                    you commit. It holds no code
  --baseline FILE   A baseline file with another name
  --all             Judge everything, old and new

What fails
  --fail-on LEVEL   high, medium, low or never
                    (default: medium)
  --config FILE     Settings other than saer.config.json
  --rules           List the rules and what each does

House rules: your own, off until saer.config.json turns
one on, such as no colour typed by hand
  --house-rules     Show how often each would be broken
                    today. It writes nothing
  --set-house-rules
                    The same, and write a first
                    saer.config.json if there is none

Output
  --json            The result as JSON on stdout
  --sarif FILE      Also write SARIF 2.1.0
  --summary FILE    Also write the Markdown summary
  --comment FILE    Also write one pull request comment
  --report FOLDER   Also write the full HTML report
  --no-github       No annotations or summary in Actions
  --read-all        Read every file. The verdict is the
                    same

Exit codes
  0  Nothing new that fails the check
  1  New problems to fix
  2  It could not run, so there is no verdict

Next: saer init adds this check to a project.`;

const INIT_HELP = `saer init [folder]

Adds the free check to a project: a script, and a baseline
so that only new problems fail. It shows what it will write
first, and never replaces a file. Free, with no account.

  --yes          Write without asking
  --dry-run      Show what it would write, and stop
  --github       Also add a GitHub Actions workflow, and
                 print a badge for your README
  --comment      The same, and keep one comment on each
                 pull request. Off by default: the
                 workflow then needs the permission
                 pull-requests: write
  --hook         Also add a pre-commit hook
  --no-baseline  Do not accept today's problems

Exit codes
  0  Done, or nothing to add
  2  It could not finish. The message says why

Safe to run again. Signed in, saer init is the full setup:
it scans and connects your coding agents too.`;

const CI_HELP = `saer ci [folder] [--base REF]

Signed out, this is the free check: the same as saer check,
with the same options and exit codes. See saer check --help.

With an account it is the Team check: your team's policy
and component checks, on what a change adds.

In a CI job with SAER_CI_TOKEN set it is always the Team
check, and it stops with exit code 2 if it cannot run.
saer ci connect creates that key.`;

module.exports = { isFree, run, HELP: { check: CHECK_HELP, init: INIT_HELP, ci: CI_HELP } };
