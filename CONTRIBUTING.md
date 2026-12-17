# Contributing

Thank you for helping. This repository holds the open parts of Saer. The analysis engine is closed and is not in this repository, so nothing here can change what Saer finds.

## What is accepted

- Fixes and improvements to the launcher (`packages/saer-cli`): the installer, verification, sign-in flow, agent setup and CI helpers.
- Fixes to the GitHub Action (`action/`), the documentation (`docs/`), the registry components (`registry/`), the agent rules (`agent-rules/`) and the Claude Code plugin (`plugins/saer`).
- Better error messages, tests and platform notes.

## What is not possible here

- Changes to the analysis engine, its rules, its judging or its accuracy. If you think Saer finds something it should not, or misses something, see below: report it, with the code, and it is fixed in the engine.
- Anything that weakens a check in the launcher: the signed manifests, the SHA-256 and size checks, the embedded public key, the private install folder, or the telemetry opt-outs. Such changes will not be merged.
- `docs/` is copied from saer.app, which is the canonical copy. Fix wording there; changes here are accepted when they correct something the copy gets wrong.

## Report a wrong finding

Use the "Wrong finding" issue form. Say:

1. The command you ran, and its output for the one finding (rule name, file, line, the message).
2. Why it is wrong, in a sentence: for example "this value is not a colour", "this file is never rendered", "the component is used through a barrel file".
3. If you can, the few lines of code that reproduce it. Only share code you are allowed to share; a reduced example is better than your repository.

Do not paste credentials, tokens or private code. A wrong finding is not a security problem; see SECURITY.md for those.

## Sign your commits: the DCO

Every commit must carry a `Signed-off-by` line, which certifies the [Developer Certificate of Origin](https://developercertificate.org/): that you wrote the change or have the right to submit it under the project's licence. Use `git commit -s`:

```
Signed-off-by: Your Name <you@example.com>
```

By signing off you also agree that the project owner may relicense your contribution, for example if the open parts move to a different licence in future. The pull request template has a checkbox for this; a pull request without sign-off on every commit will not be merged.

## Working on the launcher

```sh
cd packages/saer-cli
npm install
npm test            # builds a test launcher and runs it against a stand-in for saer.app; nothing touches the network
```

The launcher's sources are the hosted launcher's, with a small npm mode. Read `packages/saer-cli/UPSTREAM.md` before changing them: some files must stay identical to the hosted launcher.

Before you open a pull request, run `scripts/audit-public.sh`. It checks that nothing that must not be public has crept in.

## Conduct

Be kind and specific. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
