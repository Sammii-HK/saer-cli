# eslint-plugin-saer

Design-system drift and accessibility problems in ESLint, on their lines, in the lint command and in your editor.

[Saer](https://saer.app) reads your design tokens from your own code and finds the values written by hand beside them: `rounded-[14px]` where `rounded-lg` already says it. It also finds labels tied to no field, buttons with no name, missing focus styles and low contrast. This plugin shows those findings in ESLint, and `eslint --fix` makes the certain fixes.

It is free and needs no account. Saer runs on Macs with Apple Silicon and, from `saer-cli` 0.2.0-beta.15, on Linux (x64 and arm64, glibc 2.28 or newer). On any other computer the plugin says so and your lint carries on.

Saer needs design tokens to compare with, as CSS variables or a Tailwind theme. A project with none gets the accessibility checks only.

## Set up

Install it, with Saer:

```sh
npm install --save-dev eslint-plugin-saer saer-cli
```

Add it to `eslint.config.mjs`:

```js
import saer from "eslint-plugin-saer";

export default [
  // your own configs
  saer.configs.recommended,
];
```

Put the scan in front of ESLint in `package.json`:

```json
{
  "scripts": {
    "lint": "eslint-plugin-saer scan && eslint ."
  }
}
```

Then run `npm run lint`:

```
Saer: 7 problems, 4 warnings and 2 possible matches, ready for ESLint.

src/features/classes/ClassCard.tsx
  3:25  warning  14px is written by hand, and rounded-lg already holds it. Use rounded-lg. [radius.exact_drift]  saer/problem
```

Your config must already lint your component files. For TypeScript that means a TypeScript parser, for example from `typescript-eslint`.

## How it works

`eslint-plugin-saer scan` checks the whole project on your computer and saves the results in `.saer/eslint/`, which stays out of git. ESLint reads those results. It never starts a scan, so typing never waits for one. When no file has changed, the scan is skipped.

- **A file you have changed shows nothing from Saer until you scan again.** An old finding could be on the wrong line or already fixed. The lint command says how many files that is.
- After a scan, an open file may need a save, or a restart of the editor's ESLint server, before the new findings appear.

## Rules

The rules are the three groups of `saer check`, so ESLint and the check agree on what matters.

| Rule | Shows | `recommended` | `strict` |
| --- | --- | --- | --- |
| `saer/problem` | What fails `saer check` | warn | error |
| `saer/warning` | What `saer check` only warns about | warn | warn |
| `saer/possible-match` | Values that match a token, or come close, where only you know if they mean the same. Hand-written colours are here | off | warn |
| `saer/current` | A linted file with no up-to-date results | off | error |

`recommended` never fails a lint. To adopt `strict` in a project that already has findings, `eslint --suppress-all` (ESLint 9.24 or newer) records today's errors so only new ones fail.

To see hand-written colours with `recommended`, add `{ rules: { "saer/possible-match": "warn" } }` after it.

## Fixes

`eslint --fix` makes the same edits as `saer fix --write`, for the findings ESLint shows. Edits that need a decision, such as a button's name or a colour, are editor suggestions and are never made by `--fix`.

Fixes are held back when any file in the project has changed since the scan, because a changed token could make the edit wrong. Saer's own fixes do not count as a change. In Vue and other template files Saer shows findings but does not edit.

To never let ESLint make them:

```js
{ settings: { saer: { fixes: false } } }
```

## Leave a finding out

Each message ends with Saer's name for the rule, such as `[a11y.contrast]`.

| You want to | Use | `saer check` obeys it too |
| --- | --- | --- |
| Leave out one line | `// saer-ignore-next-line a11y.contrast: the reason` | Yes |
| Leave out one line, in ESLint only | `// eslint-disable-next-line saer/warning -- the reason` | No |
| Turn a rule off, or change what it does | `check.rules` in `saer.config.json` | Yes |
| Turn a rule off, in ESLint only | `{ settings: { saer: { ignore: ["a11y.*"] } } }` | No |

A `saer-ignore` comment needs a reason. Without one it does nothing, and the scan names the line. A comment you add counts as a change, so scan again after it.

## Compared with `saer check`

The findings are those of `saer check --all`, line for line. These things differ:

- `saer check` on its own fails only on problems a change adds. ESLint shows old ones too, and does not read a Saer baseline.
- ESLint shows findings only in files your config lints. The scan says how many are in other files.
- The report from `saer scan` counts a value once however often it is written, so its total can be lower.

## CSS and Vue

- **CSS:** add [`@eslint/css`](https://github.com/eslint/css) (ESLint 9 or newer).
- **Vue:** add [`eslint-plugin-vue`](https://eslint.vuejs.org).

## Monorepos

Scan and lint from the top of the repository, or do both inside one package. If you use `eslint --cache`, run the scan in the folder you run ESLint from.

## CI, and computers Saer does not support

When Saer cannot scan, because the computer is not supported, `saer-cli` is missing or the engine cannot be downloaded, `eslint-plugin-saer scan` gives the reason and exits 0, so ESLint still runs. ESLint repeats that nothing from Saer is shown. That is not a clean result. Add `--required` to exit 2 instead.

With `strict`, a missing scan is one error, except on a computer Saer does not support.

To fail a pull request only on what it adds, use [`saer check`](https://github.com/Sammii-HK/saer-cli#readme).

## Works with

ESLint 8.57 (flat config), 9 and 10. Node 18.18 or newer. `saer-cli` 0.2.0-beta.14 or newer. Set `SAER_BIN` to use another copy of Saer.

## Privacy

The analysis runs on your computer, and your code is not uploaded. The plugin itself makes no network requests, and scans it starts are left out of Saer's anonymous use counts. `saer-cli` goes online in two cases: to download the engine, if npm did not install it, and to check your access, if you are signed in.

MIT licence. Saer's analysis engine is closed, and is not part of this package.
