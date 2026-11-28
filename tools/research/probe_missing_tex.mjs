import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const idMap = new WeakMap(); let next = 1; const ids = new Map();
  const logs = new Map(); const bind = new Map(); let unit = 0;
  const o = { bindTexture: P.bindTexture, activeTexture: P.activeTexture, texStorage2D: P.texStorage2D, texImage2D: P.texImage2D, texSubImage2D: P.texSubImage2D, compressedTexImage2D: P.compressedTexImage2D, compressedTexSubImage2D: P.compressedTexSubImage2D };
  function idOf(t){ if(!t) return null; let id=idMap.get(t); if(!id){id=next++;idMap.set(t,id);ids.set(id,t);} return id; }
  let cur = null;
  P.activeTexture = function(u){ unit=u-this.TEXTURE0; return o.activeTexture.apply(this,arguments); };
  P.bindTexture = function(t, tex){ const id=idOf(tex); bind.set(unit,id); cur=id; return o.bindTexture.apply(this,arguments); };
  function log(id, kind, info){ if(!id) return; const arr=logs.get(id)||[]; arr.push({kind, ...info}); logs.set(id, arr); }
  P.texStorage2D = function(t,l,f,w,h){ log(cur,'storage',{w,h,f}); return o.texStorage2D.apply(this,arguments); };
  P.texImage2D = function(...a){ log(cur,'image',{args:a.map(x=>x&&x.constructor?x.constructor.name:typeof x), len:a.length, w:a[3],h:a[4],ifmt:a[2]}); return o.texImage2D.apply(this,arguments); };
  P.texSubImage2D = function(...a){ log(cur,'sub',{args:a.map(x=>x&&x.constructor?x.constructor.name:typeof x), len:a.length, w:a[4],h:a[5],fmt:a[6],type:a[7], srcLen:a[8]&&a[8].byteLength, off:a[9]}); return o.texSubImage2D.apply(this,arguments); };
  P.compressedTexImage2D = function(...a){ log(cur,'cimage',{f:a[2],w:a[3],h:a[4],len:a[6]&&a[6].byteLength}); return o.compressedTexImage2D.apply(this,arguments); };
  P.compressedTexSubImage2D = function(...a){ log(cur,'csub',{f:a[6],w:a[4],h:a[5],len:a[7]&&a[7].byteLength}); return o.compressedTexSubImage2D.apply(this,arguments); };
  window.__texlog = { logs, ids };
})();`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
const out = await p.evaluate(() => {
  const res = {};
  for (const id of [358,359,363,381]) res[id] = window.__texlog.logs.get(id) || [];
  return res;
});
for (const [id, logs] of Object.entries(out)) {
  console.log('texture', id, JSON.stringify(logs).slice(0, 800));
}
await b.close();
