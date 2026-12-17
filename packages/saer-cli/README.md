# saer-cli

The launcher for [Saer](https://saer.app). Saer works out the design system your code really uses (tokens, components, the variants people actually use) and checks what AI coding agents write against it, in the agent loop over MCP and on pull requests.

This package is the open part: the `saer` command, the installer for the free preview and the sign-in. The analysis engine is closed and is downloaded after you sign in.

```sh
npm install -g saer-cli     # puts `saer` on your PATH
saer scan                   # in your project: the free colour preview, no account
npx saer-cli init           # set a project up: scan, connect your agents, check pull requests
```

## Platform

Saer's beta runs on macOS with Apple Silicon today. Linux and other platforms are coming. This package declares `os: darwin` and `cpu: arm64`, so npm refuses to install it anywhere else; it also needs Node 18 or newer.

## What it does and does not do

- **Installing the package runs nothing.** There is no postinstall script and no network call at install time. It does not edit your shell profile and does not write to `~/.local/bin`: npm puts `saer` on your PATH.
- **First run downloads the free preview.** `saer scan` (or `saer --version`) fetches a signed manifest from saer.app, downloads the colour-only engine in small parts, checks its SHA-256 and size against the signed manifest, and installs it under `~/.local/share/saer` (a private folder, mode 0700). After that, free scans work offline.
- **`saer login` installs the full engine.** Sign-in is the device flow in your browser. The engine package is checked against a second signed manifest, with the Ed25519 public key built into this package, before it replaces anything. Access is free while you try it, terms to be confirmed.
- **Your code stays on your machine.** Scans read local files and do not upload them. Premium commands send only your sign-in and a random nonce to check access.
- **Anonymous counts.** The launcher can count free scans per day with no code, paths, names or identifiers, and says so once. Set `SAER_NO_TELEMETRY=1` or `DO_NOT_TRACK=1` to turn it off. CI runs and runner keys send nothing. Details: https://saer.app/privacy#anonymous-counts

## Updating

`npm install -g saer-cli@latest` updates this launcher. `saer update` updates the engine. The launcher is never replaced from the network behind npm's back.

## In CI

On a pull request, use the Saer GitHub Action from this repository (see `action/`). Today it needs a macOS Apple Silicon runner (`macos-15`); Linux and other platforms are coming. On a machine without Node, `curl -fsSL https://saer.app/install | sh` installs the launcher too.

## Building from source

```sh
npm install
npm run build        # dist/saer.cjs: the release launcher
npm test             # needs esbuild (npm install) and runs against a stand-in for saer.app
```

The release build writes the production access public key into the launcher and fixes `compiled` to true, so none of the testing hooks that the source honours (`SAER_DEV_*`) can redirect sign-in or swap a signing key. A build made with `--dev` keeps the hooks; it is for the tests and is never published.

The sources in `src/` are the hosted launcher's, with a small npm mode (`src/installer/mode.cjs`); `UPSTREAM.md` lists what differs.

## Licence

MIT. smol-toml, bundled into `dist/saer.cjs`, is BSD-3-Clause: see `THIRD-PARTY-NOTICES.md`.
