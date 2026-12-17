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
- Angular projects are read as stylesheets only, and the scan says so. Component templates in Astro, Svelte, Vue and similar are read as places components are used.
- A scan or `saer ci` that checked nothing is never reported clean: `saer ci` exits 2 with the reason, or 0 when you pass `--allow-empty`.
- Components in an installed package are read only when you name the package. A package read in part, or one Saer cannot read (Yarn Plug'n'Play, no type declarations), says so ([stacks](https://saer.app/docs/stacks)).

## How accurate is it

Saer judged its own default list on a held-out set: 28 public repositories it had not been tuned on, picked by a rule written before any scan, with every finding judged blind to its tier by model agents reading the source, not by people. In that set, about 3 in 4 findings worth acting on were judged true (74%, with a 95% interval of 69 to 82) and about 1 in 12 were judged false (8.5%, interval 4 to 14). The interval is wide: the estimate is under 1 in 10, the upper end is not.

- Contrast is the weakest rule: about 60% of its findings were judged true and 11% false, and it is where most false findings sit (an icon read as text, a selector that never renders, a colour taken from the wrong stylesheet).
- Findings about installed packages were judged separately: 82 of 91 true, 6 low value and 3 false. That set covers four real apps that use Mantine, Chakra and HeroUI, so it shows the reading is mostly right, not that every package reads well.
- Saer reads a package from `node_modules` only. It is a beta for Apple Silicon Macs with Node 18 or newer, and `saer scan --full` needs `saer login` first.
- Some false findings come from patterns not yet fixed, for example a component reached through a directory `index.ts` re-export. Mark one with `saer wrong`.
