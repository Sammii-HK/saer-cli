"use strict";
// Stands in for the Saer launcher: prints the recorded answers. SAMPLE says how it should behave.
const fs = require("node:fs");
const path = require("node:path");
const [command, root] = process.argv.slice(2);
const mode = process.env.SAMPLE || "";
if (process.env.SAMPLE_LOG) fs.appendFileSync(process.env.SAMPLE_LOG, `${JSON.stringify({ args: process.argv.slice(2), telemetry: process.env.SAER_NO_TELEMETRY })}\n`);
if (mode === "unsupported") {
  process.stderr.write("Saer does not run on this system yet.\n");
  process.exit(1);
}
const answer = JSON.parse(fs.readFileSync(path.join(__dirname, `${command}.json`), "utf8"));
if (mode === "preview") delete answer.schema;
if (mode === "saved-meanwhile" && command === "scan") fs.appendFileSync(path.join(root, "src/features/classes/ClassCard.tsx"), "\n// saved\n");
if (mode === "wrong-diff" && command === "fix") answer.diff = answer.diff.replace(/rounded-lg/g, "rounded-xl");
process.stdout.write(JSON.stringify(answer));
