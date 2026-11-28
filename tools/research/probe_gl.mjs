import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";

const GL_HOOK = `(() => {
  window.__glLog = [];
  const P = WebGL2RenderingContext.prototype;
  const origDrawElements = P.drawElements, origDrawArrays = P.drawArrays;
  let currentFrame = 0;
  window.__glFrame = () => currentFrame;
  window.__glNextFrame = () => { currentFrame++; };
  function logDraw(kind, mode, count, extra) {
    const gl = this;
    // sample bound textures
    const tex = [];
    for (let u = 0; u < 4; u++) {
      const t = gl.getParameter(gl.TEXTURE_BINDING_2D + 0); // not per unit; skip
    }
    const prog = gl.getParameter(gl.CURRENT_PROGRAM);
    window.__glLog.push({ frame: currentFrame, kind, mode, count, ...extra });
  }
  P.drawElements = function (mode, count, type, offset) {
    logDraw.call(this, 'elements', mode, count, { offset });
    return origDrawElements.apply(this, arguments);
  };
  P.drawArrays = function (mode, first, count) {
    logDraw.call(this, 'arrays', mode, count, { first });
    return origDrawArrays.apply(this, arguments);
  };
})();`;

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT);
await ctx.addInitScript(GL_HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(45));
const res = await p.evaluate(() => {
  const log = window.__glLog.filter(x => x.frame === window.__glFrame());
  const byKind = {};
  for (const x of log) byKind[x.kind] = (byKind[x.kind] || 0) + 1;
  const top = [...log].sort((a,b)=>b.count-a.count).slice(0, 15);
  return { total: log.length, byKind, top, frames: window.__glFrame() };
});
console.log(JSON.stringify(res, null, 2));
await b.close();
