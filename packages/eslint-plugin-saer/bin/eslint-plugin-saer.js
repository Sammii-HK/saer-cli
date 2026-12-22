#!/usr/bin/env node
"use strict";

const { scanProject } = require("../lib/scan.js");

const HELP = `eslint-plugin-saer scan [folder] [--force] [--required]

Scans the project with Saer and saves the results for ESLint
in .saer/eslint/. Run it before eslint. Free, no account. It
never changes your code.

  --force     Scan even when no file has changed
  --required  Exit 2 when Saer cannot scan here. Without it
              the message is the same and the exit code is 0,
              so that eslint still runs

Exit codes
  0  Results are ready, with or without findings, or Saer
     could not scan and said why
  2  A mistyped command or folder, or --required and no scan
`;

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function report(result) {
  const { problem, warning, possible } = result.byLevel;
  const say = (line) => process.stdout.write(`${line}\n`);
  say(`Saer: ${plural(problem, "problem")}, ${plural(warning, "warning")} and ${plural(possible, "possible match", "possible matches")}, ready for ESLint${result.reused ? " (nothing changed since the last scan)" : ""}.`);
  if (result.tokens === false) say("  No design tokens for colours were found, so hand-written colours were not compared with any. A project with no design tokens at all gets only the accessibility checks. Saer reads tokens from CSS variables and Tailwind themes.");
  for (const [type, count] of Object.entries(result.elsewhere)) say(`  ${count} in ${type} files. ESLint shows those only if your config lints ${type} files.`);
  if (result.unplaced) say(`  ${result.unplaced} without an exact place, so not in ESLint. Run npx saer-cli check --all to see everything.`);
  if (result.ignored) say(`  ${result.ignored} left out by a saer-ignore comment.`);
  if (result.withoutReason.length) say(`  ${plural(result.withoutReason.length, "saer-ignore comment")} with no reason, so not used: ${result.withoutReason.slice(0, 3).join(", ")}${result.withoutReason.length > 3 ? " and more" : ""}.`);
  if (result.notChecked) say(`  ${plural(result.notChecked, "thing")} could not be checked. Run npx saer-cli check --all to see what.`);
  if (result.moved) say(`  ${plural(result.moved, "file was", "files were")} saved during the scan and ${result.moved === 1 ? "has" : "have"} no results. Run this again.`);
  if (result.noFixes) say("  Saer could not plan its fixes this time, so eslint --fix makes none of them.");
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const unknown = args.find((arg) => arg.startsWith("-") && !["--force", "--required"].includes(arg));
  const folders = args.filter((arg) => !arg.startsWith("-"));
  const refuse = (why) => {
    process.stderr.write(`${why}.\n\n${HELP}`);
    process.exitCode = 2;
  };
  if ([command, ...args].some((arg) => arg === "--help" || arg === "-h")) return void process.stdout.write(HELP);
  if (command !== "scan") return refuse(command ? `Unknown command ${command}` : "Say what to do");
  if (unknown) return refuse(`Unknown option ${unknown}`);
  if (folders.length > 1) return refuse("Give one folder");
  try {
    report(await scanProject(folders[0] || process.cwd(), { force: args.includes("--force") }));
  } catch (error) {
    // Any other error is a folder that cannot be read or written, or a bug here. Neither is a reason to stop somebody's lint.
    process.stderr.write(`Saer could not scan, so this is not a clean result. ${error.message}\n`);
    process.exitCode = args.includes("--required") || error.code === "NO_FOLDER" ? 2 : 0;
  }
}

main();
