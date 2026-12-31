<p align="center">
  <a href="https://saer.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
      <img src="docs/assets/logo-light.svg" alt="Saer" width="162">
    </picture>
  </a>
</p>

<h1 align="center">Catch design-system drift in AI-written code. Then&nbsp;fix&nbsp;it.</h1>

<p align="center">
  Saer finds hard-coded colours, spacing and accessibility slips in your front end, and fixes the certain ones.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/saer-cli"><img alt="npm version" src="https://img.shields.io/npm/v/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="#open-and-closed"><img alt="Launcher licence: MIT" src="https://img.shields.io/badge/launcher-MIT-CCF676?style=flat-square&labelColor=121416"></a>
  <a href="#faq"><img alt="Runs on Linux and on Macs with Apple Silicon" src="https://img.shields.io/badge/runs_on-Linux_and_macOS-CCF676?style=flat-square&labelColor=121416"></a>
</p>

```sh
npx saer-cli@latest scan
```

<p align="center">
  Free, with no account, on Linux and on Macs with Apple Silicon. Your code is never uploaded.<br>
  <a href="https://saer.app/docs">Docs</a> &nbsp;|&nbsp;
  <a href="https://saer.app/example-report">Example report</a> &nbsp;|&nbsp;
  <a href="#faq">What it sends</a> &nbsp;|&nbsp;
  <a href="packages/saer-cli/CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/assets/hero-small-dark.svg">
    <source media="(max-width: 600px)" srcset="docs/assets/hero-small-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
    <img src="docs/assets/hero-light.svg" alt="Saer in three steps on a made-up booking app. Scan: 10 findings in 4 files, plus 2 possible colour matches. Fix: 10 findings before, 3 now, on a new branch, with the command that undoes it. The diff: spacing, a corner and a red written by hand become the app's own tokens, and a label is tied to its field." width="1080">
  </picture>
  <br>
  <sub>Real output on Quillfold, a made-up app, shortened. <code>--matches</code> includes colours, and <code>fix</code> alone only previews.</sub>
</p>

## Try it, then keep it

```sh
# Find, with a report in .saer/
npx saer-cli@latest scan

# Preview, writes nothing
npx saer-cli@latest fix

# One commit on a new branch
npx saer-cli@latest fix --write --branch

# Keep it in the project
npm i -D saer-cli
```

`--write` needs a clean git tree, so commit your own work first. Once Saer is in your project, run `npx saer-cli scan`, and add `.saer/` to your `.gitignore`.

## What it finds, and what it fixes

There are no rules to write. Saer reads your tokens from your own code (Tailwind v3 or v4, or CSS variables) and compares the rest with them, whoever wrote it.

| It finds | What Saer does |
|---|---|
| A colour that equals a token: `#c0362c` is `danger` | Swaps it if you add `--matches` |
| A colour close to one: `#5c4cd8` is nearly `brand` | Leaves it to you |
| Spacing or radius by hand: `rounded-[14px]` is `rounded-lg` | Fixes it where the look stays the same |
| A label tied to no field | Ties it to the field beside it |
| A field with no visible focus | Puts back your own focus ring |
| Animation with no reduced-motion fallback | Adds one |
| No name, no alt text or low contrast | Suggests, never writes |
| Hand-built or duplicate components | Lists them, with an account |

It reads React, Vue, Svelte, Astro, Angular and HTML files, with CSS, Sass or Less. `fix` writes to CSS, SCSS, Less, JavaScript and TypeScript files, and lists the rest for you. [What it reads in each stack](docs/stacks.md).

The values in the table are from the example app. This is part of the commit Saer made there:

```diff
  // src/features/classes/ClassCard.tsx
- <article className="rounded-[14px] border border-line bg-surface p-6">
+ <article className="rounded-lg border border-line bg-surface p-6">

  /* src/styles/globals.css */
+ @media (prefers-reduced-motion: reduce) {
+   *,
+   *::before,
+   *::after {
+     animation-duration: 0.01ms !important;
  ...
```

The report shows every place in your code, with a prompt to copy for your coding agent.

<p align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/assets/report-small-dark.webp">
    <source media="(max-width: 600px)" srcset="docs/assets/report-small-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/report-dark.webp">
    <img src="docs/assets/report-light.webp" alt="The first screen of the free report for Quillfold: 10 findings in 4 files, 6 high, 3 medium and 1 low, plus 2 colours written by hand that look like tokens, and a line for each file that marks where its findings are." width="1000">
  </picture>
</p>

## On every pull request, free

```sh
npx saer-cli@latest check             # what does this branch bring in?
npx saer-cli@latest init --github     # add it to every pull request
npx saer-cli@latest init --comment    # the same, with one comment on each
```

It fails only when a change brings in a new problem. What was there before never fails it, so you can add it to an old project today. It needs no account and no secret. In GitHub Actions it marks the lines and shows the fix. The [GitHub Action](action/README.md) adds the full report and one comment, kept up to date.

It runs on GitHub's standard Linux runner, `ubuntu-latest`.

To show a result to your team, `npx saer-cli@latest scan --share` prints a short text for Slack or a pull request, with no file names and no code. Nothing is uploaded.

## With your coding agent

**Free:** the [Claude Code plugin](plugins/saer/) has Claude check its own interface changes before it says it is done.

```sh
npm install --save-dev saer-cli
claude plugin marketplace add Sammii-HK/saer-cli
claude plugin install saer@saer
```

**Early access, with [an account](https://saer.app/pricing):** Claude Code, Cursor and Codex can look up your real tokens and components over MCP before they build.

```sh
npx saer-cli login
npx saer-cli agent claude   # cursor, codex
```

Or let the agent do the setup: give it [the setup page](https://saer.app/docs/agent-setup), which stops where a person has to decide.

## How accurate is it

**93% of the findings we checked were not false alarms, on 70 repositories Saer had not been tuned on.**

That is the default list you get after signing in, on an earlier engine, judged by two AI models and not by people. The free scan is a wider list and was not part of the test. Saer also misses things, so an empty list is not a clean result. Read [the method and its limits](docs/findings.md#how-accurate-is-it), or [report a wrong finding](CONTRIBUTING.md#report-a-wrong-finding).

## What's new in 0.2.3

- **A button with nothing in it now fails the check.** A screen reader announces it with no name. A link with nothing in it is reported as a warning.
- **React: more that screen reader users hit.** A button that opens part of the page without saying so, and a label not tied to its field, now fail the check.
- **The same code written twice.** Signed in, Saer lists a definition written in several files and long runs of lines written twice.
- **Markup written again and again.** Signed in, Saer lists the same block in several files, the same block repeated in one file, and lists written out by hand.
- **A slow clock no longer stops an install.** A computer up to five minutes out can install and sign in.

Since 0.2.0 Saer runs on Linux, reads every front-end app in a repository, and has no beta label. The free scan, the safe fixes and the pull request check are the stable part. What needs an account is still early access, and checkout is closed.
Every release is in the [changelog](packages/saer-cli/CHANGELOG.md).

## FAQ

<details>
<summary><b>Where does it run?</b></summary>

Macs with Apple Silicon, and Linux on x64 and arm64 with glibc 2.28 or newer (Ubuntu 20.04, Debian 10, RHEL 8 and later), with Node 18 or newer. Mac releases are tested on macOS 26 and macOS 15; older versions are untested. On Linux you get everything that is free: the scan, the fixes and the check on pull requests. The full scan, the agent tools and the Team check need a Mac with Apple Silicon for now. Saer does not run on Alpine, Intel Macs or Windows. There the package installs, and `saer` says what to use instead.
</details>

<details>
<summary><b>What does it send?</b></summary>

Scans and fixes never send your code, paths or findings, and the free ones work offline once installed.

Saer counts anonymous use: the first scan, fix or check on a computer, the first of each day and week, a return in a later week, and the first fix applied, including runs by scripts and coding agents. It sends only the name of the count, prints a notice on the error output first, and sends nothing from CI or a container. `npx saer-cli@latest telemetry off` stops it. Signed-in commands also check your access online. More in [how Saer handles your code](docs/privacy-and-security.md).
</details>

<details>
<summary><b>What is free, and what needs an account?</b></summary>

Free, with no account: the scan, the report, the safe fixes and the check on pull requests. An account adds which findings to act on first, component checks and your team's own rules. The agent tools need Pro or Team. All of that is early access for now, and checkout is closed. See [plans](https://saer.app/pricing).
</details>

<details>
<summary><b>Can I leave files out?</b></summary>

Yes. `saer-ignore-next-line <rule>: <reason>` leaves out one line. Saer follows your `.gitignore`, and `{ "ignore": ["src/old/**"] }` in `saer.config.json` leaves out more.
</details>

<details>
<summary><b>How do I undo a fix?</b></summary>

With `--branch`, revert the one commit: Saer prints the command. With `--write` alone it keeps a backup, and `fix --restore` with the ID it printed shows the undo and how to apply it. Run your own build and tests after any fix.
</details>

<details>
<summary><b>Does it use an AI model?</b></summary>

No. The same code, settings and version give the same findings.
</details>

## Open and closed

**Open, MIT:** the [launcher](packages/saer-cli/), the [GitHub Action](action/), the [docs](docs/), the [agent rules](agent-rules/), the [Claude Code plugin](plugins/saer/) and a small [component registry](registry/).

**Closed:** the analysis engine. The free engine comes with the npm package, under its own free-to-use licence. The full engine is downloaded after you sign in, and checked before it is installed.

## Contributing

Wrong findings, bugs and ideas are welcome as [issues](https://github.com/Sammii-HK/saer-cli/issues/new/choose), and changes to the open parts as [pull requests](CONTRIBUTING.md). For a security problem, see [SECURITY.md](SECURITY.md). If Saer helps you, a star helps other people find it.
