import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
import { writeFileSync } from "node:fs";

const GL_HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const ids = new WeakMap(); let nextId = 1; const bufRefs = new Map();
  let arrayBuffer = null, elementBuffer = null;
  const targetOf = new Map();
  const attribs = new Map();
  let capturing = false; const draws = [];
  const orig = { bindBuffer: P.bindBuffer, vertexAttribPointer: P.vertexAttribPointer, drawElements: P.drawElements, drawArrays: P.drawArrays };
  function ref(buf) { if (!buf) return null; let id = ids.get(buf); if (!id) { id = nextId++; ids.set(buf, id); bufRefs.set(id, buf); } return id; }
  P.bindBuffer = function (target, buf) {
    if (buf) targetOf.set(buf, target);
    if (target === this.ARRAY_BUFFER) arrayBuffer = buf;
    if (target === this.ELEMENT_ARRAY_BUFFER) elementBuffer = buf;
    return orig.bindBuffer.apply(this, arguments);
  };
  P.vertexAttribPointer = function (index, size, type, normalized, stride, offset) {
    attribs.set(index, { buffer: ref(arrayBuffer), size, type, normalized, stride, offset });
    return orig.vertexAttribPointer.apply(this, arguments);
  };
  function snap(kind, mode, count, extra) {
    if (!capturing) return;
    draws.push({ kind, mode, count, ...extra, attrs: [...attribs.entries()].map(([i, a]) => ({ index: i, ...a })), element: ref(elementBuffer) });
  }
  P.drawElements = function (mode, count, type, offset) { snap('elements', mode, count, { offset }); return orig.drawElements.apply(this, arguments); };
  P.drawArrays = function (mode, first, count) { snap('arrays', mode, count, { first }); return orig.drawArrays.apply(this, arguments); };
  window.__gl = {
    start() { capturing = true; draws.length = 0; },
    stop() { capturing = false; return { draws, bufferIds: [...bufRefs.keys()] }; },
    read(ids) {
      const gl = this.gl;
      return ids.map(id => {
        const buf = bufRefs.get(id);
        if (!buf) return null;
        const target = targetOf.get(buf) || gl.ARRAY_BUFFER;
        gl.bindBuffer(target, buf);
        const size = gl.getBufferParameter(target, gl.BUFFER_SIZE);
        const out = new Uint8Array(size);
        gl.getBufferSubData(target, 0, out);
        return { id, target, bytes: size, data: Array.from(out) };
      });
    },
    bindGl(gl) { this.gl = gl; },
  };
})();`;

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT);
await ctx.addInitScript(GL_HOOK);
const p = await ctx.newPage();
p.on("pageerror", e => console.log("PAGEERR", e.message.slice(0, 200)));
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => {
  const gl = document.getElementById("unity-canvas").getContext("webgl2");
  window.__gl.bindGl(gl);
  window.__cg.pump(44);
});
const result = await p.evaluate(() => { window.__gl.start(); window.__cg.pump(3); return window.__gl.stop(); });
const sorted = result.draws.map((d, i) => ({ i, ...d })).sort((a, b) => b.count - a.count);
console.log("draws", result.draws.length);
console.log(sorted.slice(0, 5).map(d => ({ count: d.count, kind: d.kind, attrs: d.attrs, element: d.element })));
const big = sorted[0];
if (!big) { console.log("none"); await b.close(); process.exit(0); }
const ids = new Set(big.attrs.map(a => a.buffer).filter(Boolean));
if (big.element) ids.add(big.element);
const bufs = await p.evaluate((ids) => window.__gl.read(ids), [...ids]);
writeFileSync("/tmp/gl-big.json", JSON.stringify({ draw: big, buffers: bufs }, null, 0));
console.log("buffers", bufs.map(x => x && ({ id: x.id, target: x.target, bytes: x.bytes })));
await b.close();
