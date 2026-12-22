# Saer design guard: the Team check, as a GitHub Action

For teams with a Saer account: it follows your team's policy and checks components too. For the free check, with no account and no key, see [the Saer check Action](../README.md).

Checks a pull request against the design system Saer reconstructed from your code, and fails the job on new drift.

```yaml
- uses: Sammii-HK/saer-cli/action/team@action-v1.0.0
  with:
    token: ${{ secrets.SAER_CI_TOKEN }}
```

| | |
|---|---|
| **Fails on** | A raw value identical to one of your tokens, a variant a component does not declare, and hand-built UI where your codebase already has the component. |
| **Judges** | Only the lines the change adds. |
| **Reports to** | The job summary, annotations on the pull request's lines and, by default, a findings artifact in your own repository. |
| **Runs on** | macOS arm64 (Apple Silicon) only for now, for example `macos-15`. |

A composite action that runs `saer ci`. [Back to the main README](../../README.md).

## Platform: macOS arm64

It needs a macOS arm64 (Apple Silicon) runner, for example `macos-15`, because the Team check runs on Apple Silicon Macs only for now. [The free check](../README.md) also runs on Linux. On any other runner the action says so and exits 2 instead of failing inside the installer. GitHub documents standard hosted runners as free in public repositories and bills private-repository minutes; a macOS minute costs more than a Linux one. Check GitHub's current billing page for your case.

## Moving from v0.1.0

`Sammii-HK/saer-cli/action@v0.1.0` keeps working as it is. It is this same Action: from `action-v1.0.0` it is in `action/team`, and `action` is the free check. To move, change the `uses` line and nothing else.

## Use it

[`examples/saer.yml`](examples/saer.yml) is a complete workflow:

```yaml
- uses: Sammii-HK/saer-cli/action/team@action-v1.0.0   # a release tag; a full commit SHA is stricter still
  with:
    token: ${{ secrets.SAER_CI_TOKEN }}
```

You need:

1. **An Apple Silicon Mac runner.** Use `macos-15`.
2. **Full history.** Check out with `fetch-depth: 0`. The check compares with the pull request's base commit, which has to be in the checkout.
3. **A CI runner key** in the `SAER_CI_TOKEN` repository secret. `saer ci connect` creates one from your machine and stores it with the GitHub CLI without showing it. Pull-request checks with your team's policy are part of [Pro and Team](https://saer.app/pricing). You can revoke a key in your cloud project.
4. **Node 18 or newer** on the runner (`actions/setup-node`).

This repository uses the action on its own pull requests: see [`.github/workflows/saer.yml`](../../.github/workflows/saer.yml).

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
| `report-to-app` | `false` | `true` sends the findings to the Saer GitHub App, which posts a check and suggested changes on the pull request. Needs `permissions: id-token: write` on the job. See [With the Saer GitHub App](#with-the-saer-github-app). |
| `upload-report` | `true` | Uploads the full findings list (paths, lines, messages) as the `saer-findings` artifact in your repository. `false` skips it. |

| Output | Meaning |
|---|---|
| `exit-code` | `0` passed. `1` a finding fails the check. `2` the check could not complete: never a clean result. |
| `app-skipped` | `repo_limit` when the Saer GitHub App skipped this repository because the free repository limit is reached. The job does not fail for it. |
| `report-dir` | A folder with `findings.md` and `findings.sarif`. Upload the SARIF with `github/codeql-action/upload-sarif` for code scanning. |

## What it does, in order

1. Refuses a runner that is not macOS on Apple Silicon (exit 2).
2. Refuses a pull request from a fork, before the key is used (exit 2). Fork jobs do not get secrets anyway; this says so plainly instead of reporting a clean check.
3. Refuses a missing key, a missing base, or a base that is not in the checkout (exit 2, naming the fix).
4. Installs Saer with `curl -fsSL https://saer.app/install | sh` if it is not already there, then runs `saer login`, which uses the runner key.
5. Runs `saer ci --base <base> --github --markdown findings.md --sarif findings.sarif [--strict] [--config FILE] <path>`. `--github` writes the annotations and the job summary.
6. Writes `exit-code` and `report-dir`, uploads the findings artifact, links it in the summary, and exits with `saer ci`'s code.

Every failure to run ends in exit 2 with a line in the job summary saying nothing was checked. The action never reports a clean result it did not earn.

## With the Saer GitHub App

Install the Saer GitHub App on your account or organisation, add `report-to-app: 'true'` to the step and `id-token: write` to the job's permissions, and the pull request gets:

- one check, `Saer design check`, with the result;
- a comment on each changed line that drifted, with a GitHub suggested change where Saer is sure of the fix;
- one summary comment, updated on every push.

The scan still runs in your job. The step then sends the App the repository id, the pull request number and head commit, `saer ci`'s exit code and, for each finding, its rule, file path, line, the raw value and the token or component to use. It does not send finding messages, evidence or any source. The runner key goes in an Authorization header, and GitHub's own identity token for the job (audience `https://saer.app`) proves which repository and pull request it is, so a key only works from the repository it was first used in.

It never changes the result of the check. If the App cannot be reached, the step says so and the job ends as it would have. The one exception is the free plan's repository limit: a private repository over it is skipped, the Saer check says "Skipped: repo limit reached", and the job exits 0.

Pull requests from forks are refused before the key is used. Dependabot pull requests are from your own repository, but GitHub gives them their own secrets: add `SAER_CI_TOKEN` as a Dependabot secret too.

## Privacy

The check runs on the runner. Your code is not uploaded to be checked. Saer sends nothing from a CI run to its anonymous counts, and this action adds no telemetry. The key is passed only as an environment variable to the step that runs Saer and is never written to the log or the summary (a test checks this). With `report-to-app`, the step also sends the App the findings described above, to `https://saer.app` only. The App keeps no source and no finding text: it turns the report into comments on your pull request and drops it. The findings artifact contains file paths and messages that quote values such as colours; it is stored by GitHub in your repository. Set `upload-report: 'false'` to skip it.

## Tests

`bash action/team/test/test.sh` (add `--act` to include a run through [act](https://github.com/nektos/act) in host mode, which needs act installed and an Apple Silicon Mac). It uses a stand-in `saer` that records how it was called and returns a chosen exit code, so it tests the action's own logic and not Saer's analysis: the YAML, the pinned commit SHAs, the refusals (wrong runner, fork, missing key, missing base, base not in the checkout), the arguments passed through, the outputs and summary, and that the token never appears in any log. The `report-to-app` path is tested against a local server on 127.0.0.1 standing in for saer.app and for GitHub's identity-token endpoint: what is sent and to whom, that it is off by default, that the App being down or too old never changes the result, and the repository-limit skip. What `saer ci` finds is tested with the engine, which is not in this repository.

Not tested here: a run on GitHub's own runners with a real runner key, the installer and `saer login` against saer.app, and the `upload-artifact` step. This repository's own workflow is the first place those will show.

## Marketplace

A GitHub Marketplace listing needs the action's `action.yml` at the root of a repository, and this repository keeps the action in `action/team/` next to the launcher, the documentation and its own workflows. Using the action by path (`Sammii-HK/saer-cli/action/team@ref`) works without a listing. A listing would need the action in a repository of its own.
