# Saer

Saer works out the design system your code really uses (tokens, components, the variants people actually use) and checks what AI coding agents write against it, in the agent loop over MCP and on pull requests in CI.

Website and documentation: https://saer.app

## Install

```sh
npm install -g saer-cli          # puts `saer` on your PATH
npx saer-cli init                # in your project: scan, connect your agents, check pull requests
```

On a machine without Node, and in CI:

```sh
curl -fsSL https://saer.app/install | sh
```

Then, in your project:

```sh
saer scan          # the free colour preview: no account, works offline after the first download
saer login         # sign in; installs the full analysis engine
saer init          # scan, connect Claude Code, Cursor or Codex, add a pull request check
```

Access is free while you try it, terms to be confirmed.

## Platform

Saer's beta runs on macOS with Apple Silicon today. Linux and other platforms are coming. The npm package declares this, so npm refuses to install it elsewhere.

In CI this means the GitHub Action (in [`action/`](action/)) needs a macOS arm64 runner today, for example `macos-15`. Linux and other platforms are coming. The Action refuses a runner it cannot work on and a pull request from a fork, and reports that nothing was checked instead of a clean result.

## How accurate is it

These are the numbers we stand behind, with how they were measured.

- Findings Saer asks you to act on (the "act" tier) are true about 3 in 4 times: 74% weighted (interval 69 to 82), 75% unweighted. This is judged on 231 act findings across 19 repositories, blind, with one model family judging.
- About 1 in 12 of those act findings is false: 8.5% weighted (interval 4 to 14), 10.0% unweighted (23 of 231). The point estimate is under our 10% bar; the upper end of the interval is not.
- Package findings (components from an installed package): 82 of 91 true, 6 low, 3 false. A small sample.
- The best rules: focus-not-visible findings were 24 of 24 true; unused-component findings (components.unused) were 86% true (97% outside one repository). The weakest rule is contrast: 60% true, 11% false.
- Speed: the median default scan takes about 1.6 seconds on the held-out set, at most 12 seconds.
- Reuse benchmark (October): hand-built UI where a component already existed in 22 of 48 runs without Saer and 5 of 48 with it. Not re-run for this release.
- Type-error benchmark (December rerun): 1 of 72 runs with Saer added new type errors, against 8 of 72 without. A small run, not an unseen test, and not re-checked for this release.

We do not claim zero false positives, and the bar of "no unresolved false-positive class" is not met. Four kinds of false positive each have three or more false cases in the judged set and are open:

1. A component used through a barrel re-export or a default import.
2. A contrast colour read from the wrong stylesheet.
3. Contrast on an icon or glyph.
4. Contrast on a selector that is never rendered.

If Saer reports something wrong in your code, please [tell us](CONTRIBUTING.md#report-a-wrong-finding): that is the most useful contribution there is.

## What is open and what is closed

Open, in this repository, under the MIT licence:

- the `saer` launcher and its npm package, [`packages/saer-cli`](packages/saer-cli/) (the part that installs, verifies and starts everything else);
- the GitHub Action, [`action/`](action/);
- the documentation, [`docs/`](docs/) (copied from saer.app, which is the canonical copy);
- a shadcn-style component registry, [`registry/`](registry/);
- the instructions Saer writes into `AGENTS.md` or `CLAUDE.md`, [`agent-rules/`](agent-rules/), and the Claude Code plugin that connects the `saer mcp` server, [`plugins/saer`](plugins/saer/).

Closed:

- the analysis engine, which works out the system and checks changes. It is downloaded after you sign in, checked against a signed manifest and a SHA-256 before it is installed, and kept in a private folder under `~/.local/share/saer`.

What stays on your machine: scans read local files and do not upload them. Free scans run offline once installed. Premium commands send only your sign-in and a random nonce to check access. The launcher can count anonymous free scans per day (no code, paths, names or identifiers) and says so once; set `SAER_NO_TELEMETRY=1` or `DO_NOT_TRACK=1` to turn that off. CI runs send nothing.

## Using it on pull requests

```yaml
- uses: Sammii-HK/saer-public/action@main   # pin a tag or a commit once one exists
  with:
    token: ${{ secrets.SAER_CI_TOKEN }}
```

See [`action/README.md`](action/README.md) and this repository's own workflow, [`.github/workflows/saer.yml`](.github/workflows/saer.yml), which runs the Action on its own pull requests.

## Contributing

Contributions are welcome to the open parts only, with a DCO sign-off. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## Licence

MIT, see [LICENSE](LICENSE). The analysis engine is not part of this repository and is not covered by it.
