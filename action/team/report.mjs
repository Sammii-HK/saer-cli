// Sends one pull request's Saer findings to the Saer GitHub App, so it can post the check and the suggested changes.
//
// Runs only when `report-to-app` is "true". It never fails the job: if anything goes wrong it says so and the check
// is exactly what it would have been without it. Exit codes: 0 done or skipped quietly, 10 the App skipped this
// repository (its free repository limit is reached), 0 for every error.
//
// What it sends: the repository id, the pull request number and head commit, saer ci's exit code and, from
// `saer ci --review-json`, each finding's rule, file path, line, the raw value and the token or component to use. It
// does not send finding messages, evidence or any source. The key goes in an Authorization header and is never
// printed. GitHub's own identity token for this job (audience https://saer.app) proves which repository and pull
// request this is.
import { readFileSync, existsSync, statSync } from "node:fs";

const env = process.env;
const SITE = "https://saer.app";
const say = (level, msg) => console.log(`::${level}::${String(msg).replace(/[\r\n]+/g, " ").slice(0, 500)}`);
const done = (code = 0) => process.exit(code);

// The App's address is fixed. A local test server on this machine is the only other place the key may go.
function appBase() {
  const v = env.SAER_ACTION_APP_URL;
  if (!v) return SITE;
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(v) ? v : SITE;
}

async function main() {
  if (env.SAER_ACTION_EVENT !== "pull_request") { say("notice", "Saer: findings are sent to the GitHub App for pull_request events only."); return done(); }
  const key = env.SAER_CI_TOKEN || "";
  const number = Number(env.SAER_ACTION_PR_NUMBER);
  const repoId = Number(env.SAER_ACTION_REPO_ID);
  const sha = env.SAER_ACTION_HEAD_SHA || "";
  const code = Math.min(2, Math.max(0, Number(env.SAER_ACTION_EXIT_CODE)));
  if (!key || !Number.isInteger(number) || number < 1 || !Number.isInteger(repoId) || repoId < 1 || !/^[0-9a-f]{40}$/.test(sha)) {
    say("notice", "Saer: not enough information to send findings to the GitHub App. The check itself is unchanged.");
    return done();
  }
  const reqUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL, reqToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!reqUrl || !reqToken) {
    say("warning", "Saer: the GitHub App needs `permissions: id-token: write` on this job, so it can tell which repository sent the findings. Nothing was sent. The check itself is unchanged.");
    return done();
  }

  let report = null, reason = null;
  if (code === 2) {
    reason = "The check could not complete.";
  } else {
    const file = env.SAER_ACTION_REVIEW_FILE || "";
    if (!file || !existsSync(file)) { say("warning", "Saer: this version of Saer cannot send findings to the GitHub App yet. Update Saer to get the check and suggested changes. The check itself is unchanged."); return done(); }
    if (statSync(file).size > 500 * 1024) { say("warning", "Saer: the findings are too large to send to the GitHub App. The check itself is unchanged."); return done(); }
    try { report = JSON.parse(readFileSync(file, "utf8")); } catch { say("warning", "Saer: the findings file could not be read. Nothing was sent."); return done(); }
  }

  const timeout = () => AbortSignal.timeout(30_000);
  let oidc;
  try {
    const res = await fetch(`${reqUrl}${reqUrl.includes("?") ? "&" : "?"}audience=${encodeURIComponent(SITE)}`, { headers: { Authorization: `Bearer ${reqToken}` }, signal: timeout() });
    if (!res.ok) throw new Error(String(res.status));
    oidc = (await res.json()).value;
    if (typeof oidc !== "string" || !oidc) throw new Error("empty");
  } catch {
    say("warning", "Saer: GitHub did not give this job an identity token, so nothing was sent. The check itself is unchanged.");
    return done();
  }
  console.log(`::add-mask::${oidc}`);

  const body = JSON.stringify({ schema: 1, repository: { id: repoId }, pullRequest: { number, headSha: sha }, exitCode: code, report, reason });
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${appBase()}/api/github/results`, {
        method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${key}`, "X-Saer-OIDC": oidc }, body, signal: timeout(),
      });
      const text = await res.text();
      let data = {};
      try { data = JSON.parse(text); } catch { /* not JSON */ }
      if (res.ok) {
        if (data.skipped === "repo_limit") { say("notice", "Saer: skipped, repo limit reached. This pull request was not gated, and the Saer check says so."); return done(10); }
        say("notice", `Saer: the GitHub App has the findings${typeof data.conclusion === "string" ? ` (${data.conclusion})` : ""}.`);
        return done();
      }
      last = `${res.status} ${typeof data.error === "string" ? data.error.replace(/[^a-z_]/g, "").slice(0, 60) : ""}`.trim();
      if (res.status < 500 && res.status !== 429) break;
    } catch { last = "no answer"; }
  }
  say("warning", `Saer: the GitHub App did not take the findings (${last}). The check itself is unchanged.`);
  return done();
}

main().catch(() => { say("warning", "Saer: sending findings to the GitHub App failed. The check itself is unchanged."); done(); });
