import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
import { PNG } from "pngjs";
import { writeFileSync, mkdirSync } from "node:fs";

const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const idMap = new WeakMap(); let next = 1;
  const texMeta = new Map(), texRefs = new Map(), bindings = new Map();
  let unit = 0, cap = false; const draws = [];
  const orig = { bindTexture: P.bindTexture, activeTexture: P.activeTexture, texStorage2D: P.texStorage2D, texImage2D: P.texImage2D, texSubImage2D: P.texSubImage2D, drawElements: P.drawElements, bindBuffer: P.bindBuffer, vertexAttribPointer: P.vertexAttribPointer, useProgram: P.useProgram };
  let arrayBuffer=null, elementBuffer=null; const attribs=new Map();
  function ref(t){ if(!t) return null; let id=idMap.get(t); if(!id){id=next++;idMap.set(t,id);texRefs.set(id,t);} return id; }
  function setMeta(t,w,h,ifmt,fmt,type){ const id=ref(t); if(!texMeta.has(id)) texMeta.set(id,{w,h,ifmt,fmt,type}); }
  P.bindTexture = function(target, t){ bindings.set(unit, t); return orig.bindTexture.apply(this, arguments); };
  P.activeTexture = function(u){ unit = u - this.TEXTURE0; return orig.activeTexture.apply(this, arguments); };
  P.texStorage2D = function(target, levels, ifmt, w, h){ setMeta(bindings.get(unit), w, h, ifmt, null, null); return orig.texStorage2D.apply(this, arguments); };
  P.texImage2D = function(...a){ try { if (a.length >= 9) setMeta(bindings.get(unit), a[3], a[4], a[2], a[6], a[7]); } catch(e){} return orig.texImage2D.apply(this, arguments); };
  P.texSubImage2D = function(...a){ try { const t=bindings.get(unit); if(t && !texMeta.has(ref(t)) && a.length>=7) setMeta(t, a[4], a[5], null,null,null); } catch(e){} return orig.texSubImage2D.apply(this, arguments); };
  P.bindBuffer = function(target, b){ if(target===this.ARRAY_BUFFER) arrayBuffer=b; if(target===this.ELEMENT_ARRAY_BUFFER) elementBuffer=b; return orig.bindBuffer.apply(this, arguments); };
  P.vertexAttribPointer = function(index, size, type, norm, stride, offset){ attribs.set(index,{size,type,stride,offset}); return orig.vertexAttribPointer.apply(this, arguments); };
  function snap(kind, mode, count, extra){ if(!cap) return; const tex=[]; for(const [u,t] of bindings) if(t) tex.push({unit:u,id:ref(t),meta:texMeta.get(ref(t))||null}); draws.push({kind,mode,count,...extra,tex}); }
  P.drawElements = function(mode,count,type,offset){ snap('elements',mode,count,{offset}); return orig.drawElements.apply(this, arguments); };
  window.__tex = {
    start(){ cap=true; draws.length=0; },
    stop(){ cap=false; return { draws, meta:[...texMeta.entries()] }; },
    read(id){
      const gl = window.__glCtx; const tex = texRefs.get(id); const m = texMeta.get(id);
      if(!tex||!m) return null;
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const buf = new Uint8Array(m.w*m.h*4); gl.readPixels(0,0,m.w,m.h,gl.RGBA,gl.UNSIGNED_BYTE,buf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
      return { id, w:m.w, h:m.h, data:Array.from(buf) };
    },
    ctx(gl){ window.__glCtx = gl; },
  };
})();`;

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => { const gl = document.getElementById("unity-canvas").getContext("webgl2"); window.__tex.ctx(gl); window.__cg.pump(44); });
const res = await p.evaluate(() => { window.__tex.start(); window.__cg.pump(1); return window.__tex.stop(); });
const metas = res.meta.filter(([,m]) => m && m.w >= 256);
console.log('textures >=256:', metas.map(([id,m]) => `${id}:${m.w}x${m.h}`).join(' '));
console.log('draws', res.draws.length);
const big = res.draws.map((d,i)=>({i,...d})).filter(d => (d.tex||[]).some(t => t.meta && t.meta.w >= 256)).slice(0, 12);
console.log(big.map(d => ({ i:d.i, count:d.count, tex:(d.tex||[]).map(t=>`${t.unit}:${t.id}:${t.meta?.w}x${t.meta?.h}`) })));
mkdirSync('/tmp/tex', { recursive: true });
for (const [id, m] of metas) {
  if (m.w * m.h > 4e6) continue;
  const t = await p.evaluate((id) => window.__tex.read(id), id);
  if (!t) { console.log('read fail', id); continue; }
  const png = new PNG({ width: t.w, height: t.h });
  // WebGL readPixels is bottom-up; flip
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const si = ((t.h - 1 - y) * t.w + x) * 4, di = (y * t.w + x) * 4;
    png.data[di] = t.data[si]; png.data[di+1] = t.data[si+1]; png.data[di+2] = t.data[si+2]; png.data[di+3] = 255;
  }
  writeFileSync(`/tmp/tex/tex-${id}-${t.w}x${t.h}.png`, PNG.sync.write(png));
  console.log('saved', id, t.w, t.h);
}
await b.close();
