# Changelog

What changed in each release of the Saer command line launcher, in plain language, newest first. The analysis engine has its own notes on saer.app.

## 0.2.0-beta.10

This release moves the free preview engine into the install itself and brings the launcher level with the beta 10 engine.

### Added

* A platform package. npm now installs the free preview engine for your machine beside the launcher, so the first scan needs no download. The launcher is the small package called saer-cli, and the engine arrives in a separate package named for your platform. npm picks the one that fits and skips the others.
* A changelog in the package, with a check that fails the release if the version has no section here.
* More problems are looked for. Form controls with no name, click handlers on things that are not buttons or links, placeholder only fields, icon only buttons and components with no accessible name, images without alt text, positive tabindex, and long class strings repeated across files.
* Stack languages are read: Swift, Kotlin, Dart, Rust, React Native and Angular templates and styles, for hard coded colour, spacing, corner radius, border width and font size.
* A health score from 0 to 100 with the reasons, `saer health`, and a minimum score option for `saer ci`. A badge can be written to a file on your machine. Nothing is uploaded.
* `saer fix --write` applies the edits Saer is sure about, on a clean git tree. Without `--write` it still only previews.
* `saer index` prints your component index as one page for coding agents, and `saer lint-rules` prints suggested lint rules for raw controls and hard coded colours.
* Rebuilt empty states, modal shells and form control wrappers are listed as advisories, with the existing component named, and never reach the default list.
* A new terminal and report design, and an export of findings for the GitHub App.

### Changed

* If no platform package is present, for example when optional packages are switched off, the launcher downloads the free preview from saer.app on first use, checked against a signed manifest, exactly as before.
* The package no longer refuses to install on other systems. On anything other than macOS with Apple Silicon it installs, and the command says plainly that the beta does not run there yet.
* The default list holds fewer wrong findings. Each round of checks on fresh repositories fixed the causes: contrast read against the wrong stylesheet, unused component findings for components that are loaded some other way, generated and vendored files, and server templates read as missing alt text.
* More of a folder is read, and a scan says what it did not read. A monorepo root scans every application.
* The package states its licence by pointing to the LICENSE file it ships.

### Fixed

* A clean result is now described as a reuse and consistency signal, not a type, test or review result.

### Known limits

* The beta runs on macOS with Apple Silicon. Linux packages are named in this layout but have no build yet, so Linux and other systems get the plain message instead of a scan.
* Findings from the stack language readers are advisory only. Their accuracy is not established.
* Recall is low. Saer checks for drift against your own design system. It is not a full audit, and an empty default report is not a clean result.
* The free preview checks hard coded colours against your tokens. The full scan, agent tools and CI need you to sign in.
* The engine in the platform package is the free preview from an earlier build until the wider free scan lands.

## 0.1.0

The first npm release of the launcher.

### Added

* The `saer` command on npm, for macOS with Apple Silicon and Node 18 or newer. npm puts it on your PATH. Nothing runs at install time.
* `saer scan` runs a free colour preview with no account. The preview engine is downloaded once on first use, checked against a signed manifest and a SHA-256, and kept in a private folder in your home directory. After that, free scans work offline.
* `saer login` signs you in and installs the full engine in the same folder. `saer update` updates the engine, and `npm install -g saer-cli@latest` updates the launcher.
* `saer agent` connects Claude Code, Cursor or Codex, and `saer mcp` runs the local agent server. When run through npx, the agent entry uses npx so it keeps working after the cache is cleared.
* `saer ci` checks the lines a pull request adds, for use in a GitHub Action.
* Anonymous counts of free scans, with the opt outs `SAER_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`. No code, paths or names are sent, and CI runs send nothing.

### Known limits

* macOS with Apple Silicon only. The package refuses to install elsewhere.
* The first free scan needs a connection to download the engine.
