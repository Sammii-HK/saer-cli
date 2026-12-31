<p align="center">
  <a href="https://saer.app"><img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-logo.png" alt="Saer" width="162"></a>
</p>

<h1 align="center">Catch design-system drift in AI-written code. Then&nbsp;fix&nbsp;it.</h1>

<p align="center">
  Saer is a free design system linter. It finds hardcoded colours, spacing and accessibility slips in your front end, and fixes the certain ones.
</p>

```sh
npx saer-cli@latest scan
```

<p align="center">
  Free, with no account, on Linux and on Macs with Apple Silicon. Your code is never uploaded.<br>
  <a href="https://saer.app/docs">Docs</a> &nbsp;|&nbsp;
  <a href="https://saer.app/example-report">Example report</a> &nbsp;|&nbsp;
  <a href="#faq">What it sends</a> &nbsp;|&nbsp;
  <a href="https://github.com/Sammii-HK/saer-cli/blob/main/packages/saer-cli/CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-scan.png" alt="Step 1, scan, on a made-up booking app: 10 findings in 4 files, such as a label not tied to a field and spacing written by hand, plus 2 possible colour matches." width="318">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-fix.png" alt="Step 2, fix: 10 findings before, 3 now, on a new branch, with the command that undoes it. Step 3, read the diff: spacing, a corner and a red written by hand become the app's own tokens." width="318">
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

## Design system linting: what it finds, and what it fixes

There are no rules to write. Saer works as a design token linter and an accessibility linter in one: it reads your tokens from your own code (Tailwind v3 or v4, or CSS variables) and compares the rest with them, whoever wrote it.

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

It reads React, Vue, Svelte, Astro, Angular and HTML files, with CSS, Sass or Less. `fix` writes to CSS, SCSS, Less, JavaScript and TypeScript files, and lists the rest for you. [What it reads in each stack](https://github.com/Sammii-HK/saer-cli/blob/main/docs/stacks.md).

The report shows every place in your code, with a prompt to copy for your coding agent.

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-report.png" alt="The first screen of the free report for Quillfold: 10 findings in 4 files, 6 high, 3 medium and 1 low, plus 2 colours written by hand that look like tokens, and a line for each file that marks where its findings are." width="500">
</p>

## On pull requests, and with your coding agent

- **Pull requests, free:** `npx saer-cli@latest check` fails only on problems a change brings in, and `npx saer-cli@latest init --github` adds it to every pull request. It needs no account and no secret. The [GitHub Action](https://github.com/Sammii-HK/saer-cli/blob/main/action/README.md) adds the full report and one comment, and `init --comment` sets up the comment for you. It runs on `ubuntu-latest`.
- **Show your team, free:** `npx saer-cli@latest scan --share` prints a short text for Slack or a pull request, with no file names and no code. Nothing is uploaded.
- **Claude Code, free:** the [plugin](https://github.com/Sammii-HK/saer-cli/blob/main/plugins/saer/README.md) has Claude check its own interface changes before it says it is done.
- **Agents, early access, with an account:** Claude Code, Cursor and Codex can look up your real tokens and components over MCP before they build: `npx saer-cli login`, then `npx saer-cli agent claude`.

See [plans](https://saer.app/pricing), or give your agent [the setup page](https://saer.app/docs/agent-setup).

## How accurate is it

**93% of the findings we checked were not false alarms, on 70 repositories Saer had not been tuned on.**

That is the default list you get after signing in, on an earlier engine, judged by two AI models and not by people. The free scan is a wider list and was not part of the test. Saer also misses things, so an empty list is not a clean result. Read [the method and its limits](https://github.com/Sammii-HK/saer-cli/blob/main/docs/findings.md#how-accurate-is-it), or [report a wrong finding](https://github.com/Sammii-HK/saer-cli/blob/main/CONTRIBUTING.md#report-a-wrong-finding).

## What's new in 0.2.3

- **A button with nothing in it now fails the check.** A screen reader announces it with no name. A link with nothing in it is reported as a warning.
- **React: more that screen reader users hit.** A button that opens part of the page without saying so, and a label not tied to its field, now fail the check.
- **The same code written twice.** Signed in, Saer lists a definition written in several files and long runs of lines written twice.
- **Markup written again and again.** Signed in, Saer lists the same block in several files, the same block repeated in one file, and lists written out by hand.
- **A slow clock no longer stops an install.** A computer up to five minutes out can install and sign in.

Since 0.2.0 Saer runs on Linux, reads every front-end app in a repository, and has no beta label. The free scan, the safe fixes and the pull request check are the stable part. What needs an account is still early access, and checkout is closed.
Every release is in the [changelog](https://github.com/Sammii-HK/saer-cli/blob/main/packages/saer-cli/CHANGELOG.md).

## FAQ

<details>
<summary><b>Where does it run?</b></summary>

Macs with Apple Silicon, and Linux on x64 and arm64 with glibc 2.28 or newer (Ubuntu 20.04, Debian 10, RHEL 8 and later), with Node 18 or newer. Mac releases are tested on macOS 26 and macOS 15; older versions are untested. On Linux you get everything that is free: the scan, the fixes and the check on pull requests. The full scan, the agent tools and the Team check need a Mac with Apple Silicon for now. Saer does not run on Alpine, Intel Macs or Windows. There the package installs, and `saer` says what to use instead.
</details>

<details>
<summary><b>What does installing it do?</b></summary>

Nothing runs at install time: there is no postinstall script. npm also fetches the engine, about 14 MB, as a package for your platform (for example `@lunar-computing/saer-linux-x64`). If npm skipped it, for example because optional packages are off, the first scan on a Mac downloads the engine from saer.app and checks it against a signed manifest and a SHA-256. On Linux, `saer` tells you how to install the package.
</details>

<details>
<summary><b>What does it send?</b></summary>

Scans and fixes never send your code, paths or findings, and the free ones work offline once installed.

Saer counts anonymous use: the first scan, fix or check on a computer, the first of each day and week, a return in a later week, and the first fix applied, including runs by scripts and coding agents. It sends only the name of the count, prints a notice on the error output first, and sends nothing from CI or a container. `npx saer-cli@latest telemetry off` stops it. Signed-in commands also check your access online.
</details>

<details>
<summary><b>Can I leave files out?</b></summary>

Yes. `saer-ignore-next-line <rule>: <reason>` leaves out one line. Saer follows your `.gitignore`, and `{ "ignore": ["src/old/**"] }` in `saer.config.json` leaves out more.
</details>

<details>
<summary><b>What is open, and what is closed?</b></summary>

This launcher, the GitHub Action and the docs are open under the MIT licence. The analysis engine is closed: the free engine has its own free-to-use licence, in the platform package. The full engine is downloaded after you sign in.
</details>

Wrong findings, bugs and ideas are welcome as [issues](https://github.com/Sammii-HK/saer-cli/issues/new/choose). For a security problem, see [SECURITY.md](https://github.com/Sammii-HK/saer-cli/blob/main/SECURITY.md).
