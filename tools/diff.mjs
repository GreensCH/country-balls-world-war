/*
 * Pixel comparison for deterministic frame sets.
 *
 *   node tools/diff.mjs <dirA> <dirB> [outDir] [--json]
 *
 * Emits one line per frame, optional diff heatmaps, report.json.
 * Exits 0 only when every frame is pixel-identical.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { basename, join } from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import { createHash } from "node:crypto";

export function comparePngBuffers(aBuf, bBuf) {
  const A = PNG.sync.read(aBuf);
  const B = PNG.sync.read(bBuf);
  if (A.width !== B.width || A.height !== B.height) {
    throw new Error(`frame size mismatch: ${A.width}x${A.height} vs ${B.width}x${B.height}`);
  }
  const n = A.width * A.height;
  let diffPx = 0;
  let sumAbs = 0;
  let sumSq = 0;
  let maxDelta = 0;
  for (let i = 0; i < n * 4; i += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) {
      const v = Math.abs(A.data[i + c] - B.data[i + c]);
      d += v;
      sumAbs += v;
      sumSq += v * v;
      if (v > maxDelta) maxDelta = v;
    }
    if (d > 0) diffPx++;
  }
  const mse = sumSq / (n * 3);
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
  const mad = sumAbs / (n * 3);
  const heat = new PNG({ width: A.width, height: A.height });
  const pixelmatchCount = pixelmatch(A.data, B.data, heat.data, A.width, A.height, {
    threshold: 0.1,
    includeAA: true,
    alpha: 0.35,
    diffColor: [255, 0, 128],
  });
  return {
    width: A.width,
    height: A.height,
    totalPixels: n,
    diffPixels: diffPx,
    diffPercent: (diffPx / n) * 100,
    maxDelta,
    meanAbsDelta: mad,
    psnr,
    mse,
    pixelmatch: pixelmatchCount,
    heatPng: diffPx > 0 ? PNG.sync.write(heat) : null,
  };
}

export function compareDirectories(dirA, dirB, outDir) {
  const frames = readdirSync(dirA)
    .filter((f) => f.endsWith(".png") && existsSync(join(dirB, f)))
    .sort();
  if (!frames.length) throw new Error(`no matching PNG frames in ${dirA} / ${dirB}`);
  if (outDir) mkdirSync(outDir, { recursive: true });
  const results = [];
  for (const frame of frames) {
    const a = readFileSync(join(dirA, frame));
    const b = readFileSync(join(dirB, frame));
    const r = comparePngBuffers(a, b);
    const row = {
      frame: basename(frame),
      identical: r.diffPixels === 0,
      diffPixels: r.diffPixels,
      diffPercent: Number(r.diffPercent.toFixed(4)),
      maxDelta: r.maxDelta,
      meanAbsDelta: Number(r.meanAbsDelta.toFixed(6)),
      psnr: r.psnr === Infinity ? "inf" : Number(r.psnr.toFixed(3)),
      pixelmatch: r.pixelmatch,
      sha256A: sha256(a),
      sha256B: sha256(b),
      bytesA: a.length,
      bytesB: b.length,
    };
    results.push(row);
    if (outDir && r.heatPng) writeFileSync(join(outDir, `diff_${frame}`), r.heatPng);
  }
  const report = {
    dirA,
    dirB,
    frames: results,
    allIdentical: results.every((r) => r.identical),
    identicalFrames: results.filter((r) => r.identical).length,
    totalFrames: results.length,
  };
  if (outDir) writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  return report;
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

const isMain = process.argv[1] && process.argv[1].endsWith("diff.mjs");
if (isMain) {
  const [dirA, dirB, outDir] = process.argv.slice(2);
  if (!dirA || !dirB) {
    console.error("usage: node tools/diff.mjs <dirA> <dirB> [outDir]");
    process.exit(2);
  }
  const report = compareDirectories(dirA, dirB, outDir);
  for (const r of report.frames) {
    console.log(
      `${r.identical ? "PASS" : "FAIL"} ${r.frame} diffPx=${r.diffPixels} (${r.diffPercent}%) ` +
        `maxΔ=${r.maxDelta} MAD=${r.meanAbsDelta} PSNR=${r.psnr}`
    );
  }
  console.log(
    `\n${report.allIdentical ? "ALL FRAMES PIXEL-IDENTICAL" : "FRAME MISMATCH"} — ` +
      `${report.identicalFrames}/${report.totalFrames} identical`
  );
  process.exit(report.allIdentical ? 0 : 1);
}
