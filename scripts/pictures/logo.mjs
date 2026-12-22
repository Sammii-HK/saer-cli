#!/usr/bin/env node
/** Writes docs/assets/logo-dark.svg and logo-light.svg: the wordmark and its lime block, taken from the banner. */
import { readFileSync, writeFileSync } from "node:fs";
const assets = new URL("../../docs/assets/", import.meta.url);
const d = readFileSync(new URL("banner-dark.svg", assets), "utf8").match(/<path d="(M63 348[^"]+)"/)[1];
const block = (k, edge) => `<rect x="${1830 + k}" y="${40 + k}" width="${200 - 2 * k}" height="${460 - 2 * k}" rx="28" fill="#CCF676"${edge}/>`;
for (const [name, ink, rect] of [["dark", "#F6F5EF", block(0, "")], ["light", "#121416", block(9, ' stroke="#121416" stroke-width="18"')]])
  writeFileSync(new URL(`logo-${name}.svg`, assets), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 20 2030 500" width="812" height="200" role="img" aria-label="Saer"><title>Saer</title><path d="${d}" fill="${ink}"/>${rect}</svg>\n`);
