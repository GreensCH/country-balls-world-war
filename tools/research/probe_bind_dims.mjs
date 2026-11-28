import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const dims = new WeakMap(); const bind = new Map(); let unit = 0;
  const o = { activeTexture: P.activeTexture, bindTexture: P.bindTexture, texStorage2D: P.texStorage2D, drawElements: P.drawElements, useProgram: P.useProgram, getUniformLocation: P.getUniformLocation };
  let prog = null; const locNames = new Map();
  P.activeTexture = function(u){ unit = u - this.TEXTURE0; return o.activeTexture.apply(this,arguments); };
  P.bindTexture = function(t, tex){ bind.set(unit, tex); return o.bindTexture.apply(this,arguments); };
  P.texStorage2D = function(t,l,f,w,h){ const tex = bind.get(unit); if(tex) dims.set(tex,{w,h}); return o.texStorage2D.apply(this,arguments); };
  P.useProgram = function(p){ prog = p; return o.useProgram.apply(this,arguments); };
  P.getUniformLocation = function(p,n){ const loc=o.getUniformLocation.call(this,p,n); if(loc) locNames.set(loc,n); return loc; };
  const logs=[];
  P.drawElements = function(mode,count,type,offset){
    if(count===54 && logs.length<8){
      const gl=this; const mainLoc=o.getUniformLocation.call(this, prog, '_MainTex');
      const mainVal = mainLoc ? this.getUniform(prog, mainLoc) : 'no-loc';
      const texDims=[]; for(let u=0;u<3;u++){ this.activeTexture(this.TEXTURE0+u); const t=this.getParameter(this.TEXTURE_BINDING_2D); texDims.push(t?dims.get(t)||'?':null); }
      logs.push({ mainVal, texDims });
    }
    return o.drawElements.apply(this,arguments);
  };
  window.__bindlog = logs;
})();`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
console.log(JSON.stringify(await p.evaluate(() => window.__bindlog), null, 2).slice(0, 3000));
await b.close();
