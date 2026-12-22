<p align="center">
  <a href="https://saer.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
      <img src="docs/assets/banner-light.svg" alt="Saer" width="640">
    </picture>
  </a>
</p>

<h3 align="center">Catch design-system drift in AI-written code.</h3>

<p align="center">
  Saer works out the tokens and components your code really uses, then checks what AI coding agents write against them, in the agent loop and on pull requests. Live and free to start.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/saer-cli"><img alt="npm version" src="https://img.shields.io/npm/v/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/github/license/Sammii-HK/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="https://github.com/Sammii-HK/saer-cli"><img alt="GitHub stars" src="https://img.shields.io/github/stars/Sammii-HK/saer-cli?style=flat-square&color=CCF676&labelColor=121416"></a>
  <a href="action/README.md"><img alt="GitHub Action v0.1.0" src="https://img.shields.io/badge/GitHub_Action-v0.1.0-CCF676?style=flat-square&labelColor=121416&logo=githubactions&logoColor=white"></a>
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
  <img src="docs/assets/saer-demo.gif" alt="An animated terminal. saer scan reports findings in a made-up example app, each with its file and line and a fix, then saer ci checks a pull request and fails on the blocking ones." width="720">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/report-hero-dark.webp">
    <img src="docs/assets/report-hero-light.webp" alt="The Saer HTML report for a made-up example app: the headline '2 findings worth acting on', a bar and three tiles for the Act, Advisory and Inventory tiers, and the next commands to run." width="880">
  </picture>
  <br>
  <sub>The report Saer writes on your machine, here for a made-up example app. Nothing is uploaded.</sub>
</p>

## What it does

<table>
  <tr>
    <td width="48" align="center"><img src="docs/assets/icon-scan.svg" width="28" alt=""></td>
    <td><b>Reads your code.</b> Works out your tokens, components and variants locally, with no AI model in the scan.</td>
  </tr>
  <tr>
    <td width="48" align="center"><img src="docs/assets/icon-agent.svg" width="28" alt=""></td>
    <td><b>Guards your agents.</b> Gives Claude Code, Cursor and Codex your real tokens and components over MCP, and checks what they write.</td>
  </tr>
  <tr>
    <td width="48" align="center"><img src="docs/assets/icon-pull-request.svg" width="28" alt=""></td>
    <td><b>Checks pull requests.</b> Flags new drift on the lines a change adds, each with the file, the line and the exact fix.</td>
  </tr>
</table>

## Try it

```sh
npx saer-cli@latest scan    # free: a scan and a report, no sign-in
npx saer-cli@latest fix     # free: preview the certain fixes, writes nothing
npm install -g saer-cli     # or put `saer` on your PATH. No npm? curl -fsSL https://saer.app/install | sh
saer login                  # sign in: installs the full analysis engine
saer init                   # signed in: scan, connect your agents, add a pull request check
```

`saer scan`, its report and `saer fix` are free with no sign-in, and your code stays on your machine. Signing in adds which findings to act on first, component checks, agent tools and `saer ci`; what each plan includes is at [saer.app/pricing](https://saer.app/pricing).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/terminal-scan-dark.webp">
    <img src="docs/assets/terminal-scan-light.webp" alt="Terminal output of saer scan on the example app: two findings worth acting on, each with file, line, a plain sentence and a fix line, then the advisories kept back and the next commands." width="700">
  </picture>
  <br>
  <sub>Real <code>saer scan</code> output after <code>saer login</code>, shortened, on the example app.</sub>
</p>

## What it finds

Real findings from that example app:

| Kind | Example |
|---|---|
| Hard-coded values | `InvoiceRow.tsx:5` `#1f7a4d` is the value of colour token `success`; use `var(--color-success)` |
| Off-token values | `InvoiceRow.tsx` `#5c4cd8` is close to `brand` (`#5b4bd6`) but not equal |
| Hand-built UI | `PlanPicker.tsx:7` a raw `<button>` styled by hand where the codebase has `Button`; use `Button` |
| Duplicate components | `Button` is defined in `ui/Button.tsx` and again in `billing/PrimaryButton.tsx` |
| Accessibility | `SettingsPage.tsx:10` focus not visible: an `<input>` removes the outline (`outline-none`) |
| Unused tokens | `brand-soft` is declared and nothing uses it |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/report-findings-dark.webp">
    <img src="docs/assets/report-findings-light.webp" alt="Two finding cards from the Saer report: a typography value written by hand that equals a token, and a spacing value with a before and after of the line, each with a fix line and a copy button." width="700">
  </picture>
  <br>
  <sub>Each finding in the report shows the line, the fix and a way to say it is wrong.</sub>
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

The job fails on a new raw value that matches one of your tokens, a variant a component does not declare, and hand-built UI where you already have the component. It judges only the lines the change adds, and writes the result to the job summary and as annotations.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/terminal-ci-dark.webp">
    <img src="docs/assets/terminal-ci-light.webp" alt="Terminal output of saer ci on a pull request that adds a billing screen: 16 blocking findings, shown for two of them with the line, the rule and the exact fix." width="700">
  </picture>
  <br>
  <sub>Real <code>saer ci</code> output for a pull request that adds a billing screen, shortened.</sub>
</p>

A [complete workflow](action/examples/saer.yml), the inputs and what the Action sends are in [`action/README.md`](action/README.md). The Saer GitHub App, for a check and suggested changes on the pull request, is coming soon.

## How accurate is it

**93% of the findings we checked were not false alarms, on 70 repositories Saer had not been tuned on.**

That is the default list you get after signing in. Two AI models, not people, judged 128 findings against the source, and the harsher verdict counted (95% interval 87% to 96%). It was measured on an earlier version of the engine. The free scan is a broader, unranked list and was not part of that test, so its less certain findings are labelled.

Saer is a focused checker, not a full audit: it misses things, and an empty report does not mean the code is clean. The [full method and its limits](docs/findings.md) are published. If Saer gets something wrong in your code, please [tell us](CONTRIBUTING.md#report-a-wrong-finding).

## FAQ

<details>
<summary><b>Which platforms does it run on?</b></summary>

Apple Silicon Macs, and Linux on x64 and arm64 with glibc 2.28 or newer (Ubuntu 20.04, Debian 10, RHEL 8 and later), with Node 18 or newer. On Linux you get `saer scan` and `saer fix`. The full scan, agent tools and `saer ci` run on Apple Silicon Macs only for now, so the Action needs a macOS arm64 runner. Alpine, Intel Macs and Windows are not supported: there the package installs, and `saer` says so and what to use instead.
</details>

<details>
<summary><b>Does it upload my code?</b></summary>

No. Scans read local files and do not upload them. Free scans and `saer fix` run offline once installed. Signed-in commands send only your sign-in and a random nonce to check access. The launcher counts anonymous use: the first scan or fix on a computer, the first of each day and week, a return in a later week, and the first fix applied. It sends only the name of the count, never code, paths, names, findings or an identifier. It tells you in the terminal before it sends anything, and `saer telemetry off`, `SAER_NO_TELEMETRY=1` or `DO_NOT_TRACK=1` stops it. CI runs send nothing. More in [how Saer handles your code](docs/privacy-and-security.md).
</details>

<details>
<summary><b>What is open and what is closed?</b></summary>

Open here, under the MIT licence: the `saer` launcher and npm package ([`packages/saer-cli`](packages/saer-cli/)), the GitHub Action ([`action/`](action/)), the documentation ([`docs/`](docs/), copied from saer.app, which is the canonical copy), a shadcn-style component registry ([`registry/`](registry/)), the instructions written into `AGENTS.md` or `CLAUDE.md` ([`agent-rules/`](agent-rules/)) and the Claude Code plugin ([`plugins/saer`](plugins/saer/)).

Closed: the analysis engine. The free engine comes with the npm package. The full engine is downloaded after you sign in, checked against a signed manifest and a SHA-256 before it is installed, and kept in a private folder under `~/.local/share/saer`.
</details>

## Star, contribute, report

**Star this repo.** If Saer is useful to you, [a star on GitHub](https://github.com/Sammii-HK/saer-cli) helps other people find it. That is all it is for: nothing is offered in return.

Contributions to the open parts are welcome, with a DCO sign-off: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md). Licence: MIT, see [LICENSE](LICENSE), for the open parts of this repository. The analysis engine is not part of this repository; it ships in the per-platform packages under its own proprietary, free-to-use licence, which is not MIT.
