import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "./lib_frames.mjs";
import { writeFileSync } from "node:fs";

const GL_HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const buffers = new Map(); let nextId = 1;
  const attrs = new Map(); // attrib index -> {buffer, size, type, normalized, stride, offset, divisor}
  const uniforms = new Map(); // program -> {name: value}
  let capturing = false; const draws = [];
  const orig = {
    bufferData: P.bufferData, vertexAttribPointer: P.vertexAttribPointer,
    drawElements: P.drawElements, drawArrays: P.drawArrays,
    uniformMatrix4fv: P.uniformMatrix4fv, uniform4fv: P.uniform4fv,
    uniform1f: P.uniform1f, uniform2fv: P.uniform2fv, uniform3fv: P.uniform3fv,
    uniform1i: P.uniform1i, useProgram: P.useProgram, bindBuffer: P.bindBuffer,
  };
  let currentProgram = null, elementBuffer = null;
  P.bindBuffer = function (target, buf) {
    if (target === this.ELEMENT_ARRAY_BUFFER) elementBuffer = buf;
    return orig.bindBuffer.apply(this, arguments);
  };
  P.bufferData = function (target, data, usage) {
    let id = null;
    if (data && (data.byteLength !== undefined)) {
      id = nextId++; buffers.set(id, { target, bytes: data.byteLength, copy: new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data) });
    }
    return orig.bufferData.apply(this, arguments);
  };
  P.vertexAttribPointer = function (index, size, type, normalized, stride, offset) {
    // find bound ARRAY_BUFFER via getParameter is costly; track via bindBuffer
    attrs.set(index, { buffer: attrs._boundArray, size, type, normalized, stride, offset });
    return orig.vertexAttribPointer.apply(this, arguments);
  };
  P.useProgram = function (prog) { currentProgram = prog; return orig.useProgram.apply(this, arguments); };
  function uni(name, args) {
    if (!currentProgram) return;
    const key = name;
    const m = uniforms.get(currentProgram) || {};
    m[key] = Array.from(args);
    uniforms.set(currentProgram, m);
  }
  P.uniformMatrix4fv = function (loc, transpose, v) { uni('uMVP', v); return orig.uniformMatrix4fv.apply(this, arguments); };
  P.uniform4fv = function (loc, v) { uni('u4', v); return orig.uniform4fv.apply(this, arguments); };
  P.uniform3fv = function (loc, v) { uni('u3', v); return orig.uniform3fv.apply(this, arguments); };
  P.uniform2fv = function (loc, v) { uni('u2', v); return orig.uniform2fv.apply(this, arguments); };
  P.uniform1f = function (loc, v) { uni('u1f', [v]); return orig.uniform1f.apply(this, arguments); };
  P.uniform1i = function (loc, v) { uni('u1i', [v]); return orig.uniform1i.apply(this, arguments); };
  function snapshot(kind, mode, count, extra) {
    if (!capturing) return;
    const gl = this;
    const list = [];
    for (const [index, a] of attrs) {
      if (index === '_boundArray') continue;
      const b = buffers.get(a.buffer);
      list.push({ index, size: a.size, type: a.type, stride: a.stride, offset: a.offset, buffer: a.buffer, bytes: b ? b.bytes : null });
    }
    draws.push({ kind, mode, count, ...extra, attrs: list, uniforms: uniforms.get(currentProgram) || {}, elemBuffer: elementBuffer ? buffers.get(elementBuffer)?.bytes : null });
  }
  P.drawElements = function (mode, count, type, offset) { snapshot.call(this, 'elements', mode, count, { offset }); return orig.drawElements.apply(this, arguments); };
  P.drawArrays = function (mode, first, count) { snapshot.call(this, 'arrays', mode, count, { first }); return orig.drawArrays.apply(this, arguments); };
  window.__gl = {
    start() { capturing = true; draws.length = 0; },
    stop() { capturing = false; return { draws, buffers: [...buffers.entries()].map(([id, b]) => ({ id, target: b.target, bytes: b.bytes })) }; },
    dumpBuffers(ids) { return ids.map(id => { const b = buffers.get(id); return b ? { id, bytes: b.bytes, data: Array.from(b.copy) } : null; }); },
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
  window.__cg.pump(1);
  return window.__gl.stop();
});
console.log("draws", result.draws.length, "buffers", result.buffers.length);
const big = result.draws.map((d,i)=>({i, ...d, attrs: d.attrs.length})).sort((a,b)=>b.count-a.count).slice(0,8);
console.log(JSON.stringify(big.map(d=>({i:d.i,kind:d.kind,mode:d.mode,count:d.count,elem:d.elemBuffer,attrs:d.attrs})), null, 2));
const ids = new Set();
for (const d of big.slice(0,3)) for (const a of result.draws[d.i].attrs) if (a.buffer) ids.add(a.buffer);
const bufs = await p.evaluate((ids) => window.__gl.dumpBuffers(ids), [...ids]);
writeFileSync("/tmp/gl-dump.json", JSON.stringify({ draws: result.draws, big, buffers: bufs }, null, 0));
console.log("saved /tmp/gl-dump.json", bufs.map(b=>b && ({id:b.id,bytes:b.bytes})).slice(0,8));
await b.close();
