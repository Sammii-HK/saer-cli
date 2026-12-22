# Using Saer from an agent, with no browser

Source: https://saer.app/docs/agent-workflows
Updated: 2026-12-16

**Short answer.** Nothing needs the HTML report. A scan writes `system.json`, `reference.md` and `report.md` under `.saer`, the MCP server answers from them, and `saer scan --json` and `saer ci --json` print the same facts for scripts.

## What a scan leaves on disk

- `.saer/system.json`: the whole result as data, every tier included. It carries the schema version, the findings (each with its `tier` and finding id), the components, the tokens per domain and the limitations.
- `.saer/reference.md`: the design-system reference written for an agent to read: tokens, components and what to reuse.
- `.saer/report.md`: the same report as text. `.saer/report.html` is the browser version; `--no-open` stops it opening, and a newer build also does not open it without a terminal, in CI or with `SAER_NO_OPEN` set.
- `.saer/changes.json`: what changed since the previous scan.

Add `.saer/` to your ignore file if you do not want scans committed. Point agents at `.saer/reference.md`, or connect the MCP server so they never need to find it.

## Three ways an agent can read it

- MCP: `saer agent claude` (or `codex`, `cursor`) connects once. The agent then asks questions and checks its own code. It is local and read-only except for `saer_rescan` ([agent setup](https://saer.app/docs/agents)).
- Files: read `.saer/reference.md` for the design system and `.saer/system.json` for the data.
- Commands: `saer scan --json --no-open` for a summary, `saer ci --base main --json` for the verdict on a change.

## The loop an agent follows

1. Before writing, ask `saer_overview` once, then `saer_recommend` with the ticket text as written. Its answers are leads.
2. Before reusing a component, `saer_component` for its props and variants. Reuse it only when every required prop can be passed with real values.
3. Never hard-code a colour, length, radius or shadow that `saer_value` maps to a token. Use the class or variable it returns.
4. If nothing fits, `saer_propose_component` rather than hand-building a one-off.
5. After writing, call `saer_check_changes` once before finishing. Fix the DRIFT findings on your own lines and look at the REVIEW ones.

CLEAN means no design-system findings on the changed lines, a reuse and consistency signal, not a type, test or review result. It does not compile, type-check or test the code. UNPARSED means Saer could not read a changed file, and NOT_CHECKED means it checked nothing: neither is a pass.

## The MCP tools

There are 23 tools. Ten are the working set: `saer_overview`, `saer_tokens`, `saer_components`, `saer_component`, `saer_recommend`, `saer_value`, `saer_check`, `saer_check_file`, `saer_check_changes` and `saer_rescan`.

`saer_propose_component` and `saer_proposals` handle new components that need a person's approval. The rest serve the design board: `saer_plan_journey`, `saer_journeys`, `saer_design_components`, `saer_designs`, `saer_save_design`, `saer_save_direction`, `saer_save_version`, `saer_place_layer`, `saer_component_code`, `saer_design_sync` and `saer_token_drafts`.

Every tool refuses arguments it does not define. The tools that write (`saer_rescan`, `saer_propose_component`, `saer_plan_journey`, `saer_save_design`, `saer_save_direction`, `saer_save_version` and `saer_place_layer`) write only Saer's own output. `saer_component_code` only reads.

With a design-system package named in `saer.config.json`, `saer_components`, `saer_component` and `saer_recommend` show each package component with its origin (for example `package:@acme/ui@2.4.1`), version, props, variants and the import line to use, and `saer_check_file` and `saer_check_changes` name that import line when they flag hand-built UI. The package files are only read: `node_modules` is not changed.

## Run the check headless in CI

- Sign-in is interactive once on a person's machine. A CI job uses a runner key in `SAER_CI_TOKEN`, created with `saer ci connect` or in your [cloud project](https://saer.app/cloud).
- `saer ci --base origin/<target> --format json` gives the verdict. Exit codes: 0 passes, 1 fails, 2 could not complete. A pass is a reuse and consistency signal, not a type, test or review result.
- `--files` limits the check to named files. `--no-scan` reuses a scan you made earlier in the job and exits 2 if it is out of date. `--max-files` and `--allow-empty` control very large and docs-only changes.
- `--sarif` and `--format github` add code-scanning and pull-request annotations. See [CI checks](https://saer.app/docs/ci).

The agent tools and the signed-in `saer ci` run on Apple Silicon Macs with Node 18 or newer, including the CI runner. On Linux, everything free runs: `saer scan`, `saer fix`, `saer check`, and `saer init` and `saer ci` with no account.

## What the agent fixes and what Saer fixes

Each finding names its fix: the token to use, or the component and its import. An agent applies that itself.

`saer fix` makes the safe repairs: labels, focus rings, reduced-motion fallbacks, and spacing and radius values that equal a token. It previews first, needs no sign-in and keeps a backup ([command reference](https://saer.app/docs/cli)). Names, alt text and contrast are left to you or your agent.
