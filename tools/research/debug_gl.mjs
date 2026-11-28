import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  window.__draws = 0; window.__cap = false; window.__capDraws = 0;
  const d = P.drawElements;
  P.drawElements = function (...a) { window.__draws++; if (window.__cap) window.__capDraws++; return d.apply(this, a); };
  const da = P.drawArrays;
  P.drawArrays = function (...a) { window.__draws++; if (window.__cap) window.__capDraws++; return da.apply(this, a); };
  window.__start = () => { window.__cap = true; window.__capDraws = 0; };
  window.__stop = () => { window.__cap = false; return window.__capDraws; };
})();`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
for (let i = 0; i < 3; i++) {
  const r = await p.evaluate(() => {
    const before = { pending: window.__cg.pending(), draws: window.__draws };
    window.__start();
    const pump = window.__cg.pump(1);
    const cap = window.__stop();
    return { before, pump, cap, draws: window.__draws, pendingAfter: window.__cg.pending() };
  });
  console.log(JSON.stringify(r));
}
await b.close();
