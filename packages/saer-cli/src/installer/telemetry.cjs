/**
 * Anonymous counts of use. After a free scan, a free `saer fix` or a `saer check`, however Saer was started (npx, global or in a
 * project) and whether a person, a script or a coding agent ran it, the launcher can send a few event names to saer.app/api/telemetry:
 *
 *   free_scan_first     the first use ever on this computer         (the two older names are kept: they now mean a scan, fix or check)
 *   free_scan_day       the first use of a UTC day
 *   free_use_week       the first use of an ISO week (Monday, UTC)
 *   free_use_returned   at most once a week, when the first use was in an earlier week
 *   fix_applied_first   the first time a fix was written on this computer
 *   self_install_completed   after `saer self-install` (never from npm)
 *
 * The request body is exactly {"event": NAME}. No account, credential, install or device identifier, version, project name, path,
 * finding or number goes with it, and the site only adds one to a total for that event and day. Which events are due is worked out
 * here, from ~/.local/share/saer/telemetry.json, which never leaves the computer and holds days and weeks, never a time.
 *
 * Nothing is sent before a two-line notice was printed on the error output, which leaves results and JSON as they are. A script
 * or an agent is told there too, and a person is still told at their first run in a terminal. Nothing is sent when the
 * file cannot be kept, nor in CI or a container, nor after `saer telemetry off`, SAER_NO_TELEMETRY=1 or DO_NOT_TRACK=1. Everything
 * due goes out together with one short time limit; output, exit code and JSON are the same whatever happens. An event is counted at
 * most once: a request that ran out of time may have arrived, so it is not sent again. One that was refused or never left is.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const account = require("../bin/account.js");
const { typed } = require("./commands.cjs");

const EVENTS = ["self_install_completed", "free_scan_first", "free_scan_day", "free_use_week", "free_use_returned", "fix_applied_first"];
/** Long enough for a first connection on a slow network. The result is already printed, so this only delays the prompt, and only when the site is slow. */
const TIMEOUT_MS = 3000;
const LOCK_STALE_MS = 10000;
/** Raised when more is counted than an earlier notice said, so the new one is shown before anything else is sent. */
const NOTICE_VERSION = 3;
const notice = (command = typed()) => "Saer counts anonymous use of scan, fix and check: the first use and first applied fix, then each day, week and return.\n" +
  `No code, paths, names or IDs. To stop: ${command} telemetry off, or SAER_NO_TELEMETRY=1. https://saer.app/privacy#anonymous-counts`;

const set = (v) => v !== undefined && v !== "" && v !== "0" && v.toLowerCase() !== "false";
const CI_VARIABLES = ["CI", "CONTINUOUS_INTEGRATION", "GITHUB_ACTIONS", "GITLAB_CI", "CIRCLECI", "TRAVIS", "BUILDKITE", "JENKINS_URL", "TEAMCITY_VERSION", "TF_BUILD",
  "APPVEYOR", "CODEBUILD_BUILD_ID", "BITBUCKET_BUILD_NUMBER", "DRONE", "WOODPECKER", "SEMAPHORE", "CIRRUS_CI", "BUDDY", "NETLIFY", "VERCEL", "CF_PAGES", "RENDER", "HEROKU_TEST_RUN_ID"];

/** A container's home folder is usually thrown away, so each run would look like a new computer: none of them is counted. */
function inContainer(env = process.env, exists = fs.existsSync) {
  return set(env.container) || set(env.KUBERNETES_SERVICE_HOST) || set(env.CODESPACES) || set(env.REMOTE_CONTAINERS) || exists("/.dockerenv") || exists("/run/.containerenv");
}

/** Why the surroundings rule out sending anything, or null. */
function blocked(env = process.env) {
  for (const name of ["SAER_NO_TELEMETRY", "DO_NOT_TRACK"]) if (set(env[name])) return `${name} is set`;
  if (env.SAER_CI_TOKEN !== undefined || CI_VARIABLES.some((name) => set(env[name]))) return "this is a CI run";
  return inContainer(env) ? "this is a container" : null;
}
const disabled = (env = process.env) => blocked(env) !== null;

const stateDir = () => path.join(os.homedir(), ".local/share/saer");
const stateFile = () => path.join(stateDir(), "telemetry.json");

/** What this computer remembers: {} before the first use, null when the file is there and cannot be read (then nothing is sent). */
function readState() {
  try {
    const st = fs.lstatSync(stateFile());
    if (!st.isFile() || st.size > 4096) return null;
    const v = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch (error) {
    return error.code === "ENOENT" ? {} : null;
  }
}

/** True when `dir` is a real folder of this user, and can be written to. */
function own(dir) {
  try {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) return false;
    fs.accessSync(dir, fs.constants.W_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The part of the path to the state folder that exists already. */
function existing(dir = stateDir()) {
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  return dir;
}

/** Merges `changes` into the state file, making its private folder if there is none. */
function updateState(changes, dir = stateDir()) {
  try {
    if (!own(existing(dir))) return false;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!own(dir)) return false;
    const tmp = `${stateFile()}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ ...readState(), ...changes }), { mode: 0o600, flag: "wx" });
      fs.renameSync(tmp, stateFile());
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    return true;
  } catch {
    return false;
  }
}

/** Two runs at once must not both count the same day: the second one leaves it to the first. */
function lock() {
  const file = stateFile() + ".lock";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.closeSync(fs.openSync(file, "wx", 0o600));
      return () => fs.rmSync(file, { force: true });
    } catch (error) {
      try {
        if (error.code !== "EEXIST" || Date.now() - fs.lstatSync(file).mtimeMs < LOCK_STALE_MS) return null;
        fs.rmSync(file, { force: true });
      } catch {
        return null;
      }
    }
  }
  return null;
}

const utcDay = (now) => now.toISOString().slice(0, 10);

/** The ISO 8601 week of a UTC day, "2026-W53". The year is that of the week's Thursday. */
function isoWeek(day) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const week = Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** The first week of use. A computer an earlier version counted has no week: that of its last counted day is certain. */
const firstWeek = (state, week) => state.firstWeek || (state.firstScan === true && /^\d{4}-\d\d-\d\d$/.test(state.scanDay) ? isoWeek(state.scanDay) : week);

/** The events that are due, each with what to remember once it is counted. */
function due(state, { installed = false, applied = false }, now) {
  if (installed) return state.installSent === true ? [] : [["self_install_completed", { installSent: true }]];
  const day = utcDay(now);
  const week = isoWeek(day);
  return [
    state.firstScan !== true && ["free_scan_first", { firstScan: true }],
    state.scanDay !== day && ["free_scan_day", { scanDay: day }],
    state.week !== week && ["free_use_week", { week }],
    firstWeek(state, week) < week && state.returned !== week && ["free_use_returned", { returned: week }],
    applied && state.fixApplied !== true && ["fix_applied_first", { fixApplied: true }],
  ].filter(Boolean);
}

/** Sends one event. Resolves true when it must not be sent again: it was counted, or it may have been. Never throws. */
async function send(event, signal, request = fetch) {
  try {
    const r = await request(account.origin() + "/api/telemetry", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event }), redirect: "error", signal,
    });
    if (r.body && typeof r.body.cancel === "function") r.body.cancel().catch(() => {});
    return r.status >= 200 && r.status < 300;
  } catch (error) {
    return Boolean(error) && error.name === "TimeoutError";
  }
}

/** Counts one use. Returns at once; the promise (for the tests) resolves to the events sent. */
async function record(what, { env = process.env, err = process.stderr, request, now = new Date() } = {}) {
  if (disabled(env)) return [];
  let state = readState();
  if (!state || state.off === true || !due(state, what, now).length) return [];
  // A person at a terminal is told even when a script or an agent was told first: they may never have seen that one.
  const person = Boolean(err.isTTY);
  if (state.noticeVersion !== NOTICE_VERSION && (person || state.scriptNoticeVersion !== NOTICE_VERSION)) {
    // not said, or not remembered, means not sent
    if (!own(existing())) return [];
    err.write(notice() + "\n");
    if (!updateState(person ? { notice: true, noticeVersion: NOTICE_VERSION } : { scriptNoticeVersion: NOTICE_VERSION })) return [];
  }
  const unlock = lock();
  if (!unlock) return [];
  try {
    state = readState();
    if (!state || state.off === true) return [];
    if (!what.installed && !state.firstWeek && !updateState({ firstWeek: firstWeek(state, isoWeek(utcDay(now))) })) return [];
    const events = due(state, what, now);
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const done = await Promise.all(events.map(([event]) => send(event, signal, request)));
    updateState(Object.assign({}, ...events.filter((_, i) => done[i]).map(([, remember]) => remember)));
    return events.map(([event]) => event);
  } finally {
    unlock();
  }
}
const quietly = (what, options) => record(what, options).catch(() => []);

/** After a completed `saer self-install`. */
const afterSelfInstall = (options) => quietly({ installed: true }, options);

/** After a free scan: counts only when that run wrote a fresh summary.json and read at least one file. */
async function afterFreeScan(summaryFile, started, options) {
  try {
    const st = fs.statSync(summaryFile);
    if (!st.isFile() || st.mtimeMs < started - 1000 || JSON.parse(fs.readFileSync(summaryFile, "utf8")).scan?.filesRead === 0) return [];
  } catch {
    return [];
  }
  return quietly({}, options);
}

/** After a `saer check` that gave an answer: it passed (0) or found something new (1). One that could not run is not a use. */
const afterCheck = async (status, options) => status === 0 || status === 1 ? quietly({}, options) : [];

/** After a `saer fix` of the free edition that ended well: a preview is a use too, and `applied` means it wrote to source. Not one that found no file to read. */
const afterFix = async (result, options) => (result.findings?.read === 0 && !result.sourceWritten) ? [] : quietly({ applied: result.status === "APPLIED" && result.sourceWritten === true }, options);

const COUNTED = `What is counted, once each: the first use on a computer, the
first fix applied, the first use of a day and of a week, and
a return in a later week. A use is a free scan, fix or
check, run by you, a script or a coding agent.
What is sent is the name of the count, and nothing else: no
code, paths, names, findings, version, account or ID.`;

const HELP = `saer telemetry [status | off | on]

  status   Whether Saer counts, and what it remembers
  off      Stop for good on this computer
  on       Start again

${COUNTED}
Never in CI or a container. SAER_NO_TELEMETRY=1 and
DO_NOT_TRACK=1 also turn it off.
Details: https://saer.app/privacy#anonymous-counts`;

/** `saer telemetry [status|off|on]`: needs no account, no engine and no network. */
function command(args, { env = process.env, log = console.log, err = console.error } = {}) {
  const what = args[0] || "status";
  if (!["status", "off", "on"].includes(what) || args.length > 1) {
    err(`saer telemetry has three forms: status, off and on.`);
    return 2;
  }
  const why = blocked(env);
  if (what !== "status") {
    // `on` is somebody asking for it, with what is counted printed below: the notice has been given
    if (!updateState(what === "off" ? { off: true } : { off: false, notice: true, noticeVersion: NOTICE_VERSION })) {
      err(`Saer could not write ${stateFile()}, so nothing was changed. To turn the counts off, set SAER_NO_TELEMETRY=1.`);
      return 1;
    }
    if (what === "off") {
      log("Anonymous counts are off on this computer. Nothing more is sent.");
      return 0;
    }
  }
  const state = readState();
  const now = !state ? "off: the file below cannot be read" : state.off === true ? "off on this computer" : why ? `off here: ${why}`
    : state.noticeVersion === NOTICE_VERSION || state.scriptNoticeVersion === NOTICE_VERSION ? "on" : "on, but nothing is sent until Saer has told you what it counts";
  log(`Anonymous counts are ${now}.\n\n${COUNTED}\n`);
  const kept = [["First week of use", state?.firstWeek], ["Last day counted", state?.scanDay], ["Last week counted", state?.week], ["Last return counted", state?.returned]].filter(([, v]) => typeof v === "string" && /^[\dW-]{8,10}$/.test(v));
  log(`Remembered on this computer only, in\n${stateFile()}${kept.length ? kept.map(([k, v]) => `\n  ${k.padEnd(20)} ${v}`).join("") : "\n  nothing yet"}`);
  log(`\n${state?.off === true ? "Turn on:  saer telemetry on" : "Turn off:  saer telemetry off"}`);
  return 0;
}

module.exports = { EVENTS, NOTICE: notice("saer"), TIMEOUT_MS, HELP, CI_VARIABLES, disabled, inContainer, isoWeek, afterSelfInstall, afterFreeScan, afterCheck, afterFix, readState, command };
