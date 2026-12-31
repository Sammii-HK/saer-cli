# Getting started

Source: https://saer.app/docs/getting-started
Updated: 2026-11-18

**Short answer.** Run `npx saer-cli@latest scan` in your project with no account and no login, online or offline. The free scan checks names and keyboard access, contrast and focus, alt text and motion, and spacing, radius and type written by hand, and lists every finding by severity. Colours that equal a token, or come close, are listed apart as possible matches. `npx saer-cli@latest fix` previews the safe repairs, also with no account. To see which findings to act on first, and for component and CI checks, accept the terms at [saer.app/beta](https://saer.app/beta) and run `saer login`, then `saer init` in your project: it scans, shows the system it found and offers to connect your coding agents and pull-request check.

## 1. Check the requirements

- A Mac with Apple Silicon (M1 or later), or Linux on x64 or arm64 with glibc 2.28 or newer (Ubuntu 20.04, Debian 10, RHEL 8 and later). On Linux everything free runs: `saer scan`, `saer fix`, `saer check`, and `saer init` and `saer ci` with no account. Signing in and what it adds need the Mac for now. Alpine, Intel Macs and Windows are not supported.
- Node 18 or newer.
- No Python installation or repository access. The free scan needs the internet only to fetch the package from npm; the engine is bundled, so scanning itself works offline. Signing in and the features behind it need internet for account checks.

## 2. Run the free scan

The launcher is MIT licensed, and the engine ships in a separate platform package that is free to use. No account, key or agreement is required, and nothing opens a browser unless you ask. Run the scan from your project folder.

Run the free scan:

```
$ npx saer-cli@latest scan
# or add it to the project:
$ npm i -D saer-cli
$ npx saer-cli@latest scan
# older curl installer:
$ curl -fsSL https://saer.app/install | sh
```

The scan runs on your machine and never uploads code. Saer sends anonymous counts of use, never code, including when a script or a coding agent runs it. You can turn them off. To turn them off, run saer telemetry off, or set SAER_NO_TELEMETRY=1 (DO_NOT_TRACK=1 works too). See [how Saer handles your code](https://saer.app/docs/privacy-and-security#anonymous-counts).

Without an account, `saer scan` runs the free scan and prints the findings in Terminal, grouped by kind with the highest severity first, uncapped and unfiltered. It writes summary.json, report.md and a designed report.html inside .saer. It checks names and keyboard access, contrast and focus, alt text and motion, flags spacing, radius and type written by hand where a token holds the value, and flags values off the scale where one is declared. Colours that equal a token, or come close, are possible matches: they have their own section and are not in the count. Use `saer` and `/free`, then `/report` if you prefer the interactive workspace.

## Fix the safe ones

Still with no account: preview the repairs Saer can make without guessing, then write them on a new branch. Each is a small edit such as tying a label to its field or using the token that holds the value. Names, alt text and contrast are listed for you to decide.

Preview the safe fixes, then write them on a new branch:

```
$ npx saer-cli@latest fix
$ npx saer-cli@latest fix --write --branch
```

See [safe fixes](https://saer.app/docs/fixes) for what is covered, and how to undo.

## 3. Sign in

Run `saer login`, or [sign in on saer.app](https://saer.app/beta), and accept the terms. Signing in adds which findings to act on first, component checks, CI checks, the GitHub App and team features. Checkout is closed for now, so nothing is charged. See [plans](https://saer.app/pricing). Run `saer login` before `saer scan --full`: without it the full scan stops with "Full reports and exports need premium access" (exit code 3). On a machine with no browser, `saer login --no-browser` prints an address and a device code to approve on another device. Saer verifies and downloads the separate protected engine automatically; there is no ZIP or repository invitation.

Connect once and run full analysis:

```
$ saer login
$ saer scan --full
```

Signing in adds which findings to act on first, component checks and CI checks, with detailed reports and reference.md. Pro and Team add all 23 coding-agent tools and cloud history. Run another scan after signing in; an existing free report does not change automatically.

- `saer scan ./apps/web` scans a path; in a monorepo Saer finds the workspace root and the relevant packages.
- `--output <dir>` writes the report somewhere other than `.saer`.
- `--json` prints a machine-readable summary to stdout.
- `--no-experimental` leaves out near-match drift and conflicts.

## 4. Set up the project

Run `saer init` once in each project. It runs a full scan, shows the system it found (your palette, drift per area, what to fix first and the components to reach for), then asks before each change: connect Claude Code, Cursor or Codex, add a short Saer section to `AGENTS.md` or `CLAUDE.md`, and add the pull-request check with a `saer.config.json` policy. Nothing is written without a yes.

Set up this project:

```
$ saer init
```

See [saer init](https://saer.app/docs/init) for what each step writes. Starting a design system from scratch instead? Build it in [Saer Create](https://saer.app/create) and write it into the project with [saer create](https://saer.app/docs/create).

## 5. Open the report

Open `.saer/report.html`, or use `/report` in the interactive workspace. In a full report, start with exact drift: each finding is a raw value identical to a token, with the token to use instead and the files. Then read the experimental section, which is inference and labelled as such. See [reading the report](https://saer.app/docs/reading-the-report).

> **Tip.** Add `.saer/` to your .gitignore, or delete it whenever you like. Account credentials and cloud-sync consent are kept separately in your private user configuration. Explicit agent setup also creates project-level client configuration, as explained in [the agent guide](https://saer.app/docs/agents).
