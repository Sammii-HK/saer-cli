# Design

## The choice

A separate command, `eslint-plugin-saer scan`, runs `saer check --all` on the project and saves the results with a hash of every file. ESLint rules read that file and show a finding only when the text ESLint holds is exactly the text that was scanned.

| Option | Typing waits? | Wrong line possible? | Verdict |
| --- | --- | --- | --- |
| Read the last scan, matched by content | No, about 0.1 ms | No | Chosen |
| A separate command that scans | No | No | Chosen, to make the file above |
| Scan in the background from a rule | No | No | Not now. A scan takes from one to tens of seconds of CPU on each save, and editors do not lint an unchanged file again when it ends, so the results would often not appear |
| Scan inside a rule | Yes, for seconds | No | Rejected |
| A processor | No | No | Rejected. A file can have one processor, so it would clash with those for Markdown and Astro |

## Why `saer check` and not `saer scan`

`saer check --all --json` (from beta.14) has every place with its line, has a versioned schema, obeys `saer-ignore` and `check.rules`, and is the same engine signed in or out. `saer scan --json` lists a repeated value once and gives a possible match no line. So the ESLint rules are the check's own three lists, and the two agree without a table of ours in between.

What the check does not say is whether the project has tokens. When no finding names one, the scan command asks `saer scan --free --json` for `scan.tokensFound`, and remembers a yes. In beta.14 that is false for a project whose only tokens are sizes, so the message speaks of colours.

`saer check` names files from the top of the git repository, and `saer fix` from the folder it was given. The scan command changes the first into the second.

## No engine material in a public package

- The rules are named after the check's lists, not after what Saer checks. Every message, place and edit is text the launcher printed. The plugin adds only joining words.
- `lib/build.js` joins two public outputs, `check --all --json` and `fix --json`, by file, line, rule and token name. It judges nothing.
- A test fails if the code contains any rule name, label or advice from a recorded check, or names something Saer checks.
- The recorded sample in `test/sample` is free output for an invented app.

## Never a stale finding

- Freshness is a SHA-256 of the file's text. No times, no guesses.
- A file saved while the scan ran gets no results.
- `eslint --fix` lints again after each pass. The plugin takes Saer's own edits back out of the text, and accepts the answer only if the scanned hash comes back. Offsets are then exact, so the findings that are left stay visible, also in later runs.
- A finding can still be out of date because of another file, for example a changed token. It is on the right line, but its advice may be old. Edits are therefore withheld when any scanned file changed. A file added since the scan is not noticed by ESLint, only by the next `eslint-plugin-saer scan`.
- With results in a package and at the top of a repository, the newest ones that fit the file's text win.

## Fixes

- The launcher gives edits as a line and the text to swap. Offsets come from its unified diff. If its edits do not reproduce its diff exactly, the file gets no fixes.
- An edit needs a finding on its line. One without a finding is dropped, so a line somebody left out with `saer-ignore` is never edited.
- Edits that only work together (an import, an id and a label) are one fix.
- Possible matches and suggested names are ESLint suggestions, never `--fix`.
- If only the fix plan fails, the findings are still shown.

## ESLint traps

- ESLint reports a disable comment that hides nothing, and `--fix` deletes it. When a file has no current results, that would delete good comments. The rule gives each such comment something to hide. With `--no-inline-config` those messages become visible.
- `eslint --cache` would keep old findings after a new scan. The results' id is part of the config, which empties the cache. It is looked up from the folder ESLint starts in. A cached file is not linted, so with `--cache` the note at the end of the run looks at the project's files itself.
- With `--concurrency` each thread has its own copy of the plugin. They share `process.env`, so the counts go there and the main thread prints one note.
- Bulk suppressions: ESLint exits 2 when a recorded error has gone, which includes a file with no current results. Scan first.

## When there are no results

| Case | The scan command | ESLint, `recommended` | ESLint, `strict` |
| --- | --- | --- | --- |
| No scan yet | | Passes, one line on stderr | One error for the run |
| File changed or new | | Its findings are hidden, one line with the count | An error on that file |
| Computer not supported | One line, exit 0 | Passes, one line with the reason | The same, no error |
| `saer-cli` missing or too old, no engine, a crash | One line, exit 0 | Passes, one line with the reason | One error with the reason |
| No colour tokens | Says colours were not compared, and what a project with no tokens gets | Shows those findings | The same |

The reason is saved in the results file, unless good results are there to keep. `--required` turns exit 0 into 2.

## Name and versions

`eslint-plugin-saer` gives the short prefix `saer/`. The command is the package's own name, so there is no second name a stranger could register. The plugin never runs the npm package called `saer`, which is not ours, and never downloads Saer.

The peer range lists prereleases of later versions one by one, because npm matches a prerelease only when the range names its version.

## What the launcher could add

1. `tokensFound` in `check --json`, true for any kind of token. It would save the third run on a project with no tokens.
2. The finding each edit settles, and each edit's offset.
3. One command that checks and plans fixes. Today it is two runs, each reading the project.
4. An option on `saer fix` that asks for the free edition. Signed in, the full engine answers, and its list of fixes can be longer.

For live findings while someone types, a whole-project scan cannot keep up. That needs an engine that can check one file in well under a second, and then a small language server or editor extension.
