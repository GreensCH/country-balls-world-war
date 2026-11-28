import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { INIT_SCRIPT } from "../lib_frames.mjs";
const src = readFileSync("tools/research/capture_frame.mjs", "utf8");
const HOOK = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/)[1];
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
await p.mouse.click(425, 483);
await p.evaluate(() => window.__cg.pump(45));
await p.mouse.click(480, 551);
let t = 0;
for (const target of [60, 300, 600, 900]) {
  await p.evaluate((n) => window.__cg.pump(n), target - t);
  t = target;
  await p.locator("#unity-canvas").screenshot({ path: `reports/parity/ref/play_${String(target).padStart(4,"0")}.png` });
  console.log("shot", target);
}
await b.close();
