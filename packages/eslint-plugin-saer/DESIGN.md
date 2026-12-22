# Design

## The choice

A separate command, `eslint-plugin-saer scan`, scans the project and saves the results with a hash of every file. ESLint rules read that file and show a finding only when the text ESLint holds is exactly the text that was scanned.

| Option | Typing waits? | Wrong line possible? | Verdict |
| --- | --- | --- | --- |
| Read the last scan, matched by content | No, about 0.1 ms | No | Chosen |
| A separate command that scans | No | No | Chosen, to make the file above |
| Scan in the background from a rule | No | No | Not now. A scan takes from one to tens of seconds of CPU on each save, and editors do not lint an unchanged file again when it ends, so the results would often not appear |
| Scan inside a rule | Yes, for seconds | No | Rejected |
| A processor | No | No | Rejected. A file can have one processor, so it would clash with those for Markdown and Astro |

## No engine material in a public package

- The rules are named after severity levels, not after what Saer checks. Every message, severity, place and edit is text the launcher printed. The plugin adds only joining words.
- `lib/build.js` joins two public outputs, `scan --free --json` and `fix --json`, by file, line, rule and token name. It judges nothing.
- A test fails if the code contains any rule name, label or advice from a recorded scan, or names something Saer checks.
- The recorded sample in `test/sample` is free output for an invented app.

## Never a stale finding

- Freshness is a SHA-256 of the file's text. No times, no guesses.
- A file saved while the scan ran gets no results.
- `eslint --fix` lints again after each pass. The plugin takes Saer's own edits back out of the text, and accepts the answer only if the scanned hash comes back. Offsets are then exact, so the findings that are left stay visible, also in later runs.
- A finding can still be out of date because of another file, for example a changed token. It is on the right line, but its advice may be old. Edits are therefore withheld when any scanned file changed. A file added since the scan is not noticed by ESLint, only by the next `eslint-plugin-saer scan`.

## Fixes

- The launcher gives edits as a line and the text to swap. Offsets come from its unified diff. If its edits do not reproduce its diff exactly, the file gets no fixes.
- Edits that only work together (an import, an id and a label) are one fix.
- Possible matches and suggested names are ESLint suggestions, never `--fix`.

## Three ESLint traps

- ESLint reports a disable comment that hides nothing, and `--fix` deletes it. When a file has no current results, that would delete good comments. The rule gives each such comment something to hide. With `--no-inline-config` those messages become visible.
- `eslint --cache` would keep old findings after a new scan. The results' id is part of the config, which empties the cache. It is looked up from the folder ESLint starts in.
- Bulk suppressions: ESLint exits 2 when a recorded error has gone, which includes a file with no current results. Scan first.

## When there are no results

| Case | `recommended` | `strict` |
| --- | --- | --- |
| No scan | Passes, one line on stderr | One error for the run |
| File changed or new | Its findings are hidden, one line on stderr with the count | An error on that file |
| Unsupported system, or no engine | `eslint-plugin-saer scan` exits 2 with the launcher's reason; ESLint acts as for no scan | The same |
| An engine that gives only a preview | Refused, exit 2 | The same |

## Name and versions

`eslint-plugin-saer`, which gives the short prefix `saer/`. It was free on npm on 22 December 2026 and is not registered. `@saer/eslint-plugin` needs the `saer` scope, which we have not checked we can have. The command is the package's own name, so there is no second name a stranger could register. The plugin never runs the npm package called `saer`, which is not ours, and never downloads Saer.

Flat config only for the ready-made configs. ESLint 8.57, 9 and 10 are tested.

## Is this the best route?

For the lint command, yes. For CI on GitHub, SARIF or `saer ci --github` is less work: both exist, and they show only what a pull request adds. They need an account and a Mac runner. The free scan has no SARIF output.

For live findings while someone types, no. This plugin hides a file's findings at the first keystroke, and any plugin would, because a whole-project scan cannot keep up. That needs an engine that can check one file in well under a second, and then a small language server or editor extension. An existing SARIF viewer extension would show old results on lines that have moved, with no fixes.

## What the launcher could add

None of these is needed for this version. All are for a release after beta.13.

1. A SHA-256 of each file read, in `scan --json` and `fix --json`. Then a plain `saer scan` could feed ESLint, with no second command.
2. Every place of a finding, with line and column. Today a repeated value has one line and a count, and a possible match has no line.
3. The finding each edit settles, and each edit's offset.
4. One command that scans and plans fixes. Today it is two runs, each reading the project.
5. `saer-ignore` comments in the free scan. Tested on beta.13 with and without a reason, for one line and for a whole file: the finding was still listed.
