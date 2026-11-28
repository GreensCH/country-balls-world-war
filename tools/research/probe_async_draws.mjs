import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
const src = (await import("node:fs")).readFileSync("tools/research/capture_frame.mjs","utf8");
const HOOK = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/)[1];
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(44));
await p.evaluate(() => { window.__cap.start(); window.__cg.pump(1); });
const counts = [];
for (let i=0;i<5;i++) {
  await p.waitForTimeout(50);
  counts.push(await p.evaluate(() => { const a = window.__cap.listAssets(); return a.draws.length; }));
}
await p.evaluate(() => window.__cap.stop());
console.log('draw counts over real waits:', counts);
await b.close();
