"use strict";
// Stands in for the Saer launcher: prints the recorded answers. SAMPLE says how it should behave.
const fs = require("node:fs");
const path = require("node:path");
const [command, root] = process.argv.slice(2);
const mode = process.env.SAMPLE || "";
if (process.env.SAMPLE_LOG) fs.appendFileSync(process.env.SAMPLE_LOG, `${JSON.stringify({ args: process.argv.slice(2), telemetry: process.env.SAER_NO_TELEMETRY })}\n`);
const LISTS = ["problems", "warnings", "possibleMatches"];
const print = (answer, code = 0) => {
  process.stdout.write(JSON.stringify(answer));
  process.exitCode = code;
};
const cannot = (code, message, next = "") => print({ schema: "saer-check/1", status: "could_not_run", exitCode: 2, error: { code, message, next }, problems: [], warnings: [], possibleMatches: [] }, 2);

if (command === "scan") print({ scan: { tokensFound: mode !== "no-tokens" }, findings: [] });
else if (mode === "unsupported") cannot("PLATFORM", "Saer does not run on this system yet.");
else if (mode === "no-engine") cannot("ENGINE_UNAVAILABLE", "Connect to the internet to download the engine once.");
else if (mode === "crash") {
  process.stderr.write("Traceback: something broke\n");
  process.exitCode = 1;
} else if (mode === "old") {
  process.stderr.write(`saer: Unknown command "${command}"\n`);
  process.exitCode = 1;
} else {
  const answer = JSON.parse(fs.readFileSync(path.join(__dirname, `${command}.json`), "utf8"));
  if (command === "check") {
    if (mode === "newer") answer.schema = "saer-check/2";
    if (mode === "no-tokens") for (const list of LISTS) answer[list] = answer[list].filter((one) => !one.tokens.length);
    if (mode === "clean") for (const list of LISTS) answer[list] = [];
    // From a folder inside a repository, the real check names files from the top of the repository.
    if (process.env.SAMPLE_PREFIX) for (const list of LISTS) for (const one of answer[list]) one.file = process.env.SAMPLE_PREFIX + one.file;
    if (mode === "saved-meanwhile") fs.appendFileSync(path.join(root, "src/features/classes/ClassCard.tsx"), "\n// saved\n");
    if (mode === "left-out") {
      answer.ignored = [answer.problems.shift()];
      answer.ignoredWithoutReason = [{ file: "src/App.tsx", line: 3, rule: "x" }];
    }
    print(answer, answer.problems.length ? 1 : 0);
  } else {
    if (mode === "wrong-diff") answer.diff = answer.diff.replace(/rounded-lg/g, "rounded-xl");
    if (mode === "no-fix") process.exitCode = 1;
    else print(answer);
  }
}
