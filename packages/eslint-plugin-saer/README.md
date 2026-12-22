# eslint-plugin-saer

Shows Saer's design-system and accessibility findings in ESLint, on their lines, in the lint command and in editors that show ESLint problems. It is free and needs no account.

This is a first version and is not on npm yet.

## Set up

1. Install it, with Saer: `npm install --save-dev eslint-plugin-saer saer-cli@beta`
2. Add it to `eslint.config.js`: `import saer from "eslint-plugin-saer";`, then `saer.configs.recommended` in the list.

```js
import saer from "eslint-plugin-saer";

export default [
  // your own configs
  saer.configs.recommended,
];
```

Then scan, and lint as usual:

```sh
npx eslint-plugin-saer scan
npx eslint .
```

To do both at once, use `"lint": "eslint-plugin-saer scan && eslint ."` in `package.json`. The scan is skipped when no file has changed. Install the package before you use `npx`, so that `npx` runs your own copy.

## How it works

This command scans the project on your machine and saves the results in `.saer/eslint/`, which stays out of git. ESLint reads those results. It never starts a scan, so typing never waits for one.

- **A file you have changed shows nothing from Saer until you scan again.** An old finding could be on the wrong line or already fixed. The lint command says how many files that is.
- After you scan, an open file may need a save, or a restart of the editor's ESLint server, before the new findings appear.

## Rules

| Rule | Shows | `recommended` | `strict` |
| --- | --- | --- | --- |
| `saer/high` | Findings Saer rates High | warn | error |
| `saer/medium` | Findings Saer rates Medium | warn | warn |
| `saer/low` | Findings Saer rates Low | warn | warn |
| `saer/possible-match` | Values that match a token, where only you know if they mean the same | off | warn |
| `saer/current` | A linted file with no up-to-date results | off | error |

`recommended` never fails a build. To adopt `strict` in a project that already has findings, `eslint --suppress-all` (ESLint 9.24 or newer) records today's errors so only new ones fail.

Each message ends with Saer's own name for the finding, such as `[a11y.contrast]`.

## Fixes

`eslint --fix` makes the same edits as `saer fix --write`, for the findings ESLint shows. Edits that need a decision, such as a button's name, are editor suggestions and are never made by `--fix`.

Fixes are held back when any file in the project has changed since the scan, because a changed token could make the edit wrong. Saer's own fixes do not count as a change. To never let ESLint make them:

```js
{ settings: { saer: { fixes: false } } }
```

## Turn a finding off

- One place: `// eslint-disable-next-line saer/high -- the reason`
- One kind, everywhere: `{ settings: { saer: { ignore: ["a11y.contrast"] } } }`. `*` matches anything, so `a11y.*` leaves accessibility to another plugin.
- One severity: `"saer/low": "off"`

These are ESLint's own switches. Saer's `saer-ignore` comments, which need a reason after the rule, work in [`saer ci`](https://saer.app/docs/ci). The free scan this plugin uses does not read them yet, with or without a reason, so they do not hide a finding in ESLint.

## CSS

ESLint shows findings in stylesheets only if it lints them. Add [`@eslint/css`](https://github.com/eslint/css) for that (ESLint 9 or newer). `eslint-plugin-saer scan` says how many findings are in files like these.

## CI

Saer runs on Apple Silicon Macs today. On another system `eslint-plugin-saer scan` says so and exits 2. `eslint-plugin-saer scan --optional` says so and exits 0, so ESLint still runs, without Saer's findings. That is not a clean result. Do not use `strict` there, because `saer/current` would fail.

## Works with

ESLint 8.57 (flat config), 9 and 10. Node 18.18 or newer. `saer-cli` 0.2.0-beta.13 or newer. Set `SAER_BIN` to use another copy of Saer.

## Privacy

Everything runs on your machine. The plugin sends nothing, and scans it starts are left out of Saer's anonymous use counts, whatever your setting. If `saer-cli` was installed without its optional packages, `saer-cli` itself downloads an engine the first time.

MIT licence. Saer's analysis engine is closed, and is not part of this package.
