# Changelog

## 0.1.0-beta.1

The first release. It needs `saer-cli` 0.2.0-beta.14 or newer.

* `eslint-plugin-saer scan` checks the project with Saer and saves the results for ESLint. It is free, with no account.
* `saer/problem`, `saer/warning` and `saer/possible-match` show the three groups of `saer check` on their lines.
* `eslint --fix` makes Saer's certain fixes. Edits that need a decision are editor suggestions.
* `saer-ignore` comments and `check.rules` in `saer.config.json` work as they do in `saer check`.
* When Saer cannot scan, one message says why and ESLint still runs.
* `saer/current`, in the `strict` config, reports a file with no up-to-date results.
