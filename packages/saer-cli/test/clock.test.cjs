"use strict";
// A computer whose clock is a little out can still install (`node --test tests/node/`). On 30 Dec 2026 a Mac
// 5.7 seconds slow was told its free manifest was "Invalid or expired".
const test = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync, sign } = require("crypto");
const { checkFreeManifest } = require("../src/installer/free.cjs");

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const key = publicKey.export({ type: "spki", format: "pem" }).toString();
const NOW = 1_800_000_000;

function manifest(iat) {
  const body = Buffer.from(JSON.stringify({ aud: "saer-free-installer", nonce: "n", platform: "darwin-arm64", version: "0.2.2-free.1",
    sha256: "a".repeat(64), size: 10, rangeSize: 10, iat, exp: iat + 600 }));
  return `SAERFREE1.${body.toString("base64url")}.${sign(null, body, privateKey).toString("base64url")}`;
}
const check = (iat) => checkFreeManifest(manifest(iat), "n", key, NOW);

test("a computer up to five minutes slow accepts the answer it was just given", () => {
  for (const ahead of [0, 6, 90, 300]) assert.equal(check(NOW + ahead).iat, NOW + ahead);
});

test("an answer from too far ahead, or an expired one, is still refused", () => {
  for (const iat of [NOW + 301, NOW - 601]) assert.throws(() => check(iat), /Invalid or expired/);
});
