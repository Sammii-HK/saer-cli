# Where these sources come from

`src/installer/*.cjs` and `src/bin/account.js` are the sources of Saer's hosted launcher (the file https://saer.app/install/saer.cjs is built from), taken from commit `a077c753bb36` on the `release/engine-candidate` branch of the private Saer repository (version 0.2.0-beta.8 with the free preview 0.2.0-free.7 wording).

## What differs from the hosted launcher

1. `src/installer/mode.cjs` (new): `NPM_MODE = true` and a test for npx's temporary cache.
2. `src/installer/bootstrap.cjs`:
   - `requirePlatform` throws the sentence from `platform.cjs` (item 9).
   - `saer self-install` does nothing and exits 1: npm puts `saer` on the PATH, so no shim is written, no PATH line is added to a shell profile and nothing is created in `~/.local/bin`.
   - `refreshLauncher` does nothing: npm owns the launcher file, so it is never replaced from a signed manifest.
   - `saer update` ends by saying the launcher is updated with npm; `--help` says the same.
3. `src/installer/free.cjs`: the platform error comes from the same file. `installedFree()` also considers the engine npm installed in a platform package (item 5) and runs the newer of that and a verified download, the download on a tie.
4. `src/installer/agent.cjs`: when the launcher runs from npx's temporary cache, the MCP entry written for an agent is `npx -y saer-cli mcp <project>` instead of a path that would not outlast the cache; the "not on PATH" hint names npm's bin folder.

5. `src/installer/bundled.cjs` (new): finds the built `@lunar-computing/saer-<platform>` package installed beside the launcher (looked up from the launcher's own folder, never the current directory) and checks its name, edition, built flag and entry files. With none, the launcher on a Mac downloads the free engine from saer.app as before.

6. `saer fix` with no sign-in (`src/installer/fix.cjs`, `bootstrap.cjs` and `interactive.cjs`): signed out, or signed in with the full engine missing, the free engine runs it. Its version of a stop request never leaves a write half done. The messages about what is free and what signing in adds come from `src/bin/account.js`.

7. The first run (`src/installer/commands.cjs`): help, help for one command, an unknown command, and `saer` with no terminal. `scripts/build.mjs` puts the Node version check in front of the bundle.

8. The free check (`src/installer/check.cjs`): `saer check` for everyone, and `saer ci` and `saer init` for someone signed out, run on the free engine, `0.2.0-free.13` or later (`ENGINE_FROM` in `bundled.cjs`; `--verify-release` refuses to ship an older one).

9. Linux (`src/installer/platform.cjs`, new): everything free runs on Linux x64 and arm64 with glibc 2.28 or newer, from the platform package. Everything that needs the full engine is refused there before any question, sign-in or download, and musl, older glibc, Intel Macs and Windows are refused with what to use instead. The Team check is refused with exit code 2. The signed manifests still name only `darwin-arm64`.

Everything that checks something is unchanged: the signed manifests (`SAERFREE1`, `SAERPKG1`, `SAERA1`), the SHA-256 and size checks, the ranged download, the archive unpacker's limits, the private engine folder, and sign-in. The anonymous counts keep their names and opt-outs. In this package they also cover npx, `saer fix`, the first use of a week and a return, and wait until the notice was shown in a terminal; `saer telemetry` shows them and turns them off.

## The build

`scripts/build.mjs` does what the monorepo's `release/build-hosted.sh` does: writes the production access public key into the two installer modules, fixes `compiled` to true in `account.js`, and bundles with esbuild and smol-toml 1.9.1. It differs in not minifying the output, so the published file stays readable, and in adding a node shebang for npm's `bin`.
