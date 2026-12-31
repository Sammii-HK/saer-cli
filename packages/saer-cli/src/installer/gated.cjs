/**
 * The licence of a full engine that needs one. An engine package says so in its package.json (`saerGate: 1`), and names there the
 * public keys its licences are signed with (`saerGateKeys`). The launcher has already checked that package against the SHA-256 in the
 * manifest signed with the access key built into it, so the keys are as trustworthy as the engine they came with, and a new key needs
 * no new launcher. A package that does not say so is never touched by this file: no request, no file, no message.
 *
 * For one that does, `saer login` and `saer update` fetch, for this account, a signed manifest (`SAERGATE1`), an encrypted data file
 * the engine needs to run, and a short-lived licence token (`SAERLIC1`). All of it is verified before anything is written:
 *   - the manifest's Ed25519 signature, its audience, this request's nonce, a proof of this credential, the platform and a ten minute
 *     window;
 *   - the manifest's bundle against the package just verified (same version and SHA-256);
 *   - the data file's size and SHA-256, then that the licence's key really opens it;
 *   - the licence's signature, account (the manifest's), bundle and expiry.
 * The licence is renewed after a day, when the site can be reached; an unexpired one never needs the network. The engine checks the
 * licence itself with keys of its own, so nothing here can unlock it. Nothing about the project, its code or its findings is sent: the
 * request is a nonce, a platform name and, for a renewal, the installed engine's version.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHash, createHmac, createPublicKey, verify, randomBytes, timingSafeEqual } = require("crypto");
const account = require("../bin/account.js");

const GRACE_SECONDS = 7 * 24 * 3600;
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** An engine's package.json -> null when it needs no licence, else kid -> Ed25519 public key (PEM); throws when it needs one and names no usable key. */
function ringOf(pkg) {
  if (!pkg || !pkg.saerGate) return null;
  const ring = pkg.saerGateKeys;
  try {
    const kids = Object.keys(ring);
    if (Array.isArray(ring) || !kids.length || !kids.every((kid) => /^[a-z0-9-]{1,16}$/.test(kid) && !ring[kid].includes("PRIVATE") && createPublicKey(ring[kid]).asymmetricKeyType === "ed25519")) throw new Error("keys");
    return ring;
  } catch {
    throw new Error("This Saer engine needs a licence and names no key to check one with. Your installation has not changed.");
  }
}
/** The same for an installed package; `launcherPath` is its bin/saer.js. Null too when the package cannot be read. */
function installedRing(launcherPath) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(launcherPath), "..", "package.json"), "utf8")); } catch { return null; }
  return ringOf(pkg);
}
const configDir = () => path.join(os.homedir(), ".config", "saer");
const licenceFile = () => path.join(configDir(), "licence.json");
const gateDir = () => path.join(os.homedir(), ".local", "share", "saer", "gate");
const overlayFile = () => path.join(gateDir(), "overlay.saerbox");

// --- the box --------------------------------------------------------------------------------------------------------------------
const hmac = (key, ...parts) => { const h = createHmac("sha256", key); for (const p of parts) h.update(p); return h.digest(); };
function hkdf(ikm, salt, info, length = 32) {
  const prk = hmac(salt, ikm);
  let out = Buffer.alloc(0), prev = Buffer.alloc(0);
  for (let i = 1; out.length < length; i++) { prev = hmac(prk, prev, info, Buffer.from([i])); out = Buffer.concat([out, prev]); }
  return out.subarray(0, length);
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function openBox(key, box, aad) {
  try {
    if (key.length < 32) return null;
    const enc = hkdf(key, "saerbox1", "enc"), mac = hkdf(key, "saerbox1", "mac");
    const nonce = Buffer.from(box.n, "base64url"), ct = Buffer.from(box.ct, "base64url"), tag = Buffer.from(box.tag, "base64url");
    const want = hmac(mac, "saerbox1", u32(aad.length), aad, nonce, ct);
    if (tag.length !== want.length || !timingSafeEqual(tag, want)) return null;
    const out = Buffer.alloc(ct.length);
    for (let block = 0, at = 0; at < ct.length; block++, at += 32) {
      const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(block));
      const pad = hmac(enc, nonce, n);
      for (let i = 0; i < 32 && at + i < ct.length; i++) out[at + i] = ct[at + i] ^ pad[i];
    }
    return out;
  } catch { return null; }
}

// --- verification ------------------------------------------------------------------------------------------------------------------
function signed(token, prefix, ring) {
  const [head, body64, sig64, extra] = String(token).split(".");
  if (extra !== undefined || head !== prefix || !body64 || !sig64) throw new Error("malformed");
  const raw = Buffer.from(body64, "base64url");
  const payload = JSON.parse(raw.toString("utf8"));
  const pem = payload && typeof payload.kid === "string" ? ring[payload.kid] : undefined;
  if (!pem || !verify(null, raw, createPublicKey(pem), Buffer.from(sig64, "base64url"))) throw new Error("signature");
  return payload;
}
const isInt = (v) => Number.isSafeInteger(v);

/** The manifest's payload for this request and credential, or a thrown refusal. */
function verifyManifest(manifest, nonce, credential, ring, now = Math.floor(Date.now() / 1000), wanted = "darwin-arm64") {
  let m;
  try { m = signed(manifest, "SAERGATE1", ring); } catch { throw new Error("Could not verify the Saer licence manifest. Your installation has not changed."); }
  const ok = m.v === 1 && m.aud === "saer-gate" && m.nonce === nonce && m.proof === sha256(credential) && m.platform === wanted
    && typeof m.acct === "string" && m.acct.length > 0 && m.acct.length <= 200
    && m.bundle && /^0\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?$/.test(m.bundle.version) && /^[a-f0-9]{64}$/.test(m.bundle.sha256) && isInt(m.bundle.size)
    && m.overlay && /^[a-f0-9]{64}$/.test(m.overlay.sha256) && isInt(m.overlay.size) && m.overlay.size > 0 && m.overlay.size <= 2 * 1024 * 1024 && m.overlay.fmt === "saerbox1"
    && isInt(m.iat) && isInt(m.exp) && m.iat <= now + 300 && m.iat >= now - 600 && m.exp > now && m.exp <= m.iat + 600;
  if (!ok) throw new Error("The Saer licence manifest is invalid or has expired. Your installation has not changed.");
  return m;
}

/** The licence token's payload, or a thrown refusal. `expired` is a separate, plain-language error. */
function verifyLicence(token, ring, now = Math.floor(Date.now() / 1000)) {
  let p;
  try { p = signed(token, "SAERLIC1", ring); } catch { throw Object.assign(new Error("The Saer licence could not be verified."), { code: "invalid" }); }
  const ok = p.v === 1 && p.aud === "saer-gate" && typeof p.acct === "string" && p.acct && typeof p.bundle === "string" && typeof p.dk === "string"
    && isInt(p.iat) && isInt(p.refresh) && isInt(p.exp) && p.exp > p.iat && p.exp - p.iat <= GRACE_SECONDS + 86400 && p.iat <= now + 300;
  if (!ok) throw Object.assign(new Error("The Saer licence is invalid."), { code: "invalid" });
  if (p.exp <= now) throw Object.assign(new Error("The Saer licence on this machine has ended."), { code: "expired", payload: p });
  return p;
}

/** Verifies an issued overlay against its manifest and licence (hash, size, header and a real decryption). Returns the bytes. */
function checkOverlay(overlayB64, manifest, licence) {
  if (typeof overlayB64 !== "string" || !/^[A-Za-z0-9_-]+$/.test(overlayB64)) throw new Error("The licence data is not valid.");
  const bytes = Buffer.from(overlayB64, "base64url");
  if (bytes.length !== manifest.overlay.size || sha256(bytes) !== manifest.overlay.sha256) throw new Error("The licence data does not match its signed manifest. Your installation has not changed.");
  let env;
  try { env = JSON.parse(bytes.toString("utf8")); } catch { throw new Error("The licence data is not valid."); }
  if (env.v !== 1 || env.fmt !== "saerbox1" || typeof env.hdr !== "string" || JSON.parse(env.hdr).bundle !== manifest.bundle.version)
    throw new Error("The licence data is for a different build. Your installation has not changed.");
  if (!openBox(Buffer.from(licence.dk, "base64url"), env, Buffer.from(env.hdr)))
    throw new Error("The licence data cannot be opened with this licence. Your installation has not changed.");
  return bytes;
}

// --- files ------------------------------------------------------------------------------------------------------------------------
function privateDir(dir) {
  if (!fs.existsSync(dir)) { privateDir(path.dirname(dir)); fs.mkdirSync(dir, { mode: 0o700 }); }
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("Saer folders must be real directories");
}
function writeAtomic(file, data, mode) {
  privateDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode, flag: "w" });
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, file);
}
function readLicenceToken() {
  try {
    const st = fs.lstatSync(licenceFile());
    if (!st.isFile() || st.isSymbolicLink() || st.size > 16384 || st.mode & 0o077) return null;
    const t = JSON.parse(fs.readFileSync(licenceFile(), "utf8")).token;
    return typeof t === "string" ? t : null;
  } catch { return null; }
}
function removeLocalLicence() {
  for (const f of [licenceFile(), overlayFile()]) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== "ENOENT") throw e; } }
}

// --- talking to the site ---------------------------------------------------------------------------------------------------------
async function post(route, token, fields, fetchImpl, timeoutMs = 30000) {
  let r;
  try {
    r = await fetchImpl(account.origin() + route, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(fields),
    });
  } catch (error) { return { network: true, error }; }
  let data = {};
  try { data = JSON.parse(await r.text()); } catch { /* an HTML gateway page: the status says enough */ }
  return { status: r.status, data: data && typeof data === "object" ? data : {} };
}
const REFUSALS = {
  access_revoked: "This account's access to Saer has been withdrawn, so the licence on this machine was removed. See saer.app/beta.",
  gated_delivery_paused: "Saer is briefly not issuing licences. Your current licence keeps working until it ends; try saer update later.",
  engine_update_required: "This version of Saer is no longer supported. Run saer update to install the current one.",
  rate_limited: "Saer has issued this account several licences recently. Wait a little, then run saer update.",
};

/**
 * Fetches and verifies this account's licence and data for an engine package, and writes nothing. Returns {status: "ready", acct, exp,
 * write()}, or {status: "unavailable"} when the site does not issue licences. Every other failure throws and leaves the previous
 * licence in place; an account whose access was withdrawn loses it.
 */
async function prepare({ token, bundle, ring, platform = "darwin-arm64", fetchImpl = fetch, now = () => Math.floor(Date.now() / 1000) }) {
  const nonce = randomBytes(24).toString("base64url");
  const r = await post("/api/install/gated/manifest", token, { nonce, platform }, fetchImpl);
  if (r.network) throw new Error("Could not reach the licence service. Check your connection and run saer update again. Your installation has not changed.");
  if (r.status === 404 || (r.status === 503 && r.data.error === "gated_delivery_not_ready")) return { status: "unavailable" };
  if (r.status === 403 && r.data.error === "access_revoked") { removeLocalLicence(); throw new Error(REFUSALS.access_revoked); }
  if (r.status !== 200) throw new Error(REFUSALS[r.data.error] || `The licence service refused the request (${r.data.error || "HTTP " + r.status}). Your installation has not changed.`);
  const t = now();
  const m = verifyManifest(r.data.manifest, nonce, token, ring, t, platform);
  if (m.bundle.version !== bundle.version || m.bundle.sha256 !== bundle.sha256) throw new Error("The licence service is issuing for a different engine version than the one installed here. Run saer update to install the current one.");
  const licence = verifyLicence(r.data.licence, ring, t);
  if (licence.acct !== m.acct || licence.bundle !== m.bundle.version) throw new Error("The licence and the manifest are for different accounts or builds. Nothing was installed.");
  const bytes = checkOverlay(r.data.overlay, m, licence);
  return {
    status: "ready", acct: licence.acct, exp: licence.exp,
    write: () => { writeAtomic(overlayFile(), bytes, 0o600); writeAtomic(licenceFile(), JSON.stringify({ token: r.data.licence }), 0o600); },
  };
}
/** prepare(), then the files. */
async function install(options) {
  const got = await prepare(options);
  if (got.status !== "ready") return got;
  got.write();
  return { status: "installed", acct: got.acct, exp: got.exp };
}

/**
 * The scheduled renewal. Returns "fresh" (nothing due), "renewed", "grace" (due, but the site could not be reached or is busy and the
 * licence still has time: the engine keeps working offline until it ends) or "missing" (no usable licence: a full install is needed).
 * Throws only when the licence has ended and could not be renewed, or the account was revoked.
 */
async function refresh({ token, bundle, ring, platform = "darwin-arm64", fetchImpl = fetch, now = () => Math.floor(Date.now() / 1000) }) {
  const t = now();
  const current = readLicenceToken();
  let held = null, ended = false;
  if (current) {
    try { held = verifyLicence(current, ring, t); } catch (e) { if (e.code === "expired") { held = e.payload; ended = true; } }
  }
  if (!held || (bundle && held.bundle !== bundle.version) || !fs.existsSync(overlayFile())) return "missing";
  if (!ended && t < held.refresh) return "fresh";
  const nonce = randomBytes(24).toString("base64url");
  const r = await post("/api/install/gated/licence", token, { nonce, platform, bundle: held.bundle }, fetchImpl, ended ? 30000 : 10000);
  const stillGood = () => { if (ended) throw new Error("The Saer licence on this machine ended and could not be renewed. Connect to the internet and run saer update. The free scan and saer fix work without it."); return "grace"; };
  if (r.network) return stillGood();
  if (r.status === 403 && r.data.error === "access_revoked") { removeLocalLicence(); throw new Error(REFUSALS.access_revoked); }
  if (ended && REFUSALS[r.data.error]) throw new Error(REFUSALS[r.data.error]);
  if (r.status !== 200 || typeof r.data.licence !== "string") return stillGood();   // busy, paused, signed out or an older site: the licence in hand stands until it ends
  let fresh;
  try { fresh = verifyLicence(r.data.licence, ring, t); } catch { return stillGood(); }
  if (fresh.acct !== held.acct) return "missing";   // another account is signed in on this machine now: it needs its own licence and data
  if (fresh.bundle !== held.bundle || fresh.exp < held.exp) return stillGood();   // never swap in a licence for another build, or an earlier end
  // When the site has a new data key, a renewed licence no longer opens the overlay here: fetch both again rather than save a pair that fails.
  try {
    const env = JSON.parse(fs.readFileSync(overlayFile(), "utf8"));
    if (!openBox(Buffer.from(fresh.dk, "base64url"), env, Buffer.from(env.hdr))) return "missing";
  } catch { return "missing"; }
  writeAtomic(licenceFile(), JSON.stringify({ token: r.data.licence }), 0o600);
  return "renewed";
}

/** Whether a licence that has not ended, for this engine version, is on this machine (the engine checks it again, properly). */
function holds(ring, version, now = Math.floor(Date.now() / 1000)) {
  try { return verifyLicence(readLicenceToken(), ring, now).bundle === version && fs.existsSync(overlayFile()); } catch { return false; }
}

module.exports = { prepare, install, refresh, holds, ringOf, installedRing, verifyManifest, verifyLicence, checkOverlay, openBox, hkdf, removeLocalLicence, licenceFile, overlayFile, GRACE_SECONDS };
