---
name: saer
description: Use when building or changing UI in a project that has Saer connected. Tells the agent to ask the Saer MCP server what already exists, reuse it, and check its changes before finishing.
---

## Design system (Saer)

This project's components, tokens and hooks are served by the `saer` MCP server.

- Before building or changing UI, call `saer_recommend` with the task as written, then `saer_component` before reusing a component.
- Use the components, hooks and tokens it returns instead of hand-building UI or writing raw colour, spacing or type values.
- Before you finish, call `saer_check_changes`: fix every DRIFT finding; for REVIEW, use the component unless it does not fit.
- If nothing in the system fits, do not hand-build a one-off: call `saer_propose_component` and do what its answer says next: build it for review, or wait where the project requires approval. Go off-system only when the user explicitly asks, and say why in the code.
