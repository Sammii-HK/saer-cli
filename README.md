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
  <a href="#faq"><img alt="Runs on macOS with Apple Silicon" src="https://img.shields.io/badge/macOS-Apple_Silicon-CCF676?style=flat-square&labelColor=121416"></a>
</p>

```sh
npx saer-cli@latest scan
```

<p align="center">
  Free, with no account, on Macs with Apple Silicon. Your code is never uploaded.<br>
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

## With your coding agent

This part needs an account with [Pro or Team](https://saer.app/pricing). Saer gives Claude Code, Cursor and Codex your real tokens and components over MCP, and checks what they write.

```sh
npx saer-cli login
npx saer-cli agent claude   # cursor, codex
```

Or let the agent do the setup: give it [the setup page](https://saer.app/docs/agent-setup), which stops where a person has to decide.

## On pull requests

This part needs an account too. The [GitHub Action](action/README.md) judges only the lines a change adds. It fails on a raw value that equals a token, a variant that does not exist, and hand-built UI where you have the component.

```yaml
runs-on: macos-15   # Apple Silicon
steps:
  - uses: actions/checkout@v4
    with: { fetch-depth: 0 }
  - uses: Sammii-HK/saer-cli/action@v0.1.0
    with:
      token: ${{ secrets.SAER_CI_TOKEN }}
```

`npx saer-cli ci connect` makes the key and stores it as that secret. GitHub may charge for the time a macOS runner takes. Start from the [complete workflow](action/examples/saer.yml).

## How accurate is it

**93% of the findings we checked were not false alarms, on 70 repositories Saer had not been tuned on.**

That is the default list you get after signing in, on an earlier engine, judged by two AI models and not by people. The free scan is a wider list and was not part of the test. Saer also misses things, so an empty list is not a clean result. Read [the method and its limits](docs/findings.md#how-accurate-is-it), or [report a wrong finding](CONTRIBUTING.md#report-a-wrong-finding).

## What's new in 0.2.0-beta.13

- `fix` is free, with no account. It previews first, and every write can be undone.
- Scans are faster: 37% less time on a project of 3,512 files, 30% less on one of 162.
- The report groups the same problem into one entry, and keeps possible colour matches apart.
- Fewer false alarms on clicks, focus, contrast and names.
- Every next step Saer prints can be copied and run as it is.

Every release is in the [changelog](packages/saer-cli/CHANGELOG.md).

## FAQ

<details>
<summary><b>Where does it run?</b></summary>

Saer needs a Mac with Apple Silicon, and Node 18 or newer. Releases are tested on macOS 26, and the previous one was also run on macOS 15; older versions are untested. Linux is next. On any other system the package installs, and says that it does not run there yet.
</details>

<details>
<summary><b>What does it send?</b></summary>

Scans and fixes never send your code, paths or findings, and the free ones work offline once installed.

Saer counts anonymous use: the first scan or fix on a computer, the first of each day and week, a return in a later week, and the first fix applied. It sends only the name of the count, tells you in the terminal first, and sends nothing from CI. `npx saer-cli@latest telemetry off` stops it. Signed-in commands also check your access online. More in [how Saer handles your code](docs/privacy-and-security.md).
</details>

<details>
<summary><b>What is free, and what needs an account?</b></summary>

Free, with no account: the scan, the report and the safe fixes. An account adds which findings to act on first, component checks and the pull request check. The agent tools need Pro or Team. See [plans](https://saer.app/pricing).
</details>

<details>
<summary><b>Can I leave files out?</b></summary>

Yes. Saer follows your `.gitignore`, and `{ "ignore": ["src/old/**"] }` in `saer.config.json` leaves out more.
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
