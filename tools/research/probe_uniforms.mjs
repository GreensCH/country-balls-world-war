import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
import { writeFileSync } from "node:fs";

const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const idMap = new WeakMap(); let nextId = 1;
  const bufRefs = new Map(), targetOf = new Map();
  let arrayBuffer = null, elementBuffer = null, program = null;
  const uniforms = new Map(); const locName = new Map();
  let capturing = false; const draws = [];
  const orig = {
    bindBuffer: P.bindBuffer, vertexAttribPointer: P.vertexAttribPointer, drawElements: P.drawElements,
    useProgram: P.useProgram, getUniformLocation: P.getUniformLocation,
    uniformMatrix4fv: P.uniformMatrix4fv, uniform4fv: P.uniform4fv, uniform1f: P.uniform1f,
    uniform2fv: P.uniform2fv, uniform3fv: P.uniform3fv, uniform1i: P.uniform1i, uniform4f: P.uniform4f,
  };
  function ref(buf){ if(!buf) return null; let id=idMap.get(buf); if(!id){id=nextId++;idMap.set(buf,id);} bufRefs.set(id,buf); return id; }
  P.bindBuffer = function(t,b){ if(b) targetOf.set(b,t); if(t===this.ARRAY_BUFFER) arrayBuffer=b; if(t===this.ELEMENT_ARRAY_BUFFER) elementBuffer=b; return orig.bindBuffer.apply(this,arguments); };
  P.useProgram = function(p){ program = p; return orig.useProgram.apply(this,arguments); };
  P.getUniformLocation = function(p,name){ const loc = orig.getUniformLocation.call(this,p,name); if(loc) locName.set(loc,name); return loc; };
  function set(loc, val){ const name = locName.get(loc); if(!name || !program) return; let m=uniforms.get(program); if(!m){m={};uniforms.set(program,m);} m[name]=val; }
  P.uniformMatrix4fv = function(loc,tr,v){ set(loc, Array.from(v)); return orig.uniformMatrix4fv.apply(this,arguments); };
  P.uniform4fv = function(loc,v){ set(loc, Array.from(v)); return orig.uniform4fv.apply(this,arguments); };
  P.uniform3fv = function(loc,v){ set(loc, Array.from(v)); return orig.uniform3fv.apply(this,arguments); };
  P.uniform2fv = function(loc,v){ set(loc, Array.from(v)); return orig.uniform2fv.apply(this,arguments); };
  P.uniform1f = function(loc,v){ set(loc, [v]); return orig.uniform1f.apply(this,arguments); };
  P.uniform1i = function(loc,v){ set(loc, [v]); return orig.uniform1i.apply(this,arguments); };
  P.uniform4f = function(loc,a,b,c,d){ set(loc, [a,b,c,d]); return orig.uniform4f.apply(this,arguments); };
  P.vertexAttribPointer = function(i,size,type,norm,stride,offset){ window.__attrs = window.__attrs || new Map(); window.__attrs.set(i,{buffer:ref(arrayBuffer),size,type,norm,stride,offset}); return orig.vertexAttribPointer.apply(this,arguments); };
  P.drawElements = function(mode,count,type,offset){
    if(capturing){
      draws.push({ count, mode, attrs: window.__attrs ? [...window.__attrs.entries()].map(([i,a])=>({index:i,...a})) : [], element: ref(elementBuffer), uniforms: uniforms.get(program) || {} });
    }
    return orig.drawElements.apply(this,arguments);
  };
  window.__uni = {
    start(){ capturing = true; draws.length = 0; },
    stop(){ capturing = false; return { draws }; },
    read(ids){
      const gl = window.__glCtx;
      return ids.map(id => { const buf = bufRefs.get(id); if(!buf) return null; const target = targetOf.get(buf) || gl.ARRAY_BUFFER; gl.bindBuffer(target, buf); const size = gl.getBufferParameter(target, gl.BUFFER_SIZE); const out = new Uint8Array(size); gl.getBufferSubData(target,0,out); return { id, bytes:size, data:Array.from(out) }; });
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
await p.evaluate(() => { const gl = document.getElementById("unity-canvas").getContext("webgl2"); window.__uni.ctx(gl); window.__cg.pump(44); });
const res = await p.evaluate(() => { window.__uni.start(); window.__cg.pump(1); return window.__uni.stop(); });
const big = res.draws.filter(d => d.count > 1200);
console.log('draws', res.draws.length, 'big', big.length);
for (const d of big.slice(0, 5)) console.log(d.count, Object.keys(d.uniforms), JSON.stringify(d.uniforms).slice(0, 300));
const want = new Set();
for (const d of big) { for (const a of d.attrs) if (a.buffer) want.add(a.buffer); if (d.element) want.add(d.element); }
const bufs = await p.evaluate((ids) => window.__uni.read(ids), [...want]);
writeFileSync('/tmp/gl-uni.json', JSON.stringify({ draws: big, buffers: bufs.filter(Boolean) }));
console.log('saved', bufs.filter(Boolean).length, 'buffers');
await b.close();
