/*
 * Capture one rendered frame of the original game as a replayable scene:
 * draw calls, vertex/index buffers, uniform values, shader sources, textures,
 * blend/scissor/viewport state.
 *
 *   node tools/research/capture_frame.mjs <frames-to-pump> <outDir>
 *
 * The page is driven by the deterministic clock in tools/lib_frames.mjs.
 */
import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const PUMP = Number(process.argv[2] ?? 45);
const OUT = process.argv[3] ?? "src/assets/scene/menu";
mkdirSync(OUT, { recursive: true });

const HOOK = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const idMap = new WeakMap(); let nextId = 1;
  const ids = { buffer: new Map(), texture: new Map(), shader: new Map(), program: new Map() };
  const buffers = new Map();      // id -> { target, bytes, chunks: [{offset, data:Uint8Array}] }
  const textures = new Map();     // id -> { w, h, level0: Uint8Array|null }
  const shaders = new Map();      // id -> { type, source }
  const programs = new Map();     // id -> { shaders:[], uniforms: {loc:name} }
  const uniforms = new Map();     // programId -> { name: {kind, value} }
  const programMeta = new Map();  // programId -> info
  const boundTex = new Map();     // unit -> tex object
  const targetOf = new Map();     // buffer -> target
  const attrs = new Map();        // index -> {buffer, size, type, normalized, stride, offset}
  const state = { blend: null, viewport: null, scissor: null, scissorTest: false, colorMask: null, stencilTest: false, stencilFunc: null, stencilOp: null, stencilMask: null, depthTest: false, depthFunc: null, depthMask: null, cull: false, framebuffer: 'default' };
  let currentProgram = null, currentProgramObj = null, arrayBuffer = null, elementBuffer = null, unpackBuffer = null, activeUnit = 0;
  let capturing = false; const draws = [];
  let texStored = 0, bufStored = 0;
  const texLogs = new Map();
  function logTex(id, entry) { if (!id) return; const arr = texLogs.get(id) || []; if (arr.length < 40) arr.push(entry); texLogs.set(id, arr); }
  const MAX_TEX = 96 * 1024 * 1024, MAX_BUF = 128 * 1024 * 1024;
  const orig = {};
  for (const name of ['bindBuffer','bufferData','bufferSubData','vertexAttribPointer','drawElements','drawArrays',
    'bindTexture','activeTexture','texImage2D','texSubImage2D','texStorage2D','compressedTexImage2D','compressedTexSubImage2D','useProgram','getUniformLocation',
    'shaderSource','createShader','createProgram','attachShader','linkProgram',
    'uniformMatrix4fv','uniform4fv','uniform3fv','uniform2fv','uniform1f','uniform1i','uniform4f','bindAttribLocation',
    'blendFunc','blendFuncSeparate','blendEquation','blendEquationSeparate','enable','disable','viewport','scissor','colorMask','bindFramebuffer','stencilFunc','stencilFuncSeparate','stencilOp','stencilOpSeparate','stencilMask','clearStencil','clearColor','clearDepth','clear','depthFunc','depthMask','cullFace','frontFace']) {
    orig[name] = P[name];
  }
  function idOf(kind, obj) { if (!obj) return null; let id = idMap.get(obj); if (!id) { id = nextId++; idMap.set(obj, id); ids[kind].set(id, obj); } return id; }
  function sliceView(data, srcOffset, length) {
    if (!data || data.byteLength === undefined) return null;
    const start = srcOffset || 0;
    const len = length !== undefined ? length : data.byteLength - start;
    if (len <= 0 || len > 32 * 1024 * 1024) return null;
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset + start, len).slice();
    if (data instanceof ArrayBuffer) return new Uint8Array(data, start, len).slice();
    return null;
  }
  function readBufSlice(id, offset, size) {
    const rec = id ? buffers.get(id) : null;
    if (!rec || !size || size > 16 * 1024 * 1024) return null;
    const out = new Uint8Array(size);
    for (const ch of rec.chunks) {
      const s0 = Math.max(offset, ch.offset);
      const e0 = Math.min(offset + size, ch.offset + ch.data.length);
      if (e0 > s0) out.set(ch.data.subarray(s0 - ch.offset, e0 - ch.offset), s0 - offset);
    }
    return out;
  }
  function sliceExact(data, offset, size) {
    if (!data || !ArrayBuffer.isView(data)) return null;
    if (size <= 0 || size > 8 * 1024 * 1024) return null;
    const start = offset || 0;
    if (start + size > data.byteLength) return null;
    return new Uint8Array(data.buffer, data.byteOffset + start, size).slice();
  }
  P.bindBuffer = function (target, buf) {
    if (buf) targetOf.set(buf, target);
    if (target === this.ARRAY_BUFFER) arrayBuffer = buf;
    if (target === this.ELEMENT_ARRAY_BUFFER) elementBuffer = buf;
    if (target === this.PIXEL_UNPACK_BUFFER) unpackBuffer = buf;
    if (buf) { const id = idOf('buffer', buf); const b = buffers.get(id); if (b) b.target = target; else buffers.set(id, { target, bytes: 0, chunks: [] }); }
    return orig.bindBuffer.apply(this, arguments);
  };
  P.bufferData = function (target, data, usage) {
    const buf = target === this.ARRAY_BUFFER ? arrayBuffer : elementBuffer;
    const id = idOf('buffer', buf);
    const rec = id ? buffers.get(id) : null;
    if (rec) {
      if (typeof data === 'number') { rec.bytes = data; }
      else {
        let view = null;
        if (ArrayBuffer.isView(data)) view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        else if (data instanceof ArrayBuffer) view = new Uint8Array(data);
        if (view && view.byteLength <= 16 * 1024 * 1024) {
          rec.bytes = Math.max(rec.bytes, view.byteLength);
          rec.chunks.push({ offset: 0, data: view.slice() });
        }
      }
    }
    return orig.bufferData.apply(this, arguments);
  };
  P.bufferSubData = function (target, dstOffset, data, srcOffset, length) {
    try {
    // find bound buffer of this target
    const buf = target === this.ARRAY_BUFFER ? arrayBuffer : elementBuffer;
    const id = idOf('buffer', buf);
    const rec = id ? buffers.get(id) : null;
    if (rec) {
      const view = sliceView(data, srcOffset, length);
      if (view) {
        rec.bytes = Math.max(rec.bytes || 0, dstOffset + view.length);
        if (bufStored + view.length <= MAX_BUF) { rec.chunks.push({ offset: dstOffset, data: view }); bufStored += view.length; }
      }
    }
    } catch (e) { window.__hookErr = String(e); }
    return orig.bufferSubData.apply(this, arguments);
  };
  P.vertexAttribPointer = function (index, size, type, normalized, stride, offset) {
    attrs.set(index, { buffer: idOf('buffer', arrayBuffer), size, type, normalized, stride, offset });
    return orig.vertexAttribPointer.apply(this, arguments);
  };
  P.bindTexture = function (target, tex) { boundTex.set(activeUnit, tex || null); return orig.bindTexture.apply(this, arguments); };
  P.activeTexture = function (unit) { activeUnit = unit - this.TEXTURE0; return orig.activeTexture.apply(this, arguments); };
  P.texStorage2D = function (target, levels, ifmt, w, h) {
    const id = idOf('texture', boundTex.get(activeUnit)); if (!id) return orig.texStorage2D.apply(this, arguments);
    logTex(id, { k: 'storage', w, h, ifmt, levels });
    const rec = textures.get(id) || {}; rec.w = w; rec.h = h; rec.levels = levels; rec.ifmt = ifmt; textures.set(id, rec);
    return orig.texStorage2D.apply(this, arguments);
  };
  function isPixels(v) { return v && ArrayBuffer.isView(v) && v.byteLength !== undefined && !v.width && !v.naturalWidth; }
  function bytesPerPixel(fmt) { return fmt === 6406 ? 1 : fmt === 6407 ? 3 : 4; }
  function isSource(v) { return v && !ArrayBuffer.isView(v) && (typeof v === 'object') && (v.width || v.naturalWidth); }
  P.texImage2D = function (...a) {
    const id = idOf('texture', boundTex.get(activeUnit));
    if (id) { logTex(id, { k: 'image', n: a.length, w: a[3], h: a[4], ifmt: a[2], types: a.map(x => x && x.constructor ? x.constructor.name : typeof x) });
      const rec = textures.get(id) || {};
      const last = a[a.length - 1];
      if (a.length >= 9) {
        rec.w = a[3]; rec.h = a[4]; rec.fmt = a[6]; rec.type = a[7];
        const bpp = bytesPerPixel(a[6]);
        rec.alpha = a[6] === 6406; rec.bpp = bpp;
        if (a[1] === 0) {
          const size = a[3] * a[4] * bpp;
          if (size <= 16 * 1024 * 1024 && texStored + size <= MAX_TEX) {
            let pixels = null;
            if (isPixels(a[8])) pixels = sliceExact(a[8], a.length >= 10 ? a[9] : 0, size);
            else if (typeof a[8] === 'number' && unpackBuffer) pixels = readBufSlice(idOf('buffer', unpackBuffer), a[8], size);
            if (pixels) { rec.level0 = pixels; texStored += size; }
          }
        }
      }
      if (isSource(last)) {
        const src = last;
        rec.w = rec.w || src.width || src.naturalWidth;
        rec.h = rec.h || src.height || src.naturalHeight;
        rec.source = src;
      }
      textures.set(id, rec);
    }
    return orig.texImage2D.apply(this, arguments);
  };
  P.texSubImage2D = function (...a) {
    const id = idOf('texture', boundTex.get(activeUnit));
    if (id) { logTex(id, { k: 'sub', n: a.length, w: a[4], h: a[5], fmt: a[6], type: a[7], src: a[8] && a[8].byteLength, off: a[9] });
      const rec = textures.get(id) || {};
      const last = a[a.length - 1];
      if (a.length >= 9) {
        rec.w = rec.w || a[4]; rec.h = rec.h || a[5]; rec.fmt = a[6]; rec.type = a[7];
        const bpp = bytesPerPixel(a[6]);
        rec.alpha = a[6] === 6406; rec.bpp = bpp;
        if (a[1] === 0) {
          const size = a[4] * a[5] * bpp;
          if (size <= 16 * 1024 * 1024 && texStored + size <= MAX_TEX) {
            let pixels = null;
            if (isPixels(a[8])) pixels = sliceExact(a[8], a.length >= 10 ? a[9] : 0, size);
            else if (typeof a[8] === 'number' && unpackBuffer) pixels = readBufSlice(idOf('buffer', unpackBuffer), a[8], size);
            if (pixels) { rec.level0 = pixels; texStored += size; }
          }
        }
      }
      if (isSource(last)) {
        const src = last;
        rec.w = rec.w || src.width || src.naturalWidth;
        rec.h = rec.h || src.height || src.naturalHeight;
        rec.source = src;
      }
      textures.set(id, rec);
    }
    return orig.texSubImage2D.apply(this, arguments);
  };
  function compressedBytes(format, w, h) {
    const blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
    if (format === 33779) return blocks * 16; // DXT5
    if (format === 33777 || format === 33776) return blocks * 8; // DXT1
    return null;
  }
  P.compressedTexImage2D = function (target, level, format, w, h, border, data, srcOffset, length) {
    const id = idOf('texture', boundTex.get(activeUnit));
    if (id) { logTex(id, { k: 'cimage', f: format, w, h, len: data && data.byteLength });
      const rec = textures.get(id) || {};
      rec.w = rec.w || w; rec.h = rec.h || h; rec.cformat = format;
      if (level === 0 && sizeOk(compressedBytes(format, w, h))) {
        const size = compressedBytes(format, w, h);
        rec.compressed = data instanceof ArrayBuffer ? new Uint8Array(data).slice(0, size) : sliceExact(data, srcOffset || 0, size);
        rec.cw = w; rec.ch = h;
        if (rec.compressed) texStored += rec.compressed.length;
      }
      textures.set(id, rec);
    }
    return orig.compressedTexImage2D.apply(this, arguments);
  };
  P.compressedTexSubImage2D = function (target, level, x, y, w, h, format, data, srcOffset, length) {
    const id = idOf('texture', boundTex.get(activeUnit));
    if (id) { logTex(id, { k: 'csub', f: format, w, h, len: data && data.byteLength, x, y });
      const rec = textures.get(id) || {};
      rec.w = rec.w || w; rec.h = rec.h || h; rec.cformat = format;
      const size = compressedBytes(format, w, h);
      if (level === 0 && sizeOk(size)) {
        rec.compressed = data instanceof ArrayBuffer ? new Uint8Array(data).slice(0, size) : sliceExact(data, srcOffset || 0, size);
        rec.cw = w; rec.ch = h;
      }
      textures.set(id, rec);
    }
    return orig.compressedTexSubImage2D.apply(this, arguments);
  };
  function sizeOk(size) { return size && size <= 16 * 1024 * 1024 && texStored + size <= MAX_TEX; }
  P.shaderSource = function (shader, source) { const id = idOf('shader', shader); shaders.set(id, { ...(shaders.get(id) || {}), source }); return orig.shaderSource.apply(this, arguments); };
  P.createShader = function (type) { const s = orig.createShader.call(this, type); const id = idOf('shader', s); const rec = shaders.get(id) || {}; rec.type = type; shaders.set(id, rec); return s; };
  P.attachShader = function (program, shader) {
    const pid = idOf('program', program); const sid = idOf('shader', shader);
    const rec = programs.get(pid) || { shaders: [] }; rec.shaders.push(sid); programs.set(pid, rec);
    return orig.attachShader.apply(this, arguments);
  };
  P.linkProgram = function (program) { const pid = idOf('program', program); programs.set(pid, programs.get(pid) || { shaders: [] }); return orig.linkProgram.apply(this, arguments); };
  P.useProgram = function (program) { currentProgram = idOf('program', program); currentProgramObj = program; return orig.useProgram.apply(this, arguments); };
  P.bindAttribLocation = function (program, index, name) {
    const pid = idOf('program', program);
    const rec = programs.get(pid) || { shaders: [] };
    rec.attribBindings = rec.attribBindings || {};
    rec.attribBindings[String(name)] = index;
    programs.set(pid, rec);
    return orig.bindAttribLocation.apply(this, arguments);
  };
  const uniformCache = new WeakMap();
  function snapshotUniforms(program) {
    if (!program) return {};
    const gl = window.__glCtx || document.getElementById('unity-canvas').getContext('webgl2');
    const out = {};
    let count = 0;
    try { count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); } catch (e) { return out; }
    for (let i = 0; i < count; i++) {
      try {
        const info = gl.getActiveUniform(program, i);
        if (!info) continue;
        const base = info.name.replace(/\\[0\\]$/, '');
        const values = [];
        for (let k = 0; k < Math.max(1, info.size); k++) {
          const loc = gl.getUniformLocation(program, info.size > 1 ? base + '[' + k + ']' : info.name);
          if (!loc) continue;
          const value = gl.getUniform(program, loc);
          const clean = (v) => (typeof v === 'number' && !Number.isFinite(v) ? (v > 0 ? 1e30 : -1e30) : v);
          if (Array.isArray(value) || ArrayBuffer.isView(value)) values.push(...Array.from(value, clean));
          else values.push(clean(value));
        }
        out[info.name] = { type: info.type, size: info.size, value: values };
      } catch (e) { /* ignore individual uniforms */ }
    }
    return out;
  }
  P.getUniformLocation = function (program, name) {
    const loc = orig.getUniformLocation.call(this, program, name);
    if (loc) { const pid = idOf('program', program); const rec = programs.get(pid) || { shaders: [] }; rec.uniformNames = rec.uniformNames || {}; rec.uniformNames[loc] = name; programs.set(pid, rec); }
    return loc;
  };
  function setUniform(kind, loc, value) {
    if (!currentProgram) return;
    const rec = programs.get(currentProgram);
    const name = rec && rec.uniformNames ? rec.uniformNames[loc] : null;
    if (!name) return;
    const u = uniforms.get(currentProgram) || {}; u[name] = { kind, value }; uniforms.set(currentProgram, u);
  }
  P.uniformMatrix4fv = function (loc, t, v) { setUniform('mat4', loc, Array.from(v)); return orig.uniformMatrix4fv.apply(this, arguments); };
  P.uniform4fv = function (loc, v) { setUniform('vec4', loc, Array.from(v)); return orig.uniform4fv.apply(this, arguments); };
  P.uniform3fv = function (loc, v) { setUniform('vec3', loc, Array.from(v)); return orig.uniform3fv.apply(this, arguments); };
  P.uniform2fv = function (loc, v) { setUniform('vec2', loc, Array.from(v)); return orig.uniform2fv.apply(this, arguments); };
  P.uniform1f = function (loc, v) { setUniform('float', loc, [v]); return orig.uniform1f.apply(this, arguments); };
  P.uniform1i = function (loc, v) { setUniform('int', loc, [v]); return orig.uniform1i.apply(this, arguments); };
  P.uniform4f = function (loc, a, b, c, d) { setUniform('vec4', loc, [a, b, c, d]); return orig.uniform4f.apply(this, arguments); };
  P.enable = function (cap) { if (cap === this.BLEND) state.blendEnabled = true; if (cap === this.SCISSOR_TEST) state.scissorTest = true; if (cap === this.STENCIL_TEST) state.stencilTest = true; if (cap === this.DEPTH_TEST) state.depthTest = true; if (cap === this.CULL_FACE) state.cull = true; return orig.enable.apply(this, arguments); };
  P.disable = function (cap) { if (cap === this.BLEND) state.blendEnabled = false; if (cap === this.SCISSOR_TEST) state.scissorTest = false; if (cap === this.STENCIL_TEST) state.stencilTest = false; if (cap === this.DEPTH_TEST) state.depthTest = false; if (cap === this.CULL_FACE) state.cull = false; return orig.disable.apply(this, arguments); };
  P.blendFunc = function (s, d) { state.blend = [s, d]; return orig.blendFunc.apply(this, arguments); };
  P.blendFuncSeparate = function (s, d, s2, d2) { state.blend = [s, d, s2, d2]; return orig.blendFuncSeparate.apply(this, arguments); };
  P.blendEquation = function (e) { state.blendEquation = e; return orig.blendEquation.apply(this, arguments); };
  P.viewport = function (x, y, w, h) { state.viewport = [x, y, w, h]; return orig.viewport.apply(this, arguments); };
  P.scissor = function (x, y, w, h) { state.scissor = [x, y, w, h]; return orig.scissor.apply(this, arguments); };
  P.colorMask = function (r, g, b, a) { state.colorMask = [r, g, b, a]; return orig.colorMask.apply(this, arguments); };
  P.bindFramebuffer = function (target, fb) {
    if (target === this.FRAMEBUFFER) state.framebuffer = fb ? 'fbo:' + idOf('framebuffer', fb) : 'default';
    return orig.bindFramebuffer.apply(this, arguments);
  };
  P.stencilFunc = function (func, ref, mask) { state.stencilFunc = [func, ref, mask]; return orig.stencilFunc.apply(this, arguments); };
  P.stencilFuncSeparate = function (face, func, ref, mask) { state.stencilFunc = [face, func, ref, mask]; return orig.stencilFuncSeparate.apply(this, arguments); };
  P.stencilOp = function (fail, zfail, zpass) { state.stencilOp = [fail, zfail, zpass]; return orig.stencilOp.apply(this, arguments); };
  P.stencilOpSeparate = function (face, fail, zfail, zpass) { state.stencilOp = [face, fail, zfail, zpass]; return orig.stencilOpSeparate.apply(this, arguments); };
  P.stencilMask = function (mask) { state.stencilMask = mask; return orig.stencilMask.apply(this, arguments); };
  P.clearStencil = function (s) { state.clearStencilValue = s; return orig.clearStencil.apply(this, arguments); };
  P.depthFunc = function (func) { state.depthFunc = func; return orig.depthFunc.apply(this, arguments); };
  P.depthMask = function (flag) { state.depthMask = !!flag; return orig.depthMask.apply(this, arguments); };
  P.cullFace = function (mode) { state.cullFace = mode; return orig.cullFace.apply(this, arguments); };
  P.frontFace = function (mode) { state.frontFace = mode; return orig.frontFace.apply(this, arguments); };
  P.clearColor = function (r, g, b, a) { state.clearColor = [r, g, b, a]; return orig.clearColor.apply(this, arguments); };
  P.clearDepth = function (d) { state.clearDepthValue = d; return orig.clearDepth.apply(this, arguments); };
  P.clear = function (mask) {
    if (capturing) {
      draws.push({ kind: 'clear', mask, count: 0, program: null, attrs: [], element: null, textures: [],
        uniforms: {}, attribBindings: {},
        state: { clearColor: state.clearColor, clearDepthValue: state.clearDepthValue, clearStencilValue: state.clearStencilValue,
          viewport: state.viewport, scissor: state.scissor, scissorTest: state.scissorTest, framebuffer: state.framebuffer } });
    }
    return orig.clear.apply(this, arguments);
  };
  function snapTextures(ctx) {
    const gl = window.__glCtx || ctx;
    const prev = gl.getParameter(gl.ACTIVE_TEXTURE);
    const out = [];
    for (let u = 0; u < 6; u++) {
      gl.activeTexture(gl.TEXTURE0 + u);
      const binds = [
        [gl.TEXTURE_BINDING_2D, gl.TEXTURE_2D],
        [gl.TEXTURE_BINDING_2D_ARRAY, gl.TEXTURE_2D_ARRAY],
        [gl.TEXTURE_BINDING_CUBE_MAP, gl.TEXTURE_CUBE_MAP],
      ];
      for (const [binding, target] of binds) {
        let t = null;
        try { t = gl.getParameter(binding); } catch (e) { t = null; }
        if (!t) continue;
        const id = idOf('texture', t);
        if (!textures.has(id) || !textures.get(id).w) {
          try {
            const w = gl.getTexLevelParameter(target, 0, gl.TEXTURE_WIDTH);
            const h = gl.getTexLevelParameter(target, 0, gl.TEXTURE_HEIGHT);
            const rec = textures.get(id) || {};
            rec.w = rec.w || w; rec.h = rec.h || h; rec.target = target;
            textures.set(id, rec);
          } catch (e) { /* not a 2D texture */ }
        }
        const rec = textures.get(id) || {};
        if (!rec.target) { rec.target = target; textures.set(id, rec); }
        out.push({ unit: u, id, target });
      }
    }
    gl.activeTexture(prev);
    window.__texCount = out.length; window.__texSample = out.slice(0, 4);
    return out;
  }

  function snap(kind, mode, count, extra) {
    if (!capturing) return;
    let tex = [];
    try { tex = snapTextures(this); } catch (e) { window.__snapErr = String(e && e.stack || e); }
    draws.push({ kind, mode, count, ...extra, program: currentProgram,
      attrs: [...attrs.entries()].map(([index, a]) => ({ index, ...a })),
      element: idOf('buffer', elementBuffer), textures: tex,
      uniforms: snapshotUniforms(currentProgramObj),
      attribBindings: (programs.get(currentProgram) || {}).attribBindings || {},
      state: { blend: state.blend, blendEnabled: state.blendEnabled, blendEquation: state.blendEquation, viewport: state.viewport, scissor: state.scissor, scissorTest: state.scissorTest, colorMask: state.colorMask,
        stencilTest: state.stencilTest, stencilFunc: state.stencilFunc, stencilOp: state.stencilOp, stencilMask: state.stencilMask, clearStencilValue: state.clearStencilValue,
        depthTest: state.depthTest, depthFunc: state.depthFunc, depthMask: state.depthMask, cull: state.cull, cullFace: state.cullFace, frontFace: state.frontFace, framebuffer: state.framebuffer } });
  }
  P.drawElements = function (mode, count, type, offset) { snap('elements', mode, count, { offset, type }); return orig.drawElements.apply(this, arguments); };
  P.drawArrays = function (mode, first, count) { snap('arrays', mode, count, { first }); return orig.drawArrays.apply(this, arguments); };
  window.__cap = {
    setContext(gl) { window.__glCtx = gl; },
    start() { capturing = true; draws.length = 0; },
    stop() { capturing = false; return { draws }; },
    listAssets() {
      const usedBuffers = new Set(), usedTextures = new Set(), usedPrograms = new Set();
      for (const d of draws) {
        for (const a of d.attrs) if (a.buffer) usedBuffers.add(a.buffer);
        if (d.element) usedBuffers.add(d.element);
        for (const t of d.textures) usedTextures.add(t.id);
        if (d.program) usedPrograms.add(d.program);
      }
      return {
        draws,
        buffers: [...usedBuffers].map(id => { const r = buffers.get(id); return r ? { id, target: r.target, bytes: r.bytes, stored: r.chunks.reduce((s, c) => s + c.data.length, 0) } : null; }).filter(Boolean),
        textures: [...usedTextures].map(id => { const r = textures.get(id); return r ? { id, w: r.w, h: r.h, pixels: r.level0 ? r.level0.length : 0, source: !!r.source } : null; }).filter(Boolean),
        programs: [...usedPrograms].map(id => { const p = programs.get(id); return p ? { id, shaders: p.shaders.map(sid => ({ type: shaders.get(sid)?.type, source: shaders.get(sid)?.source })) } : null; }).filter(Boolean),
      };
    },
    summarize() {
      const sig = draws.map(function (d) { return d.program + ':' + d.count + ':' + (d.textures || []).map(function (t) { return t.id; }).join('.'); });
      return { f: window.__frameId || 0, count: draws.length, sig };
    },
    dumpUniforms() {
      const out = {};
      for (const [pid, u] of uniforms) out[pid] = Object.fromEntries(Object.entries(u).map(([k, v]) => [k, v.kind]));
      return out;
    },
    readBuffer(id) {
      const rec = buffers.get(id); if (!rec) return null;
      if (!rec.bytes) rec.bytes = rec.chunks.reduce((m, c) => Math.max(m, c.offset + c.data.length), 0);
      const data = new Uint8Array(rec.bytes);
      for (const ch of rec.chunks) data.set(ch.data.subarray(0, Math.min(ch.data.length, rec.bytes - ch.offset)), ch.offset);
      let s = ''; const CH = 0x8000;
      for (let i = 0; i < data.length; i += CH) s += String.fromCharCode.apply(null, data.subarray(i, i + CH));
      return { id, target: rec.target, bytes: rec.bytes, b64: btoa(s) };
    },
    readBuffers() {
      const gl = window.__glCtx; const out = [];
      const used = new Set();
      for (const d of draws) {
        for (const a of d.attrs) if (a.buffer) used.add(a.buffer);
        if (d.element) used.add(d.element);
      }
      for (const id of used) {
        const buf = ids.buffer.get(id);
        try {
          const target = targetOf.get(buf) || gl.ARRAY_BUFFER;
          gl.bindBuffer(target, buf);
          const size = gl.getBufferParameter(target, gl.BUFFER_SIZE);
          const data = new Uint8Array(size);
          gl.getBufferSubData(target, 0, data);
          let b64s = ''; const CH = 0x8000;
          for (let i = 0; i < data.length; i += CH) b64s += String.fromCharCode.apply(null, data.subarray(i, i + CH));
          out.push({ id, target, bytes: size, b64: btoa(b64s) });
        } catch (e) { out.push({ id, error: String(e) }); }
      }
      return out;
    },
    readTextureLog(id) { return texLogs.get(id) || []; },
    readTexture(id) {
      const rec = textures.get(id); if (!rec) return null;
      if (rec.compressed) {
        let s = ''; const CH = 0x8000;
        for (let i = 0; i < rec.compressed.length; i += CH) s += String.fromCharCode.apply(null, rec.compressed.subarray(i, i + CH));
        return { id, w: rec.cw || rec.w, h: rec.ch || rec.h, cformat: rec.cformat, b64: btoa(s), compressed: true };
      }
      let raw = rec.level0 || null;
      if (!raw && rec.source) {
        try {
          const c = document.createElement('canvas'); c.width = rec.w; c.height = rec.h;
          const ctx = c.getContext('2d'); ctx.drawImage(rec.source, 0, 0, rec.w, rec.h);
          return { id, w: rec.w, h: rec.h, rgba: Array.from(ctx.getImageData(0, 0, rec.w, rec.h).data) };
        } catch (e) { return { id, w: rec.w, h: rec.h, error: String(e) }; }
      }
      if (!raw) return null;
      let s = ''; const CH = 0x8000;
      for (let i = 0; i < raw.length; i += CH) s += String.fromCharCode.apply(null, raw.subarray(i, i + CH));
      return { id, w: rec.w, h: rec.h, alpha: !!rec.alpha, bpp: rec.bpp || 4, b64: btoa(s) };
    },
  };
})();`;

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
await ctx.addInitScript(INIT_SCRIPT);
await ctx.addInitScript(HOOK);
const page = await ctx.newPage();
await page.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
const shotAfterPlay = (process.argv.find(a => a.startsWith('--shot-after=')) || '').split('=')[1];
if (shotAfterPlay) { await page.screenshot({ path: shotAfterPlay }); process.exit(0); }
const shotLive = (process.argv.find(a => a.startsWith('--shot-live=')) || '').split('=')[1];
if (shotLive) await page.locator('#unity-canvas').screenshot({ path: shotLive });
await page.evaluate(() => window.__cap.setContext(document.getElementById('unity-canvas').getContext('webgl2')));
  const ballArg = process.argv.find(a => a.startsWith('--play-ball='));
  if (ballArg) {
    const [bx, by] = ballArg.split('=')[1].split(',').map(Number);
    await page.evaluate(() => window.__cg.pump(100));
    await page.mouse.click(bx, by);
    await page.evaluate(() => window.__cg.pump(45));
    await page.mouse.click(480, 551);
    const playPumps = Number((process.argv.find(a => a.startsWith('--play-pump=')) || '').split('=')[1] || 60);
    await page.evaluate((n) => window.__cg.pump(n), playPumps);
    const shot = (process.argv.find(a => a.startsWith('--shot=')) || '').split('=')[1];
    if (shot) { await page.screenshot({ path: shot }); process.exit(0); }
  }
if (process.argv.includes('--play')) {
  await page.evaluate(() => window.__cg.pump(45));
  const dragArg = process.argv.find(a => a.startsWith('--drag='));
  if (dragArg) {
    const times = Number(dragArg.split('=')[1] || 3);
    for (let i = 0; i < times; i++) {
      await page.mouse.move(480, 500);
      await page.mouse.down();
      await page.mouse.move(480, 390, { steps: 6 });
      await page.mouse.up();
      await page.evaluate(() => window.__cg.pump(10));
    }
    await page.evaluate(() => window.__cg.pump(20));
    const shot = (process.argv.find(a => a.startsWith('--shot=')) || '').split('=')[1];
    if (shot) { await page.screenshot({ path: shot }); process.exit(0); }
  }
  const scrollArg = process.argv.find(a => a.startsWith('--scroll='));
  if (scrollArg) {
    const times = Number(scrollArg.split('=')[1] || 3);
    for (let i = 0; i < times; i++) {
      await page.mouse.move(480, 470);
      await page.mouse.wheel(0, Number((process.argv.find(a => a.startsWith('--delta=')) || '').split('=')[1] || 120));
      await page.evaluate(() => window.__cg.pump(8));
    }
    await page.evaluate(() => window.__cg.pump(20));
    const shot = (process.argv.find(a => a.startsWith('--shot=')) || '').split('=')[1];
    if (shot) { await page.screenshot({ path: shot }); process.exit(0); }
  }
  const searchArg = process.argv.find(a => a.startsWith('--search='));
  if (searchArg) {
    await page.mouse.click(480, 365);
    await page.keyboard.type(searchArg.split('=')[1], { delay: 40 });
    await page.evaluate(() => window.__cg.pump(20));
    await page.mouse.click(425, 393);
  } else {
    const rowY = Number((process.argv.find(a => a.startsWith('--row=')) || '').split('=')[1] || 483);
    await page.mouse.click(425, rowY);
  }
  await page.evaluate(() => window.__cg.pump(45));
  await page.mouse.click(480, 551);
  await page.evaluate((n) => window.__cg.pump(n), Number((process.argv.find(a => a.startsWith('--play-pump=')) || '').split('=')[1] || Math.max(120, PUMP - 30)));
  if (process.argv.includes('--zoombtn')) {
    for (let i = 0; i < 5; i++) {
      await page.mouse.click(30, 447);
      await page.evaluate(() => window.__cg.pump(20));
    }
    await page.evaluate(() => window.__cg.pump(30));
  }
  if (process.argv.includes('--zoomout')) {
    for (let i = 0; i < 6; i++) {
      await page.mouse.move(480, 300);
      await page.mouse.wheel(0, 240);
      await page.evaluate(() => window.__cg.pump(10));
    }
    await page.evaluate(() => window.__cg.pump(30));
  }
} else {
  await page.evaluate((n) => window.__cg.pump(n), PUMP - 1);
}
const clickSeqArg = process.argv.find(a => a.startsWith('--clickseq='));
if (clickSeqArg) {
  const [x1, y1, x2, y2] = clickSeqArg.split('=')[1].split(',').map(Number);
  const repeat = Number((process.argv.find(a => a.startsWith('--repeat=')) || '').split('=')[1] || 1);
  for (let r = 0; r < repeat; r++) {
    await page.mouse.click(x1, y1);
    await page.evaluate(() => window.__cg.pump(6));
    await page.mouse.click(x2, y2);
    await page.evaluate(() => window.__cg.pump(60));
  }
  await page.evaluate((n) => window.__cg.pump(n), Number((process.argv.find(a => a.startsWith('--after=')) || '').split('=')[1] || 60));
}
const dragUpArg = process.argv.find(a => a.startsWith('--dragup='));
if (dragUpArg) {
  const [x1, y1, x2, y2] = dragUpArg.split('=')[1].split(',').map(Number);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 10 });
  await page.mouse.up();
  await page.evaluate((n) => window.__cg.pump(n), Number((process.argv.find(a => a.startsWith('--after=')) || '').split('=')[1] || 3));
}
const dragHoldArg = process.argv.find(a => a.startsWith('--draghold='));
if (dragHoldArg) {
  const [x1, y1, x2, y2] = dragHoldArg.split('=')[1].split(',').map(Number);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 10 });
  await page.evaluate(() => window.__cg.pump(3));
}
const preScroll = Number((process.argv.find(a => a.startsWith('--pre-scroll=')) || '').split('=')[1] || 0);
if (preScroll) {
  await page.mouse.move(480, 470);
  for (let i = 0; i < preScroll; i++) { await page.mouse.wheel(0, 120); await page.evaluate(() => window.__cg.pump(8)); }
  await page.evaluate(() => window.__cg.pump(20));
}
const clickArg = process.argv.find(a => a.startsWith('--click='));
if (clickArg) {
  const [cx, cy] = clickArg.split('=')[1].split(',').map(Number);
  await page.mouse.click(cx, cy);
  await page.evaluate(() => window.__cg.pump(3));
}
const clicksArg = process.argv.find(a => a.startsWith('--clicks='));
if (clicksArg) {
  const [cx, cy, n] = clicksArg.split('=')[1].split(',').map(Number);
  for (let i = 0; i < (n || 1); i++) { await page.mouse.click(cx, cy); await page.evaluate(() => window.__cg.pump(10)); }
  await page.evaluate(() => window.__cg.pump(20));
}
const hoverArg = process.argv.find(a => a.startsWith('--hover='));
if (hoverArg) {
  const [hx, hy] = hoverArg.split('=')[1].split(',').map(Number);
  await page.mouse.move(hx, hy);
  await page.evaluate(() => window.__cg.pump(2));
}
const assets = await page.evaluate(() => {
  window.__cap.start();
  window.__cg.pump(1);
  window.__cap.stop();
  return window.__cap.listAssets();
});
console.log(`draws=${assets.draws.length} buffers=${assets.buffers.length} textures=${assets.textures.length} programs=${assets.programs.length}`);
const shotSameRun = (process.argv.find(a => a.startsWith('--shot-after-capture=')) || '').split('=')[1];
if (shotSameRun) { await page.locator('#unity-canvas').screenshot({ path: shotSameRun }); console.log('same-run shot ->', shotSameRun); }
writeFileSync(`${OUT}/scene.json`, JSON.stringify({ draws: assets.draws, programs: assets.programs }, null, 0));

const bufferIndex = {};
const parts = [];
let offset = 0;
const allBuffers = await page.evaluate(() => window.__cap.readBuffers());
for (const b of allBuffers) {
  if (!b || b.error || !b.b64) { if (b && b.error) console.warn("buffer read error", b.id, b.error); continue; }
  const buf = Buffer.from(b.b64, "base64");
  parts.push(buf);
  bufferIndex[b.id] = { target: b.target, bytes: b.bytes, offset, length: buf.length };
  offset += buf.length;
}
writeFileSync(`${OUT}/buffers.bin`, Buffer.concat(parts));
writeFileSync(`${OUT}/buffers.json`, JSON.stringify(bufferIndex));
console.log(`buffers: ${offset} bytes in ${Object.keys(bufferIndex).length} entries`);

function decodeDXT(buf, w, h, format) {
  const out = new Uint8Array(w * h * 4);
  const dxt5 = format === 33779;
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
  const blockBytes = dxt5 ? 16 : 8;
  let o = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const block = buf.subarray(o, o + blockBytes); o += blockBytes;
      let colorOff = 0;
      const alphas = new Array(16).fill(255);
      if (dxt5) {
        const a0 = block[0], a1 = block[1];
        let bits = 0n;
        for (let i = 0; i < 6; i++) bits |= BigInt(block[2 + i]) << BigInt(8 * i);
        const pal = [a0, a1];
        if (a0 > a1) for (let i = 1; i <= 6; i++) pal.push(Math.round(((7 - i) * a0 + i * a1) / 7));
        else { for (let i = 1; i <= 4; i++) pal.push(Math.round(((5 - i) * a0 + i * a1) / 5)); pal.push(0, 255); }
        for (let i = 0; i < 16; i++) alphas[i] = pal[Number((bits >> BigInt(3 * i)) & 7n)];
        colorOff = 8;
      }
      const c0 = block[colorOff] | (block[colorOff + 1] << 8);
      const c1 = block[colorOff + 2] | (block[colorOff + 3] << 8);
      const idx = block[colorOff + 4] | (block[colorOff + 5] << 8) | (block[colorOff + 6] << 16) | (block[colorOff + 7] << 24);
      const rgb = (c) => [Math.round(((c >> 11) & 31) * 255 / 31), Math.round(((c >> 5) & 63) * 255 / 63), Math.round((c & 31) * 255 / 31)];
      const p0 = rgb(c0), p1 = rgb(c1);
      const pal = [p0, p1];
      if (c0 > c1 || dxt5) {
        pal.push([Math.round((2 * p0[0] + p1[0]) / 3), Math.round((2 * p0[1] + p1[1]) / 3), Math.round((2 * p0[2] + p1[2]) / 3)]);
        pal.push([Math.round((p0[0] + 2 * p1[0]) / 3), Math.round((p0[1] + 2 * p1[1]) / 3), Math.round((p0[2] + 2 * p1[2]) / 3)]);
      } else {
        pal.push([Math.round((p0[0] + p1[0]) / 2), Math.round((p0[1] + p1[1]) / 2), Math.round((p0[2] + p1[2]) / 2)]);
        pal.push([0, 0, 0]);
      }
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const i = py * 4 + px;
          const sel = (idx >> (2 * i)) & 3;
          const x = bx * 4 + px, y = by * 4 + py;
          if (x >= w || y >= h) continue;
          const di = (y * w + x) * 4;
          const col = pal[sel];
          out[di] = col[0]; out[di + 1] = col[1]; out[di + 2] = col[2];
          out[di + 3] = dxt5 ? alphas[i] : (sel === 3 && c0 <= c1 ? 0 : 255);
        }
      }
    }
  }
  return out;
}

mkdirSync(`${OUT}/textures`, { recursive: true });
const textureIndex = {};
for (const t of assets.textures) {
  const packed = await page.evaluate((id) => window.__cap.readTexture(id), t.id);
  if (!packed) { const log = await page.evaluate((id) => window.__cap.readTextureLog(id), t.id); console.warn("texture read failed", t.id, t.w, t.h, JSON.stringify(log).slice(0, 500)); continue; }
  let raw;
  if (packed.b64) raw = Buffer.from(packed.b64, "base64");
  else if (packed.rgba) raw = Buffer.from(packed.rgba);
  else { const log = await page.evaluate((id) => window.__cap.readTextureLog(id), t.id); console.warn("texture no data", t.id, JSON.stringify(log).slice(0, 300)); continue; }
  if (packed.compressed) {
    raw = Buffer.from(decodeDXT(raw, t.w, t.h, packed.cformat));
  } else if (packed.alpha || packed.bpp === 1) {
    const rgba = Buffer.alloc(t.w * t.h * 4);
    for (let i = 0; i < t.w * t.h; i++) { rgba[i*4] = 255; rgba[i*4+1] = 255; rgba[i*4+2] = 255; rgba[i*4+3] = raw[i]; }
    raw = rgba;
  } else if (packed.bpp === 3) {
    const rgba = Buffer.alloc(t.w * t.h * 4);
    for (let i = 0; i < t.w * t.h; i++) { rgba[i*4] = raw[i*3]; rgba[i*4+1] = raw[i*3+1]; rgba[i*4+2] = raw[i*3+2]; rgba[i*4+3] = 255; }
    raw = rgba;
  }
  const need = t.w * t.h * 4;
  if (raw.length < need) { const log = await page.evaluate((id) => window.__cap.readTextureLog(id), t.id); console.warn("texture short", t.id, raw.length, need, JSON.stringify(log).slice(0, 400)); continue; }
  const png = new PNG({ width: t.w, height: t.h });
  const srcIsTopDown = true; // keep GL row order: ImageBitmap ignores UNPACK_FLIP_Y_WEBGL
  for (let y = 0; y < t.h; y++) {
    for (let x = 0; x < t.w; x++) {
      const sy = srcIsTopDown ? y : t.h - 1 - y;
      const si = (sy * t.w + x) * 4;
      const di = (y * t.w + x) * 4;
      png.data[di] = raw[si]; png.data[di + 1] = raw[si + 1]; png.data[di + 2] = raw[si + 2]; png.data[di + 3] = raw[si + 3];
    }
  }
  writeFileSync(`${OUT}/textures/${t.id}.png`, PNG.sync.write(png));
  textureIndex[t.id] = { w: t.w, h: t.h, file: `${t.id}.png` };
}
writeFileSync(`${OUT}/textures.json`, JSON.stringify(textureIndex));
console.log(`textures saved: ${Object.keys(textureIndex).length}`);
await browser.close();
