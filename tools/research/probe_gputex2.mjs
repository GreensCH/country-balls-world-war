import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { PNG } from "pngjs";
import { writeFileSync, mkdirSync } from "node:fs";
const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const dims = new WeakMap(); let unit = 0; let program = null;
  const locName = new Map(); let o2w = null;
  const o = { activeTexture: P.activeTexture, bindTexture: P.bindTexture, texStorage2D: P.texStorage2D,
    useProgram: P.useProgram, getUniformLocation: P.getUniformLocation, uniformMatrix4fv: P.uniformMatrix4fv, drawElements: P.drawElements };
  P.activeTexture = function(u){ unit = u - this.TEXTURE0; return o.activeTexture.apply(this,arguments); };
  P.bindTexture = function(t, tex){ window.__bound = window.__bound || new Map(); window.__bound.set(unit, tex); return o.bindTexture.apply(this,arguments); };
  P.texStorage2D = function(t,l,f,w,h){ const tex=(window.__bound||new Map()).get(unit); if(tex) dims.set(tex,{w,h}); return o.texStorage2D.apply(this,arguments); };
  P.useProgram = function(p){ program = p; return o.useProgram.apply(this,arguments); };
  P.getUniformLocation = function(p,n){ const loc=o.getUniformLocation.call(this,p,n); if(loc) locName.set(loc,n); return loc; };
  P.uniformMatrix4fv = function(loc,tr,v){ const n=locName.get(loc); if(n && n.indexOf('ObjectToWorld')>=0) o2w=Array.from(v); return o.uniformMatrix4fv.apply(this,arguments); };
  window.__grabs = [];
  P.drawElements = function(mode,count,type,offset){
    if(count===54 && window.__grabs.length<24){
      const gl = document.getElementById('unity-canvas').getContext('webgl2');
      try {
        gl.activeTexture(gl.TEXTURE0);
        const tex = gl.getParameter(gl.TEXTURE_BINDING_2D);
        const d = tex ? dims.get(tex) : null;
        const entry = { t: o2w ? [o2w[12],o2w[13]] : null, w: d && d.w, h: d && d.h };
        if(tex && d){
          const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE){
            const px=new Uint8Array(d.w*d.h*4); gl.readPixels(0,0,d.w,d.h,gl.RGBA,gl.UNSIGNED_BYTE,px);
            let s=''; const CH=0x8000; for(let i=0;i<px.length;i+=CH) s+=String.fromCharCode.apply(null,px.subarray(i,i+CH));
            entry.b64=btoa(s);
          } else entry.err='fb';
          gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.deleteFramebuffer(fb);
        }
        window.__grabs.push(entry);
      } catch(e){ window.__grabs.push({ err:String(e) }); }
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
const grabs = await p.evaluate(() => window.__grabs.map(g => ({ t:g.t, w:g.w, h:g.h, err:g.err, b64:g.b64 ? g.b64.slice(0,40)+'...' : null })));
console.log(grabs);
const full = await p.evaluate(() => window.__grabs.filter(g=>g.b64).map(g=>({t:g.t,w:g.w,h:g.h,b64:g.b64})));
mkdirSync('/tmp/gputex',{recursive:true});
full.forEach((g,i)=>{ const raw=Buffer.from(g.b64,'base64'); const png=new PNG({width:g.w,height:g.h}); for(let y=0;y<g.h;y++)for(let x=0;x<g.w;x++){const si=((g.h-1-y)*g.w+x)*4, di=(y*g.w+x)*4; png.data[di]=raw[si];png.data[di+1]=raw[si+1];png.data[di+2]=raw[si+2];png.data[di+3]=raw[si+3];} writeFileSync(`/tmp/gputex/t${i}_${g.t?g.t[0].toFixed(2)+'_'+g.t[1].toFixed(2):'na'}.png`, PNG.sync.write(png)); });
await b.close();
