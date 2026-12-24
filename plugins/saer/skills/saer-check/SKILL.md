---
name: saer-check
description: Check interface code you just changed for new design-token and accessibility problems, and fix them before you finish. Use after creating or editing components, pages, styles or markup in a web project, or when the user asks whether their interface matches their design system or is accessible.
---

# Check your own interface changes with Saer

Saer compares the changed code with the main branch and reports only what the change brought in: spacing, corner and text sizes typed by hand where the project has a token, fields and buttons with no name, focus outlines that were removed, low contrast. A colour typed in a component that looks like a token is listed apart, as a possible match.

## When

Run it after your interface changes are finished and before you tell the user you are done. Nothing has to be committed: new and uncommitted files count. Skip it when nothing visual changed.

If the user asks about the whole project instead of a change, run `./node_modules/.bin/saer scan`, which also lists older problems. Report what it found and fix only what the user asks for.

## How

1. From the folder whose `node_modules` holds Saer (the project folder, or the root of a workspace), run:

   ```sh
   ./node_modules/.bin/saer check
   ```

2. Read the exit code.
   - **0**: no new problem fails the check. If the output lists warnings or possible matches, go to step 3. If it lists none, tell the user: "Saer found no new token or accessibility problems in this change." Do not make it stronger than that.
   - **1**: new problems. Go to step 3.
   - **2**: it could not run, so there is no result. Tell the user why, in its own words. Never report this as a pass.
3. For each problem and warning, open the file at the line named and read the code around it. Fix it if the finding is right: use the token or component Saer names, and keep the way things look unless the finding is about contrast.
4. A possible match means that the value looks like a token, not that it is wrong. Use the token only when it means the same thing in this place.
5. If a finding is wrong or the value is meant to be there, leave the code alone and tell the user. Do not add an ignore comment, write a baseline or change Saer's settings unless the user asks: those hide problems from the whole team.
6. If you changed anything, run the check again. Run it three times at most in all, then report what you fixed and what is left.

## If Saer is not installed

Then there is no `node_modules/.bin/saer`. Do not install it yourself. Tell the user that `npm install --save-dev saer-cli` adds it, that it needs no account, and that it runs on Linux and on Apple Silicon Macs. Then finish your work without it.

## What it does not tell you

A clean result means Saer found nothing new. Colours typed into stylesheets, for example, are not reported, and neither are buttons that plain CSS shows only on hover. It does not mean that the interface is accessible or matches the design system everywhere, so do not claim that. Problems that were there before the change are left out on purpose.
