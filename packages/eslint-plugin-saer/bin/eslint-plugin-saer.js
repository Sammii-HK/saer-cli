#!/usr/bin/env node
"use strict";

const { ScanError, scanProject } = require("../lib/scan.js");

const HELP = `eslint-plugin-saer scan [folder] [--force] [--optional]

Scans the project with Saer and saves the results for ESLint
in .saer/eslint/. Run it before eslint. Free, no account, and
nothing in your code is changed or uploaded.

  --force     Scan even when no file has changed
  --optional  Exit 0 when Saer cannot scan here, for example
              on a system it does not support yet. It still
              says why

Exit codes
  0  Results are ready, with or without findings
  2  It could not scan. The message says why
`;

const [command, ...args] = process.argv.slice(2);
const unknown = args.find((arg) => arg.startsWith("-") && !["--force", "--optional", "--help", "-h"].includes(arg));
const folders = args.filter((arg) => !arg.startsWith("-"));
if ([command, ...args].some((arg) => arg === "--help" || arg === "-h")) {
  process.stdout.write(HELP);
} else if (command !== "scan") {
  process.stderr.write(`${command ? `Unknown command ${command}` : "Say what to do"}.\n\n${HELP}`);
  process.exitCode = 2;
} else if (unknown || folders.length > 1) {
  process.stderr.write(`${unknown ? `Unknown option ${unknown}` : "Give one folder"}.\n\n${HELP}`);
  process.exitCode = 2;
} else {
  try {
    const result = scanProject(folders[0] || process.cwd(), { force: args.includes("--force") });
    const { high, medium, low, possible } = result.byLevel;
    const say = (line) => process.stdout.write(`${line}\n`);
    say(`Saer: ${high} high, ${medium} medium, ${low} low, and ${possible} possible ${possible === 1 ? "match" : "matches"}, ready for ESLint${result.reused ? " (nothing changed since the last scan)" : ""}.`);
    for (const [type, count] of Object.entries(result.elsewhere)) say(`  ${count} in ${type} files. ESLint shows those only if your config lints ${type} files.`);
    if (result.unplaced) say(`  ${result.unplaced} without an exact place, so not in ESLint. See .saer/eslint/scan/report.md.`);
    if (result.more) say(`  ${result.more} more ${result.more === 1 ? "place repeats" : "places repeat"} a value or pair above. Saer counts them but gives no line.`);
    if (result.moved) say(`  ${result.moved} files were saved during the scan and have no results. Run this again.`);
  } catch (error) {
    if (!(error instanceof ScanError) && error.code !== "ENOENT") throw error;
    process.stderr.write(`Saer: ${error.message}\nESLint still runs, but shows nothing from Saer for files that changed since the last good scan.\n`);
    process.exitCode = args.includes("--optional") ? 0 : 2;
  }
}
