// A local stand-in for saer.app's install and sign-in routes, for the launcher tests. It is written for this package
// and holds no key: every run generates a fresh Ed25519 pair and the tests pass the public half to a DEV build of the
// launcher (SAER_DEV_ACCESS_PUBLIC_KEY, honoured only by a build that is not `compiled` and only for http://127.0.0.1).
// It signs the same envelopes the real service does (SAERFREE1, SAERPKG1, SAERA1), serves the package in small ranges,
// and records every request (never a credential) so the tests can say exactly what the launcher called.
"use strict";
const http = require("http");
const { createHash, createHmac, generateKeyPairSync, sign, randomBytes } = require("crypto");
const { hkdf } = require("../../src/installer/gated.cjs");
const { tgz } = require("./tgz.cjs");

const sha = (b) => createHash("sha256").update(b).digest("hex");

/**
 * options: freeTgz, freeVersion, fullTgz, fullVersion (Buffers/strings), sessions (accepted bearer tokens),
 * tamper: "free-bytes" | "free-signature" | "full-bytes" (serve something other than what the signed manifest names).
 */
async function start(options) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const sessions = new Set(options.sessions || []);
  const requests = [];
  const RANGE = 2048;
  const now = () => Math.floor(Date.now() / 1000);
  const signed = (prefix, obj, tamper) => {
    const raw = Buffer.from(JSON.stringify(obj));
    const sig = sign(null, tamper ? Buffer.from("not what was signed") : raw, privateKey);
    return `${prefix}.${raw.toString("base64url")}.${sig.toString("base64url")}`;
  };
  // The licence service: its own key pair, one data key for this server's one account.
  const gate = generateKeyPairSync("ed25519"), dk = randomBytes(32);
  const gateToken = (prefix, obj) => { const raw = Buffer.from(JSON.stringify(obj)); return `${prefix}.${raw.toString("base64url")}.${sign(null, raw, gate.privateKey).toString("base64url")}`; };
  const licenceFor = (version) => gateToken("SAERLIC1", { v: 1, kid: "t1", aud: "saer-gate", acct: "acct-1", bundle: version, dk: dk.toString("base64url"), iat: now(), refresh: now() + 86400, exp: now() + 7 * 86400 });
  const sealed = (version) => {
    const hmac = (key, ...parts) => parts.reduce((h, p) => h.update(p), createHmac("sha256", key)).digest();
    const hdr = JSON.stringify({ bundle: version }), aad = Buffer.from(hdr), nonce = randomBytes(16), plain = Buffer.from("{}"), at = Buffer.alloc(8), len = Buffer.alloc(4);
    len.writeUInt32BE(aad.length);
    const pad = hmac(hkdf(dk, "saerbox1", "enc"), nonce, at), ct = Buffer.from(plain.map((b, i) => b ^ pad[i]));
    const tag = hmac(hkdf(dk, "saerbox1", "mac"), "saerbox1", len, aad, nonce, ct);
    return Buffer.from(JSON.stringify({ v: 1, fmt: "saerbox1", hdr, n: nonce.toString("base64url"), ct: ct.toString("base64url"), tag: tag.toString("base64url") }));
  };
  const reply = (res, status, obj) => {
    const body = Buffer.from(JSON.stringify(obj));
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": body.length });
    res.end(body);
  };
  const ranged = (req, res, bytes) => {
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || "");
    if (!m) return reply(res, 400, { error: "bounded_range_required" });
    const start = Number(m[1]), end = Number(m[2]);
    if (end >= bytes.length || end - start + 1 > RANGE) return reply(res, 416, {});
    res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${bytes.length}`, "Content-Length": end - start + 1 });
    res.end(bytes.subarray(start, end + 1));
  };
  const tamperedBytes = (bytes) => Buffer.concat([bytes.subarray(0, bytes.length - 1), Buffer.from([bytes[bytes.length - 1] ^ 1])]);

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { body = {}; }
      const url = new URL(req.url, "http://x");
      const bearer = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : null;
      const known = Boolean(bearer && sessions.has(bearer));
      const p = url.pathname;
      requests.push({ method: req.method, path: p, bearer: Boolean(bearer), body: p === "/api/telemetry" ? body : undefined });
      if (p === "/api/telemetry") { res.writeHead(204); return res.end(); }
      if (p === "/api/install/free/manifest") {
        const bytes = Buffer.from(options.freeTgz);
        return reply(res, 200, { manifest: signed("SAERFREE1", { nonce: body.nonce, platform: body.platform, version: options.freeVersion, sha256: sha(bytes),
          size: bytes.length, aud: "saer-free-installer", rangeSize: RANGE, iat: now(), exp: now() + 600 }, options.tamper === "free-signature") });
      }
      if (p === "/api/install/free/package") {
        const bytes = Buffer.from(options.freeTgz);
        return ranged(req, res, options.tamper === "free-bytes" ? tamperedBytes(bytes) : bytes);
      }
      if (p === "/api/install/manifest") {
        if (!known) return reply(res, 401, { error: "sign_in_required" });
        if (options.fullRefusal) return reply(res, 403, { error: options.fullRefusal });
        const bytes = Buffer.from(options.fullTgz);
        return reply(res, 200, { manifest: signed("SAERPKG1", { aud: "saer-installer", nonce: body.nonce, proof: sha(bearer), platform: body.platform,
          version: options.fullVersion, sha256: sha(bytes), size: bytes.length, rangeSize: RANGE, iat: now(), exp: now() + 600 }) });
      }
      if (p === "/api/install/package") {
        if (!known) return reply(res, 401, { error: "sign_in_required" });
        const bytes = Buffer.from(options.fullTgz);
        return ranged(req, res, options.tamper === "full-bytes" ? tamperedBytes(bytes) : bytes);
      }
      if (p === "/api/install/gated/manifest" || p === "/api/install/gated/licence") {
        if (options.licences === "off") return reply(res, 503, { error: "gated_delivery_not_ready" });
        if (options.licences) return reply(res, options.licences === "rate_limited" ? 429 : 403, { error: options.licences });
        if (!known) return reply(res, 401, { error: "sign_in_required" });
        const bytes = Buffer.from(options.fullTgz), version = options.fullVersion, licence = licenceFor(version);
        if (p.endsWith("/licence")) return reply(res, 200, { licence });
        const overlay = sealed(version);
        return reply(res, 200, { licence, overlay: overlay.toString("base64url"), manifest: gateToken("SAERGATE1", { v: 1, kid: "t1", aud: "saer-gate", nonce: body.nonce, proof: sha(bearer), platform: body.platform,
          acct: "acct-1", bundle: { version, sha256: sha(bytes), size: bytes.length }, overlay: { sha256: sha(overlay), size: overlay.length, fmt: "saerbox1" }, iat: now(), exp: now() + 300 }) });
      }
      if (p === "/api/access/authorize") {
        if (options.access === "hang-up") return req.socket.destroy();
        if (options.access === "outage") return reply(res, 503, { error: "unavailable" });
        if (options.access) return reply(res, options.access === "sign_in_required" ? 401 : 403, { error: options.access });
        if (!known) return reply(res, 403, { error: "premium_access_required" });
        const features = ["scan.full", "report.export", "agents.local"];
        const expiresAt = "2099-01-01T00:00:00.000Z";
        return reply(res, 200, { features, source: "beta", expiresAt, authorization: signed("SAERA1", { v: 1, aud: "saer-cli", nonce: body.nonce,
          proof: sha(bearer), features, source: "beta", grant: "g1", expiresAt, iat: now(), exp: now() + 60 }) });
      }
      if (p === "/api/auth/device/code") return reply(res, 200, { device_code: "device-code-1", user_code: "ABCD-EFGH", interval: 1, expires_in: 60 });
      if (p === "/api/auth/device/token") { const t = "device-session-" + randomBytes(12).toString("hex"); sessions.add(t); return reply(res, 200, { access_token: t }); }
      if (p === "/api/access/logout") { sessions.delete(bearer); return reply(res, 200, { ok: true }); }
      if (p === "/api/auth/sign-out") return reply(res, 200, {});
      reply(res, 404, { error: "not_found" });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    publicKeyPem,
    requests,
    /** What the access check answers from now on: null (granted), a refusal code, "outage" or "hang-up". */
    setAccess: (answer) => { options.access = answer; },
    gateKeys: { t1: gate.publicKey.export({ type: "spki", format: "pem" }) },
    /** What the licence service answers: null (issues them), "off" (a site without it) or a refusal code. */
    setLicences: (answer) => { options.licences = answer; },
    /** Refuses the full engine with this code; null serves it. */
    refuseFull: (code) => { options.fullRefusal = code; },
    /** Serves another full engine from now on: one that needs a licence (`gateKeys`), or the package a previous call returned. */
    serveFull: ({ gateKeys, fullTgz }) => {
      const before = { fullTgz: options.fullTgz };
      options.fullTgz = fullTgz || tgz({ "package.json": [JSON.stringify({ name: "saer-cli", version: options.fullVersion, saerGate: 1, saerGateKeys: gateKeys }), 0o644], "bin/saer.js": [options.fullStub, 0o755], "engine-bin/saer-engine": ["#!/bin/sh\nexit 0\n# needs a licence\n", 0o755] });
      return before;
    },
    paths: () => requests.map((r) => r.path),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
}

module.exports = { start };
