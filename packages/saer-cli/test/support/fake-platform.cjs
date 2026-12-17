// Preloaded with `node --require`: makes the launcher believe it runs on SAER_TEST_PLATFORM (for example "linux/x64").
"use strict";
const [platform, arch] = String(process.env.SAER_TEST_PLATFORM || "").split("/");
if (platform) Object.defineProperty(process, "platform", { value: platform });
if (arch) Object.defineProperty(process, "arch", { value: arch });
