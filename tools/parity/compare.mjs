import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const [refPath, oursPath, outPath] = process.argv.slice(2);
if (!refPath || !oursPath) { console.error("usage: compare.mjs ref.png ours.png [diff.png]"); process.exit(2); }
const A = PNG.sync.read(readFileSync(refPath));
const B = PNG.sync.read(readFileSync(oursPath));
if (A.width !== B.width || A.height !== B.height) { console.error("size mismatch", A.width, A.height, B.width, B.height); process.exit(2); }
let n = 0, s = 0, se = 0;
const out = outPath ? new PNG({ width: A.width, height: A.height }) : null;
for (let i = 0; i < A.data.length; i += 4) {
  let d = 0;
  for (let c = 0; c < 3; c++) { const x = A.data[i + c] - B.data[i + c]; d += Math.abs(x); se += x * x; }
  if (d > 0) n++;
  s += d;
  if (out) {
    const m = Math.min(255, d);
    out.data[i] = m; out.data[i + 1] = 255 - m; out.data[i + 2] = 255 - m; out.data[i + 3] = 255;
  }
}
const px = A.width * A.height;
const mse = se / (px * 3);
const psnr = mse === 0 ? Infinity : 10 * Math.log10(255 * 255 / mse);
const res = { ref: refPath, ours: oursPath, size: `${A.width}x${A.height}`, diffPct: +(n / px * 100).toFixed(2), mad: +(s / (px * 3)).toFixed(2), psnr: +psnr.toFixed(2) };
console.log(JSON.stringify(res));
if (out) { writeFileSync(outPath, PNG.sync.write(out)); console.log("diff ->", outPath); }
