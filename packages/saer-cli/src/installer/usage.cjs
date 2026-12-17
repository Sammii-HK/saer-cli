/**
 * Optional workflow measurement (off unless the account turned it on at saer.app/beta): after a successful full
 * scan, a completed CI check or an agent report refresh, at most one event name is sent. No project content, path,
 * count or identifier goes with it. Contract: lib/usage.ts and lib/usage-http.ts on the site (policy
 * `workflow-days-v1`; runner keys may send only `ci_check_completed`). Rebuilt from the beta.3 hosted launcher.
 */
"use strict";

const fs = require("fs");
const account = require("../bin/account.js");

const EVENTS = ["full_scan_completed", "ci_check_completed", "agent_report_refreshed"];

/** True when `file` is a full scan's system.json written at or after `since` (ms). */
function freshReport(file, since = 0) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 64 * 1024 * 1024 || st.mtimeMs < since - 10) return false;
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    return s.schemaVersion === "0.1" && /^0\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(s.saerVersion || "") &&
      Number.isFinite(Date.parse(s.generatedAt)) && Date.parse(s.generatedAt) >= since - 1000 &&
      ["analysis", "components", "typography", "accessibility"].every((k) => s[k] && typeof s[k] === "object" && !Array.isArray(s[k]));
  } catch {
    return false;
  }
}

async function preference() {
  const token = account.readSession()?.token;
  if (!token) return { enabled: false };
  try {
    const r = await fetch(account.origin() + "/api/usage/preferences", { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(7000) });
    if (!r.ok) return { enabled: false };
    const p = await r.json();
    return { enabled: p.enabled === true && p.eligible === true && p.policy === "workflow-days-v1", token };
  } catch {
    return { enabled: false };
  }
}

async function record(event) {
  if (!EVENTS.includes(event)) return { status: "ignored" };
  if (process.env.SAER_CI_TOKEN !== undefined && event !== "ci_check_completed") return { status: "disabled" };
  const pref = await preference();
  if (!pref.enabled) return { status: "disabled" };
  try {
    const r = await fetch(account.origin() + "/api/usage/events", {
      method: "POST", headers: { Authorization: "Bearer " + pref.token, "Content-Type": "application/json" },
      body: JSON.stringify({ event }), redirect: "error", signal: AbortSignal.timeout(4000),
    });
    return { status: r.ok ? "sent" : "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

async function afterScan({ scanFile, started = 0 }) {
  return freshReport(scanFile, started) ? record("full_scan_completed") : { status: "ignored" };
}

async function reportRefresh(scanFile) {
  return freshReport(scanFile) ? record("agent_report_refreshed") : { status: "ignored" };
}

module.exports = { record, preference, afterScan, reportRefresh, freshReport, EVENTS };
