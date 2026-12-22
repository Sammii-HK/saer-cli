# Findings, tiers and marking one wrong

Source: https://saer.app/docs/findings
Updated: 2026-12-16

**Short answer.** A scan lists only the findings worth acting on. Advisories and the full inventory sit behind flags, and `system.json` always holds all three tiers.

## The three tiers

- Worth acting on (the default list): findings Saer is confident enough to put in front of you, plus any finding that fails a check.
- Advisory (`--advisories`): findings that were mostly judged low value or need context, kept so you can look.
- Inventory (`--all-tiers`): the counted, mostly informational items.

Every finding in the JSON carries its `tier` and a finding id, whichever list it appears in. Blocking in `saer ci` does not depend on what the report shows: a finding at level `block` is always listed.

## Exact, inferred and unknown

A raw value equal to a declared token is exact: a match of values, computed, with no judgement. Near-matches, off-scale values and hand-built UI are inferred from values or markup, and each says so, with a clear case or a judgement call where that applies.

Where Saer cannot tell, it says UNKNOWN or UNRESOLVED instead of passing or failing. An unreadable file or a part of the project it skipped makes an unused claim unknown, not true.

## A long list is grouped

When ten or more findings of one rule fall in the same file or folder, the default list shows three and says how many more there are. `--all-findings` lists every one.

## Saying a finding is wrong

Record a finding as wrong:

```
$ saer wrong exact-drift-0784f51c --reason "shadcn primitive, copied in"
```

The id is printed beside each finding in `report.md`. The record goes to `.saer/feedback.jsonl` on your machine and nothing is sent. To accept a finding in code with a reason, or to change a rule's level, use the policy file and exceptions in [CI checks](https://saer.app/docs/ci).

## What a scan skips and says so

- Vendored libraries, minified bundles and generated code are skipped by default. The scan says how many. `--include-vendored` judges them.
- A repository root with several applications scans one and tells you the others exist. `--all` scans every one.
- Angular components are read for their stylesheets, inline styles and templates loaded with `templateUrl`; findings from Angular Sass and inline styles are advisory only. Component templates in Astro, Svelte, Vue and similar are read as places components are used.
- A scan or `saer ci` that checked nothing is never reported clean: `saer ci` exits 2 with the reason, or 0 when you pass `--allow-empty`.
- Components in an installed package are read only when you name the package. A package read in part, or one Saer cannot read, says so and why ([stacks](https://saer.app/docs/stacks)).

## How accurate is it

On 70 public repositories we never tuned on, picked by a rule written before any scan and scanned once, two AI judges (not people) read each default-list finding against the source. With at most 5 findings per repository, 93.0% were not false (95% interval 87.2 to 96.3) and 59.4% were ones a maintainer would act on (50.7 to 67.5). Without that cap, 93.9% were not false and 48.0% would act (36.9 to 59.3). Three repositories supply 89 of the 232 default-list findings, which is why both are given. Recall is low, and Saer is a checker for drift against your own design system, not a full audit.

- Recall: auditors reported problems in 12 fresh repositories and Saer found 11.3% of them in any tier (interval 7.4 to 16.8) and 1.7% in the default list. On an earlier set of 12 it was 20.1%. An empty default report is not a clean result.
- Swift, Kotlin, Dart, Rust, React Native and Angular (Sass and inline styles) are read, and their findings are advisory only: on 60 repositories none of the six reached the bar for the default list (45.1% not false, 6.7% would act across 164 judged findings).
- The advisory list is mostly real and rarely worth acting on: 72.7% not false and 13.2% would act.
- Findings about installed packages were judged separately, on an earlier engine: 82 of 91 true, 6 low value and 3 false. That set covers four real apps that use Mantine, Chakra and HeroUI, so it shows the reading is mostly right, not that every package reads well.
- The figures are for the engine as scanned one version before this release. Two default-list changes made since (the focus-ring rule moved to advisory, and icon-only components without a name moved into the default list) are not measured.
- Saer reads a package from `node_modules` only. It is a beta for Apple Silicon Macs with Node 18 or newer, and `saer scan --full` needs `saer login` first.
- Some false findings come from patterns not yet fixed, for example a component reached through a directory `index.ts` re-export. Mark one with `saer wrong`. Each set has its own method, intervals and limits on the [accuracy page](https://saer.app/accuracy).
