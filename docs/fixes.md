# Safe fixes: preview, write and undo

Source: https://saer.app/docs/fixes
Updated: 2026-12-28

**Short answer.** Run `npx saer-cli@latest fix` to preview the repairs Saer can make without guessing. Nothing is written until you add `--write`. It needs no account, works offline, and every write can be undone.

## What it repairs, and what it leaves to you

- Labels: a loose label is tied to the field beside it.
- Focus: a control that hides its outline gets the focus ring your project already uses. If your project has no ring in regular use, Saer leaves it alone and says so.
- Motion: animation with no reduced-motion fallback gets one.
- Spacing and radius: a value that equals a token is swapped for that token.

Names for icon buttons, alt text and contrast need a person. Saer lists them, sometimes with a ready diff, and no flag writes them.

It writes `.css`, `.scss`, `.less`, `.tsx`, `.jsx`, `.ts` and `.js` files. Vue, Svelte, Astro, HTML and other files are listed for you to edit.

## Preview

Preview the safe repairs in this project:

```
$ npx saer-cli@latest fix
```

Limit it to one file, or to what your branch changed:

```
$ npx saer-cli@latest fix --file src/App.tsx
$ npx saer-cli@latest fix --changed --base main
```

The preview groups the edits by file, says how many of the scan's findings they settle, and lists what needs you. `--diff` prints every edit in full and `--suggestions` prints every suggestion.

## Write the edits

Write them on a new branch, as one commit:

```
$ npx saer-cli@latest fix --write --branch
```

Your commit hooks run, and nothing is pushed. Use `--write` alone to edit the files on the branch you are on. Both need a clean git tree, so the change is easy to read; `--allow-dirty` skips that check.

Saer then says how many findings were there before and how many are left. Look at the diff, run your build and tests, and check the pages that changed.

## Possible matches

A colour written by hand that equals a token looks the same today, but only you know whether it means the same thing. Saer leaves those out unless you ask.

Include colours that equal a token in the preview:

```
$ npx saer-cli@latest fix --matches
```

Add `--write` to apply them. A colour that is close to a token but not equal is never written, because that would change the look.

## Undo

If you used `--branch`, revert the one commit or delete the branch. Otherwise use the backup ID that was printed when the edits were written.

Preview the undo, then apply exactly that preview:

```
$ npx saer-cli@latest fix --restore BACKUP_ID
$ npx saer-cli@latest fix --restore BACKUP_ID --apply --reviewed REVIEWED_SHA256
```

Backups are in `.saer/fix-backups/BACKUP_ID/`. An undo never overwrites edits you made later. Keep `.saer/` out of commits.

## Privacy

Fixes run on your machine. No source, diff or report is sent, and Saer never runs your project's scripts or installs its packages. See [how Saer handles your code](https://saer.app/docs/privacy-and-security).
