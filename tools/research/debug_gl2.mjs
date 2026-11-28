import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const c = { buf: 0, bind: 0, ptr: 0, draw: 0, inst: 0, err: [] };
  const ob = P.bufferData, obi = P.bindBuffer, ov = P.vertexAttribPointer, od = P.drawElements, oa = P.drawArrays, oi = P.drawElementsInstanced;
  P.bufferData = function (...a) { c.buf++; try { return ob.apply(this, a); } catch (e) { c.err.push('buf:'+e.message); throw e; } };
  P.bindBuffer = function (...a) { c.bind++; try { return obi.apply(this, a); } catch (e) { c.err.push('bind:'+e.message); throw e; } };
  P.vertexAttribPointer = function (...a) { c.ptr++; try { return ov.apply(this, a); } catch (e) { c.err.push('ptr:'+e.message); throw e; } };
  P.drawElements = function (...a) { c.draw++; return od.apply(this, a); };
  P.drawArrays = function (...a) { c.draw++; return oa.apply(this, a); };
  P.drawElementsInstanced = function (...a) { c.inst++; return oi.apply(this, a); };
  window.__c = c;
})();`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
p.on("pageerror", e => console.log("PAGEERR", e.message.slice(0,200)));
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
for (let k = 0; k < 3; k++) {
  const r = await p.evaluate(() => { const before = JSON.stringify(window.__c); window.__cg.pump(1); return { before, after: JSON.stringify(window.__c), pending: window.__cg.pending() }; });
  console.log(r);
}
await b.close();
