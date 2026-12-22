<p align="center">
  <a href="https://saer.app"><img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-banner.png" alt="Saer" width="720"></a>
</p>

<h3 align="center">Catch design-system drift in AI-written code.</h3>

<p align="center">
  Saer works out the tokens and components your code really uses, then checks what AI coding agents write against them, in the agent loop and on pull requests.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/saer-cli"><img alt="npm version" src="https://img.shields.io/npm/v/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="https://github.com/Sammii-HK/saer-cli/blob/main/LICENSE"><img alt="MIT licence" src="https://img.shields.io/npm/l/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="https://github.com/Sammii-HK/saer-cli"><img alt="GitHub stars" src="https://img.shields.io/github/stars/Sammii-HK/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="https://github.com/Sammii-HK/saer-cli/blob/main/action/README.md"><img alt="GitHub Action v0.1.0" src="https://img.shields.io/badge/GitHub_Action-v0.1.0-CCF676?style=flat-square&labelColor=121416&logo=githubactions&logoColor=white"></a>
  <img alt="Runs on Apple Silicon Macs and Linux" src="https://img.shields.io/badge/runs_on-macOS_and_Linux-CCF676?style=flat-square&labelColor=121416">
</p>

<p align="center">
  <a href="#try-it">Try it</a> &nbsp;|&nbsp;
  <a href="#what-it-finds">What it finds</a> &nbsp;|&nbsp;
  <a href="#use-it-with-your-agent">Agents</a> &nbsp;|&nbsp;
  <a href="#in-pull-requests">Pull requests</a> &nbsp;|&nbsp;
  <a href="#how-accurate-is-it">Accuracy</a> &nbsp;|&nbsp;
  <a href="#faq">FAQ</a> &nbsp;|&nbsp;
  <a href="https://saer.app/docs">Docs</a>
</p>

```sh
npx saer-cli@latest scan
```

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/saer-demo.gif" alt="An animated terminal. saer scan reports 2 findings worth acting on in a made-up example app, each with its file and line and a fix. saer ci then fails a pull request with 16 blocking findings, each with the rule and the exact fix." width="713">
  <br>
  <sub>Real <code>saer scan</code> and <code>saer ci</code> output on a made-up example app, with the idle waits cut. Nothing is uploaded.</sub>
</p>

## What it does

- **Reads your code.** Works out your tokens, components and variants locally, with no AI model in the scan.
- **Guards your agents.** Gives Claude Code, Cursor and Codex your real tokens and components over MCP, and checks what they write.
- **Checks pull requests.** Flags new drift on the lines a change adds, each with the file, the line and the exact fix.

## Try it

```sh
npx saer-cli@latest scan    # free: a scan and a report, no sign-in
npx saer-cli@latest fix     # free: preview the certain fixes, writes nothing
npm install -g saer-cli     # or put `saer` on your PATH
saer login                  # sign in: the full engine
saer init                   # signed in: scan, connect agents, add a PR check
```

`saer scan`, its report and `saer fix` are free with no sign-in, and your code stays on your machine. Signing in adds which findings to act on first, component checks, agent tools and `saer ci`; what each plan includes is at [saer.app/pricing](https://saer.app/pricing). The pictures on this page show the full scan on the example app.

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/terminal-scan-dark.webp" alt="Terminal output of saer scan on the example app: two findings worth acting on, each with file, line, a plain sentence and a fix line, then the advisories kept back and the next commands." width="700">
</p>

## What it finds

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-what-it-finds.png" alt="Six cards of real findings from the example app. Hard-coded values: InvoiceRow.tsx line 5, a hex colour equal to the token success. Off-token values: InvoiceRow.tsx, a colour close to brand but not equal. Hand-built UI: PlanPicker.tsx line 7, a raw button where Button exists. Duplicate components: Button defined twice. Accessibility: SettingsPage.tsx line 10, focus not visible. Unused tokens: brand-soft is declared and nothing uses it." width="760">
</p>

Every finding names the file and line where it has one, says why, and gives the fix. The report Saer writes on your machine shows them with the code beside them:

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/npm-report-light-dark.png" alt="The Saer HTML report for the example app, in light and dark: the headline '2 findings worth acting on', a bar and three tiles for the Act, Advisory and Inventory tiers, and the next commands to run." width="760">
</p>

## Fix what is certain

`npx saer-cli@latest fix` shows what it would change. Add `--write --branch` and it makes one commit on a new branch, never pushed. It ties labels to their fields, puts back focus rings, adds reduced-motion fallbacks and swaps a spacing or radius value for the token that equals it. `--matches` also swaps a colour that equals a token. Names, alt text and contrast are suggestions only (`--suggestions`). `--json` prints the result as data, and `--restore` puts a backup back. No sign-in and no network.

## Use it with your agent

Give Claude Code, Codex or Cursor [the agent setup page](https://saer.app/docs/agent-setup). It installs Saer, scans, connects itself over MCP and sets up the pull request check, and stops where a person has to act.

```text
Set up Saer in this repository by following https://saer.app/docs/agent-setup
Stop and ask me when the page says a person must act. Do not push, merge or
change repository secrets. When you finish, send the report the page asks for.
```

## In pull requests

```yaml
runs-on: macos-15            # saer ci needs an Apple Silicon runner for now
steps:
  - uses: actions/checkout@v4
    with: { fetch-depth: 0 }
  - uses: Sammii-HK/saer-cli/action@v0.1.0
    with:
      token: ${{ secrets.SAER_CI_TOKEN }}
```

The job fails on a new raw value that matches one of your tokens, a variant a component does not declare, and hand-built UI where you already have the component. It judges only the lines the change adds. The [Action's README](https://github.com/Sammii-HK/saer-cli/blob/main/action/README.md) has a complete workflow and the inputs. The Saer GitHub App, for a check and suggested changes on the pull request, is coming soon.

<p align="center">
  <img src="https://raw.githubusercontent.com/Sammii-HK/saer-cli/main/docs/assets/terminal-ci-dark.webp" alt="Terminal output of saer ci on a pull request that adds a billing screen: 16 blocking findings, shown for two of them with the line, the rule and the exact fix." width="700">
</p>

## How accurate is it

**93% of the findings we checked were not false alarms, on 70 repositories Saer had not been tuned on.**

That is the default list you get after signing in. Two AI models, not people, judged 128 findings against the source, and the harsher verdict counted (95% interval 87% to 96%). It was measured on an earlier version of the engine. The free scan is a broader, unranked list and was not part of that test, so its less certain findings are labelled.

Saer is a focused checker, not a full audit: it misses things, and an empty report does not mean the code is clean. The [full method and its limits](https://github.com/Sammii-HK/saer-cli/blob/main/docs/findings.md) are published. If Saer gets something wrong in your code, please [tell us](https://github.com/Sammii-HK/saer-cli/blob/main/CONTRIBUTING.md#report-a-wrong-finding).

## FAQ

<details>
<summary><b>Which platforms does it run on?</b></summary>

Apple Silicon Macs, and Linux on x64 and arm64 with glibc 2.28 or newer (Ubuntu 20.04, Debian 10, RHEL 8 and later), with Node 18 or newer. On Linux you get `saer scan` and `saer fix`. The full scan, agent tools and `saer ci` run on Apple Silicon Macs only for now, so the Action needs a macOS arm64 runner. On Alpine, Intel Macs and Windows the package installs, and `saer` says it does not run there and what to use instead.
</details>
<details>
<summary><b>What does installing it do?</b></summary>

Nothing runs at install time: no postinstall script and no network call. It does not edit your shell profile; npm puts `saer` on your PATH. The free engine arrives with the install, in a package for your platform that npm picks for you (`@lunar-computing/saer-darwin-arm64` on an Apple Silicon Mac, `saer-linux-x64` or `saer-linux-arm64` on Linux). If that package is not there, for example because optional packages are switched off, `saer` on Linux tells you how to install it. On a Mac the first `saer scan` or `saer fix` downloads the engine from saer.app instead, checks it against a signed manifest and a SHA-256, and keeps it in a private folder under `~/.local/share/saer`. `npm install -g saer-cli@latest` updates the launcher and `saer update` updates the engine.
</details>
<details>
<summary><b>Does it upload my code?</b></summary>

No. Scans read local files and do not upload them. Free scans and `saer fix` run offline once installed. Signed-in commands send only your sign-in and a random nonce to check access. The launcher counts anonymous use: the first scan or fix on a computer, the first of each day and week, a return in a later week, and the first fix applied. It sends only the name of the count, never code, paths, names, findings or an identifier. It tells you in the terminal before it sends anything, and `saer telemetry off`, `SAER_NO_TELEMETRY=1` or `DO_NOT_TRACK=1` stops it. CI runs send nothing.
</details>

<details>
<summary><b>What is open and what is closed?</b></summary>

Open under the MIT licence: this launcher package, the [GitHub Action](https://github.com/Sammii-HK/saer-cli/tree/main/action), the [documentation](https://github.com/Sammii-HK/saer-cli/tree/main/docs) and the instructions written into `AGENTS.md` or `CLAUDE.md`. Closed but free to use: the analysis engine, which comes in the per-platform packages. It is free to use under the Saer free-to-use licence, in the LICENSE file of each platform package (not MIT). Paid features are delivered after you sign in and are covered by the terms you accept then.
</details>

## What's new in 0.2.0-beta.13

- `saer fix` is free, with no sign-in. It previews first, and can be undone.
- `npx saer-cli@latest scan` is the one command to start with. A mistyped command names the nearest one, and help fits one screen.
- Scans take about a third less time: 37% less on a project of 3,512 files, 30% less on one of 162.
- The report groups the same problem into one entry, and lists possible colour matches apart. Every next step can be copied, also when you use npx.
- Fewer false alarms on clicks, focus, contrast, names and copied-in libraries.
- Every release's changes, newest first, are in [CHANGELOG.md](https://github.com/Sammii-HK/saer-cli/blob/main/packages/saer-cli/CHANGELOG.md). The same file is inside the installed package, at `node_modules/saer-cli/CHANGELOG.md`.

## Star, contribute, report

**Star the repo.** If Saer is useful to you, [a star on GitHub](https://github.com/Sammii-HK/saer-cli) helps other people find it. That is all it is for: nothing is offered in return.
Contributions to the open parts are welcome: see [CONTRIBUTING.md](https://github.com/Sammii-HK/saer-cli/blob/main/CONTRIBUTING.md). To report a security problem, see [SECURITY.md](https://github.com/Sammii-HK/saer-cli/blob/main/SECURITY.md). To build the launcher from source, see [`packages/saer-cli`](https://github.com/Sammii-HK/saer-cli/tree/main/packages/saer-cli). Licence: MIT for this launcher. The analysis engine in the platform packages is free to use under the Saer free-to-use licence, not MIT.
