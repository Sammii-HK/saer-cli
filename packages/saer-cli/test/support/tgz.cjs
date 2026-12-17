// A minimal USTAR writer: the launcher's unpacker accepts only plain files and folders under package/, so the tests
// build their stand-in packages here instead of calling tar (which may add extended headers).
"use strict";
const zlib = require("zlib");

function header(name, size, mode) {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  h.write(mode.toString(8).padStart(7, "0") + "\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write("00000000000\0", 136);
  h.write("        ", 148);
  h.write("0", 156);
  h.write("ustar\0" + "00", 257);
  const sum = [...h].reduce((a, b) => a + b, 0);
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}

/** files: { "bin/saer.js": [Buffer|string, 0o755], ... } -> a gzip tar with every path under package/. */
function tgz(files) {
  const parts = [];
  for (const [name, [data, mode]] of Object.entries(files)) {
    const bytes = Buffer.from(data);
    parts.push(header("package/" + name, bytes.length, mode), bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(parts));
}

module.exports = { tgz };
