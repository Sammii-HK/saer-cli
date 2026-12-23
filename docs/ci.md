# Check design-system drift in CI

Source: https://saer.app/docs/ci
Updated: 2026-11-12

**Short answer.** `saer ci` refreshes the full scan, then checks only the lines a change adds against an explicit base. It fails on a raw value equal to a token, a variant a component does not declare, or UI built by hand where your codebase already has the component, each on its line with the fix. Your team sets the policy in `saer.config.json`, every exception needs a written reason, and `--history` shows what it would have caught before you switch it on. Use it alongside your tests and type checks. It runs on an Apple Silicon Mac using either your local sign-in or an expiring CI runner key.

## Try the comparison locally first

From your project folder, choose the branch or commit your work should be compared with. For example, use main when your feature branch contains commits after main. The base must already exist in your checkout; Saer never fetches it or changes your git history.

Compare your project with main:

```
$ saer ci --base main
```

Use an exact commit SHA when reproducibility matters. An explicit base is required: comparing a clean CI checkout with its own HEAD would miss the committed changes you intended to check. Revision ranges and git options are refused.

## Choose the gate policy

Machine-readable CI result:

```
$ saer ci --base main --json
```

- Exit 0: no changed source lines, or no blocking findings. Review findings stay visible as advisory results. A pass is a reuse and consistency signal, not a type, test or review result.
- Exit 1: a blocking finding (by default, a raw value equal to a token or a variant the component does not declare), or any finding under `--strict`.
- Exit 2: the check could not complete, including missing access, missing base, unavailable analysis, a configuration error such as an allow entry without a reason, parse failures or unexamined files. Do not treat this as a clean result.

Fail on review findings too:

```
$ saer ci --base main --strict
```

The result names the base, scope, verdict and policy. Static checks do not compile or execute your project and do not prove accessibility conformance or ticket completion. Continue to run your ordinary build, lint and tests.

## What it reports

- Blocks by default: a raw value equal to a declared token (every `*.exact_drift` rule, such as `colour.exact_drift` or `spacing.exact_drift`) and a variant value the component does not declare (`components.invalid_variant`). Saer can prove these, and the fix is mechanical. Also hand-built UI where a component exists (`components.inline_primitive`) and local copies of existing components (`components.local_duplicate`): these are inferred from markup, so set them to `warn` if your team wants them advisory.
- Warns by default: near-matches, off-scale values, a media query at one of your breakpoints and static accessibility findings.
- Storybook: a change that edits a component's variants but none of its stories, and raw values or hand-built UI on a story's changed lines, warn as documentation findings. See [Storybook alignment](https://saer.app/docs/storybook).

Each finding is on its line, with the fix: the token to use, or the component and its import. The same raw value written several times on one line is one finding with a count.

## Clear cases and judgement calls

Hand-built UI is inferred from markup and classes, so each finding says how sure it is. A clear case is, for example, a bare pulsing placeholder where you have a skeleton component, or a text button that writes several of your Button's own classes. A judgement call is, for example, an icon-only overlay button or inline styles. The reason is given in the terminal, the GitHub annotation, the Markdown and JSON reports and the SARIF properties.

Patterns that are rarely mistakes are not reported: pulsing status dots and rings, inline-editable titles whose only border is transparent, and drop zones.

## Only new findings fail

The change is the diff from the merge base with your target branch to the working tree; in CI, that is the pull request. Lines that were only moved or re-indented are not changes. Each changed file is checked in full with the same rules as a scan, and findings on changed lines are kept.

A ratchet decides what is new: a finding fails only when the file now has more of it (same rule, value and message) than it had at the base. Editing a line that already carried a raw colour is reported as already there on lines you touched, and never fails the check. A changed file Saer cannot read or examine makes the check exit 2; files outside the packages the scan analysed are listed as not checked.

## Set your team's policy

Put `saer.config.json` at the repository root. Each rule can be `block`, `warn` or `off`, and rule names accept globs such as `colour.*`. `failOn` is `block` (the default), `warn` (any finding fails, the same as `--strict`) or `never` (report only). Besides what Saer can prove, only the two hand-built UI rules block by default; opt any other inferred rule into blocking once your team trusts it on your code.

saer.config.json:

```
{
  "guard": {
    "failOn": "block",
    "rules": {
      "components.inline_primitive": "block",
      "colour.near_match": "off"
    },
    "ignore": ["src/legacy/**"],
    "allow": [
      { "rule": "colour.exact_drift", "paths": ["src/emails/**"], "reason": "Email clients do not support CSS variables" }
    ]
  }
}
```

`ignore` leaves paths out of the check. An `allow` entry accepts one rule on matching paths and needs a reason. The policy `saer init` writes already allows raw colours in email templates, because email clients cannot use CSS variables; delete that entry if your emails are built differently.

## Exceptions need a reason

To accept one finding in code, write the rule and a reason in a comment above the line, on the line, or once for a whole file:

An exception with its reason:

```
{/* saer-ignore-next-line components.inline_primitive: campaign CTA, signed off by design */}
<button className="rounded-full bg-[#ff6a3d] px-8 py-4">Join the beta</button>
```

Use `saer-ignore <rule>: <reason>` at the end of a line, or `saer-ignore-file <rule>: <reason>` for a file. An exception without a reason does not apply and is reported, so every accepted exception is a decision someone can read later, and `git blame` says who made it and when.

## Reports for GitHub and other tools

- `--github`: annotations on the pull request's lines (errors for blocking findings, warnings for the rest, each with its fix) and a summary table in the job summary.
- `--sarif saer.sarif`: SARIF 2.1.0 for GitHub code scanning. Upload it with GitHub's upload-sarif action, which needs the `security-events: write` permission.
- `--markdown summary.md`: a summary you can post as a comment.
- `--json`: the whole result, machine-readable.

Other CI systems: run `saer ci --base origin/<target>` with full Git history. GitLab's `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` and Bitbucket's `BITBUCKET_PR_DESTINATION_BRANCH` are read automatically.

## See what it would have caught

Before you switch the check on, replay your own history. `--history N` checks each of your last N merged changes (squash-merged pull requests, or merges) exactly as `saer ci --base <commit>^` would have, against the components and tokens your repository has today. The summary comes first: how many changes added hand-built UI where the component already existed, how many wrote a raw value equal to a token, and the clearest examples.

Replay your last 100 merged changes:

```
$ saer ci --history 100
$ saer ci --history 100 --markdown history.md
```

It never touches your working tree, index, branch or HEAD: each commit is checked out in a temporary detached worktree under `.saer/history/` and removed afterwards, on Ctrl-C too. A hand-built UI finding is kept only when its component already existed when the change was made. `--json` and `--markdown` work as usual; `--base` and `--sarif` do not apply. It exits 0 when the replay completed, whatever it found, and 2 when a change could not be checked.

## Review token changes in context

The same CI check also reports changed CSS/SCSS custom-property declarations against your explicit Git base, including added and deleted definitions. Its tokenImpact advisory traces current literal CSS var() references and custom-property alias chains in selected source, including references in unchanged stylesheets. Use the listed definitions, selectors and consumers to choose the component or page checks worth running; unchanged consumers were not re-judged by the drift rules.

OBSERVED means declaration and reference syntax was observed, not that runtime effects were proved. Cascade winners, fallback use and runtime effects remain UNKNOWN. PARTIAL means source, parsing, read-size, reference, alias-depth or display limits restrict the context. Zero observed references does not establish zero impact. This does not analyse component APIs, JavaScript, Tailwind configuration, templates, dependency packages or browser behaviour.

This advisory appears in the normal CI result and GitHub summary, in saer_check_changes for agents, and in the interactive workspace. It adds no setup command or manual upload step, no cloud-summary fields and no source or raw token values sent to Saer. The existing changed-line failure policy and exit codes are unchanged, including under --strict. A NO_CHANGES result can still include tokenImpact when no added or changed line was judged; read the advisory and its coverage rather than interpreting that verdict as no possible downstream effect.

## Use a supported, trusted runner

Use an Apple Silicon Mac runner with Node 18 or newer and git. The template uses GitHub’s standard macos-15 Apple Silicon runner for public or private repositories. Runner use can consume included minutes or incur GitHub charges. Review your GitHub usage and spending settings before enabling a workflow. Earlier macos-14 templates need updating: [GitHub retires that image on 2 November 2026](https://github.com/actions/runner-images/issues/13518). The Team check does not run on Linux or Intel runners yet. The free check, `saer check`, runs on Linux.

Create a CI runner key in [your cloud project](https://saer.app/cloud), then store it as the SAER_CI_TOKEN GitHub repository secret. Review the workflow once before enabling it. Normal trusted same-repository pull requests then run automatically, with no owner approval for every job. Keys are shown once, stored as hashes and can be revoked. A key made while your access is included expires within 30 days or when that access ends. On a paid plan a key stays valid while the plan is active and survives renewals, and every operation still checks current access. They permit full analysis and uploads to their own cloud project, but cannot read cloud history or manage accounts. They are bearer credentials, not bound to GitHub workload identity; never expose them to untrusted branches or fork jobs.

`saer init` offers to add the workflow and a `saer.config.json` for you ([saer init](https://saer.app/docs/init)). To do it by hand, download the [reviewable GitHub workflow](https://saer.app/install/saer-github.yml) and review it before copying into .github/workflows/saer.yml. It uses pinned actions, checks out the PR head with an explicit base, disables persisted checkout credentials, installs the protected engine without browser sign-in, and runs saer ci --github. It does not install project dependencies, execute project scripts, upload reports or post PR comments.

If you enabled automatic summary history when creating the CI key, each full scan syncs those fields automatically. No separate upload step is needed. The key identifies its cloud project. Sync outages are shown as pending, while the local CI verdict still follows the configured drift policy.

The template refuses fork jobs instead of silently reporting a clean check. Use a repository whose workflow authors and write-access contributors you trust with this scoped key. Keep workflow changes under review and use CODEOWNERS where appropriate. The template does not use pull_request_target. An organisation can add its own environment approval policy, but it is not required by the normal Saer flow. Once verified in your repository, make Saer drift gate a required status check in your branch rules. Keep an explicit exception/review policy for cases that need human judgement.

Revoke a runner key in [your cloud project](https://saer.app/cloud). Trial expiry and revocation fail premium checks instead of falling back to a free scan. Manage your separate interactive installation on [your account page](https://saer.app/beta).

## Use the same loop with your agent

The same changed-line engine is exposed through `saer_check_changes`. Agents can supply `base_ref` to compare with a local commit, or omit it to inspect their uncommitted changes against HEAD. Start with [agent setup](https://saer.app/docs/agents) and keep the scan current.
