# Saer agent tools for Claude Code

Connects the `saer mcp` server to Claude Code and adds a short skill that tells the agent to use it. The server is served by the `saer` command, so install that first and sign in:

```sh
npm install -g saer-cli
saer login
saer scan --full        # in your project, so the server has a fresh scan to serve
```

The agent tools run on Macs with Apple Silicon only for now. On Linux, use the free [`saer` plugin](../saer/README.md).

Then add this repository as a plugin marketplace and install the plugin:

```sh
claude plugin marketplace add Sammii-HK/saer-cli
claude plugin install saer-tools@saer
```

The plugin runs `saer mcp <your project folder>`. It copies no credential: the server uses the sign-in the `saer` command already holds. `saer agent claude` does the same connection without a plugin, and writes a project-scoped `.mcp.json` instead.

The plugin and its skill are MIT-licensed. The analysis engine behind the tools is closed.
