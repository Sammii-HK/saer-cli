# Agent rules

`saer-block.md` is the block that `saer init` writes into a project's `AGENTS.md` or `CLAUDE.md`, between the `saer:start` and `saer:end` markers. It is the text the launcher writes (copied from the launcher's `init` flow), so an agent that reads the file learns that Saer is there and which tools to call. If the file already has a block between those markers, `saer init` replaces it in place; the rest of the file is left alone.

Saer writes it only after you say yes, and you can remove it by deleting the lines between the markers (and the markers). To add it by hand, paste the contents of `saer-block.md` into your `AGENTS.md` or `CLAUDE.md`.

The block assumes the `saer` MCP server is connected: run `saer agent claude`, `saer agent codex` or `saer agent cursor` in your project, or install the Claude Code plugin in [`../plugins/saer`](../plugins/saer/). The tools it names are served by the closed analysis engine after sign-in.

Cursor: `saer agent cursor` writes `.cursor/mcp.json`. Whether Cursor loads `AGENTS.md` for rules has not been verified here; no Cursor rules file is written yet.
