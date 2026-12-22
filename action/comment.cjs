/**
 * Keeps one comment on the pull request up to date. It looks for the comment this Action wrote before (its first line is a marker), and changes
 * that one; it never adds a second. A clean pull request that has no comment gets none: there is nothing to say.
 * Whatever goes wrong here is a warning. The verdict was already given by the check.
 */
"use strict";

const fs = require("node:fs");

const api = process.env.GITHUB_API_URL || "https://api.github.com";
const { GITHUB_REPOSITORY: repo, SAER_TOKEN: token, SAER_PULL: pull, SAER_STATUS: status } = process.env;

async function call(method, path, body) {
  const r = await fetch(`${api}/repos/${repo}/${path}`, {
    method, signal: AbortSignal.timeout(20000), body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "saer-check" },
  });
  if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status}`), { status: r.status });
  return r.status === 204 ? null : r.json();
}

async function main() {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "") || !/^\d+$/.test(pull || "") || !token) throw new Error("this run names no pull request");
  const body = fs.readFileSync(process.env.SAER_COMMENT_FILE, "utf8");
  const marker = body.split("\n", 1)[0];
  if (!/^<!-- saer-check [\w./-]+ -->$/.test(marker)) throw new Error("the comment has no marker");
  let mine;
  for (let page = 1; page <= 30 && !mine; page++) {
    const some = await call("GET", `issues/${pull}/comments?per_page=100&page=${page}`);
    // a person can paste the marker too: only a comment a bot wrote is ours to change
    mine = some.find((c) => c.user && c.user.type === "Bot" && String(c.body || "").replace(/\r/g, "").split("\n", 1)[0] === marker);
    if (some.length < 100) break;
  }
  if (!mine && status === "passed") return console.log("Nothing to fix, so no comment was added.");
  if (mine) await call("PATCH", `issues/comments/${mine.id}`, { body });
  else await call("POST", `issues/${pull}/comments`, { body });
  console.log(mine ? "The comment on the pull request was updated." : "A comment was added to the pull request.");
}

main().catch((error) => {
  const why = error.status === 403 || error.status === 404
    ? "this job's token cannot write comments. Add `pull-requests: write` to the job's permissions, or leave out the comment input"
    : error.message;
  console.log(`::warning title=Saer could not update its comment::${String(why).replace(/%/g, "%25").replace(/[\r\n]+/g, " ")}. The result of the check does not change.`);
});
