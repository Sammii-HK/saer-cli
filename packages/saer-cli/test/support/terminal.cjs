// The launcher in a real terminal (macOS's own expect), for what is only said to a person.
"use strict";
const fs = require("fs");
const path = require("path");

const noTerminal = fs.existsSync("/usr/bin/expect") ? false : "no expect";

/** Runs `launcher ...args` in a terminal of 100 columns; `steps` are expect lines. `plain` is what was on the screen, without colour codes. */
async function inTerminal(w, launcher, args, extra = {}, steps = "expect eof") {
  const script = path.join(w.dir, "session.exp");
  fs.writeFileSync(script, `set timeout 20
set stty_init "rows 40 columns 100"
spawn -noecho ${process.execPath} ${launcher} ${args.join(" ")}
expect_after timeout {exit 9}
${steps}
catch wait result
exit [lindex $result 3]
`);
  const r = await w.run([], { command: ["/usr/bin/expect", script], extra: { TERM: "xterm-256color", ...extra } });
  return { ...r, plain: r.stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "") };
}

module.exports = { inTerminal, noTerminal };
