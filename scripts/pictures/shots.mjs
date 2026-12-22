#!/usr/bin/env node
/**
 * Takes the pictures that need a browser, headless: the first screen of the real report, the PNGs of the npm page, and
 * the social preview.
 *   node shots.mjs CAPTURES OUT_DIR
 * Needs playwright-core (or PLAYWRIGHT_CORE=/path/to/playwright-core), Google Chrome (or CHROME=/path) and cwebp.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [captures, out] = process.argv.slice(2).map((p) => resolve(p));
if (!out) throw new Error("usage: shots.mjs CAPTURES OUT_DIR");
const core = process.env.PLAYWRIGHT_CORE ? pathToFileURL(join(process.env.PLAYWRIGHT_CORE, "index.mjs")).href : "playwright-core";
const { chromium } = await import(core);
const work = mkdtempSync(join(tmpdir(), "saer-shots-"));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });

try {
  // The report as Saer wrote it, cut after "Where they are", with rounded corners.
  const report = pathToFileURL(join(captures, "report.html")).href;
  for (const [size, width] of [["", 1000], ["small-", 340], ["npm", 500]])
    for (const theme of size === "npm" ? ["light"] : ["dark", "light"]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: "reduce" });
      await page.goto(report);
      // Up to the note under the list of files.
      const height = await page.evaluate(() => {
        const note = [...document.querySelectorAll("p")].find((e) => e.textContent.includes("Your code stayed on this machine"));
        return Math.floor(note.getBoundingClientRect().top - 14);
      });
      const edge = theme === "dark" ? "#33383C" : "#D3D2C7";
      await page.setContent(""); // leave the report before showing it in a frame
      const frame = join(work, "frame.html");
      writeFileSync(frame, `<body style="margin:0;background:transparent"><div style="width:${width - 2}px;height:${height}px;border:1px solid ${edge};border-radius:12px;overflow:hidden"><iframe src="${report}" style="border:0;width:${width - 2}px;height:${height}px;display:block" scrolling="no"></iframe></div>`);
      await page.goto(pathToFileURL(frame).href);
      await page.waitForTimeout(400);
      const png = join(work, "report.png");
      await page.screenshot({ path: png, omitBackground: true, clip: { x: 0, y: 0, width, height: height + 2 } });
      if (size === "npm") copyFileSync(png, join(out, "npm-report.png"));
      else execFileSync("cwebp", ["-quiet", "-q", "88", "-m", "6", png, "-o", join(out, `report-${size}${theme}.webp`)]);
      await page.close();
    }

  // npm: PNG for a white page, at three times the size it is shown.
  const logoLight = new URL("../../docs/assets/logo-light.svg", import.meta.url).pathname;
  for (const [name, svg, width] of [["npm-logo", logoLight, 162], ["npm-scan", join(captures, "npm-scan.svg"), 318], ["npm-fix", join(captures, "npm-fix.svg"), 318]]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 3, reducedMotion: "reduce" });
    await page.setContent(`<body style="margin:0;background:transparent">${readFileSync(svg, "utf8")}`);
    await page.addStyleTag({ content: `svg{display:block;width:${width}px;height:auto}` });
    await page.locator("svg").screenshot({ path: join(out, `${name}.png`), omitBackground: true });
    await page.close();
  }

  // The social preview: 1280 by 640, with a line of the real diff.
  const diff = readFileSync(join(captures, "fix.diff"), "utf8").split("\n");
  const line = (sign, word) => {
    const l = diff.find((x) => x[0] === sign && x.includes("This class is full.") && x.includes(word));
    if (!l) throw new Error(`shots: no "${sign}" line with ${word} in the real diff`);
    const p = l.match(/<p .*<\/p>/)[0];
    return p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(word, `<b>${word}</b>`);
  };
  const here = new URL(".", import.meta.url).href;
  const logo = readFileSync(new URL("../../docs/assets/logo-dark.svg", import.meta.url), "utf8");
  const social = join(work, "social.html");
  writeFileSync(
    social,
    `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Jost;font-weight:500;src:url(${here}fonts/Jost-500.woff)}
@font-face{font-family:Jost;font-weight:400;src:url(${here}fonts/Jost-400.woff)}
*{box-sizing:border-box;margin:0}
body{width:1280px;height:640px;background:#121416;color:#F6F5EF;font-family:Jost;padding:64px 72px;display:flex;flex-direction:column;justify-content:space-between;position:relative}
svg{height:56px;width:227px;display:block}
h1{font-weight:500;font-size:88px;line-height:1.02;letter-spacing:-.02em}
.diff{font:25px/54px Menlo,monospace;white-space:pre;margin:0 -72px}
.diff div{padding:0 72px}
.m{background:#2C1C1B}.p{background:#1E2617}
.m i{color:#FFB4A6}.p i{color:#D9F99B}i{font-style:normal;font-weight:700;margin-right:22px}
b{font-weight:400;border-radius:5px;padding:5px 3px;margin:0 -3px}.m b{background:#5C2D28}.p b{background:#41561F}
.foot{display:flex;align-items:center;justify-content:space-between}
.cmd{font:700 32px/1 Menlo,monospace;background:#CCF676;color:#121416;border-radius:10px;padding:20px 26px}
.note{font-size:28px;color:#C6C8C0}
</style>${logo}<h1>Catch design-system drift in AI-written code. Then fix it.</h1>
<div class="diff"><div class="m"><i>-</i>${line("-", "text-[#c0362c]")}</div><div class="p"><i>+</i>${line("+", "text-danger")}</div></div>
<div class="foot"><span class="cmd">npx saer-cli@latest scan</span><span class="note">Free, no account</span></div>`,
  );
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.goto(pathToFileURL(social).href);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, "social-preview.png") });
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`wrote the report pictures and the social preview to ${out}`);
