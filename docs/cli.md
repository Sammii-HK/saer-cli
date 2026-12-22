# Command reference

Source: https://saer.app/docs/cli
Updated: 2026-12-16

**Short answer.** Run `saer --help` for the live list. This page groups every command by what you are trying to do, with the flags that matter and the exit codes a script can rely on.

## Scan a project

Scan the current folder or a path:

```
$ saer scan [path]
```

- `--full` requires premium access and never falls back to the free scan: run `saer login` first, or it exits 3 with `Full reports and exports need premium access`. If you are signed in, add `--free` to run the free scan.
- `--design-system-package <name>` reads that installed package for this scan only and writes nothing. Repeat it for more than one package ([installed packages](https://saer.app/docs/stacks)).
- `--json` prints a machine-readable summary instead of the report text. `--output <dir>` changes where the scan lives (default `.saer`). `--no-open` does not open the HTML report. Without it, the report opens only in an interactive terminal: not when output is not a terminal, when `CI` is set to anything but empty, `0` or `false`, or when `SAER_NO_OPEN` is set. Saer then prints one line saying where the report is.
- `--advisories` also lists the advisory tier. `--all-tiers` lists every tier, inventory included. `--all-findings` lists every finding in the default list instead of grouping repeats ([tiers](https://saer.app/docs/findings)).
- `--all` scans every application at a repository root that holds several. `--include-vendored` also judges copied-in libraries, minified bundles and generated code, which are skipped by default with a note.
- `--if-changed` keeps the existing full scan when nothing has changed. `--share` also writes a copy of the report with every local path removed. `--no-experimental` leaves out near-match drift and conflicts. `--name` sets the name shown on the report. `--verbose` prints full tracebacks.

A scan writes files an agent can read without a browser: see [using Saer from an agent](https://saer.app/docs/agent-workflows).

## Scan many repositories

Scan every git repository one level below a folder:

```
$ saer scan-folder <dir>
```

Repositories are scanned one at a time. The result is one line each, a total and a summary file (`summary.json` and `summary.md`), written to `<dir>/.saer-folder` unless you pass `--out`, never inside a repository.

- `--only <name>` scans just the named repository (repeatable). `--timeout <seconds>` limits each repository (default 600): a slow one is a line in the table, not the end of the run.
- `--json` prints the summary as JSON. `--advisories` or `--all-tiers` count and show more tiers. `--full` passes through to each scan.
- Exit codes: 0 all scanned, 1 a repository needs a choice (or none found), 2 a timeout or failed scan, 3 access.

## Set up a project and connect agents

- `saer init [path]` scans, offers to connect your agents and offers the pull-request check. It asks questions, so run it in a terminal ([saer init](https://saer.app/docs/init)). `--design-system-package <name>` (repeatable) writes `designSystem.packages` into `saer.config.json`, merging with what is there.
- `saer agent claude`, `saer agent codex` or `saer agent cursor` connects an agent once. `--shared` writes a connection you can commit for worktrees. `saer agent status`, `saer agent check <agent>` and `saer agent disconnect <agent>` inspect or remove it. Status and connect also print the configured design-system packages, with version, whether each was read and its component count.
- `saer agent hook install` adds an optional pre-commit design-system check and asks first.
- `saer mcp [path]` serves the scan to agents as a local MCP server over stdio ([agent setup](https://saer.app/docs/agents)). `--output <dir>` says where the scan lives.
- `saer policy show` prints the effective policy. `saer policy agents` writes it into `AGENTS.md` or `CLAUDE.md`.

## Check a change (CI)

Check this change, as JSON, or replay merged changes:

```
$ saer ci --base main
$ saer ci --base main --json
$ saer ci --history 50
```

- `--base <ref>` is the branch or commit to compare with. In CI it is required. Locally it defaults to `origin/main`, then `main`.
- `--format pretty|github|json|markdown`, with `--json` and `--github` as shortcuts. `--sarif <file>` also writes SARIF 2.1.0. `--markdown <file>` writes every finding with its file and line.
- `--strict` or `--fail-on warn` fails on review findings too. `--fail-on never` reports only. `--config <file>` points at a policy file (default `saer.config.json`).
- `--files <file...>` reports only those files, and the verdict covers them alone. `--max-files <n>` caps changed files checked (default `guard.maxFiles`, else 5000): files over the cap are reported as not checked and the exit code is 2.
- `--no-scan` never scans and exits 2 if the existing scan is out of date. `--rescan` always scans. `--allow-empty` passes when no file could be checked, for example a docs-only change; without it that is exit 2 with the reason.
- `--advisories` and `--all-tiers` list more tiers. `--baseline <file>` and `--no-baseline` control the recorded baseline. `--history <N>` replays your last N merged changes read-only.
- With a design-system package named, hand-built UI and raw colours against it are listed as items to review, with the import line, in text, `--json`, `--markdown` and `--github` output. They never block unless `guard.blockPackageAdvisories` is `true` and the rule is set to `block` in the policy file.
- `saer ci connect` creates this repository's CI runner key and stores it as its secret (needs the `gh` CLI).

Exit codes: 0 passes, 1 fails, 2 could not complete. Exit 2 is never a clean result, and a pass means no new drift in the diff: a reuse and consistency signal, not a type, test or review result. See [CI checks](https://saer.app/docs/ci) for the policy file, exceptions and the GitHub workflow.

## Preview and apply fixes

Preview the safe repairs, and write them when you ask:

```
$ saer fix [project] [--file path] [--changed [--base REF]] [--matches] [--write [--branch [NAME]]]
```

Free, with no sign-in, and it works offline. `saer fix` writes nothing by default. It previews labels tied to their fields, focus rings, reduced-motion fallbacks, and spacing and radius values that equal a token. Names, alt text and contrast are suggestions: `--suggestions` shows them all, and no flag writes them.

- `--write` applies the repairs. It needs a clean git tree, or `--allow-dirty`. `--write --branch` puts them on a new branch as one commit, runs your hooks and never pushes.
- `--matches` also swaps hand-written colours for a token of exactly the same value. A colour that is only close is never written.
- `--file` and `--changed` narrow the scope. `--diff` prints whole diffs, and `--json` prints the plan for a script.
- `--px-to-rem` also allows a px class value to become a rem step, which follows the reader's text size.
- `--restore BACKUP_ID` previews an undo; add `--apply --reviewed SHA256` with the SHA it prints to apply it.

Run your build and tests afterwards. See [safe fixes](https://saer.app/docs/fixes).

## Record decisions

- `saer wrong <finding id>` records a finding as wrong in `.saer/feedback.jsonl`. It is local only and nothing is sent. Add `--reason` to say why.
- `saer baseline write` records the findings a project already has, and `saer baseline check` checks against it, so only new drift fails (Team).
- `saer exceptions` lists every standing exception with its reason, who made it and when. `--markdown` prints it as Markdown.
- `saer proposals` lists, shows, approves, rejects and builds the components agents propose. `sync` shows code that drifted from its design. `tokens` turns a raw colour into a token.

## Design board and public sites

- `saer start [path]` scans, adds the preview route and opens your component library in the browser. `saer preview init` writes the `/__saer/preview` route (Vite and Next).
- `saer canvas --url URL` opens the design board. `saer board [journey] --url URL` photographs a journey's screens at its breakpoints.
- `saer import-url <url>` makes each public page a screen on the board. `saer import-design <path>` makes screens from a Claude Design export. `saer create [path]` writes a design system into a project ([Saer Create](https://saer.app/docs/create)).
- `saer audit-url <url>` audits a live website's public CSS and HTML. `--pages N` sets how many linked pages to read (default 5, maximum 20).

## Account and upkeep

- `saer login`, `saer whoami` and `saer logout` manage sign-in. `saer login --no-browser` prints an address and a device code for the person to approve on any device with a browser, and keeps waiting for up to ten minutes. In CI the runner key is read from `SAER_CI_TOKEN` and never saved.
- `saer update` refreshes the launcher and engine together. `saer doctor` checks whether your machine can run Saer. `saer --version` prints the version.
- `saer cloud connect --project ID` syncs approved scan summaries to a cloud project ([cloud history](https://saer.app/docs/cloud)).
