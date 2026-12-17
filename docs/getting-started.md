# Getting started

Source: https://saer.app/docs/getting-started
Updated: 2026-11-18

**Short answer.** Install Saer once, then run `saer scan --free` in your project with no account. The preview shows up to five exact colour-drift findings and stays offline after installation. For complete analysis, accept the beta terms at /beta and run `saer login`, then `saer init` in your project: it scans, shows the system it found and offers to connect your coding agents and pull-request check.

## 1. Check the requirements

- A Mac with Apple Silicon (M1 or later). Intel Macs, Linux and Windows are not in the beta yet.
- Node 18 or newer.
- No Python installation or repository access. Installation and updates need internet once to download verified software. Free scans then work offline; premium use needs internet for account checks.

## 2. Install and try it free

Install the launcher and the separate free engine. No account, key or beta agreement is required for the limited free preview. Open a new Terminal tab if the installer asks you to, then run the scan from your project folder.

Install Saer:

```
$ curl -fsSL https://saer.app/install | sh
```

In Terminal, open the folder containing your project. Run this from that folder:

Run a free scan in your project:

```
$ saer scan
```

The launcher sends anonymous daily counts of installs and free scans, with no code, paths, names or identifiers, and says so once the first time. Set `SAER_NO_TELEMETRY=1` (or `DO_NOT_TRACK=1`) to turn them off. See [how Saer handles your code](https://saer.app/docs/privacy-and-security#anonymous-counts).

Without an account, `saer scan` runs the free preview (`saer scan --free` does the same thing explicitly) and prints the top findings in Terminal. The free preview writes summary.json, report.md and a designed report.html inside .saer. It shows up to five exact colour replacements, source context and coverage limits. It does not provide the full system model, reference, component analysis, agent tools or CI access. Use `saer` and `/free`, then `/report` if you prefer the interactive workspace.

## 3. Sign in

Run `saer login`, or [sign in on saer.app](https://saer.app/beta), and accept the terms. Access is free while you try it, including the agent tools, with no card. Full local scans and reports stay free; agent tools, CI and cloud history need Pro once your free access ends. Run `saer login` before `saer scan --full`: without it the full scan stops with "Full reports and exports need premium access" (exit code 3). On a machine with no browser, `saer login --no-browser` prints an address and a device code to approve on another device. Saer verifies and downloads the separate protected engine automatically; there is no ZIP or repository invitation.

Connect once and run full analysis:

```
$ saer login
$ saer scan --full
```

Full beta includes every implemented local analysis domain, detailed reports, reference.md, all 23 coding-agent tools and optional CI/cloud history. Run another scan after signing in; an existing free report does not expand automatically.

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
