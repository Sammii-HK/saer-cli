"use strict";
/**
 * The Saer logo in a terminal: "saer" followed by the caret, as on saer.app (packages/saer-web/lib/brand.ts).
 * The caret is lime and the letters bold where the terminal allows colour; NO_COLOR, TERM=dumb and output
 * that is not a terminal get the same text with no escape codes.
 */
const CARET = "▌"; // LEFT HALF BLOCK: a block caret one half-cell wide
const LIME = [204, 246, 118]; // design-system/tokens.json green-400

function colourOn(stream = process.stdout) {
  return Boolean(stream && stream.isTTY) && !process.env.NO_COLOR && process.env.TERM !== "dumb";
}

function wordmark(stream = process.stdout) {
  if (!colourOn(stream)) return "saer" + CARET;
  return `\x1b[1msaer\x1b[22m\x1b[38;2;${LIME.join(";")}m${CARET}\x1b[39m`;
}

module.exports = { CARET, colourOn, wordmark };
