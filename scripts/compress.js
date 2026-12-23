"use strict";

/**
 * Makes a Brotli copy of the map data and the built code, in dist/compressed.
 * A visit to the map then downloads about 4 MB in place of 35 MB.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { promisify } = require("util");

const ROOT = path.dirname(__dirname);
const OUT = path.join(ROOT, "dist", "compressed");
const brotli = promisify(zlib.brotliCompress);

async function compressFolder(from, to) {
  fs.mkdirSync(path.join(OUT, to), { recursive: true });
  const names = fs.readdirSync(from).filter((name) => /\.(geojson|js|css)$/.test(name));
  return Promise.all(
    names.map(async (name) => {
      const source = fs.readFileSync(path.join(from, name));
      const packed = await brotli(source, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: source.length },
      });
      fs.writeFileSync(path.join(OUT, to, `${name}.br`), packed);
      return [source.length, packed.length];
    })
  );
}

(async () => {
  const sizes = [
    ...(await compressFolder(path.join(ROOT, "public", "data"), "data")),
    ...(await compressFolder(path.join(ROOT, "dist", "assets"), "assets")),
  ];
  const mb = (i) => (sizes.reduce((sum, size) => sum + size[i], 0) / 1e6).toFixed(1);
  console.log(`Compressed ${sizes.length} files from ${mb(0)} MB to ${mb(1)} MB`);
})();
