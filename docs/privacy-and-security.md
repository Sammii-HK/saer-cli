# How Saer handles your code

Source: https://saer.app/docs/privacy-and-security
Updated: 2026-12-31

**Short answer.** Saer scans read local project text without executing or changing its source, and write local reports and review-only proposals. [saer fix](https://saer.app/docs/fixes) changes source only when you pass `--write` or apply a preview you reviewed, and saves local backups; a preview does not write, and all of it works offline. The scan runs on your machine and never uploads code; `saer scan` works offline without an account. Saer sends anonymous counts of use, never code, including when a script or a coding agent runs it. You can turn them off. Premium scans and agent tools check access online without uploading code, reports, project paths or prompts. Owned undo remains available offline after expiry. No AI model runs at scan time.

## What Saer reads

Saer reads source and style files (`.ts`, `.tsx`, `.js`, `.jsx`, `.css`, `.scss`) and Tailwind configs as text, plus the `package.json` files and lockfile it needs to find your workspace packages and the Tailwind version you installed. It never executes your code or scripts and never installs your dependencies. `.env` files, credentials and certificates are not scan inputs. Tool caches, dependencies and Git metadata are skipped; generated or vendored code cannot establish an authored finding by itself.

Source selection follows `.gitignore` files in each analysed root and beneath it, including nested rules and negation. Global Git configuration and rules outside those roots are not read. These scan rules also apply to tracked files. Linked files and folders are not followed. A file excluded by these rules is not checked: explicit agent or CI checks report that limit rather than calling it clean.

To deliberately scan a project stored inside an ignored or cache-named folder, point Saer at the project folder itself. Parent folder names do not empty that scan. If ignore rules are unreadable or exceed the supported size, Saer stops without replacing the previous report. No Git executable is needed to interpret ignore rules.

## What Saer writes

Scans write reports, the full-analysis reference and review-only proposals. The default output is `.saer/`; `--output` chooses another report folder, with `.saer-proposals/` used for its proposals. Scans do not apply proposal files to your source.

`saer fix --write`, or applying a preview you reviewed, writes those edits and preserves local backups under `.saer/fix-backups/BACKUP_ID/`. Preview does not write. Undo shows the reverse diff first and will not overwrite later edits. See [fixes and recovery](https://saer.app/docs/fixes).

Explicit agent setup writes a project-scoped `.mcp.json`, `.codex/config.toml` or `.cursor/mcp.json` entry, preserving unrelated settings. Newly created connection files can also be added to Git's local exclude list. Account credentials, cloud-sync consent, connection ownership receipts and private configuration backups live separately in your private user configuration.

## Network use

- Free scans work offline. When there is a connection, the anonymous counts described below can be sent. Premium scans and MCP tools make online account checks containing your sign-in credential and a fresh request nonce. Repository paths, code, findings and prompts are not included. Updated premium launchers also read your optional usage preference; they send no usage event unless you enable it.
- Optional cloud projects store your project label and explicitly reviewed summary counts. Source code, paths and token values are refused. See [cloud history](https://saer.app/docs/cloud).
- `saer audit-url`: fetches the public website you give it, as SaerBot, politely. See [SaerBot](https://saer.app/bot).
- Early access to the paid features uses email sign-in, accepted terms and one connected CLI installation. The installer downloads a verified compiled build. Signing out revokes the CLI session; free scanning remains available.

## Anonymous counts

So we can tell how many people use Saer, the launcher can send one request for each of these: the first free scan, fix or check on a computer, the first of each day and of each week (UTC), a return in a later week, and the first fix applied. A run by a script or a coding agent counts too. The older curl installer also counts a completed install. The request body is only the name of the count, for example `{"event":"free_scan_day"}`. It carries no account, credential, install or device identifier, project name, path, finding or number. The site adds one to a total for that name and day and stores nothing else. It also counts, the same way, how often it served the installer and the launcher.

Saer prints a notice on the error output before it sends anything, and sends nothing until it has. When a script or a coding agent runs Saer, the notice goes to that program and you may not see it. It is printed again the first time something is counted from a run in your terminal. Sending never waits more than a moment and never changes a scan's output or exit code. CI runs send nothing, and neither do containers. What was already counted is remembered in `~/.local/share/saer/telemetry.json`, which never leaves your computer.

Turn anonymous counts off on this computer:

```
$ npx saer-cli@latest telemetry off
# see what is counted and remembered:
$ npx saer-cli@latest telemetry
```

Turn anonymous counts off in this shell (DO_NOT_TRACK=1 also works):

```
$ export SAER_NO_TELEMETRY=1
```

Add the line to your shell profile to keep it off. See [privacy](https://saer.app/privacy#anonymous-counts).

Your address reaches our host with the request, as with any web request. We use it only in memory, to limit floods, and never store it with a count. Vercel, which hosts this site, keeps its own records of requests to run and protect the service, and these can include addresses. We do not use them for these counts.

## Optional workflow measurement

This is off by default and separate from marketing and cloud-history uploads. In your [account](https://saer.app/beta#usage-preferences), expand Optional product usage measurement to review and save your choice. Updated launchers can share only the UTC day of a successful full scan, a completed CI check or an agent report refresh. No project content or tracking identifier is sent.

We keep at most one of each workflow per account per day for 90 days. Turn the setting off to erase these days. Owner, test and unclassified accounts are excluded from customer metrics. An agent report refresh does not establish that the agent completed your task. See [privacy](https://saer.app/privacy#product-usage).

## Determinism

There is no model at scan time. With the same source, configuration, scan options and Saer version, findings are deterministic.
