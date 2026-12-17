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

function emitFailure(message, base) {
  const out = failure(message, base);
  for (const line of out.annotations) console.log(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 1024 * 1024) throw new Error("GitHub summary destination is not a safe regular file.");
    fs.appendFileSync(file, out.summary);
  }
}

module.exports = { failure, emitFailure, escapeData: data, escapeMarkdown: md };
