// Preloaded with `node --require`: makes the launcher believe it runs on SAER_TEST_PLATFORM, for example "linux/x64". A third part is
// the C library Linux reports: "linux/x64/2.31" (the default is glibc 2.36), or "linux/x64/musl".
"use strict";
const [platform, arch, libc = "2.36"] = String(process.env.SAER_TEST_PLATFORM || "").split("/");
if (platform) Object.defineProperty(process, "platform", { value: platform });
if (arch) Object.defineProperty(process, "arch", { value: arch });
if (platform === "linux") {
  process.report.getReport = () => ({ header: libc === "musl" ? {} : { glibcVersionRuntime: libc } });
  const fs = require("fs");
  const exists = fs.existsSync;
  fs.existsSync = (file) => (String(file).startsWith("/lib/ld-musl-") ? libc === "musl" : exists(file));
}
