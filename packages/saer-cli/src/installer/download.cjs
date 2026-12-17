/**
 * Downloading the package a signed manifest names: ranged parts of at most 2 MiB with three tries each (the site's
 * `rangeSize`), or one download, which may redirect only to GitHub's release-asset host. Every part is bounded by
 * the signed size. Rebuilt from the beta.3 launcher.
 */
"use strict";

const account = require("../bin/account.js");

async function body(response, limit) {
  if (!response.ok || !response.body) throw new Error("Package service unavailable");
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > limit) throw new Error("Package part exceeds its signed size");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function download(manifest, credential, { request = fetch, progress = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)), free = false } = {}) {
  const url = account.origin() + (free ? "/api/install/free/package" : "/api/install/package");
  const headers = free ? {} : { Authorization: "Bearer " + credential };
  if (!Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > 134217728) throw new Error("Invalid signed package size");
  if (!manifest.rangeSize) {
    let r = await request(url, { headers, redirect: "manual", signal: AbortSignal.timeout(180000) });
    if (r.status === 302) {
      const to = new URL(r.headers.get("location"));
      if (to.protocol !== "https:" || to.hostname !== "release-assets.githubusercontent.com") throw new Error("Unexpected package destination");
      r = await request(to, { redirect: "error", signal: AbortSignal.timeout(180000) });
    }
    return body(r, manifest.size);
  }
  if (!Number.isSafeInteger(manifest.rangeSize) || manifest.rangeSize < 1 || manifest.rangeSize > 2 * 1024 * 1024) throw new Error("Invalid signed part size");
  const parts = [];
  for (let start = 0; start < manifest.size; start += manifest.rangeSize) {
    const end = Math.min(manifest.size - 1, start + manifest.rangeSize - 1);
    const length = end - start + 1;
    let part;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await request(url, { headers: { ...headers, Range: `bytes=${start}-${end}` }, redirect: "error", signal: AbortSignal.timeout(60000) });
        if (r.status === 401 || r.status === 403) throw Object.assign(new Error("Package access was revoked or expired. Check your account."), { stop: true });
        if (r.status !== 206 || r.headers.get("content-range") !== `bytes ${start}-${end}/${manifest.size}`) throw new Error("Package range response did not match its manifest");
        part = await body(r, length);
        if (part.length !== length) throw new Error("Package part was incomplete");
        break;
      } catch (error) {
        if (error.stop) throw error;
        if (attempt === 2) throw new Error("The package service is still unavailable after automatic retries. Your existing installation is unchanged. Try saer update when the connection recovers.");
        progress(`Connection interrupted. Retrying part ${Math.floor(start / manifest.rangeSize) + 1} automatically...`);
        await wait(500 * (attempt + 1));
      }
    }
    parts.push(part);
    progress(`Downloaded ${Math.round(((end + 1) / manifest.size) * 100)}% · verifying the complete package before installation`);
  }
  return Buffer.concat(parts);
}

module.exports = { download, body };
