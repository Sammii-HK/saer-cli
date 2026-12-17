/** Adds ~/.local/bin to the shell's PATH once (zsh or bash) unless it is already there. From the beta.3 launcher. */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const MARK = "# Saer local command path";

function configurePath(dir = os.homedir(), env = process.env) {
  const bin = path.join(dir, ".local/bin");
  if ((env.PATH || "").split(path.delimiter).includes(bin)) return { ready: true };
  const shell = path.basename(env.SHELL || "zsh");
  const rc = shell === "zsh" ? ".zshrc" : shell === "bash" ? ".bash_profile" : null;
  if (!rc) return { ready: false, manual: true };
  const file = path.join(dir, rc);
  let text = "";
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) return { ready: false, manual: true };
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") return { ready: false, manual: true };
  }
  if (!text.includes(MARK)) {
    fs.appendFileSync(file, `\n${MARK}\ncase ":$PATH:" in\n  *":$HOME/.local/bin:"*) ;;\n  *) export PATH="$HOME/.local/bin:$PATH" ;;\nesac\n`, { mode: 0o600 });
  }
  return { ready: false, restart: true };
}

module.exports = { configurePath, MARK };
