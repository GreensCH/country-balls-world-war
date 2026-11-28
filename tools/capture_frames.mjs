/*
 * Capture a deterministic frame sequence from a URL.
 *
 *   node tools/capture_frames.mjs <url> <outDir>
 *
 * Also exports captureScenario(url, outDir) for tools/verify.mjs.
 *
 * Output:
 *   <outDir>/<shot>.png      canvas-only frames (960x600)
 *   <outDir>/timeline.json   frame index, sha256, environment, console log
 */
import { openGame } from "./lib_frames.mjs";
import { SCENARIO } from "./scenarios.mjs";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function captureScenario(url, outDir, { quiet = false } = {}) {
  mkdirSync(outDir, { recursive: true });
  const started = Date.now();
  const session = await openGame(url, { outDir });
  const env = await session.page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    const ext = gl && gl.getExtension("WEBGL_debug_renderer_info");
    return {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      devicePixelRatio: window.devicePixelRatio,
      renderer: gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.VERSION)) : "no-webgl2",
    };
  });

  const shots = [];
  const hashes = [];
  let frame = 0;

  async function takeShot(name, note) {
    const file = join(outDir, `${name}.png`);
    await session.shot(file);
    const png = readFileSync(file);
    const hash = createHash("sha256").update(png).digest("hex");
    shots.push({ name, note: note || "", frame, file: `${name}.png`, sha256: hash, bytes: png.length });
    if (!quiet) console.log(`  ${name.padEnd(20)} frame=${String(frame).padStart(5)} sha256=${hash.slice(0, 16)}`);
  }

  for (const step of SCENARIO) {
    if (step.move) await session.move(step.move[0], step.move[1]);
    if (step.click) await session.click(step.click[0], step.click[1]);
    if (step.drag) {
      const [[x0, y0], [x1, y1]] = step.drag;
      await session.page.mouse.move(x0, y0);
      await session.page.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await session.page.mouse.move(x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10);
      }
      await session.page.mouse.up();
    }
    if (step.pump) {
      // Pump in chunks: keeps every CDP call short (and the renderer
      // responsive) even on long steps such as the 1,800-frame late game.
      let remaining = step.pump;
      while (remaining > 0) {
        const chunk = Math.min(300, remaining);
        const result = await session.pumpHashed(chunk);
        if (result && result.err) throw new Error(`pump error at frame ${frame + 1}: ${result.err}`);
        result.hashes.forEach((h) => hashes.push({ frame: hashes.length + 1, hash: h.hash, nonZero: h.nonZero }));
        remaining -= chunk;
        if (!quiet && step.pump >= 600 && hashes.length % 600 < 300) {
          console.log(`    … ${hashes.length} frames`);
        }
      }
      frame += step.pump;
    }
    if (step.shot) await takeShot(step.shot, step.note);
  }

  const timeline = {
    url,
    ...env,
    viewport: { width: 960, height: 600 },
    frameStepMs: 1000 / 60,
    totalFrames: frame,
    capturedAt: new Date().toISOString(),
    elapsedMs: Date.now() - started,
    shots,
    console: session.logs,
  };
  writeFileSync(join(outDir, "timeline.json"), JSON.stringify(timeline, null, 2));
  writeFileSync(
    join(outDir, "hashes.json"),
    JSON.stringify({ totalFrames: frame, hashes }, null, 0)
  );
  await session.close();
  if (!quiet) console.log(`\n${shots.length} frames in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${outDir}`);
  return timeline;
}

const isMain = process.argv[1] && process.argv[1].endsWith("capture_frames.mjs");
if (isMain) {
  const url = process.argv[2];
  const outDir = process.argv[3];
  if (!url || !outDir) {
    console.error("usage: node tools/capture_frames.mjs <url> <outDir>");
    process.exit(2);
  }
  await captureScenario(url, outDir);
}
