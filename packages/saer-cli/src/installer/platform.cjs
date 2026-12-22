/**
 * Which machines Saer runs on, and the one plain sentence for each it does not.
 *
 * The free engine (`saer scan`, `fix` and `check`, and `init` and `ci` signed out) is built for Apple Silicon Macs and for Linux on x64 and arm64. The full engine, which
 * `saer login` installs, is built for Apple Silicon Macs only, so on Linux everything that needs it is refused before any question,
 * sign-in or download.
 *
 * Linux means glibc 2.28 or newer, the baseline the engine is built to. musl (Alpine) is refused, with what to use instead. npm's
 * own `libc` field already keeps the platform package off musl; this check is what tells the person why.
 */
"use strict";

const fs = require("fs");

const FREE_PLATFORMS = ["darwin-arm64", "linux-arm64", "linux-x64"];
const FULL_PLATFORMS = ["darwin-arm64"];
const MIN_GLIBC = [2, 28];
const GLIBC = MIN_GLIBC.join(".");
const RUNS_ON = `Saer's beta runs on Apple Silicon Macs and on Linux (x64 and arm64, glibc ${GLIBC} or newer).`;
const FULL_MESSAGE = "On Linux, Saer has the free scan, fixes and check. The full scan, the agent tools and the Team check run on Apple Silicon Macs only for now.";

function reportHeader() {
  if (!process.report || typeof process.report.getReport !== "function") return null;
  try {
    process.report.excludeNetwork = true; // the report would otherwise look up every network interface
  } catch {
    // read-only on some versions of Node
  }
  return process.report.getReport().header;
}

/** The C library of this Linux: {family: "glibc", version}, {family: "musl"} or {family: "unknown"}. */
function linuxLibc({ header = reportHeader, exists = fs.existsSync } = {}) {
  let found = null;
  try {
    found = header();
  } catch {
    // no report: look for musl's loader below
  }
  const version = found && found.glibcVersionRuntime;
  if (typeof version === "string" && /^\d+\.\d+/.test(version)) return { family: "glibc", version };
  if (["x86_64", "aarch64"].some((cpu) => exists(`/lib/ld-musl-${cpu}.so.1`))) return { family: "musl" };
  return { family: "unknown" };
}

function newEnough(version) {
  const [major, minor] = version.split(".").map(Number);
  return major > MIN_GLIBC[0] || (major === MIN_GLIBC[0] && minor >= MIN_GLIBC[1]);
}

/** Why no Saer engine runs on this machine, as one or two sentences, or null when the free engine does. */
function freeProblem({ platform = process.platform, arch = process.arch, libc = linuxLibc } = {}) {
  if (platform === "win32") return `${RUNS_ON} On Windows, use it inside WSL 2 with Ubuntu.`;
  if (platform === "darwin" && arch !== "arm64") return `${RUNS_ON} It does not run on Intel Macs.`;
  if (!FREE_PLATFORMS.includes(`${platform}-${arch}`)) return `${RUNS_ON} This machine is ${platform} on ${arch}.`;
  if (platform !== "linux") return null;
  const c = libc();
  if (c.family === "musl") return `${RUNS_ON} This Linux uses musl, as Alpine does. Use a Debian or Ubuntu image instead, for example node:22-bookworm-slim.`;
  if (c.family === "glibc" && !newEnough(c.version)) return `${RUNS_ON} This one has glibc ${c.version}. Ubuntu 20.04, Debian 10 and RHEL 8 are new enough.`;
  return null; // an unknown C library is let through: npm chose the package, and the engine's own error is better than a guess
}

/** True where the full engine (sign-in, `scan --full`, agent tools, the Team check) is built for this machine. */
const hasFull = ({ platform = process.platform, arch = process.arch } = {}) => FULL_PLATFORMS.includes(`${platform}-${arch}`);

/** Why the full engine does not run here, or null when it does. */
const fullProblem = (machine = {}) => (hasFull(machine) ? null : freeProblem(machine) || FULL_MESSAGE);

module.exports = { FREE_PLATFORMS, FULL_PLATFORMS, FULL_MESSAGE, RUNS_ON, freeProblem, fullProblem, hasFull, linuxLibc };
