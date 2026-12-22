# Set up Saer with an AI agent

Source: https://saer.app/docs/agent-setup
Updated: 2026-12-16

**Short answer.** Give your agent the link to this page. It can install, scan, read the result, connect itself over MCP and set up the pull-request check. It must stop twice for you: to approve the sign-in code in a browser, and before it stores a CI secret or pushes a workflow.

## For you: one prompt to give your agent

Paste this into Claude Code, Codex or Cursor:

```
Set up Saer in this repository by following https://saer.app/docs/agent-setup
Stop and ask me when the page says a person must act. Do not push, merge or
change repository secrets. When you finish, send the report the page asks for.
```

You do three things yourself: sign up at [saer.app/beta](https://saer.app/beta) (the free scan needs no account; the agent tools need [Pro or Team](https://saer.app/pricing)), approve the sign-in code on any device with a browser, and decide whether the pull-request check goes into the repository. Everything else the agent does. If the project uses a private design-system package, install it the way your team already does (for example your AWS CodeArtifact login, then `npm install`) before the agent starts: Saer reads the installed copy and never logs in to a registry.

Before you start: an Apple Silicon Mac with Node 18 or newer. This setup does not run on Linux, Intel Macs or Windows yet, including CI runners. On Linux, the free scan, fixes and pull request check work without it. Saer reads your code locally with no model and uploads nothing ([privacy](https://saer.app/docs/privacy-and-security)).

## For the agent: how to follow this page

Run each step in order from the repository root. Each step says what you should see and what to do when you do not. If a step says STOP, ask the person and wait. Never enter or request a password, never approve a sign-in code yourself, and never describe Saer as having checked something it listed as not checked.

## Step 1: check the machine

Platform, Node, repository:

```
$ uname -sm
$ node --version
$ git rev-parse --show-toplevel
```

Expect `Darwin arm64`, Node 18 or newer, and a repository path. If the platform is anything else, STOP and tell the person this setup needs an Apple Silicon Mac. On Linux (x64 or arm64, not Alpine), `npx saer-cli@latest scan` and `npx saer-cli@latest check` still work. If there is no Git repository, `saer ci` cannot compare changes, but `saer scan` still works.

## Step 2: install

Run without installing, or add it to a project:

```
$ npx saer-cli@latest scan
# or add it to a project:
$ npm i -D saer-cli
$ npx saer-cli@latest scan
$ npx saer-cli@latest doctor
# older curl installer:
$ curl -fsSL https://saer.app/install | sh
```

Expect a version line and `Looks good`. The first run sets up a local environment and takes 10 to 20 seconds. If `saer` is not found in a new shell, use `~/.local/bin/saer` or ask the person to open a new terminal tab. If `doctor` names a problem, report it as written.

## Step 3: sign in (a person must approve)

Check the session, then sign in if needed:

```
$ saer whoami
$ saer login --no-browser
```

Do this before step 4. On a machine that is not signed in, `saer scan --full` stops with `Full reports and exports need premium access` and exit code 3, and writes no report. If `whoami` exits 1 with a message containing `sign_in_required`, you are not signed in. Run `saer login --no-browser` in the background with its output redirected to a file. It uses a device code and needs no browser on the machine: it prints two lines, `Open <address>` and `Check that the page shows this terminal's code: <CODE>`, then keeps waiting for up to ten minutes. Read the file for both. STOP: give the person the address and the code exactly as printed, and tell them to open the address on any device (a phone is fine), check the code matches, and approve. Only the account owner, signed in, can approve it. Do not stop the command while you wait. When the output says `Signed in`, run `saer whoami` to confirm.

The person needs an account first, at [saer.app/beta](https://saer.app/beta). The agent tools need Pro or Team; the free scan needs no account and does not include them ([pricing](https://saer.app/pricing)). Do not try to approve the code, read their email or use their credentials: Saer is built so that only the account owner can approve a sign-in.

A beta account has one connected CLI sign-in at a time. If the command says the beta already has a connected CLI, the person disconnects the other one at [saer.app/beta](https://saer.app/beta) and you run `saer login --no-browser` again. A CI job does not use this sign-in: it uses its own runner key (step 10).

## Step 4: scan the project

Full local scan, without opening the HTML report:

```
$ saer scan --full --no-open
```

Always pass `--no-open`. Newer builds already skip opening `report.html` when there is no terminal, when `CI` is set or when `SAER_NO_OPEN` is set, but older builds open a browser and the flag works on every build. Expect a summary and the paths of `report.md`, `system.json` and `reference.md` under `.saer/`. At a repository root with several applications, Saer scans one and names the others: run `saer scan --all` or scan the application folder you were asked about. The run time is the last line. Add `.saer/` to `.gitignore` unless the person wants scans committed, and tell them you did.

If the project takes its components from an installed design-system package, the scan prints a line such as `Is @acme/ui your design system?` with the exact `saer.config.json` lines to use. To read the package for one run, pass its name: `saer scan --full --no-open --design-system-package @acme/ui` (repeat the flag for more than one package). To keep it for every scan and for CI, `saer init --design-system-package @acme/ui` writes `{ "designSystem": { "packages": ["@acme/ui"] } }` into `saer.config.json`: ask the person before you add that file to the repository. The package must already be installed. In a Yarn Plug'n'Play project Saer finds it through the `.pnp.cjs` map. If the scan says it could not read the package, nothing was read from it: say so ([stacks](https://saer.app/docs/stacks)).

## Step 5: read the result

- Read `.saer/reference.md`: the design system as a reference for you to build against.
- Read `.saer/system.json` when you need data: tokens per domain, components, findings with their tier, and each domain's `status`. What Saer did not read is in each domain's own `limitations` and in the "What Saer could not establish" sections of `report.md`; the top-level `limitations` list can be empty.
- Do not open `report.html`. It is the browser version of the same facts.

Note what Saer says it could not read. Components imported from an installed package are read only when the package is named in `saer.config.json` (or with `--design-system-package`), and Panda tokens are read only from the CSS Panda generates. Run `panda codegen` first in a Panda project. See [what Saer reads](https://saer.app/docs/stacks) and [how accurate it is](https://saer.app/docs/findings).

When a package is read, the scan prints a `Design-system packages:` line with each package, its version, whether it was READ and how many components it has. A package that is named but not installed says so and has 0 use sites. A line saying a package was read only in part means a limit was reached: pass that on.

## Step 6: report back to the person

Send this, in this order, in plain words, using the numbers from the scan:

- What was scanned (folder, how long it took) and whether the scan finished.
- The design system found: tokens per domain and number of components, and where they live.
- Findings worth acting on (the default list), with the three most useful as file, line and the token or component to use instead.
- What Saer could not read or marked unknown, including any notice at the top of the report.
- Anything that looks wrong to you, as a finding id. The person can record it with `saer wrong <id>`.

## Step 7: connect yourself over MCP

Use codex or cursor in place of claude if that is your agent:

```
$ saer agent claude
$ saer agent check claude
```

Expect `check` to confirm access, the 23 tools and a fresh scan. `saer agent claude` already runs that check itself, and `saer agent status` and `saer agent claude` also print the design-system packages that are configured and whether they were read. The connection is written to the project (`.mcp.json`, `.codex/config.toml` or `.cursor/mcp.json`) and carries no credential. The new file is excluded from Git by default, so a commit will not carry it. Use `saer agent claude --shared` if the person wants a file the team can commit. It takes effect in a new session, so tell the person to start one and approve Saer if asked. Then follow [the agent loop](https://saer.app/docs/agent-workflows): `saer_recommend` before writing UI, `saer_check_changes` before finishing.

## Step 8: write the agent instructions

Preview the section, then write it to the file your agent reads:

```
$ saer policy agents
$ saer policy agents --file CLAUDE.md --apply
```

The first command only prints, and does not name the file it would write. Without `--file`, Saer writes `CLAUDE.md` if it exists and otherwise `AGENTS.md`. Claude Code reads `CLAUDE.md` and Codex reads `AGENTS.md`, so pass `--file` for the agent in use. Run `--apply` only when the person has said that file may change. It writes a marked section on how pull requests are checked, what fails, how to accept a finding with a reason, and to call `saer_check_changes` before finishing. It mentions `saer.config.json`, the optional policy file, which does not need to exist.

## Step 9: check a change from the command line

Check this branch against the main branch:

```
$ saer ci --base origin/main --format json
```

Make your changes on a branch first: on the target branch itself there is nothing to compare. Use the branch the person merges into as `--base`, such as `origin/main`, or `main` in a repository with no remote (`origin/main` there gives `BASE_NOT_FOUND`). Exit 0 means it passes, 1 means new drift on your changes, 2 means the check could not complete and is never a clean result. Hand-built UI or a raw colour that a named design-system package already covers is listed as an item to review, with the import line (for example `import { Button } from "@acme/ui"`); it does not fail the check unless the team has set `guard.blockPackageAdvisories` to `true` and the rule to block. Report the findings with file and line. Fix what is yours, leave findings that were already there. If the exit is 2, report the reason it prints (`--max-files`, an out-of-date scan with `--no-scan`, nothing to check) and, for a change with no UI code in it (for example only `.gitignore` and `AGENTS.md`), say that nothing was checked. `--allow-empty` makes the exit code 0 for that case: report it as "nothing to check", never as a pass.

## Step 10: the pull-request check (a person must act)

Ask the person before doing any of this. It changes the repository's settings. First check that the repository has a GitHub remote and that `gh` is signed in; if not, STOP and say so.

1. Review [the GitHub workflow](https://saer.app/install/saer-github.yml) with the person. It needs an Apple Silicon runner such as GitHub's `macos-15`.
2. With their say-so, run `saer ci connect`. It creates a runner key and stores it as the `SAER_CI_TOKEN` repository secret with the `gh` CLI. If `gh` is missing or not signed in, STOP.
3. Add the workflow in a branch and open a pull request for the person to review. Do not push to the main branch or merge.

A new pull request then runs `saer ci` against the target branch. Details, the policy file and exceptions are in [CI checks](https://saer.app/docs/ci).

## If something goes wrong

- `sign_in_required`: step 3. A person approves the code.
- `Full reports and exports need premium access` (exit 3): you ran `saer scan --full` before signing in. Do step 3, then scan again.
- `saer: command not found`: use `~/.local/bin/saer`, or open a new terminal.
- A scan finishes with no components or tokens: say so. Check whether the project keeps them in an installed package (name it with `--design-system-package`, once it is in `node_modules`) or in Panda syntax ([stacks](https://saer.app/docs/stacks)). Do not invent a design system.
- A finding looks wrong: record its id for the person and move on. Do not suppress it in code.
- `saer ci` exits 2: that is not a pass. Report the reason.
- Anything else: run `saer doctor`, then give the person the exact message and the command that produced it, or send it through [feedback](https://saer.app/feedback).

## What only a person decides

- Signing up, choosing a plan and approving the sign-in code.
- Whether the pull-request check, the workflow file and the `SAER_CI_TOKEN` secret go into the repository.
- Whether `AGENTS.md` or `CLAUDE.md` changes, whether `.mcp.json` is committed with `--shared`, whether `saer.config.json` (which names the design-system package) is committed, and whether scan output is committed.
- Accepting an existing finding as an exception, which needs a reason in the policy file ([CI checks](https://saer.app/docs/ci)).
- Any push, merge or release.
