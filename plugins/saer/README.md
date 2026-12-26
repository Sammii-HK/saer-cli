# Saer for Claude Code

Claude writes a screen. It works, but a colour was typed by hand and a field has no label. This plugin has Claude check its own interface changes before it says it is done, and fix what it just added.

It reports only what the change brought in, so an older project does not bury you in old problems. It is free and needs no account.

## Set up

In your project:

```sh
npm install --save-dev saer-cli
```

Then add the plugin:

```sh
claude plugin marketplace add Sammii-HK/saer-cli
claude plugin install saer@saer
```

Saer runs on Linux (x64 and arm64, not Alpine) and on Macs with Apple Silicon.

## Use

Ask Claude for interface work as you always do. When it has finished, it runs the check, fixes the new problems it agrees with and tells you about the rest. You can also ask: "check my interface changes with Saer".

## Examples

- "Check my interface changes with Saer."
- "Build a sign-up form with our own tokens, then check it with Saer before you finish."
- "Saer found a hardcoded colour in my change. Use the right token and run the check again."

Privacy: https://saer.app/privacy. Help: https://saer.app/contact.

## What it runs and what it sends

- The plugin is one skill, a text file. It has no hooks, no server and no script of its own.
- The skill asks Claude to run `./node_modules/.bin/saer check`. That is the copy you installed in your project.
- Saer reads your code on your computer and does not upload it. If the scan engine is missing, it can be downloaded from saer.app.
- The check sends no usage counts. If you run `saer scan` or `saer fix` yourself, Saer counts anonymous use and says so first. `npx saer-cli telemetry off` stops that.
- Claude reads the result as it reads any other command in your session.

A clean result means that Saer found nothing new. It does not prove that a page is accessible.

If you have a Saer account, the `saer-tools` plugin also lets Claude look up your components and tokens before it builds.

The plugin is MIT licensed. The scan engine is closed.
