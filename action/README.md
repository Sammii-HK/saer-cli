# Saer design guard: a GitHub Action

A composite action that runs `saer ci` on a pull request, writes the result to the job summary and annotates the lines of the change.

It checks a pull request against the design system Saer reconstructed from your code. It fails the job on a raw value identical to one of your tokens, a variant a component does not declare, and hand-built UI where your codebase already has the component. It judges only the lines the change adds. The result goes to the job summary, to annotations on the pull request's lines and, if you keep the default, to a findings artifact in your own repository.

## Platform: macOS arm64 today

Today it needs a macOS arm64 (Apple Silicon) runner, for example `macos-15`, because Saer's beta runs on macOS with Apple Silicon. Linux and other platforms are coming. On any other runner the action says so and exits 2 instead of failing inside the installer. GitHub documents standard hosted runners as free in public repositories and bills private-repository minutes; a macOS minute costs more than a Linux one. Check GitHub's current billing page for your case.

## Use it

[`examples/saer.yml`](examples/saer.yml) is a complete workflow:

```yaml
- uses: Sammii-HK/saer-public/action@main   # pin a tag or a commit SHA once one exists
  with:
    token: ${{ secrets.SAER_CI_TOKEN }}
```

You need:

1. **An Apple Silicon Mac runner.** Use `macos-15`.
2. **Full history.** Check out with `fetch-depth: 0`. The check compares with the pull request's base commit, which has to be in the checkout.
3. **A CI runner key** in the `SAER_CI_TOKEN` repository secret. `saer ci connect` creates one from your machine and stores it with the GitHub CLI without showing it. Keys need current Saer access (free while you try it, terms to be confirmed) and can be revoked in your cloud project.
4. **Node 18 or newer** on the runner (`actions/setup-node`).

This repository uses the action on its own pull requests: see [`.github/workflows/saer.yml`](../.github/workflows/saer.yml).

## Inputs and outputs

| Input | Default | What it does |
|---|---|---|
| `token` | required | The runner key, from a secret. Passed to Saer as `SAER_CI_TOKEN`. Never printed. |
| `base` | the pull request's base commit | Branch or commit to compare with. |
| `path` | `.` | Project folder to check. |
| `strict` | `false` | `true` also fails on review findings (`saer ci --strict`). |
| `config` | `saer.config.json` | A different policy file. |
| `install` | `true` | `false` uses a Saer that is already installed and skips `saer login`. |
| `saer-path` | `$HOME/.local/bin/saer` | The `saer` executable to run. With `npm install -g saer-cli`, set `install: 'false'` and point this at npm's bin folder, and run `saer login` yourself. |
| `upload-report` | `true` | Uploads the full findings list (paths, lines, messages) as the `saer-findings` artifact in your repository. `false` skips it. |

| Output | Meaning |
|---|---|
| `exit-code` | `0` passed. `1` a finding fails the check. `2` the check could not complete: never a clean result. |
| `report-dir` | A folder with `findings.md` and `findings.sarif`. Upload the SARIF with `github/codeql-action/upload-sarif` for code scanning. |

## What it does, in order

1. Refuses a runner that is not macOS on Apple Silicon (exit 2).
2. Refuses a pull request from a fork, before the key is used (exit 2). Fork jobs do not get secrets anyway; this says so plainly instead of reporting a clean check.
3. Refuses a missing key, a missing base, or a base that is not in the checkout (exit 2, naming the fix).
4. Installs Saer with `curl -fsSL https://saer.app/install | sh` if it is not already there, then runs `saer login`, which uses the runner key.
5. Runs `saer ci --base <base> --github --markdown findings.md --sarif findings.sarif [--strict] [--config FILE] <path>`. `--github` writes the annotations and the job summary.
6. Writes `exit-code` and `report-dir`, uploads the findings artifact, links it in the summary, and exits with `saer ci`'s code.

Every failure to run ends in exit 2 with a line in the job summary saying nothing was checked. The action never reports a clean result it did not earn.

## Privacy

The check runs on the runner. Your code is not uploaded to be checked. Saer sends nothing from a CI run to its anonymous counts, and this action adds no telemetry. The key is passed only as an environment variable to the step that runs Saer and is never written to the log or the summary (a test checks this). The findings artifact contains file paths and messages that quote values such as colours; it is stored by GitHub in your repository. Set `upload-report: 'false'` to skip it.

## Tests

`bash action/test/test.sh` (add `--act` to include a run through [act](https://github.com/nektos/act) in host mode, which needs act installed and an Apple Silicon Mac). It uses a stand-in `saer` that records how it was called and returns a chosen exit code, so it tests the action's own logic and not Saer's analysis: the YAML, the pinned commit SHAs, the refusals (wrong runner, fork, missing key, missing base, base not in the checkout), the arguments passed through, the outputs and summary, and that the token never appears in any log. What `saer ci` finds is tested with the engine, which is not in this repository.

Not tested here: a run on GitHub's own runners with a real runner key, the installer and `saer login` against saer.app, and the `upload-artifact` step. This repository's own workflow is the first place those will show.

## Marketplace

A GitHub Marketplace listing needs the action's `action.yml` at the root of a repository, and this repository keeps the action in `action/` next to the launcher, the documentation and its own workflows. Using the action by path (`Sammii-HK/saer-public/action@ref`) works without a listing. A listing would need the action in a repository of its own.
