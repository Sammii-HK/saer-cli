# Saer and AI coding agents

Source: https://saer.app/docs/agents
Updated: 2026-11-12

**Short answer.** `saer mcp`, a local MCP server in early access, gives Claude Code, Cursor and Codex discovered tokens, components, hooks, quality warnings, task recommendations and change checks, with evidence and unknowns kept explicit. `system.json` is also a machine-readable record of the scan.

## Today

- Give an agent the tokens and values from `system.json`, resolved per theme and mode.
- Scan after the agent's change. Exact drift is a mechanical fix; near-matches go to a person.
- Use the component inventory to remove duplicate names before an agent has to choose between them.

## Connect your agent

The quickest route is `saer init`, which offers to connect each agent it finds and to add the Saer section to your agent instructions ([saer init](https://saer.app/docs/init)). To connect one agent directly, run the command for it once from your project folder. Saer checks premium access, refreshes a missing or stale scan and saves the project connection. You do not need to copy configuration or start a server in another terminal.

Connect Codex:

```
$ saer agent codex
```

Connect Claude Code:

```
$ saer agent claude
```

Connect Cursor:

```
$ saer agent cursor
```

Open a new agent session and approve Saer if asked. Configuration is scoped to this project; your global agent settings and other servers are preserved. Saer uses absolute launch paths so a GUI does not depend on your shell PATH. No sign-in credentials are copied into agent configuration. A custom Saer entry is preserved rather than replaced. Newly created connection files are locally excluded from Git commits when Git is available; existing configuration is not hidden.

An empty project can connect too: Saer says that no interface source exists yet rather than inventing system evidence. You can also use /agent codex, /agent claude or /agent cursor in the interactive workspace. Setup does not enable cloud uploads. If you already approved cloud sync for this project, normal agent rescans keep its approved numerical history up to date.

Ask your agent to call `saer_overview` for coverage and next actions. When no existing reusable component matches, a review-only local foundation proposal can be offered without pretending it is an existing component. Approve chosen changes before adoption. Then inspect the relevant tokens and components, use `saer_recommend` before building, then `saer_check_changes` before finishing. After edits, call `saer_rescan` or run the full scan again. Your agent provider’s own data handling still applies to context you give it.

- `saer mcp` is a local MCP server for Claude Code, Cursor and Codex. It inspects the repository's scan without applying source changes; `saer_rescan` refreshes the local reports and any already approved summary history.
- `saer_recommend` ranks relevant existing components, hooks and variants for a task, such as adding a confirm-delete dialog, with matching evidence to inspect. Recommendations run without a model; missing matches stay explicit.
- `saer_component`, `saer_tokens` and `saer_value` expose supported props, variants, usage examples and token matches. Unresolved or unmatched values stay explicit so your agent can inspect the source before choosing a replacement.
- `saer_check_changes` judges added or changed lines in the selected Git comparison against the scan's rules: hard-coded token values, off-scale values, invalid variants, duplicate components and static accessibility findings. Check its coverage and verdict, then run your normal type checks and tests as well.

## Tell your agent to use Saer

An agent uses the tools it is told about. `saer init` offers to add a short Saer section to `AGENTS.md`, or to `CLAUDE.md` if that is the file you have: before building or changing UI, call `saer_recommend` with the task and `saer_component` before reusing a component; use the components, hooks and tokens it returns instead of hand-building UI or writing raw values; and call `saer_check_changes` before finishing. The section sits between `saer:start` and `saer:end` markers, so running `saer init` again updates it in place.

Then the same rules run on the pull request: `saer ci` flags hand-built UI where the component exists and fails on raw values equal to a token, so what the agent was told is also what review checks. See [CI checks](https://saer.app/docs/ci).

## Check token changes without another workflow

When you change CSS/SCSS custom properties, ask `saer_check_changes` with `base_ref` set to the local branch or commit you want to compare with. Omitting it uses HEAD. The same result includes a tokenImpact advisory for changed declarations, including deleted definitions, with current literal CSS var() references and custom-property alias chains. References in unchanged stylesheets are included, but unchanged consumers were not re-judged by the drift rules.

Use the cited locations to decide what to inspect or test next. Runtime effects, cascade winners and fallback use remain UNKNOWN; zero observed references is not proof of zero impact. Check PARTIAL coverage and listed source or display limits. This is selected CSS/SCSS reference context, not component API, JavaScript, Tailwind, dependency-package or browser analysis. Your normal build, tests and visual checks still matter.

There is no extra connection or upload step. Use `/changes` for the default HEAD comparison or `/ci main` for an explicit CI base in the interactive workspace; CI and GitHub show the same advisory. It adds no cloud-summary fields and sends no source or raw token values to Saer. The changed-line failure policy and exit codes stay unchanged. See [CI checks](https://saer.app/docs/ci) for comparison scope and NO_CHANGES results that still carry token-change context.

## Return, check or disconnect

Keep using your agent normally. It starts the local server for the connected project. Refresh with saer_rescan after edits and check changed lines before finishing. You do not have to reconnect after each scan.

Inspect or remove a connection, replacing codex with your agent:

```
$ saer agent status
$ saer agent check codex
$ saer agent disconnect codex
```

The connection check verifies active access and a fresh local scan. Disconnect removes only the entry Saer created and keeps other servers and reports. It also works after premium access ends. If you deliberately edit Saer's entry, automatic replacement or removal stops until you review it. Private backups of previous configuration are kept in your Saer user configuration folder.

For another MCP client, configure a local stdio server with your absolute Saer launcher path and arguments mcp plus your absolute project path. Run saer mcp PROJECT to inspect the protocol manually; a quiet terminal is expected. The connection is local, not a hosted MCP URL.

## In development

> **In development.** Not available yet. Described here so you know what is coming, not as something you can use.

- A measured benchmark of coding-agent output with and without Saer. Three internal rounds have run (the latest: Codex on three real codebases, 48 pairs of runs, blind-judged); results are published with their full method once reviewed, and the current release has not been measured yet.
