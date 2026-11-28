import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
import { writeFileSync } from "node:fs";

const GL_HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const buffers = new Map(); let nextId = 1;
  const attrs = new Map();
  let arrayBuffer = null, elementBuffer = null, currentProgram = null;
  let capturing = false; const draws = [];
  const orig = {
    bufferData: P.bufferData, bindBuffer: P.bindBuffer, vertexAttribPointer: P.vertexAttribPointer,
    drawElements: P.drawElements, drawArrays: P.drawArrays, useProgram: P.useProgram,
  };
  P.bindBuffer = function (target, buf) {
    if (target === this.ARRAY_BUFFER) arrayBuffer = buf;
    if (target === this.ELEMENT_ARRAY_BUFFER) elementBuffer = buf;
    return orig.bindBuffer.apply(this, arguments);
  };
  P.bufferData = function (target, data, usage) {
    let id = null;
    if (data && data.byteLength !== undefined) {
      id = nextId++;
      let src;
      if (data instanceof ArrayBuffer) src = new Uint8Array(data);
      else if (ArrayBuffer.isView(data)) src = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      else src = new Uint8Array(data);
      buffers.set(id, { target, bytes: data.byteLength, copy: src.slice() });
    }
    return orig.bufferData.apply(this, arguments);
  };
  P.useProgram = function (p) { currentProgram = p; return orig.useProgram.apply(this, arguments); };
  P.vertexAttribPointer = function (index, size, type, normalized, stride, offset) {
    attrs.set(index, { buffer: arrayBuffer ? idOf(arrayBuffer) : null, size, type, normalized, stride, offset });
    return orig.vertexAttribPointer.apply(this, arguments);
  };
  const idMap = new WeakMap();
  function idOf(buf) {
    if (!buf) return null;
    let id = idMap.get(buf);
    if (!id) { id = nextId++; idMap.set(buf, id); }
    return id;
  }
  function snapshot(kind, mode, count, extra) {
    if (!capturing) return;
    const list = [];
    for (const [index, a] of attrs) list.push({ index, ...a, bytes: buffers.get(a.buffer)?.bytes ?? null });
    draws.push({ kind, mode, count, ...extra, attrs: list, elem: elementBuffer ? idOf(elementBuffer) : null, elemBytes: elementBuffer ? buffers.get(idMap.get(elementBuffer))?.bytes ?? null : null });
  }
  P.drawElements = function (mode, count, type, offset) { snapshot('elements', mode, count, { offset }); return orig.drawElements.apply(this, arguments); };
  P.drawArrays = function (mode, first, count) { snapshot('arrays', mode, count, { first }); return orig.drawArrays.apply(this, arguments); };
  window.__gl = {
    start() { capturing = true; draws.length = 0; },
    stop() { capturing = false; const list = buffers.size ? [...buffers.entries()].map(([id,b])=>({id, bytes:b.bytes})) : []; return { draws, buffers: list }; },
    dump(ids) { return ids.map(id => { const b = buffers.get(id); return b ? { id, bytes: b.bytes, target: b.target, data: Array.from(b.copy) } : null; }); },
  };
})();`;

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT);
await ctx.addInitScript(GL_HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate(() => window.__cg.pump(44));
const result = await p.evaluate(() => {
  window.__gl.start();
  window.__cg.pump(5);
  return window.__gl.stop();
});
const sorted = result.draws.map((d, i) => ({ i, ...d })).sort((a, b) => b.count - a.count);
console.log("draws", result.draws.length, "top:", sorted.slice(0, 6).map(d => ({ count: d.count, mode: d.mode, kind: d.kind, attrs: d.attrs, elem: d.elemBytes })));
const big = sorted[0];
const ids = new Set();
for (const a of big.attrs) if (a.buffer) ids.add(a.buffer);
if (big.elem) ids.add(big.elem);
const bufs = await p.evaluate((ids) => window.__gl.dump(ids), [...ids]);
writeFileSync("/tmp/gl-big.json", JSON.stringify({ draw: big, buffers: bufs }, null, 0));
console.log("saved", bufs.map(x => x && ({ id: x.id, bytes: x.bytes, target: x.target })));
await b.close();
