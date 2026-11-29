import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { readFileSync } from "node:fs";
const src = readFileSync("tools/research/capture_frame.mjs", "utf8");
const HOOK = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/)[1];
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
await p.locator("#unity-canvas").screenshot({ path: "/tmp/terr-before.png" });
await p.mouse.click(370, 300);   // Brazil territory (no ball)
await p.evaluate(() => window.__cg.pump(20));
await p.locator("#unity-canvas").screenshot({ path: "/tmp/terr-after.png" });
await b.close();
