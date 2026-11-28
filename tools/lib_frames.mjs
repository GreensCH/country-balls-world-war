// Deterministic frame harness for the Unity WebGL build.
// Freezes the game clock, replaces rAF with a manual pump, so a frame index
// maps to exactly one rendered frame regardless of host speed.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export const INIT_SCRIPT = `(() => {
  const FIXED = 1000 / 60;
  let vt = 0, rafId = 1;
  const queue = new Map();
  try { Object.defineProperty(performance, 'now', { configurable: true, value: () => vt }); }
  catch (e) { performance.now = () => vt; }
  // Freeze every other clock the engine might read, so time-based seeds and
  // animations resolve identically in every run.
  const EPOCH = 1735689600000; // 2025-01-01T00:00:00Z
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(EPOCH + vt); else super(...args); }
    static now() { return EPOCH + vt; }
  }
  window.Date = FixedDate;
  let seed = 0x2f6e2b1;
  Math.random = function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  if (window.crypto && crypto.getRandomValues) {
    crypto.getRandomValues = (arr) => { for (let i = 0; i < arr.length; i++) arr[i] = (i * 37 + 11) & 255; return arr; };
  }
  window.requestAnimationFrame = (cb) => { const id = rafId++; queue.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => queue.delete(id);
  function pumpOne() {
    vt += FIXED;
    const batch = Array.from(queue.entries());
    queue.clear();
    for (const [, cb] of batch) { try { cb(vt); } catch (e) { window.__cg.err = String((e && e.stack) || e); } }
  }

  // Read the default framebuffer right after the frame is rendered (same task,
  // before the compositor swaps it) and hash it. Gives a per-frame fingerprint
  // without the cost of PNG encoding.
  function hashFrame() {
    const canvas = document.getElementById('unity-canvas');
    const gl = canvas && canvas.getContext('webgl2');
    if (!gl) return { hash: 'no-gl', nonZero: 0 };
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    let hsh = 0x811c9dc5, nonZero = 0, sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const b = buf[i];
      hsh ^= b; hsh = Math.imul(hsh, 0x01000193);
      if (b) nonZero++;
      sum = (sum + b * (i & 255)) >>> 0;
    }
    return { hash: (hsh >>> 0).toString(16).padStart(8, '0') + '-' + sum.toString(16).padStart(8, '0') + '-' + nonZero.toString(16), nonZero, w, h };
  }

  window.__cg = {
    now: () => vt,
    frame: () => Math.round(vt / FIXED),
    pending: () => queue.size,
    pump(n) {
      for (let i = 0; i < n; i++) pumpOne();
      return { frame: Math.round(vt / FIXED), pending: queue.size, err: window.__cg.err || null };
    },
    // Pump n frames and return one fingerprint per frame.
    pumpHashed(n) {
      const out = [];
      for (let i = 0; i < n; i++) { pumpOne(); out.push(hashFrame()); }
      return { frame: Math.round(vt / FIXED), hashes: out, err: window.__cg.err || null };
    },
    hashFrame,
  };
})();`;

export async function openGame(url, { outDir = null, gl = "swiftshader" } = {}) {
  if (outDir) mkdirSync(resolve(outDir), { recursive: true });
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-gl=angle",
      `--use-angle=${gl}`,
      "--enable-unsafe-swiftshader",
      "--autoplay-policy=no-user-gesture-required",
      "--mute-audio",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--disable-lcd-text",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  await context.addInitScript(INIT_SCRIPT);
  const page = await context.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 180000, polling: 100 });
  // Verification captures the game's own render. Host chrome (fullscreen
  // button, loading card) lives above the canvas and must not enter the frame.
  await page.addStyleTag({ content: "#ui,#loader,#fatal{display:none!important}" });

  const session = {
    browser, page, context, logs,
    async pump(n) { return page.evaluate((k) => window.__cg.pump(k), n); },
    async pumpHashed(n) { return page.evaluate((k) => window.__cg.pumpHashed(k), n); },
    async shot(path) {
      // Canvas-only capture: host chrome, loading overlays and letterboxing are
      // not part of the game's rendered frame.
      await page.locator("#unity-canvas").screenshot({ path });
    },
    async click(x, y) { await page.mouse.click(x, y); },
    async move(x, y) { await page.mouse.move(x, y); },
    async close() { await browser.close(); },
  };
  return session;
}
