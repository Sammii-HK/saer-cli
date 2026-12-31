/**
 * Account sign-in for the CLI: `saer login`, `saer logout`, `saer whoami`, and the signed access check other
 * commands use before they change anything (agent setup, cloud connection). Rebuilt for 0.2.0-beta.4 from the
 * beta.3 line's `account.js` and the site's server code (lib/auth.ts, lib/access-signature.ts,
 * app/api/access/[action]/route.ts).
 *
 * - Sign-in is the device flow (`/api/auth/device/code`, then `/device?user_code=…` in a browser, then
 *   `/api/auth/device/token`); the resulting session token is saved in ~/.config/saer/session.json (0600, in a
 *   0700 folder). In CI the runner key in SAER_CI_TOKEN is used instead and never saved.
 * - Every access answer must carry an Ed25519 signature (`SAERA1.<payload>.<signature>`) over this request's nonce
 *   and a proof of this credential. The engine repeats the check itself before any premium work, so nothing here can
 *   unlock premium analysis on its own.
 * - SAER_DEV_AUTH_URL (http://127.0.0.1:PORT) and SAER_DEV_ACCESS_PUBLIC_KEY are honoured only when running from
 *   source. Inside a package (which carries engine-bin/) and in the hosted launcher (the site's
 *   scripts/build-installer.mjs sets `compiled = true`) they are ignored.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { randomBytes, createHash, createPublicKey, verify } = require("crypto");
const { say } = require("../installer/commands.cjs");

const compiled = fs.existsSync(path.join(__dirname, "..", "engine-bin"));
const ORIGIN = "https://saer.app";
const ACCESS_PUBLIC_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAJZDKruJpZdU1Q/C/0cgxPk7LPzX+2tB6BnlsxrR1bE4=\n-----END PUBLIC KEY-----\n";
const RUNNER_KEY = /^saer_run_[A-Za-z0-9_-]{43}$/;
const SESSION_TOKEN = /^[A-Za-z0-9._~-]{16,4096}$/;
// What needs no account, and what signing in adds: one wording for the launcher, the installer and `saer whoami`.
const FREE_LINE = "Free with no sign-in: saer scan, its report, saer check and saer fix.";
/** What a grant holds, in the words of the site. An id this launcher does not know is left out. */
const HOLDS = [["scan.full", "full scans"], ["report.export", "their reports"], ["agents.local", "agent tools"], ["agents.local", "CI checks"], ["agents.local", "cloud history"], ["registry.team", "the Team features"]];
const SIGN_IN_ADDS = "Signing in (saer login) adds which findings to act on first, component checks, agent tools and your team's policy in saer ci.";
const FREE_PLAN_LINE = "Free plan: full local scans and reports. Agent tools, CI and cloud history need Pro: saer.app/billing";
/** Why the account service refused a status check, in words a first-time user can act on. */
const REFUSAL_REASONS = {
  sign_in_required: "Your sign-in has expired or was disconnected. Run saer login.",
  premium_access_required: "Your premium access has ended or was revoked. Review it at saer.app/beta.",
  access_revoked: "This account's access to Saer has been withdrawn. See saer.app/beta.",
};

function origin() {
  const dev = process.env.SAER_DEV_AUTH_URL;
  return !compiled && dev && /^http:\/\/127\.0\.0\.1:\d+$/.test(dev) ? dev : ORIGIN;
}

function publicKey() {
  const dev = process.env.SAER_DEV_ACCESS_PUBLIC_KEY;
  return !compiled && dev && origin().startsWith("http://127.0.0.1:") ? dev : ACCESS_PUBLIC_KEY;
}

function sessionFile() {
  return path.join(os.homedir(), ".config", "saer", "session.json");
}

/** {token} from SAER_CI_TOKEN (a well-formed runner key) or the saved sign-in; null when neither is usable. */
function readSession() {
  if (process.env.SAER_CI_TOKEN !== undefined) {
    return RUNNER_KEY.test(process.env.SAER_CI_TOKEN) ? { token: process.env.SAER_CI_TOKEN } : null;
  }
  try {
    const file = sessionFile();
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 16384 || st.mode & 0o077) return null;
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof value.token === "string" && SESSION_TOKEN.test(value.token) ? value : null;
  } catch {
    return null;
  }
}

function saveSession(token) {
  if (typeof token !== "string" || !SESSION_TOKEN.test(token)) throw new Error("The server returned an invalid sign-in credential.");
  const file = sessionFile();
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (fs.lstatSync(dir).isSymbolicLink()) throw new Error("The Saer account folder must not be a symbolic link.");
  fs.chmodSync(dir, 0o700);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ token }), { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
}

// A computer's clock can be minutes out. Each answer is bound to this request's nonce, so the
// allowance does not let an old one be used again.
const CLOCK_SKEW = 300;

/** Checks a SAERA1 answer for `nonce` and `credential`; returns {features, source, expiresAt}. Throws otherwise. */
function verifyAuthorization(authorization, nonce, credential, now = Math.floor(Date.now() / 1000)) {
  const key = createPublicKey(publicKey());
  const [prefix, body64, sig64, extra] = String(authorization).split(".");
  const body = Buffer.from(body64 || "", "base64url");
  if (extra !== undefined || prefix !== "SAERA1" || key.asymmetricKeyType !== "ed25519" ||
      !verify(null, body, key, Buffer.from(sig64 || "", "base64url"))) throw new Error("unsigned");
  const p = JSON.parse(body.toString("utf8"));
  if (p.v !== 1 || p.aud !== "saer-cli" || p.nonce !== nonce ||
      p.proof !== createHash("sha256").update(credential).digest("hex") ||
      !Number.isInteger(p.iat) || !Number.isInteger(p.exp) || p.iat > now + CLOCK_SKEW || p.iat < now - 60 - CLOCK_SKEW ||
      p.exp <= now - CLOCK_SKEW || p.exp > p.iat + 60) throw new Error("stale");
  if (!Array.isArray(p.features) || !["beta", "paid"].includes(p.source)) throw new Error("shape");
  if (p.source === "beta" && p.features.some((f) => f === "guard.ci" || f === "registry.team")) throw new Error("team");
  return { features: p.features, source: p.source, expiresAt: p.expiresAt };
}

const TRANSIENT = /ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|EPIPE|ECONNABORTED/;
function transient(error) {
  if (!error) return false;
  if (error.name === "TimeoutError" || error.name === "AbortError") return true;
  const code = (error.cause && (error.cause.code || error.cause.name)) || error.code || "";
  return TRANSIENT.test(String(code));
}

/** POST to the account service. `/api/access/authorize` gets a fresh nonce and a verified, signed answer; one
 * automatic retry follows a timeout, reset or temporary DNS failure (each attempt with a new nonce). */
async function call(route, body, credential, { timeoutMs = 30000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    const payload = route === "/api/access/authorize" ? { nonce: randomBytes(24).toString("base64url") } : body;
    let response;
    try {
      response = await fetch(`${origin()}${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin(), ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
    } catch (error) {
      if (attempt === 1 && transient(error)) continue;
      throw new Error("Saer could not reach the account service. Check your connection and run the command again. Your existing installation has not changed.");
    }
    let data = {};
    try {
      data = await response.json();
    } catch {
      if (response.ok) throw new Error("The account service returned an invalid response. Your existing installation has not changed.");
    }
    if (response.ok && route === "/api/access/authorize") {
      try {
        Object.assign(data, verifyAuthorization(data.authorization, payload.nonce, credential));
      } catch {
        throw new Error("Could not verify Saer's signed access response. Check your clock and try again.");
      }
    }
    return { ok: response.ok, status: response.status, data: data && typeof data === "object" ? data : {} };
  }
}

/** Why a browser tab is not opened for sign-in, or null when it may be. Sign-in is the one command that opens a page, and only
 * when a person at a terminal ran it: never in CI, with no terminal, with SAER_NO_OPEN, or with --no-browser or --json. */
function browserSkipReason(env = process.env, noBrowser = false, stdoutIsTty = Boolean(process.stdout.isTTY)) {
  if (noBrowser) return "--no-browser or --json was given";
  if (!stdoutIsTty) return "there is no terminal";
  const ci = String(env.CI === undefined ? "" : env.CI).trim().toLowerCase();
  if (ci !== "" && ci !== "0" && ci !== "false") return "this is a CI run";
  if (env.SAER_NO_OPEN !== undefined && env.SAER_NO_OPEN !== "") return "SAER_NO_OPEN is set";
  return null;
}

function openBrowser(url) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? null : "xdg-open";
  if (!opener) return;
  const child = spawn(opener, [url], { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
}

async function login({ noBrowser = false, log = console.log } = {}) {
  const current = readSession();
  if (current) {
    const check = await call("/api/access/authorize", {}, current.token);
    if (check.ok) {
      // The free plan's expiry is a rolling day, not an end date: never say "premium access ends".
      log(check.data.plan === "free" ? `Already signed in. ${FREE_PLAN_LINE}` : `Already signed in. Premium access ends ${String(check.data.expiresAt).slice(0, 10)}.`);
      return;
    }
    // signing in again would not change it
    if (check.data.error === "access_revoked") throw Object.assign(new Error(REFUSAL_REASONS.access_revoked), { code: "access_revoked" });
  }
  if (process.env.SAER_CI_TOKEN !== undefined) {
    throw new Error("CI access was refused. Check the runner key, expiry and project access. Browser sign-in is not used in CI.");
  }
  const code = await call("/api/auth/device/code", { client_id: "saer-cli" });
  if (!code.ok) throw new Error("Saer sign-in is unavailable. saer scan and saer fix still work without an account.");
  const { device_code: deviceCode, user_code: userCode, expires_in: expiresIn } = code.data;
  if (typeof deviceCode !== "string" || typeof userCode !== "string") throw new Error("Invalid sign-in response.");
  const url = `${origin()}/device?user_code=${encodeURIComponent(userCode)}`;
  const skip = browserSkipReason(process.env, noBrowser);
  log(`To sign in, open this address in any browser:\n  ${url}\nCheck that the page shows this code: ${userCode}\n` +
      (skip ? `No browser was opened (${skip}), so open the address yourself.\n` : "Opening it in your browser now.\n") +
      "Waiting for you to approve it. This stops by itself after 10 minutes, or press Ctrl+C. Nothing is saved until you approve.");
  if (!skip) openBrowser(url);
  let interval = Math.max(5, Number(code.data.interval) || 5);
  const deadline = Date.now() + Math.min(600, Number(expiresIn) || 600) * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, interval * 1000));
    const poll = await call("/api/auth/device/token", {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: deviceCode, client_id: "saer-cli",
    });
    if (poll.ok && poll.data.access_token) {
      const token = poll.data.access_token;
      const access = await call("/api/access/authorize", {}, token);
      if (!access.ok) {
        await call("/api/auth/sign-out", {}, token).catch(() => {});
        throw new Error(access.data.error === "installation_limit"
          ? "Your account already has a connected CLI. Disconnect it at saer.app/beta, then run saer login again."
          : "Sign-in succeeded, but this account has no active premium grant. Review your access at saer.app/beta.");
      }
      saveSession(token);
      log(access.data.plan === "free" ? `Signed in. ${FREE_PLAN_LINE}` :
        `Signed in. ${access.data.source === "beta" ? "Early access" : "Premium access"} ends ${String(access.data.expiresAt).slice(0, 10)}.`);
      return;
    }
    if (poll.data.error === "slow_down") {
      interval += 5;
      continue;
    }
    if (poll.data.error !== "authorization_pending") throw new Error("Sign-in was declined or expired and nothing was saved. Run saer login to try again.");
  }
  throw new Error("Sign-in timed out and nothing was saved. Run saer login to try again.");
}

async function logout({ log = console.log } = {}) {
  if (process.env.SAER_CI_TOKEN !== undefined) {
    throw new Error("Revoke the runner key in your cloud project. CI credentials are never saved as a personal sign-in.");
  }
  const current = readSession();
  if (current) {
    const r = await call("/api/access/logout", {}, current.token);
    if (!r.ok && r.data.error !== "sign_in_required") {
      throw new Error("Could not revoke this sign-in. Reconnect and retry, or disconnect it at saer.app/beta.");
    }
  }
  try {
    fs.unlinkSync(sessionFile());
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  log("Signed out. Free scans still work.");
}

async function status({ log = console.log } = {}) {
  const current = readSession();
  if (!current) {
    log(say(`Not signed in.\n\n${FREE_LINE}\nSigning in adds which findings to act on first, component\nchecks, agent tools and your team's policy in CI:\n\n  saer login`));
    return;
  }
  const r = await call("/api/access/authorize", {}, current.token);
  if (!r.ok) throw new Error(REFUSAL_REASONS[r.data.error] || `Premium access is unavailable (${r.data.error || "unknown"}). Run saer login or visit saer.app/beta.`);
  if (r.data.plan === "free") {
    log(`Signed in, on the Free plan.\n\nYou have full scans and their reports, and saer check. Agent\ntools, saer ci and cloud history need Pro: https://saer.app/billing`);
    return;
  }
  const held = HOLDS.filter(([id]) => (r.data.features || []).includes(id)).map(([, words]) => words);
  log(`Signed in. Your ${r.data.source === "beta" ? "trial" : "paid access"} runs until ${String(r.data.expiresAt).slice(0, 10)}.` +
    (held.length ? `\n\nYou have ${held.length > 1 ? `${held.slice(0, -1).join(", ")} and ${held[held.length - 1]}` : held[0]}.` : ""));
}

/** The verified access grant (for commands that must confirm access before changing anything). */
async function authorization() {
  const current = readSession();
  if (!current) throw new Error("Sign in to connect this project.");
  const r = await call("/api/access/authorize", {}, current.token);
  if (!r.ok) throw new Error("Account access could not be checked.");
  return r.data;
}

/**
 * Whether the saved sign-in may run the full scan now: {state: "granted"}, {state: "ended", reason} when the service said no, or
 * {state: "unchecked"} when it could not be asked (offline, a timeout, an outage, an answer that does not verify). The last is not a
 * refusal and must never be reported as one. The engine still makes its own check before any premium work.
 */
async function fullAccess() {
  const current = readSession();
  if (!current) return { state: "ended", reason: "sign_in_required" };
  let r;
  try {
    r = await call("/api/access/authorize", {}, current.token, { timeoutMs: 10000 });
  } catch {
    return { state: "unchecked" };
  }
  if (r.ok) return r.data.features.includes("scan.full") ? { state: "granted" } : { state: "ended", reason: "premium_access_required" };
  return [401, 403].includes(r.status) && typeof r.data.error === "string" ? { state: "ended", reason: r.data.error } : { state: "unchecked" };
}

module.exports = { fullAccess, FREE_LINE, SIGN_IN_ADDS, browserSkipReason, authorization, login, logout, status, origin, readSession, verifyAuthorization, call, compiled, ACCESS_PUBLIC_KEY };
