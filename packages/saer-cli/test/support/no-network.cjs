// Preloaded with `node --require`: replaces fetch so the launcher cannot reach any network. It records the URL it was
// asked for (to SAER_TEST_FETCH_LOG) and then fails, so a test can say where a release build would have connected.
"use strict";
const fs = require("fs");
globalThis.fetch = async (url, options = {}) => {
  fs.appendFileSync(process.env.SAER_TEST_FETCH_LOG, JSON.stringify({ url: String(url), method: options.method || "GET" }) + "\n");
  throw new TypeError("fetch failed: the network is blocked by the test");
};
