import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { PNG } from "pngjs";
import { writeFileSync } from "node:fs";

const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const dims = new WeakMap(), texIds = new WeakMap(); let nextId = 1; let unit = 0;
  let program = null; const locName = new Map();
  let o2w = null;
  const o = { activeTexture: P.activeTexture, bindTexture: P.bindTexture, texStorage2D: P.texStorage2D,
    useProgram: P.useProgram, getUniformLocation: P.getUniformLocation, uniformMatrix4fv: P.uniformMatrix4fv,
    drawElements: P.drawElements };
  P.activeTexture = function(u){ unit = u - this.TEXTURE0; return o.activeTexture.apply(this,arguments); };
  P.bindTexture = function(t, tex){ window.__bound = window.__bound || new Map(); window.__bound.set(unit, tex); return o.bindTexture.apply(this,arguments); };
  P.texStorage2D = function(t,l,f,w,h){ const tex=(window.__bound||new Map()).get(unit); if(tex) dims.set(tex,{w,h}); return o.texStorage2D.apply(this,arguments); };
  P.useProgram = function(p){ program = p; return o.useProgram.apply(this,arguments); };
  P.getUniformLocation = function(p,n){ const loc=o.getUniformLocation.call(this,p,n); if(loc) locName.set(loc,n); return loc; };
  P.uniformMatrix4fv = function(loc,tr,v){ const n=locName.get(loc); if(n && n.indexOf('ObjectToWorld')>=0) o2w=Array.from(v); return o.uniformMatrix4fv.apply(this,arguments); };
  P.drawElements = function(...a){
    window.__lastO2W = o2w; if(o2w && Math.abs(o2w[12]-5.4587)<0.05 && Math.abs(o2w[13]-2.6975)<0.05 && !window.__grabbed){
      const gl = window.__glCtx || (document.getElementById('unity-canvas') ? document.getElementById('unity-canvas').getContext('webgl2') : null); window.__glCtx = gl; if(!gl){ return o.drawElements.apply(this,arguments); }
      try {
        gl.activeTexture(gl.TEXTURE0);
        const tex = gl.getParameter(gl.TEXTURE_BINDING_2D);
        const d = tex ? dims.get(tex) : null;
        if(tex && d){
          const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
          const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
          if(status === gl.FRAMEBUFFER_COMPLETE){
            const px = new Uint8Array(d.w*d.h*4); gl.readPixels(0,0,d.w,d.h,gl.RGBA,gl.UNSIGNED_BYTE,px);
            let s=''; const CH=0x8000; for(let i=0;i<px.length;i+=CH) s += String.fromCharCode.apply(null, px.subarray(i,i+CH));
            window.__gpuTex = { w:d.w, h:d.h, b64:btoa(s) };
          } else window.__gpuTex = { error:'fb status '+status, w:d.w, h:d.h };
          gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
        } else window.__gpuTex = { error:'no tex/dims' };
      } catch(e){ window.__gpuTex = { error:String(e) }; }
      window.__grabbed = true;
    }
    return o.drawElements.apply(this,arguments);
  };

})();`;

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
const res = await p.evaluate(() => window.__gpuTex || null);
console.log('gpuTex', res ? { w: res.w, h: res.h, error: res.error } : 'none');
if (res && res.b64) {
  const raw = Buffer.from(res.b64, 'base64');
  const png = new PNG({ width: res.w, height: res.h });
  for (let y=0;y<res.h;y++) for (let x=0;x<res.w;x++) {
    const si=((res.h-1-y)*res.w+x)*4, di=(y*res.w+x)*4;
    png.data[di]=raw[si]; png.data[di+1]=raw[si+1]; png.data[di+2]=raw[si+2]; png.data[di+3]=raw[si+3];
  }
  writeFileSync('/tmp/gpu-russia.png', PNG.sync.write(png));
}
await b.close();
