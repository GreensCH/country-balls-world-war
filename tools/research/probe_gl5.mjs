import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
import { writeFileSync } from "node:fs";

const GL_HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const idMap = new WeakMap(); let nextId = 1;
  const bufRefs = new Map(), texRefs = new Map(), texMeta = new Map(), targetOf = new Map();
  let arrayBuffer = null, elementBuffer = null, currentUnit = 0;
  const bindings = new Map(); // unit -> tex object
  const attribs = new Map();
  let capturing = false; const draws = [];
  const orig = { bindBuffer: P.bindBuffer, vertexAttribPointer: P.vertexAttribPointer, drawElements: P.drawElements, drawArrays: P.drawArrays,
    bindTexture: P.bindTexture, activeTexture: P.activeTexture, texImage2D: P.texImage2D };
  function ref(obj) { if (!obj) return null; let id = idMap.get(obj); if (!id) { id = nextId++; idMap.set(obj, id); } return id; }
  function bufRef(buf) { const id = ref(buf); if (id) bufRefs.set(id, buf); return id; }
  P.bindBuffer = function (target, buf) {
    if (buf) targetOf.set(buf, target);
    if (target === this.ARRAY_BUFFER) arrayBuffer = buf;
    if (target === this.ELEMENT_ARRAY_BUFFER) elementBuffer = buf;
    return orig.bindBuffer.apply(this, arguments);
  };
  P.bindTexture = function (target, tex) { bindings.set(currentUnit, tex); return orig.bindTexture.apply(this, arguments); };
  P.activeTexture = function (unit) { currentUnit = unit - this.TEXTURE0; return orig.activeTexture.apply(this, arguments); };
  P.texImage2D = function (...a) {
    try {
      const tex = bindings.get(currentUnit);
      if (tex && a.length >= 9) {
        const w = a[3], h = a[4];
        if (w && h && !texMeta.has(ref(tex))) texMeta.set(ref(tex), { w, h, ifmt: a[2], fmt: a[6], type: a[7] });
      }
    } catch (e) {}
    return orig.texImage2D.apply(this, arguments);
  };
  P.vertexAttribPointer = function (index, size, type, normalized, stride, offset) {
    attribs.set(index, { buffer: bufRef(arrayBuffer), size, type, normalized, stride, offset });
    return orig.vertexAttribPointer.apply(this, arguments);
  };
  function snap(kind, mode, count, extra) {
    if (!capturing) return;
    const tex = [];
    for (const [unit, t] of bindings) if (t) tex.push({ unit, id: ref(t), meta: texMeta.get(ref(t)) || null });
    draws.push({ kind, mode, count, ...extra, attrs: [...attribs.entries()].map(([i, a]) => ({ index: i, ...a })), element: bufRef(elementBuffer), textures: tex,
      viewport: (() => { try { return Array.from(this.getParameter(this.VIEWPORT)); } catch (e) { return null; } })(),
      blend: (() => { try { return [this.isEnabled(this.BLEND), this.getParameter(this.BLEND_SRC_RGB), this.getParameter(this.BLEND_DST_RGB)]; } catch (e) { return null; } })(),
    });
  }
  P.drawElements = function (mode, count, type, offset) { snap.call(this, 'elements', mode, count, { offset }); return orig.drawElements.apply(this, arguments); };
  P.drawArrays = function (mode, first, count) { snap.call(this, 'arrays', mode, count, { first }); return orig.drawArrays.apply(this, arguments); };
  window.__gl = {
    start() { capturing = true; draws.length = 0; },
    stop() { capturing = false; return { draws, texMeta: [...texMeta.entries()] }; },
    readBufs(ids) {
      const gl = window.__glCtx;
      return ids.map(id => {
        const buf = bufRefs.get(id); if (!buf) return null;
        const target = targetOf.get(buf) || gl.ARRAY_BUFFER;
        gl.bindBuffer(target, buf);
        const size = gl.getBufferParameter(target, gl.BUFFER_SIZE);
        const out = new Uint8Array(size);
        gl.getBufferSubData(target, 0, out);
        return { id, target, bytes: size, data: Array.from(out) };
      });
    },
    ctx(gl) { window.__glCtx = gl; },
  };
})();`;

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT);
await ctx.addInitScript(GL_HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => { const gl = document.getElementById("unity-canvas").getContext("webgl2"); window.__gl.ctx(gl); window.__cg.pump(44); });
const result = await p.evaluate(() => { window.__gl.start(); window.__cg.pump(1); return window.__gl.stop(); });
console.log("draws", result.draws.length, "textures", result.texMeta.length);
const want = new Set();
const uniq = new Map();
for (const d of result.draws) if (d.count > 1200) uniq.set(d.count, d);
for (const d of uniq.values()) {
  for (const a of d.attrs) if (a.buffer) want.add(a.buffer);
  if (d.element) want.add(d.element);
}
const bufs = await p.evaluate((ids) => window.__gl.readBufs(ids), [...want]);
writeFileSync("/tmp/gl-draws.json", JSON.stringify({ ...result, buffers: bufs }));
console.log("unique large draws", uniq.size, "buffers dumped", bufs.filter(Boolean).length);
const big = result.draws.map((d,i)=>({i,...d})).sort((a,b)=>b.count-a.count).slice(0,10);
console.log(big.map(d=>({ i:d.i, count:d.count, attrs:d.attrs.map(a=>[a.size,a.type,a.buffer]), textures:(d.textures||[]).map(t=>[t.unit,t.id,t.meta]), blend:d.blend })));
await b.close();
