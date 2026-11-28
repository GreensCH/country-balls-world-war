import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const kinds = {}; const samples = [];
  const ti = P.texImage2D, ts = P.texSubImage2D, tst = P.texStorage2D;
  function describe(v) { if (v == null) return 'null'; const t = Object.prototype.toString.call(v); if (t === '[object Number]') return 'number:'+v; if (v.constructor) return v.constructor.name + ':' + (v.byteLength ?? v.width ?? v.naturalWidth ?? ''); return t; }
  P.texImage2D = function (...a) { const k='texImage2D/'+a.length; kinds[k]=(kinds[k]||0)+1; if (samples.length<15) samples.push(['ti', a.map(describe)]); return ti.apply(this,a); };
  P.texSubImage2D = function (...a) { const k='texSubImage2D/'+a.length; kinds[k]=(kinds[k]||0)+1; if (samples.length<15) samples.push(['ts', a.map(describe)]); return ts.apply(this,a); };
  P.texStorage2D = function (...a) { const k='texStorage2D'; kinds[k]=(kinds[k]||0)+1; if (samples.length<15) samples.push(['tst', a.map(describe)]); return tst.apply(this,a); };
  window.__texsrc = { kinds, samples };
})();`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
console.log(JSON.stringify(await p.evaluate(() => window.__texsrc), null, 2));
await b.close();
