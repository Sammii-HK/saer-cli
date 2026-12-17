# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately to: TODO-SECURITY-CONTACT (a monitored address, to be set by the maintainer before this repository is published). Include what you found, how to reproduce it, and the version (`saer --version` and the version of `saer-cli`).

You can expect an acknowledgement, a fix or a clear explanation, and credit if you want it. We ask that you give us a reasonable chance to fix a problem before you publish it.

## What is in scope

- The launcher in this repository: how it downloads, verifies and installs packages (signed manifests, SHA-256 and size checks, the embedded public key), where it writes files, how it stores a sign-in, and what it sends.
- The GitHub Action in `action/`: how it handles the runner key and pull requests from forks.
- The Claude Code plugin and the agent rules.

The analysis engine and saer.app are not in this repository. Report problems with them the same way and say which they are.

## What is not a vulnerability

A wrong finding (Saer reports something that is fine) is not a security problem. Use the "Wrong finding" issue form.
