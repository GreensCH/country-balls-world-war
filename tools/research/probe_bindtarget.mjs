import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const counts = {}; window.__bt = counts;
  const o = P.bindTexture;
  P.bindTexture = function(t, tex) { const k = t; counts[k] = (counts[k]||0)+1; return o.apply(this, arguments); };
})();`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
console.log(await p.evaluate(() => window.__bt));
await b.close();
