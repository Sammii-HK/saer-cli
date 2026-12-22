/**
 * GitHub Actions output for a CI run the launcher could not complete (no installation, no access, a failed scan):
 * an `::error` annotation and a job-summary section that says so, never a silent pass. The engine's `saer ci --github`
 * writes the annotations and summary for completed checks. Escaping follows GitHub's workflow-command rules. From the
 * beta.3 launcher.
 */
"use strict";

const fs = require("fs");

const strip = (s) => String(s ?? "").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
const data = (s) => strip(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const md = (s) => strip(s).replace(/[\r\n]+/g, " ").replace(/[\\`*_{}\[\]<>|]/g, "\\$&").slice(0, 500);

function failure(message, base) {
  return {
    annotations: ["::error title=Saer could not complete::" + data(message || "Analysis is incomplete. This is not a clean result.")],
    summary: ["## Saer design-system check", "", "**Could not complete** · exit 2", `Comparison base: ${md(base || "not given")}`, "",
      md(message || "Analysis is incomplete."), "", "This is not a clean result. Nothing was checked.", ""].join("\n"),
  };
}

/** The same for the free `saer check`, in its own words. The Action looks for this heading, so it does not say it twice. */
function checkFailure(message) {
  return {
    annotations: ["::error title=Saer could not check this::" + data(message)],
    summary: ["## Saer could not check this", "", "> [!WARNING]", `> **${md(message)}**`, ">", "> Nothing was judged, so this is not a pass.", ""].join("\n"),
  };
}

/** `print` is stderr where stdout holds a result: GitHub reads its commands from both. */
function emit(out, print = console.log) {
  for (const line of out.annotations) print(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 1024 * 1024) throw new Error("GitHub summary destination is not a safe regular file.");
    fs.appendFileSync(file, out.summary);
  }
}

const emitFailure = (message, base) => emit(failure(message, base));

module.exports = { failure, emitFailure, checkFailure, emit, escapeData: data, escapeMarkdown: md };
