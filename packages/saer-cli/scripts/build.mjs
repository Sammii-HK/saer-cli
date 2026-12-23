#!/usr/bin/env node
// Builds dist/saer.cjs, the npm package's `saer` command: src/installer/*.cjs and src/bin/account.js bundled with
// smol-toml (BSD-3-Clause, licence text in the banner) by esbuild, the way the hosted launcher is built.
//
//   node scripts/build.mjs                  release build: the production access public key is written in and
//                                           `compiled` is true, so no testing hook (SAER_DEV_*) can redirect sign-in
//                                           or swap a signing key. This is what `npm pack` and `npm publish` ship.
//   node scripts/build.mjs --dev [--out F]  test build: testing hooks stay on. For the tests only, never published.
//   node scripts/build.mjs --verify-release checks that dist/saer.cjs is a release build (run before publishing).
//
// Needs esbuild ($ESBUILD, or node_modules/.bin/esbuild) and smol-toml 1.9.1 in node_modules (npm install).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dev = args.includes("--dev");
const outFlag = args.indexOf("--out");
const outFile = path.resolve(outFlag >= 0 ? args[outFlag + 1] : path.join(pkgDir, "dist/saer.cjs"));

// The production access public key (Ed25519). It must equal the one in src/bin/account.js: a mismatch stops the build.
const PRODUCTION_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAJZDKruJpZdU1Q/C/0cgxPk7LPzX+2tB6BnlsxrR1bE4=\n-----END PUBLIC KEY-----\n";
const COMPILED_LINE = 'const compiled = fs.existsSync(path.join(__dirname, "..", "engine-bin"));';
const KEY_LINE = "const PUBLIC_KEY = '';";

function fail(message) {
  console.error(`build: ${message}`);
  process.exit(1);
}

if (args.includes("--verify-release")) {
  const text = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : fail(`${outFile} does not exist; run node scripts/build.mjs`);
  if (!text.startsWith("#!/usr/bin/env node\n")) fail("dist/saer.cjs has no node shebang");
  if (!/\bcompiled\s*=\s*(true|!0)\b/.test(text)) fail("dist/saer.cjs is not a release build (compiled is not true)");
  if (/engine-bin"\)\)/.test(text.split("\n").filter((l) => l.includes("compiled")).join("\n"))) fail("dist/saer.cjs still detects the engine folder instead of fixing compiled");
  if (!text.includes("MCowBQYDK2VwAyEAJZDKruJpZdU1Q/C/0cgxPk7LPzX+2tB6BnlsxrR1bE4=")) fail("dist/saer.cjs does not carry the production access key");
  if (text.includes("const PUBLIC_KEY = '';") || text.includes('const PUBLIC_KEY = "";')) fail("an installer module still has an empty PUBLIC_KEY");
  console.log("build: dist/saer.cjs is a release build");
  process.exit(0);
}

const esbuild = process.env.ESBUILD || path.join(pkgDir, "node_modules/.bin/esbuild");
if (!fs.existsSync(esbuild)) fail("esbuild not found: run npm install, or set ESBUILD to an esbuild binary");
const smol = path.join(pkgDir, "node_modules/smol-toml");
let smolVersion = "";
try {
  smolVersion = JSON.parse(fs.readFileSync(path.join(smol, "package.json"), "utf8")).version;
} catch {
  /* reported below */
}
if (smolVersion !== "1.9.1") fail("smol-toml 1.9.1 is not installed: run npm install in packages/saer-cli");

const launcherVersion = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).version;
const work = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "saer-launcher-build-")));
try {
  const src = path.join(pkgDir, "src");
  fs.mkdirSync(path.join(work, "installer"), { recursive: true });
  fs.mkdirSync(path.join(work, "bin"), { recursive: true });
  const account = fs.readFileSync(path.join(src, "bin/account.js"), "utf8");
  if (!account.includes(JSON.stringify(PRODUCTION_KEY).slice(1, -1))) fail("src/bin/account.js does not carry the production access public key this build expects");
  if (!account.includes(COMPILED_LINE)) fail("src/bin/account.js: the line that detects a compiled build is missing, so it cannot be fixed to true");
  fs.writeFileSync(path.join(work, "bin/account.js"), dev ? account : account.replace(COMPILED_LINE, "const compiled = true;"));
  let keyed = 0;
  for (const name of fs.readdirSync(path.join(src, "installer")).filter((n) => n.endsWith(".cjs"))) {
    let text = fs.readFileSync(path.join(src, "installer", name), "utf8");
    if (!dev && text.includes(KEY_LINE)) {
      text = text.replace(KEY_LINE, `const PUBLIC_KEY = ${JSON.stringify(PRODUCTION_KEY)};`);
      keyed++;
    }
    fs.writeFileSync(path.join(work, "installer", name), text);
  }
  if (!dev && keyed !== 2) fail(`expected the production key in 2 installer modules (bootstrap.cjs and free.cjs), found ${keyed}`);

  const licence = fs.readFileSync(path.join(smol, "LICENSE"), "utf8");
  // The first statement, before the bundle's own code: an old Node gets a sentence, not a stack trace. Exit 2 from the checks is "not checked".
  const guard = `if (Number(process.versions.node.split(".")[0]) < 18) { console.error("saer: Saer needs Node 18 or newer, and this is Node " + process.versions.node + ". Get a newer one from https://nodejs.org, then run the same command again."); process.exit(["check", "ci"].includes(process.argv[2]) ? 2 : 1); }`;
  const banner = `#!/usr/bin/env node\n/* saer-cli: the Saer launcher. MIT licence, see the package's LICENSE file.\n   Bundled smol-toml 1.9.1 (BSD-3-Clause):\n${licence.replace(/\*\//g, "* /")}\n*/\n${guard}`;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  // Everything is read from `work`, by names relative to it, so the same sources give the same bytes in any folder on any machine.
  fs.cpSync(path.join(smol, "dist"), path.join(work, "smol-toml"), { recursive: true });
  execFileSync(path.resolve(esbuild), ["installer/bootstrap.cjs", "--bundle", "--platform=node", "--format=cjs", "--target=node12",
    "--legal-comments=none", "--log-level=warning", `--define:__SAER_LAUNCHER_VERSION__=${JSON.stringify(launcherVersion)}`, `--alias:smol-toml=./smol-toml/index.cjs`, `--banner:js=${banner}`, `--outfile=${outFile}`],
  { stdio: "inherit", cwd: work });
  if (fs.readFileSync(outFile, "utf8").includes(path.basename(work))) fail("the bundle names the folder it was built in");
  fs.chmodSync(outFile, 0o755);
  execFileSync(process.execPath, ["-e", "require(process.argv[1])", outFile], { stdio: "inherit" }); // loads without running main
  const bytes = fs.readFileSync(outFile);
  console.log(`build: ${dev ? "DEV (testing hooks on, never publish)" : "release"} ${outFile}\n  sha256 ${createHash("sha256").update(bytes).digest("hex")}\n  ${bytes.length} bytes`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
