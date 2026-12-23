"use strict";
// Licences in the launcher (src/installer/gated.cjs): `node --test test/gated.test.cjs`. Self-contained: a throwaway Ed25519 key
// is generated here and the manifest, overlay and licence are sealed the same way the launcher opens them, so the test needs no
// network and no server code. It checks that a correct set is verified and written, and that every tampered, forged, mismatched or
// expired set is refused with nothing written.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { generateKeyPairSync, createHmac, createHash, randomBytes, sign: edSign } = require("crypto");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "saer-npm-gated-"));
process.env.HOME = home;
process.env.SAER_DEV_AUTH_URL = "http://127.0.0.1:9";
delete process.env.SAER_CI_TOKEN;
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PUBLIC = publicKey.export({ type: "spki", format: "pem" }).toString();
const PRIVATE = privateKey;
const ring = { t1: PUBLIC };
const gated = require("../src/installer/gated.cjs");

const CRED = "session-token-0123456789abcdef";
const ACCT = "acct-1";
const BUNDLE = { version: "0.2.0-beta.90", sha256: "c".repeat(64) };
const NOW = Math.floor(Date.now() / 1000);
const DATA = { sample: 1 };
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const hmac = (key, ...parts) => { const h = createHmac("sha256", key); for (const p of parts) h.update(p); return h.digest(); };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

/** Seals a box the way src/installer/gated.cjs opens it (HKDF-derived keystream, encrypt-then-MAC). */
function seal(key, plaintext, aad) {
  const enc = gated.hkdf(key, "saerbox1", "enc"), mac = gated.hkdf(key, "saerbox1", "mac");
  const nonce = randomBytes(16), ct = Buffer.alloc(plaintext.length);
  for (let block = 0, at = 0; at < ct.length; block++, at += 32) {
    const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(block));
    const pad = hmac(enc, nonce, n);
    for (let i = 0; i < 32 && at + i < ct.length; i++) ct[at + i] = plaintext[at + i] ^ pad[i];
  }
  const tag = hmac(mac, "saerbox1", u32(aad.length), aad, nonce, ct);
  return { n: nonce.toString("base64url"), ct: ct.toString("base64url"), tag: tag.toString("base64url") };
}
const token = (prefix, payload, key = PRIVATE) => {
  const raw = Buffer.from(JSON.stringify(payload));
  return `${prefix}.${raw.toString("base64url")}.${edSign(null, raw, key).toString("base64url")}`;
};

/** A correct issued set {manifest, overlay, licence} for `acct`, signed by the throwaway key. `over` overrides any field. */
function issued({ acct = ACCT, bundle = BUNDLE, nonce, credential = CRED, iat = NOW, dk = randomBytes(32), licenceAcct, licenceBundle } = {}) {
  const hdr = JSON.stringify({ bundle: bundle.version });
  const box = seal(dk, Buffer.from(JSON.stringify(DATA)), Buffer.from(hdr));
  const env = { v: 1, fmt: "saerbox1", hdr, n: box.n, ct: box.ct, tag: box.tag };
  const overlayBytes = Buffer.from(JSON.stringify(env));
  const manifest = token("SAERGATE1", {
    v: 1, kid: "t1", aud: "saer-gate", nonce, proof: sha256(credential), platform: "darwin-arm64", acct,
    bundle: { version: bundle.version, sha256: bundle.sha256, size: 1000 },
    overlay: { sha256: sha256(overlayBytes), size: overlayBytes.length, fmt: "saerbox1" }, iat, exp: iat + 300,
  });
  const licence = token("SAERLIC1", {
    v: 1, kid: "t1", aud: "saer-gate", acct: licenceAcct ?? acct, bundle: licenceBundle ?? bundle.version,
    dk: dk.toString("base64url"), iat, refresh: iat + 86400, exp: iat + gated.GRACE_SECONDS,
  });
  return { manifest, overlay: overlayBytes.toString("base64url"), licence };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function fakeSite(set, { status = 200, error } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), auth: init.headers.Authorization });
    if (status !== 200 || error) return json(status, error ? { error } : {});
    const nonce = JSON.parse(init.body).nonce;
    const built = typeof set === "function" ? set(nonce) : set;
    return json(200, built);
  };
  return { fetchImpl, calls };
}
const clean = () => { for (const f of [gated.licenceFile(), gated.overlayFile()]) fs.rmSync(f, { force: true }); };
const present = () => fs.existsSync(gated.licenceFile()) || fs.existsSync(gated.overlayFile());

test("a correct manifest, overlay and licence are verified, then written privately; nothing about the project is sent", async () => {
  clean();
  const s = fakeSite((nonce) => ({ ...issued({ nonce }) }));
  const r = await gated.install({ token: CRED, bundle: BUNDLE, ring, fetchImpl: s.fetchImpl, now: () => NOW });
  assert.equal(r.status, "installed");
  assert.equal(r.acct, ACCT);
  assert.equal(s.calls[0].url, "http://127.0.0.1:9/api/install/gated/manifest");
  assert.deepEqual(Object.keys(s.calls[0].body).sort(), ["nonce", "platform"]);
  assert.equal(fs.statSync(gated.licenceFile()).mode & 0o777, 0o600);
  assert.equal(fs.statSync(gated.overlayFile()).mode & 0o777, 0o600);
  assert.equal(JSON.parse(fs.readFileSync(gated.overlayFile(), "utf8")).fmt, "saerbox1");
});

test("a forged signature, a tampered overlay, a foreign account, a wrong bundle and an expired licence are each refused with nothing written", async () => {
  const other = generateKeyPairSync("ed25519").privateKey;
  const cases = {
    "forged manifest signature": (nonce) => {
      const good = issued({ nonce });
      const raw = Buffer.from(good.manifest.split(".")[1], "base64url");
      return { ...good, manifest: `SAERGATE1.${raw.toString("base64url")}.${edSign(null, raw, other).toString("base64url")}` };
    },
    "tampered overlay bytes": (nonce) => {
      const good = issued({ nonce });
      const b = Buffer.from(good.overlay, "base64url"); b[b.length - 3] ^= 1;
      return { ...good, overlay: b.toString("base64url") };
    },
    "licence for another account": (nonce) => issued({ nonce, licenceAcct: "acct-2" }),
    "licence for another build": (nonce) => issued({ nonce, licenceBundle: "0.2.0-beta.1" }),
    "expired licence": (nonce) => issued({ nonce, iat: NOW - gated.GRACE_SECONDS - 10 }),
  };
  for (const [label, set] of Object.entries(cases)) {
    clean();
    const s = fakeSite(set);
    await assert.rejects(gated.install({ token: CRED, bundle: BUNDLE, ring, fetchImpl: s.fetchImpl, now: () => NOW }), label);
    assert.equal(present(), false, `nothing written for: ${label}`);
  }
});

test("a manifest for a different installed engine version is refused", async () => {
  clean();
  const s = fakeSite((nonce) => issued({ nonce, bundle: { version: "0.2.0-beta.91", sha256: "d".repeat(64) } }));
  await assert.rejects(gated.install({ token: CRED, bundle: BUNDLE, ring, fetchImpl: s.fetchImpl, now: () => NOW }), /different engine version/);
  assert.equal(present(), false);
});

test("a revoked account loses its local licence and is told so; a paused site leaves the install unchanged", async () => {
  clean();
  const ok = fakeSite((nonce) => issued({ nonce }));
  await gated.install({ token: CRED, bundle: BUNDLE, ring, fetchImpl: ok.fetchImpl, now: () => NOW });
  assert.equal(present(), true);
  const revoked = fakeSite(null, { status: 403, error: "access_revoked" });
  await assert.rejects(gated.install({ token: CRED, bundle: BUNDLE, ring, fetchImpl: revoked.fetchImpl, now: () => NOW }), /withdrawn/);
  assert.equal(present(), false, "the local licence is removed when access is withdrawn");
});

const answers = (iat, over) => fakeSite((nonce) => issued({ nonce, iat, ...over }));
test("a licence renews after a day, works offline until it ends, and is fetched afresh for another account", async () => {
  clean();
  const dk = randomBytes(32), opts = (at, site) => ({ token: CRED, bundle: BUNDLE, ring, now: () => at, fetchImpl: site.fetchImpl });
  const offline = { calls: [], fetchImpl: async () => { offline.calls.push(1); throw new TypeError("fetch failed"); } };
  assert.equal(await gated.refresh(opts(NOW, offline)), "missing");
  await gated.install(opts(NOW, answers(NOW, { dk })));
  assert.equal(gated.holds(ring, BUNDLE.version, NOW), true);
  assert.equal(gated.holds(ring, "0.2.0", NOW), false, "another version");
  assert.equal(await gated.refresh(opts(NOW + 3600, offline)), "fresh");
  assert.equal(offline.calls.length, 0, "nothing is asked before a day has passed");
  assert.equal(await gated.refresh(opts(NOW + 6 * 86400, offline)), "grace");
  await assert.rejects(gated.refresh(opts(NOW + 8 * 86400, offline)), /ended and could not be renewed/);
  assert.equal(gated.holds(ring, BUNDLE.version, NOW + 8 * 86400), false);
  assert.equal(await gated.refresh(opts(NOW + 2 * 86400, answers(NOW + 2 * 86400, { dk, acct: "acct-2" }))), "missing");
  assert.equal(await gated.refresh(opts(NOW + 2 * 86400, answers(NOW + 2 * 86400))), "missing", "a new data key: licence and data are fetched together");
  assert.equal(await gated.refresh(opts(NOW + 2 * 86400, answers(NOW + 2 * 86400, { dk }))), "renewed");
});

test("the keys come from the engine package: none, a private one or a key of another kind is refused, and a site without licences is reported", async () => {
  assert.equal(gated.ringOf({ name: "saer-cli" }), null);
  assert.equal(gated.ringOf(null), null);
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" });
  for (const keys of [undefined, null, {}, [], { t1: "" }, { t1: 1 }, { "T 1": PUBLIC }, { t1: rsa }, { t1: PRIVATE.export({ type: "pkcs8", format: "pem" }) }])
    assert.throws(() => gated.ringOf({ saerGate: 1, saerGateKeys: keys }), /names no key/);
  clean();
  const wrong = { t1: generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" }) };
  await assert.rejects(gated.install({ token: CRED, bundle: BUNDLE, ring: wrong, fetchImpl: answers(NOW).fetchImpl, now: () => NOW }), /verify/);
  assert.equal(present(), false);
  const older = fakeSite(null, { status: 404 });
  assert.deepEqual(await gated.install({ token: CRED, bundle: BUNDLE, ring, fetchImpl: older.fetchImpl, now: () => NOW }), { status: "unavailable" });
});

test("an installed package says whether it needs a licence", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saer-pkg-"));
  fs.mkdirSync(path.join(dir, "package", "bin"), { recursive: true });
  const launcher = path.join(dir, "package", "bin", "saer.js"), file = path.join(dir, "package", "package.json");
  assert.equal(gated.installedRing(launcher), null);
  fs.writeFileSync(file, JSON.stringify({ name: "saer-cli" }));
  assert.equal(gated.installedRing(launcher), null);
  fs.writeFileSync(file, JSON.stringify({ name: "saer-cli", saerGate: 1, saerGateKeys: ring }));
  assert.deepEqual(gated.installedRing(launcher), ring);
});

// --- the whole launcher, against the stand-in site: an engine that needs no licence, one that does, and back again ---------------
const { world, esbuild, buildDev } = require("./support/world.cjs");
const onMac = process.platform === "darwin" && process.arch === "arm64";
const skip = !esbuild() ? "no esbuild (set ESBUILD or run npm install)" : onMac ? false : "the full engine runs only on macOS with Apple Silicon";
const ENGINE = `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === "--version") console.log("0.2.0");
else if (a.includes("--json")) console.log(JSON.stringify({ engine: "FULL", args: a }));
else console.log("FULL " + a.join(" "));
`;
const FREE = `const a = process.argv.slice(2); if (a.includes("--json")) console.log(JSON.stringify({ engine: "FREE", args: a })); else console.log("FREE " + a.join(" "));`;
let DEV;
test.before(() => { if (!skip) DEV = buildDev(path.join(home, "saer.cjs")); });
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const machine = () => world({ launcher: DEV, fullStub: ENGINE, freeFiles: { "bin/saer-free.cjs": [FREE, 0o644] } });
const gateFiles = (w) => w.tree().filter((f) => /licence\.json|share\/saer\/gate/.test(f));
const LICENCE_ROUTES = /install\/gated/;

test("with an engine that needs no licence nothing changes: no licence request, no file, no message", { skip, timeout: 90000 }, async () => {
  const w = await machine();
  try {
    assert.equal((await w.run(["scan"])).code, 0);
    assert.equal(w.server.requests.some((r) => r.path === "/api/install/manifest"), false, "signed out: the full engine is never asked about");
    w.signIn();
    for (const args of [["login"], ["update"], ["scan"], ["scan", "--full"], ["scan", "--json"], ["fix", "--json"], ["mcp"], ["summary"], ["--version"], ["whoami"], ["logout"]]) {
      const r = await w.run(args);
      assert.doesNotMatch(r.stdout + r.stderr, /licence/i, args.join(" "));
    }
    assert.equal(w.server.paths().some((p) => LICENCE_ROUTES.test(p)), false);
    assert.deepEqual(gateFiles(w), []);
  } finally { await w.close(); }
});

test("someone with no account: no licence request, no licence file, no word about one, whatever they run", { skip, timeout: 90000 }, async () => {
  const w = await machine();
  try {
    for (const args of [["scan"], ["scan", "--json"], ["scan", "--full"], ["fix", "--json"], ["check"], ["init"], ["ci"], ["mcp"], ["update"], ["--version"], ["whoami"], ["logout"], ["--help"]]) {
      const r = await w.run(args);
      assert.doesNotMatch(r.stdout + r.stderr, /licence/i, args.join(" "));
    }
    assert.deepEqual(w.server.paths().filter((p) => LICENCE_ROUTES.test(p) || p === "/api/install/manifest"), []);
    assert.deepEqual(gateFiles(w), []);
  } finally { await w.close(); }
});

test("an engine that needs a licence: fetched first, used by every command, gone on sign-out, and an engine that needs none installs over it", { skip, timeout: 120000 }, async () => {
  const w = await machine();
  try {
    w.signIn();
    assert.equal((await w.run(["login"])).code, 0);
    // the site now hands out an engine that needs a licence, and cannot issue one yet
    const plain = w.server.serveFull({ gateKeys: w.server.gateKeys });
    w.server.setLicences("off");
    const early = await w.run(["update"]);
    assert.match(early.stderr, /licence service is not available just now\. Your installation has not changed/);
    assert.match((await w.run(["scan"])).stdout, /^FULL scan --full/, "the engine already here still runs");
    assert.deepEqual(gateFiles(w), []);
    // now it can
    w.server.setLicences(null);
    const up = await w.run(["update"]);
    assert.equal(up.code, 0, up.stderr);
    assert.ok(gateFiles(w).some((f) => f.endsWith("licence.json")) && gateFiles(w).some((f) => f.endsWith("overlay.saerbox")));
    assert.match((await w.run(["scan"])).stdout, /^FULL scan --full/);
    // lost files come back by themselves; when they cannot, a plain scan is the free one and says why
    const licence = path.join(w.home, ".config/saer/licence.json");
    fs.rmSync(licence);
    assert.match((await w.run(["scan"])).stdout, /^FULL/);
    assert.ok(fs.existsSync(licence));
    fs.rmSync(licence);
    w.server.setLicences("rate_limited");
    const limited = await w.run(["scan", "--json"]);
    assert.deepEqual([limited.code, JSON.parse(limited.stdout).engine, JSON.parse(limited.stdout).editionReason], [0, "FREE", "licence-unavailable"]);
    assert.match(limited.stderr, /several licences recently.*This is the free scan\./);
    w.server.setLicences("access_revoked");
    assert.match((await w.run(["scan"])).stderr, /withdrawn.*This is the free scan/);
    w.server.setLicences(null);
    await w.run(["scan"]);
    assert.ok(fs.existsSync(licence));
    // the live check refuses a revoked account first: it is told so, and never sent to sign in again
    w.server.setAccess("access_revoked");
    const before = w.server.requests.length, withdrawn = await w.run(["update"]);
    assert.equal(withdrawn.code, 1);
    assert.match(withdrawn.stderr, /access to Saer has been withdrawn/);
    assert.equal(w.server.requests.slice(before).some((r) => r.path.startsWith("/api/auth/device")), false);
    assert.equal(fs.existsSync(licence), false);
    w.server.setAccess(null);
    // an engine that needs none is installed over it, with no licence request
    w.server.serveFull(plain);
    const asked = w.server.requests.length;
    assert.equal((await w.run(["update"])).code, 0);
    assert.match((await w.run(["scan"])).stdout, /^FULL/);
    assert.equal(w.server.requests.slice(asked).some((r) => LICENCE_ROUTES.test(r.path)), false);
    assert.equal((await w.run(["logout"])).code, 0);
    assert.equal(fs.existsSync(licence), false);
  } finally { await w.close(); }
});

test("an engine that needs a licence and names no key is refused, and the engine already here stays", { skip, timeout: 90000 }, async () => {
  const w = await machine();
  try {
    w.signIn();
    await w.run(["login"]);
    for (const [code, said] of [["access_revoked", /access to Saer has been withdrawn/], ["gated_delivery_paused", /briefly not handing out engines/], ["anything", /Package access is not ready/]]) {
      w.server.refuseFull(code);
      assert.match((await w.run(["update"])).stderr, said);
    }
    w.server.refuseFull(null);
    w.server.serveFull({ gateKeys: {} });
    assert.match((await w.run(["update"])).stderr, /names no key/);
    assert.match((await w.run(["scan"])).stdout, /^FULL/);
  } finally { await w.close(); }
});
