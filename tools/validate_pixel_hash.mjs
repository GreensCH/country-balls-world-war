/*
 * Prove that the per-frame WebGL fingerprint equals the visible picture.
 *
 *   node tools/validate_pixel_hash.mjs
 *
 * Takes one frame, computes the in-page readPixels fingerprint, saves the same
 * frame as PNG, recomputes the fingerprint over the PNG (rows flipped, because
 * WebGL reads bottom-up) and asserts both are equal. This is the sanity check
 * behind the "every frame hashed" methodology.
 */
import { openGame } from "./lib_frames.mjs";
import { PNG } from "pngjs";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";

function fingerprint(bytes, width, height, flip) {
  let hash = 0x811c9dc5;
  let sum = 0;
  let nonZero = 0;
  const rowBytes = width * 4;
  const rowOrder = flip ? Array.from({ length: height }, (_, y) => height - 1 - y) : Array.from({ length: height }, (_, y) => y);
  for (const row of rowOrder) {
    const start = row * rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const b = bytes[start + i];
      const index = row * rowBytes + i;
      hash ^= b;
      hash = Math.imul(hash, 0x01000193);
      if (b) nonZero++;
      sum = (sum + b * (index & 255)) >>> 0;
    }
  }
  return `${(hash >>> 0).toString(16).padStart(8, "0")}-${sum.toString(16).padStart(8, "0")}-${nonZero.toString(16)}`;
}

mkdirSync("reports", { recursive: true });
const session = await openGame(process.argv[2] || "http://127.0.0.1:8788/game/index.html");
await session.pump(200);
const frame = await session.page.evaluate(() => {
  const result = window.__cg.pumpHashed(1);
  return result.hashes[0];
});
await session.shot("reports/pixel-hash-check.png");
await session.close();

const png = PNG.sync.read(readFileSync("reports/pixel-hash-check.png"));
const fromPng = fingerprint(png.data, png.width, png.height, true);
const rawPng = fingerprint(png.data, png.width, png.height, false);
console.log("readPixels fingerprint:", frame.hash);
console.log("PNG (flipped)         :", fromPng);
console.log("PNG (as stored)       :", rawPng);
if (fromPng !== frame.hash) {
  console.error("MISMATCH — framebuffer read does not match the visible frame");
  process.exit(1);
}
console.log("OK — framebuffer fingerprint equals the rendered picture");
