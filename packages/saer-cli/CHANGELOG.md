# Changelog

What changed in each release of the Saer command line launcher, in plain language, newest first. The analysis engine has its own notes on saer.app.

## 0.2.3

Released 31 December 2026. More real problems found, in React most of all, and a slow clock no longer stops an install.

### Added

* A button with nothing inside it fails `saer check`: a screen reader announces it with no name. Free.
* React: a button that opens and closes part of the page without saying which it is fails the check. Free.
* React: a `<Label>` component beside an `<Input>` or other field component, with nothing tying the two, fails the check. Plain `<label>` tags already did. Free.
* Signed in: a definition written in several files, and a long run of code lines written twice.
* A link with nothing inside it is reported as a warning and does not fail the check. Free, and listed as lower confidence.
* Signed in: the same block of markup in several files, the same block repeated in one file, and lists written out by hand. In React and Astro projects they are listed as work to do, and the last two in Svelte too. Elsewhere they are shown for you to judge.

### Changed

* The anonymous counts now include `saer check`, and runs by scripts and coding agents. The notice is printed on the error output first, so results and JSON are unchanged. Nothing is sent from CI or a container, and `saer telemetry off` stops it.

### Fixed

* Installing and signing in work on a computer whose clock is up to five minutes out.
* Reports name the version you installed.
* A button from your own component with no name is listed once, not twice.

## 0.2.2

Released 26 December 2026. House rules for your own project, eight more accessibility checks, and ways to show a result to the people you work with.

### Added

* House rules, off until your `saer.config.json` turns one on. Each can be `fail`, `warn` or `off`, and `check.allow` lists the exceptions, each with a reason:
  * `house.typed_colour`: no colour typed by hand outside the files that declare your tokens;
  * `house.stock_palette`: no class of Tailwind's own palette, in a project with its own colours;
  * `house.arbitrary_value`: no typed length in a Tailwind class.
* `saer check --house-rules` shows how often each house rule would be broken today, and writes nothing. `--set-house-rules` also writes a first `saer.config.json`, when there is none. What is there already never fails the check.
* Eight accessibility checks, free. They read React code and the HTML pages of a React project, and the one for frames reads Vue too:
  * an icon button with no name, a field with no label, and a field named only by its placeholder, where the button or the field is a component of your own;
  * a click that ends on a plain element after going through your own components, so a keyboard cannot reach it;
  * a button whose only content is a symbol, such as × or +;
  * a page that stops people zooming in on a phone;
  * a frame with no title;
  * a file upload that only a mouse can open.
* `saer scan --share` prints a short text to paste into Slack or a pull request, and keeps it in `.saer/share.md`. It holds the numbers and the kinds of problem, with no file names and no code. `--share=paths` adds the file names. With the full engine, `--share` still writes a copy of the report.
* `saer init --comment` adds a workflow that keeps one comment on each pull request, with what is new and the fix. It is off unless you ask, because the workflow then needs `pull-requests: write`. A pull request from a fork never gets a comment.
* `saer init --github` prints a badge for your README. It says that you use Saer, not that a check passed. Saer never writes it into your README.

### Changed

* The pull request comment says how to run the same check on your own computer.
* The anonymous count of use waits up to 3 seconds for an answer, not 1.5, so a slow connection is counted. What is counted is the same, each is still counted once at most, and your result is printed first.
* The engine in the platform package is `0.2.0-free.17`.

### Fixed

* A class whose size is written as `nan` no longer stops the scan.

## 0.2.1

Released 24 December 2026. Four new accessibility checks, a quicker check on small changes, and Tailwind 4 colours read from the version you use.

### Added

* Four accessibility checks, free. The first three read React, Vue, Svelte and Astro, the last one React:
  * clicks handed to something a keyboard cannot reach: a component takes a click and puts it on a plain element, so it works with a mouse only;
  * a button inside a link, or a link inside a button;
  * a choice or the current page shown only by its looks, with nothing that says so to someone who cannot see it. It has lower confidence, and in `saer check` it is a warning and does not fail the check;
  * an icon button nobody gives a name. Also lower confidence, and a warning in `saer check`.

### Changed

* `saer check` reads the files you changed and the ones they depend on, and not the whole project. It reports the same problems, and reads everything when it cannot tell what a change reaches.
* Pop-ups that are not announced as pop-ups are read more carefully.
* `saer fix` lists the new findings and leaves the change to you.
* The engine in the platform package is `0.2.0-free.16`.

### Fixed

* Tailwind 4 colours are read from the version your project uses, so contrast is measured with the colours it really draws.
* A colour written by hand is no longer called close to a default Tailwind colour that your own theme has replaced.

## 0.2.0

Released 24 December 2026. Saer runs on Linux. Everything that is free works there, and the pull request check runs on `ubuntu-latest`.

This is the first release without the beta label.

### Added

* Linux, on x64 and arm64 with glibc 2.28 or newer: Ubuntu 20.04, Debian 10, RHEL 8 and later. Everything free works there with no account: `saer scan`, `saer fix`, `saer check`, `saer init` and `saer ci`. npm installs only the package for your machine.
* The same results as on a Mac: on our test projects the findings, the reports and the fixes match.
* A clear answer where Saer does not run. On Alpine it names an image to use instead, on an older Linux it says which glibc it found, and on Windows it points to WSL 2.
* Four new accessibility checks, free too:
  * error messages a screen reader is never told about;
  * pop-ups that are not announced as pop-ups;
  * text whose colour is too close to its own background, now also in Vue, Svelte and Astro files and in the classes handed to a component. In `saer check` a new one is a warning and does not fail the check;
  * buttons and links with no name, or a name that is hidden on small screens.
* Repositories with several apps. A scan from the top now reads every front-end app, each against its own design tokens, and gives one screen and one report. Every file is named from the top. A folder it does not read is named, with the command to scan it.

### Changed

* In a repository with several apps, `saer check` compares each changed file with the tokens of the app it belongs to, and a shared file with every app that uses it. A changed file in a folder the check does not read is listed, and is not counted as checked.
* `saer init --github` writes a workflow that runs on `ubuntu-latest`. A workflow that an earlier version wrote for a macOS runner keeps working, and Saer never replaces it.
* The free check's GitHub Action accepts Linux runners, and its example runs on `ubuntu-latest`. Runners on Apple Silicon still work.
* The engine in the platform package is `0.2.0-free.15`.

### Fixed

* A project whose tokens are only spacing, corner radius or text sizes is no longer told that no design tokens were found.
* On Linux nothing suggests signing in or the agent tools as if they worked there. Saer says once that they need an Apple Silicon Mac for now.

### Known limits

* On Linux the full scan, the agent tools and the Team check do not run yet. The Team check exits 2 there and says nothing was checked, so it can never look like a pass.

## 0.2.0-beta.14

Released 23 December 2026. A free check for pull requests and commits that fails only on what is new.

### Added

* `saer check` fails only when a change brings in a new design token or accessibility problem. Problems that were already there never fail it. It needs no account and no secret, and it is the same check signed in or out. `saer check --help` lists the options.
* `saer init` adds the check to a project with no account: a script, and a baseline so that only new problems fail. `--github` adds a workflow and `--hook` a commit hook. It shows what it will write first and never replaces a file.
* Ignore comments. `saer-ignore-next-line <rule>: <reason>` above a line, `saer-ignore` on it, or `saer-ignore-file` for a whole file. The scan, the check and the fixes all read them. A comment with no reason does nothing, and Saer says so. The report counts what was left out.
* Controls a keyboard user cannot see: a button that appears only on hover, and stays invisible when someone tabs to it. It reads Tailwind classes for now, not plain stylesheets. The free scan and `saer check` both list it.
* Fields with no name: an input, select or textarea with no label and no accessible name. Free too. A loose label beside its field is one finding, not two.
* A free Claude Code plugin, `saer`. Claude checks its own interface changes and fixes what it just added. The plugin that connects the signed-in agent tools is now called `saer-tools`.

### Changed

* The engine in the platform package is `0.2.0-free.13`.
* `saer ci` with no account runs the free check. With an account, or in a job where `SAER_CI_TOKEN` is set, it is the team check as before, and never falls back to the free one.
* `saer init` with no account no longer asks you to sign in. With an account it is the full setup, as before.
* For `saer check`, and for `saer init` and `saer ci` with no account, exit code 2 means it could not run: no engine, another kind of computer, a failed download or an engine that stopped. In GitHub Actions the check also says so on the pull request.

### Fixed

* A saved or generated page on one very long line could still hold a scan up for minutes when many of its colours were close to a token. The work now grows with the size of the page. A long scan names the file it is reading.
* Colour findings name each line. In a repository with several packages, every file is named from the top.
* The report says plainly that the free scan does not check shadows.
* Connecting a coding agent, or adding the commit hook, no longer fails on a very busy computer because git was slow to answer.

## 0.2.0-beta.13

Released 22 December 2026. Safe fixes are free with no account, scans take about a third less time, and the report groups the same problem into one entry.

### Added

* `saer fix` is free, with no account, and it works offline. It previews first and writes nothing until you add `--write`. `--write --branch` puts the edits on a new branch as one commit and never pushes. `--restore` puts a backup back. In the workspace, `/fix` and `/undo` do the same with no account.
* It repairs labels tied to no field, controls that lost their focus ring, animation with no reduced-motion fallback, and spacing or radius values that equal a token. Names, alt text and contrast are suggestions, and are never written.
* Pressing Ctrl-C during `saer fix` never leaves a write half done. Before the first edit it changes nothing and leaves no branch. After it, Saer finishes the write and its commit, then stops.
* Possible matches. A colour written by hand that equals a token, or comes close, has its own section, outside the count. `saer fix --matches` swaps the ones that will look the same.
* `saer telemetry` shows what Saer counts, and `saer telemetry off` stops it on this computer. It needs no account.
* A grouped report. The same problem in five places is one entry with five places, shown in your code, with the fix and a prompt to copy for your coding agent.

### Changed

* Faster. On our test project of 3,512 files a free scan took 64 seconds in the last version and takes 40 in this one, on the same Mac: 37% less time. A small one of 162 files went from 4.6 seconds to 3.2, which is 30% less. Each is the middle one of five runs.
* The speed work changed no findings on our 11 test projects.
* A page with one very long line, such as a saved or minified one, no longer holds the scan up for minutes. A file too large to read is named.
* The engine in the platform package is `0.2.0-free.12`. `saer --version` prints it on the second line.
* `saer scan` is the one command to start with. With no account it runs the free scan, so there is no option to remember.
* `saer scan` and `saer fix` never stop at a sign-in. Signed out, or once a sign-in or access has ended, they run the free edition and one line says why. If access could not be checked, for example offline, the line says that instead. With `--json`, `edition` says which one ran.
* The anonymous counts now include people who use npx, and `saer fix`. Saer counts the first use on a computer, the first use of each day and week, a return in a later week, and the first fix applied. It sends only the name of the count: no code, paths, names, findings or ID. It says so in the terminal before it sends anything, never counts CI runs or containers, and remembers what it counted in a private file on your computer.
* Commands you can copy. Started with npx, every next step in the terminal and in the report begins with `npx saer-cli@latest`. Installed in a project, it begins with `npx saer-cli`.
* A folder with no front-end files says so and exits 2. It used to exit 0. A folder that cannot be written to, or does not exist, is named. With `--json`, these errors are JSON too, with a `reason`.
* Lower confidence is explained in words. The percentages are gone from the report and from `summary.json`, because they were measured on earlier versions.
* `saer whoami` says in plain words what you can use.
* `saer --help` fits one screen and splits what is free from what needs an account. `saer scan --help` and the other command pages work with no account.
* `saer` with no terminal, in a script or a CI job, prints the commands to run instead of the workspace menu.
* With `--json`, a scan that has to download the engine first keeps its progress out of the result.

### Fixed

* Counts add up. A finding that sits in two files is counted once, so the numbers beside the files add up to the total.
* A mistyped command, such as `saer scna`, is named as unknown with the nearest real one. It used to say that Saer was not installed.
* Asking for help on a command, such as `saer logout --help`, no longer runs it.
* An older Node gets one sentence that says which version is needed.
* Fewer false alarms on clicks: a handler that only stops an event, a wrapper around a real link or button, and a backdrop that closes on click are no longer reported.
* Fewer false alarms on focus: a focus style in your own utility or component class, on a slider thumb or on the group around a field now counts.
* Fewer false alarms on contrast: icons are held to the 3:1 WCAG asks of them, not to the ratio for text.
* Fewer false alarms on names: a label that wraps a field from another component now counts as its name.
* A published library copied into your repository is skipped.
* A project whose root font size changes with the screen used to get no accessibility findings at all. It does now.
* For a value off your scale, Saer names a token only when one is close, and otherwise says none is.

### Known limits

* macOS with Apple Silicon only. On other systems the command installs and says plainly that the beta does not run there yet.
* We have not measured again how often this version's findings are right.
* An empty list is not a clean result. Saer checks for drift from your own design system. It is not a full audit.
* The full scan, agent tools and `saer ci` still need you to sign in.

## 0.2.0-beta.12

The free scan reports fewer things that are not problems. It still runs offline from the installed package, with no login.

### Changed

* The engine in the platform package is `0.2.0-free.10`. `saer --version` prints it on the second line.
* The free scan no longer lists contrast pairs held to the 3:1 non text ratio. It could not always tell an icon from text, and those findings were often wrong. Text contrast findings are unchanged. Text fields whose only focus indicator is the caret are still listed.

### Fixed

* Images with no alt text: an `img` inside a comment in an Astro or JSX page, an `img` in an image template (for example an Open Graph card), and anything in a demo, example, test, vendored or generated folder are no longer reported.
* Colour matches: an SVG paint attribute, a gradient stop, a data URI and a hex in example text such as a placeholder are no longer read as a use of a colour token. A hex with transparency is no longer reported as a copy of the opaque token that shares its digits, and a hex that is only the fallback in `var(--x, fallback)` is no longer read as a raw colour.
* Contrast: a size keyword such as `x-large` is held to the large text ratio, and a variant value that no code selects (for example a stock `destructive` button variant nobody uses) is no longer judged.
* Focus: a container that draws a bar on `::before` or `::after` while something inside has focus now counts as that control's focus style.
* Spacing: a value that equals a scale step only through the fallback of `var(--x, fallback)`, and a `calc()` that mixes units, are no longer reported as matches.
* Keyboard access: a click handler that acts only when the click landed on the element itself, such as a click away on a backdrop, no longer counts as a control a keyboard cannot reach.

### Known limits

* macOS with Apple Silicon only. On other systems the command installs and says plainly that the beta does not run there yet.
* We checked these changes by counting what the scan no longer reports on our own test projects. We did not measure again how often the free list is right, and the rules marked lower confidence are still marked lower confidence.
* An empty list is not a clean result. Saer checks for drift against your own design system. It is not a full audit.
* The full scan, agent tools and CI still need you to sign in.

## 0.2.0-beta.11

This release replaces the colour only free preview with a wide free scan, and the scan is part of the install itself. Install, run `saer scan --free` in a project, and read the result. There is no download and no login.

### Added

* The wide free scan. `saer scan --free` now looks for hard coded spacing, font size, corner radius and colour that a design token already covers, values that sit off your declared scale, and static accessibility problems: controls with no accessible name, labels not tied to a field, clicks a keyboard cannot reach, fields named only by a placeholder, contrast below WCAG AA, missing focus styles, images with no alt text, and motion with no reduced motion fallback.
* The scan lists every finding of those checks, ordered High, Medium, Low. There is no cap, and the report says plainly that this is the unfiltered list.
* The engine is bundled. The free scan runs from the package npm installs for your machine, so the first scan needs no download, no account and no network.
* A new first screen for the free scan: a one line summary of what was read and found, the top findings by severity each with a one line fix, themes, what was checked and what was not, and next steps. The full list is in the report.
* A progress line while the scan runs. It goes to stderr, so piped or saved output stays clean.
* Nothing opens a browser unless you ask. `saer scan --open` opens the report, and `saer login` opens a page to sign in and always prints the address and code as well. Scans in CI, without a terminal, or with `--json` never open anything.
* Lower confidence labelling. Colour, near match colour, contrast, focus and image alt findings are listed, but each is marked as lower confidence in the terminal, in `report.md`, in `report.html` and in `summary.json`, because their checks were wrong more often in our testing than the rest.

### Changed

* The engine in the platform package is licensed under the Saer free-to-use licence, which is in the LICENSE file of that package. It is free to use at work and in CI. The launcher stays MIT.
* `saer --version` prints two lines, the launcher version and the engine version, for example `saer-cli 0.2.0-beta.11` and `engine 0.2.0-free.9`.
* The platform package now holds the wide free engine, in place of the earlier colour only build.
* `summary.json` for the free scan has a new shape (schema 2): the list of findings, the rules that ran, and a count of what was counted but not listed.
* The closing lines of a free scan are shorter and say what the sign in adds, without a price.

### Fixed

* The free engine is built from its own entry point and refuses the full scan's modules when it is compiled, so it cannot pick up the full scan's judgement or tiering code by accident.

### Known limits

* macOS with Apple Silicon only. On other systems the command installs and says plainly that the beta does not run there yet.
* The precision of the free scan was not judged on the free list as a whole. The rules were chosen from earlier judged findings, and the rules marked lower confidence did not meet our accuracy bar.
* An empty list is not a clean result. Saer checks for drift against your own design system. It is not a full audit.
* The full scan, agent tools and CI still need you to sign in.

## 0.2.0-beta.10

This version was prepared but never published on npm. What it lists arrived with 0.2.0-beta.11.

This release moves the free preview engine into the install itself and brings the launcher level with the beta 10 engine.

### Added

* A platform package. npm now installs the free preview engine for your machine beside the launcher, so the first scan needs no download. The launcher is the small package called saer-cli, and the engine arrives in a separate package named for your platform. npm picks the one that fits and skips the others.
* A changelog in the package, with a check that fails the release if the version has no section here.
* More problems are looked for. Form controls with no name, click handlers on things that are not buttons or links, placeholder only fields, icon only buttons and components with no accessible name, images without alt text, positive tabindex, and long class strings repeated across files.
* Stack languages are read: Swift, Kotlin, Dart, Rust, React Native and Angular templates and styles, for hard coded colour, spacing, corner radius, border width and font size.
* A health score from 0 to 100 with the reasons, `saer health`, and a minimum score option for `saer ci`. A badge can be written to a file on your machine. Nothing is uploaded.
* `saer fix --write` applies the edits Saer is sure about, on a clean git tree. Without `--write` it still only previews.
* `saer index` prints your component index as one page for coding agents, and `saer lint-rules` prints suggested lint rules for raw controls and hard coded colours.
* Rebuilt empty states, modal shells and form control wrappers are listed as advisories, with the existing component named, and never reach the default list.
* A new terminal and report design, and an export of findings for the GitHub App.

### Changed

* If no platform package is present, for example when optional packages are switched off, the launcher downloads the free preview from saer.app on first use, checked against a signed manifest, exactly as before.
* The package no longer refuses to install on other systems. On anything other than macOS with Apple Silicon it installs, and the command says plainly that the beta does not run there yet.
* The default list holds fewer wrong findings. Each round of checks on fresh repositories fixed the causes: contrast read against the wrong stylesheet, unused component findings for components that are loaded some other way, generated and vendored files, and server templates read as missing alt text.
* More of a folder is read, and a scan says what it did not read. A monorepo root scans every application.
* The package states its licence by pointing to the LICENSE file it ships.

### Fixed

* A clean result is now described as a reuse and consistency signal, not a type, test or review result.

### Known limits

* The beta runs on macOS with Apple Silicon. Linux packages are named in this layout but have no build yet, so Linux and other systems get the plain message instead of a scan.
* Findings from the stack language readers are advisory only. Their accuracy is not established.
* Recall is low. Saer checks for drift against your own design system. It is not a full audit, and an empty default report is not a clean result.
* The free preview checks hard coded colours against your tokens. The full scan, agent tools and CI need you to sign in.
* The engine in the platform package is the free preview from an earlier build until the wider free scan lands.

## 0.1.0

The first npm release of the launcher.

### Added

* The `saer` command on npm, for macOS with Apple Silicon and Node 18 or newer. npm puts it on your PATH. Nothing runs at install time.
* `saer scan` runs a free colour preview with no account. The preview engine is downloaded once on first use, checked against a signed manifest and a SHA-256, and kept in a private folder in your home directory. After that, free scans work offline.
* `saer login` signs you in and installs the full engine in the same folder. `saer update` updates the engine, and `npm install -g saer-cli@latest` updates the launcher.
* `saer agent` connects Claude Code, Cursor or Codex, and `saer mcp` runs the local agent server. When run through npx, the agent entry uses npx so it keeps working after the cache is cleared.
* `saer ci` checks the lines a pull request adds, for use in a GitHub Action.
* Anonymous counts of free scans, with the opt outs `SAER_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`. No code, paths or names are sent, and CI runs send nothing.

### Known limits

* macOS with Apple Silicon only. The package refuses to install elsewhere.
* The first free scan needs a connection to download the engine.
