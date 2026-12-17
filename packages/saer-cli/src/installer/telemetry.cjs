/**
 * Anonymous adoption counts. The hosted launcher can send one of three event names to saer.app/api/telemetry:
 * `self_install_completed` after `saer self-install`, `free_scan_first` after this computer's first successful free
 * scan, and `free_scan_day` after the first successful free scan of each UTC day. The request body is exactly
 * {"event": NAME}. No account, credential, install or device identifier, project name, path, finding or count goes
 * with it, and the site keeps only a total per event per UTC day (ops/funnel-schema.sql and lib/funnel.ts on the site).
 *
 * What was sent is remembered in ~/.local/share/saer/telemetry.json so each event counts once; that file never leaves
 * the computer. Sending is fire and forget with a short timeout: offline, blocked or slow, a scan's output and exit
 * code are unchanged. Off with SAER_NO_TELEMETRY=1 or DO_NOT_TRACK=1; CI runs (CI or SAER_CI_TOKEN set) send nothing.
 * The first time it would send, the launcher says so once on stderr.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const account = require("../bin/account.js");

const EVENTS = ["self_install_completed", "free_scan_first", "free_scan_day"];
const TIMEOUT_MS = 1500;
const NOTICE = "Saer counts anonymous installs and free scans per day, with no code, paths, names or IDs. " +
  "To turn this off, set SAER_NO_TELEMETRY=1 (or DO_NOT_TRACK=1). Details: https://saer.app/privacy#anonymous-counts";

const set = (v) => v !== undefined && v !== "" && v !== "0" && v.toLowerCase() !== "false";

/** True when nothing may be sent: an opt-out, or a CI run (counts are about people trying Saer). */
function disabled(env = process.env) {
  return set(env.SAER_NO_TELEMETRY) || set(env.DO_NOT_TRACK) || set(env.CI) || env.SAER_CI_TOKEN !== undefined;
}

const stateFile = () => path.join(os.homedir(), ".local/share/saer", "telemetry.json");

function readState() {
  try {
    const st = fs.lstatSync(stateFile());
    if (!st.isFile() || st.size > 4096) return {};
    const v = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** Merges `changes` into the local state. Only inside an existing Saer folder: telemetry never creates one. */
function updateState(changes) {
  try {
    const file = stateFile();
    const dir = fs.lstatSync(path.dirname(file));
    if (!dir.isDirectory() || dir.isSymbolicLink()) return false;
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...readState(), ...changes }), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** Prints the one-time notice; false when it cannot be remembered (so nothing is sent without it shown once). */
function notice(err = process.stderr) {
  if (readState().notice === true) return true;
  if (!updateState({ notice: true })) return false;
  err.write(NOTICE + "\n");
  return true;
}

/**
 * Sends one event without waiting for it. `onDone` runs when the server answered with anything but a temporary
 * failure, so a lost request is retried on a later run. Never throws.
 */
function send(event, onDone, request = fetch) {
  if (!EVENTS.includes(event)) return Promise.resolve(false);
  try {
    return request(account.origin() + "/api/telemetry", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event }),
      redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
    }).then((r) => {
      if (r.body && typeof r.body.cancel === "function") r.body.cancel().catch(() => {});
      const done = r.status < 500 && r.status !== 429;
      if (done && onDone) onDone();
      return done;
    }).catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** After a completed `saer self-install`. */
function afterSelfInstall({ env = process.env, err = process.stderr, request } = {}) {
  if (disabled(env) || readState().installSent === true || !notice(err)) return [];
  return [send("self_install_completed", () => updateState({ installSent: true }), request)];
}

/** After a free scan: counts only when that run wrote a fresh summary.json (a real, successful scan). */
function afterFreeScan(summaryFile, started, { env = process.env, err = process.stderr, request, now = new Date() } = {}) {
  if (disabled(env)) return [];
  try {
    const st = fs.statSync(summaryFile);
    if (!st.isFile() || st.mtimeMs < started - 1000) return [];
  } catch {
    return [];
  }
  const state = readState();
  const day = now.toISOString().slice(0, 10);
  if (state.firstScan === true && state.scanDay === day) return [];
  if (!notice(err)) return [];
  // The two counts go out one after the other (first scan, then the day), so they always arrive in that order. Each
  // keeps its own short timeout, so the pair still cannot hold a scan up for long.
  const sendDay = () => send("free_scan_day", () => updateState({ scanDay: day }), request);
  if (state.firstScan !== true) {
    const first = send("free_scan_first", () => updateState({ firstScan: true }), request);
    return state.scanDay !== day ? [first.then(sendDay)] : [first];
  }
  return state.scanDay !== day ? [sendDay()] : [];
}

module.exports = { EVENTS, NOTICE, TIMEOUT_MS, disabled, afterSelfInstall, afterFreeScan, readState };
