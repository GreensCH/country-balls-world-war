// src/ts/engine/gl.ts
function createGL(canvas2) {
  const gl2 = canvas2.getContext("webgl2", {
    alpha: false,
    antialias: true,
    depth: true,
    stencil: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true
  });
  if (!gl2) throw new Error("WebGL2 unavailable");
  return gl2;
}
function compileShader(gl2, type, source) {
  const shader = gl2.createShader(type);
  if (!shader) throw new Error("createShader failed");
  gl2.shaderSource(shader, source);
  gl2.compileShader(shader);
  if (!gl2.getShaderParameter(shader, gl2.COMPILE_STATUS)) {
    const log = gl2.getShaderInfoLog(shader);
    gl2.deleteShader(shader);
    throw new Error(`shader compile failed: ${log}`);
  }
  return shader;
}
function createProgram(gl2, vsSource, fsSource, uniformNames) {
  const vs = compileShader(gl2, gl2.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl2, gl2.FRAGMENT_SHADER, fsSource);
  const program = gl2.createProgram();
  if (!program) throw new Error("createProgram failed");
  gl2.attachShader(program, vs);
  gl2.attachShader(program, fs);
  gl2.linkProgram(program);
  gl2.deleteShader(vs);
  gl2.deleteShader(fs);
  if (!gl2.getProgramParameter(program, gl2.LINK_STATUS)) {
    throw new Error(`program link failed: ${gl2.getProgramInfoLog(program)}`);
  }
  const uniforms = {};
  for (const name of uniformNames) uniforms[name] = gl2.getUniformLocation(program, name);
  return { program, uniforms };
}

// src/ts/engine/camera.ts
var Camera2D = class {
  viewWidth;
  viewHeight;
  scale;
  centerX;
  centerY;
  constructor(options) {
    const [minX, minY, maxX, maxY] = options.bbox;
    const bw = maxX - minX;
    const bh = maxY - minY;
    const fit2 = options.fit ?? "contain";
    const fitScale = fit2 === "width" ? options.viewWidth / bw : fit2 === "height" ? options.viewHeight / bh : fit2 === "cover" ? Math.max(options.viewWidth / bw, options.viewHeight / bh) : Math.min(options.viewWidth / bw, options.viewHeight / bh);
    this.scale = fitScale * (options.zoom ?? 1);
    this.centerX = (minX + maxX) / 2 + (options.offsetX ?? 0);
    this.centerY = (minY + maxY) / 2 + (options.offsetY ?? 0);
    this.viewWidth = options.viewWidth;
    this.viewHeight = options.viewHeight;
  }
  /** Column-major matrix for WebGL (z passthrough). */
  matrix() {
    const sx = 2 * this.scale / this.viewWidth;
    const sy = 2 * this.scale / this.viewHeight;
    const tx = -this.centerX * sx;
    const ty = -this.centerY * sy;
    return new Float32Array([
      sx,
      0,
      0,
      0,
      0,
      sy,
      0,
      0,
      0,
      0,
      1,
      0,
      tx,
      ty,
      0,
      1
    ]);
  }
  screenToWorld(x, y) {
    const wx = (x - this.viewWidth / 2) / this.scale + this.centerX;
    const wy = -(y - this.viewHeight / 2) / this.scale + this.centerY;
    return [wx, wy];
  }
};

// src/ts/render/map-renderer.ts
var VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform mat4 uMatrix;
void main() {
  gl_Position = uMatrix * vec4(aPos, 0.0, 1.0);
}`;
var FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = uColor;
}`;
var MapRenderer = class {
  gl;
  program;
  vbo;
  ibo;
  count;
  vertexCount;
  constructor(gl2, mesh) {
    this.gl = gl2;
    this.program = createProgram(gl2, VS, FS, ["uMatrix", "uColor"]);
    this.count = mesh.indices.length;
    this.vertexCount = mesh.verts.length / 2;
    const vbo = gl2.createBuffer();
    const ibo = gl2.createBuffer();
    if (!vbo || !ibo) throw new Error("buffer allocation failed");
    this.vbo = vbo;
    this.ibo = ibo;
    gl2.bindBuffer(gl2.ARRAY_BUFFER, vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array(mesh.verts), gl2.STATIC_DRAW);
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, ibo);
    gl2.bufferData(gl2.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.indices), gl2.STATIC_DRAW);
  }
  draw(camera, color) {
    const gl2 = this.gl;
    gl2.useProgram(this.program.program);
    gl2.uniformMatrix4fv(this.program.uniforms.uMatrix, false, camera.matrix());
    gl2.uniform4fv(this.program.uniforms.uColor, color);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl2.drawElements(gl2.TRIANGLES, this.count, gl2.UNSIGNED_SHORT, 0);
  }
  stats() {
    return { vertices: this.vertexCount, triangles: this.count / 3 };
  }
};

// src/ts/replay/loader.ts
async function fetchRetry(url, attempts = 3) {
  let last = null;
  for (let i = 0; i < attempts; i++) {
    const r = await fetch(url, i === attempts - 1 ? { cache: "reload" } : void 0);
    if (r.ok) return r;
    last = r;
    if (r.status !== 429 && r.status < 500) return r;
    await new Promise((res) => setTimeout(res, 800 * (i + 1)));
  }
  return last;
}
async function loadScene(base) {
  const [scene, bufferIndex, textureIndex, buffers] = await Promise.all([
    (async () => {
      const gz = await fetchRetry(`${base}/scene.json.gz`);
      if (gz.ok && typeof DecompressionStream !== "undefined") {
        const stream = gz.body.pipeThrough(new DecompressionStream("gzip"));
        return JSON.parse(await new Response(stream).text());
      }
      return fetch(`${base}/scene.json`).then((r) => r.json());
    })(),
    fetchRetry(`${base}/buffers.json`).then((r) => r.json()),
    fetchRetry(`${base}/textures.json`).then((r) => r.json()),
    (async () => {
      const gz = await fetchRetry(`${base}/buffers.bin.gz`);
      if (gz.ok && typeof DecompressionStream !== "undefined") {
        const stream = gz.body.pipeThrough(new DecompressionStream("gzip"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }
      return fetch(`${base}/buffers.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b));
    })()
  ]);
  return { scene, buffers, bufferIndex, textures: textureIndex };
}

// src/ts/replay/renderer.ts
var GL_TYPES = {
  FLOAT: 5126,
  INT: 5124,
  VEC2: 35664,
  VEC3: 35665,
  VEC4: 35666,
  MAT2: 35674,
  MAT3: 35675,
  MAT4: 35676,
  SAMPLER_2D: 35678
};
var SceneReplay = class {
  gl;
  assets;
  programs = /* @__PURE__ */ new Map();
  buffers = /* @__PURE__ */ new Map();
  textures = /* @__PURE__ */ new Map();
  white;
  flipY;
  useDepth;
  useStencil;
  overlayFaces;
  debugErrors = false;
  samplerFix = false;
  skipClear = false;
  panX = 0;
  panY = 0;
  constructor(gl2, assets, options = {}) {
    this.gl = gl2;
    this.assets = assets;
    this.flipY = options.flipY !== false;
    this.useDepth = options.depth !== false;
    this.useStencil = options.stencil !== false;
    this.overlayFaces = options.overlayFaces === true;
    this.debugErrors = options.debugErrors === true;
    this.samplerFix = options.samplerFix === true;
    this.skipClear = options.skipClear === true;
    this.white = this.createWhiteTexture();
    this.compilePrograms();
    this.uploadBuffers();
  }
  createWhiteTexture() {
    const gl2 = this.gl;
    const tex = gl2.createTexture();
    if (!tex) throw new Error("texture alloc failed");
    gl2.bindTexture(gl2.TEXTURE_2D, tex);
    gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA, 1, 1, 0, gl2.RGBA, gl2.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.NEAREST);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.NEAREST);
    return tex;
  }
  compilePrograms() {
    const gl2 = this.gl;
    const bindings = /* @__PURE__ */ new Map();
    for (const draw of this.assets.scene.draws) {
      if (draw.attribBindings && !bindings.has(draw.program)) bindings.set(draw.program, draw.attribBindings);
    }
    for (const info of this.assets.scene.programs) {
      const program = gl2.createProgram();
      if (!program) throw new Error("program alloc failed");
      for (const shader of info.shaders) {
        if (!shader.source) continue;
        const type = shader.type === 35633 ? gl2.VERTEX_SHADER : gl2.FRAGMENT_SHADER;
        const sh = gl2.createShader(type);
        if (!sh) throw new Error("shader alloc failed");
        gl2.shaderSource(sh, shader.source);
        gl2.compileShader(sh);
        if (!gl2.getShaderParameter(sh, gl2.COMPILE_STATUS)) {
          console.error("shader compile failed", info.id, gl2.getShaderInfoLog(sh));
          throw new Error("shader compile failed");
        }
        gl2.attachShader(program, sh);
      }
      const attribs = bindings.get(info.id) || {};
      for (const [name, index] of Object.entries(attribs)) gl2.bindAttribLocation(program, index, name);
      gl2.linkProgram(program);
      if (!gl2.getProgramParameter(program, gl2.LINK_STATUS)) {
        console.error("link failed", info.id, gl2.getProgramInfoLog(program));
        throw new Error("link failed");
      }
      const activeAttribs = /* @__PURE__ */ new Set();
      const attribCount = gl2.getProgramParameter(program, gl2.ACTIVE_ATTRIBUTES);
      for (let i = 0; i < attribCount; i++) {
        const attrib = gl2.getActiveAttrib(program, i);
        if (!attrib) continue;
        activeAttribs.add(gl2.getAttribLocation(program, attrib.name));
      }
      this.programs.set(info.id, { program, locations: /* @__PURE__ */ new Map(), activeAttribs });
    }
  }
  uploadBuffers() {
    const gl2 = this.gl;
    for (const [idText, meta] of Object.entries(this.assets.bufferIndex)) {
      const id = Number(idText);
      const data = this.assets.buffers.subarray(meta.offset, meta.offset + meta.length);
      const buf = gl2.createBuffer();
      if (!buf) throw new Error("buffer alloc failed");
      gl2.bindBuffer(meta.target, buf);
      gl2.bufferData(meta.target, data, gl2.STATIC_DRAW);
      this.buffers.set(id, buf);
    }
  }
  async loadTextures(base) {
    const gl2 = this.gl;
    const entries = Object.entries(this.assets.textures);
    await Promise.all(
      entries.map(async ([idText, meta]) => {
        const id = Number(idText);
        try {
          let response = await fetch(`${base}/textures/${meta.file}`);
          if (!response.ok) {
            const fallbackBase = base.replace(/\/[^/]+$/, "/menu");
            if (fallbackBase !== base) response = await fetch(`${fallbackBase}/textures/${meta.file}`);
          }
          if (!response.ok) {
            await new Promise((r) => setTimeout(r, 400));
            const fallbackBase = base.replace(/\/[^/]+$/, "/menu");
            response = await fetch(`${fallbackBase === base ? base : fallbackBase}/textures/${meta.file}`, { cache: "reload" });
          }
          if (!response.ok) return;
          const blob = await response.blob();
          const bitmap = await createImageBitmap(blob);
          const tex = gl2.createTexture();
          if (!tex) return;
          gl2.bindTexture(gl2.TEXTURE_2D, tex);
          gl2.pixelStorei(gl2.UNPACK_FLIP_Y_WEBGL, this.flipY);
          gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA, gl2.RGBA, gl2.UNSIGNED_BYTE, bitmap);
          gl2.pixelStorei(gl2.UNPACK_FLIP_Y_WEBGL, false);
          gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
          gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
          gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
          gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
          bitmap.close();
          this.textures.set(id, tex);
        } catch (error) {
          console.warn("texture upload failed", id, error);
        }
      })
    );
  }
  location(program, name) {
    if (!program.locations.has(name)) {
      program.locations.set(name, this.gl.getUniformLocation(program.program, name));
    }
    return program.locations.get(name) ?? null;
  }
  setPan(dxPixels, dyPixels) {
    this.panX = dxPixels;
    this.panY = dyPixels;
  }
  applyUniforms(program, draw) {
    const gl2 = this.gl;
    for (const [name, uniform] of Object.entries(draw.uniforms)) {
      const loc = this.location(program, name);
      if (!loc) continue;
      const v = uniform.value;
      switch (uniform.type) {
        case GL_TYPES.MAT4: {
          const m = new Float32Array(v);
          if (name.startsWith("hlslcc_mtx4x4unity_MatrixVP") && (this.panX !== 0 || this.panY !== 0)) {
            m[12] += 2 * this.panX / 960;
            m[13] -= 2 * this.panY / 600;
          }
          gl2.uniformMatrix4fv(loc, false, m);
          break;
        }
        case GL_TYPES.VEC4: {
          const m = new Float32Array(v);
          if (name.startsWith("hlslcc_mtx4x4unity_MatrixVP") && m.length >= 16 && (this.panX !== 0 || this.panY !== 0)) {
            m[12] += 2 * this.panX / 960;
            m[13] -= 2 * this.panY / 600;
          }
          gl2.uniform4fv(loc, m);
          break;
        }
        case GL_TYPES.VEC3:
          gl2.uniform3fv(loc, new Float32Array(v));
          break;
        case GL_TYPES.VEC2:
          gl2.uniform2fv(loc, new Float32Array(v));
          break;
        case GL_TYPES.FLOAT:
          gl2.uniform1fv(loc, new Float32Array(v));
          break;
        case GL_TYPES.INT:
          gl2.uniform1iv(loc, new Int32Array(v));
          break;
        case GL_TYPES.SAMPLER_2D: {
          let unit = v[0] | 0;
          if (this.samplerFix && name === "_MainTex") {
            const candidates = draw.textures.filter((t) => t.id !== 4);
            if (candidates.length) unit = candidates[candidates.length - 1].unit;
          }
          gl2.uniform1i(loc, unit);
          break;
        }
        default:
          break;
      }
    }
  }
  applyState(draw) {
    const gl2 = this.gl;
    const state = draw.state || {};
    if (state.viewport) gl2.viewport(state.viewport[0], state.viewport[1], state.viewport[2], state.viewport[3]);
    else gl2.viewport(0, 0, 960, 600);
    if (state.scissorTest && state.scissor) {
      gl2.enable(gl2.SCISSOR_TEST);
      gl2.scissor(state.scissor[0], state.scissor[1], state.scissor[2], state.scissor[3]);
    } else {
      gl2.disable(gl2.SCISSOR_TEST);
    }
    if (state.blendEnabled) {
      gl2.enable(gl2.BLEND);
      if (state.blend && state.blend.length === 4) gl2.blendFuncSeparate(state.blend[0], state.blend[1], state.blend[2], state.blend[3]);
      else if (state.blend && state.blend.length === 2) gl2.blendFunc(state.blend[0], state.blend[1]);
      if (state.blendEquation) gl2.blendEquation(state.blendEquation);
    } else {
      gl2.disable(gl2.BLEND);
    }
    if (state.colorMask) gl2.colorMask(!!state.colorMask[0], !!state.colorMask[1], !!state.colorMask[2], !!state.colorMask[3]);
    if (this.useDepth && state.depthTest) {
      gl2.enable(gl2.DEPTH_TEST);
      gl2.depthFunc(state.depthFunc ?? gl2.LEQUAL);
      gl2.depthMask(state.depthMask ?? true);
    } else {
      gl2.disable(gl2.DEPTH_TEST);
    }
    if (this.useStencil && state.stencilTest) {
      gl2.enable(gl2.STENCIL_TEST);
      const fn = state.stencilFunc;
      if (fn && fn.length === 4) {
        if (fn[0] === gl2.BACK) gl2.stencilFunc(fn[1], fn[2], fn[3]);
        else gl2.stencilFuncSeparate(fn[0], fn[1], fn[2], fn[3]);
      } else if (fn && fn.length === 3) gl2.stencilFunc(fn[0], fn[1], fn[2]);
      const op = state.stencilOp;
      if (op && op.length === 4) {
        if (op[0] === gl2.BACK) gl2.stencilOp(op[1], op[2], op[3]);
        else gl2.stencilOpSeparate(op[0], op[1], op[2], op[3]);
      } else if (op && op.length === 3) gl2.stencilOp(op[0], op[1], op[2]);
      if (state.stencilMask != null) gl2.stencilMask(state.stencilMask);
    } else {
      gl2.disable(gl2.STENCIL_TEST);
    }
    if (this.debugErrors) {
      const e = gl2.getError();
      if (e !== 0) console.warn("state error", e, JSON.stringify({ fn: state.stencilFunc, op: state.stencilOp, mask: state.stencilMask, st: state.stencilTest }));
    }
    if (state.cull) gl2.enable(gl2.CULL_FACE);
    else gl2.disable(gl2.CULL_FACE);
  }
  setUseStencil(v) {
    this.useStencil = v;
  }
  probeRegion(x, y, w, h) {
    const gl2 = this.gl;
    const out = [];
    const px = new Uint8Array(w * h * 4);
    for (let index = 0; index < this.assets.scene.draws.length; index++) {
      const draw = this.assets.scene.draws[index];
      if (draw.kind === "clear") continue;
      this.draw(index, void 0, void 0, void 0, true);
      gl2.readPixels(x, 600 - y - h, w, h, gl2.RGBA, gl2.UNSIGNED_BYTE, px);
      let dark = 0;
      let painted = 0;
      let min = 255;
      for (let i = 0; i < px.length; i += 4) {
        const r = px[i], g = px[i + 1], b = px[i + 2];
        if (r === 255 && g === 0 && b === 255) continue;
        painted++;
        const l = Math.min(r, g, b);
        if (l < min) min = l;
        if (l < 90) dark++;
      }
      if (painted > 0) out.push({ index, dark, painted, min });
    }
    return out;
  }
  draw(only, from, to, texFilter, quiet = false, skip, front, programs) {
    const gl2 = this.gl;
    gl2.clearDepth(1);
    gl2.clearStencil(0);
    gl2.stencilMask(255);
    if (this.skipClear) {
      gl2.clear(gl2.DEPTH_BUFFER_BIT | gl2.STENCIL_BUFFER_BIT);
    } else {
      if (quiet) gl2.clearColor(1, 0, 1, 1);
      else gl2.clearColor(216 / 255, 220 / 255, 221 / 255, 1);
      gl2.clear(gl2.COLOR_BUFFER_BIT | gl2.DEPTH_BUFFER_BIT | gl2.STENCIL_BUFFER_BIT);
    }
    let hadDraw = false;
    let order = this.assets.scene.draws.map((_, i) => i);
    if (front && front.length) order = [...front, ...order.filter((i) => !front.includes(i))];
    for (const drawIndex of order) {
      if (only != null && drawIndex !== only) continue;
      if (from != null && drawIndex < from) continue;
      if (to != null && drawIndex > to) continue;
      const draw = this.assets.scene.draws[drawIndex];
      if (skip && skip.includes(drawIndex)) continue;
      if (draw.hidden) continue;
      if (texFilter != null && !draw.textures.some((t) => t.id === texFilter)) continue;
      if (programs && !programs.includes(draw.program)) continue;
      if (draw.kind === "clear") {
        const mask = draw.mask || 0;
        const touchesDepthStencil = (mask & (gl2.DEPTH_BUFFER_BIT | gl2.STENCIL_BUFFER_BIT)) !== 0;
        if (!touchesDepthStencil && (hadDraw || this.skipClear)) continue;
        this.applyState(draw);
        const st = draw.state || {};
        if (st.clearColor) gl2.clearColor(st.clearColor[0], st.clearColor[1], st.clearColor[2], st.clearColor[3]);
        if (st.clearDepthValue != null) gl2.clearDepth(st.clearDepthValue);
        if (st.clearStencilValue != null) gl2.clearStencil(st.clearStencilValue);
        gl2.clear(mask || gl2.COLOR_BUFFER_BIT);
        continue;
      }
      hadDraw = true;
      const gpuProgram = this.programs.get(draw.program);
      if (!gpuProgram) continue;
      this.applyState(draw);
      gl2.useProgram(gpuProgram.program);
      for (let i = 0; i < 16; i++) gl2.disableVertexAttribArray(i);
      for (const attr of draw.attrs) {
        const buffer = this.buffers.get(attr.buffer);
        if (!buffer || attr.index < 0 || attr.index > 15) continue;
        if (!gpuProgram.activeAttribs.has(attr.index)) continue;
        gl2.bindBuffer(gl2.ARRAY_BUFFER, buffer);
        gl2.enableVertexAttribArray(attr.index);
        gl2.vertexAttribPointer(attr.index, attr.size, attr.type, attr.normalized, attr.stride, attr.offset);
      }
      for (const tex of draw.textures) {
        if (tex.target && tex.target !== 3553) continue;
        gl2.activeTexture(gl2.TEXTURE0 + tex.unit);
        gl2.bindTexture(gl2.TEXTURE_2D, this.textures.get(tex.id) || this.white);
      }
      this.applyUniforms(gpuProgram, draw);
      if (draw.kind === "elements" && draw.element != null) {
        const element = this.buffers.get(draw.element);
        if (!element) continue;
        gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, element);
        gl2.drawElements(draw.mode, draw.count, draw.type || gl2.UNSIGNED_SHORT, draw.offset || 0);
      } else {
        gl2.drawArrays(draw.mode, draw.first || 0, draw.count);
      }
      if (this.debugErrors) {
        const err = gl2.getError();
        if (err !== 0 && this.errCount !== 99) {
          this.errCount = (this.errCount || 0) + 1;
          console.warn("gl error", err, "draw", drawIndex, "program", draw.program, "count", draw.count, "kind", draw.kind);
        }
      }
    }
    if (this.overlayFaces) {
      gl2.disable(gl2.DEPTH_TEST);
      gl2.disable(gl2.STENCIL_TEST);
      for (const draw of this.assets.scene.draws) {
        if (draw.kind === "clear" || !draw.state.colorMask?.[0]) continue;
        const usesFaces = draw.textures.some((t) => t.id === 357);
        if (!usesFaces || draw.count > 100 || !draw.state.stencilTest) continue;
        const gpuProgram = this.programs.get(draw.program);
        if (!gpuProgram) continue;
        this.applyState({ ...draw, state: { ...draw.state, stencilTest: false, depthTest: false } });
        gl2.useProgram(gpuProgram.program);
        for (let i = 0; i < 16; i++) gl2.disableVertexAttribArray(i);
        for (const attr of draw.attrs) {
          const buffer = this.buffers.get(attr.buffer);
          if (!buffer || !gpuProgram.activeAttribs.has(attr.index)) continue;
          gl2.bindBuffer(gl2.ARRAY_BUFFER, buffer);
          gl2.enableVertexAttribArray(attr.index);
          gl2.vertexAttribPointer(attr.index, attr.size, attr.type, attr.normalized, attr.stride, attr.offset);
        }
        for (const tex of draw.textures) {
          if (tex.target && tex.target !== 3553) continue;
          gl2.activeTexture(gl2.TEXTURE0 + tex.unit);
          gl2.bindTexture(gl2.TEXTURE_2D, this.textures.get(tex.id) || this.white);
        }
        this.applyUniforms(gpuProgram, draw);
        if (draw.kind === "elements" && draw.element != null) {
          const element = this.buffers.get(draw.element);
          if (!element) continue;
          gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, element);
          gl2.drawElements(draw.mode, draw.count, draw.type || gl2.UNSIGNED_SHORT, draw.offset || 0);
        } else {
          gl2.drawArrays(draw.mode, draw.first || 0, draw.count);
        }
      }
    }
    gl2.bindVertexArray(null);
  }
};

// src/ts/replay/blit.ts
var VS2 = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;
var FS2 = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 outColor;
void main() { outColor = texture(uTex, vUv); }`;
var BackgroundImage = class {
  gl;
  program;
  vbo;
  tex;
  width = 960;
  height = 600;
  panX = 0;
  panY = 0;
  constructor(gl2, tex) {
    this.gl = gl2;
    this.tex = tex;
    const vs = gl2.createShader(gl2.VERTEX_SHADER);
    gl2.shaderSource(vs, VS2);
    gl2.compileShader(vs);
    const fs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(fs, FS2);
    gl2.compileShader(fs);
    const prog = gl2.createProgram();
    gl2.attachShader(prog, vs);
    gl2.attachShader(prog, fs);
    gl2.linkProgram(prog);
    this.program = prog;
    this.vbo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl2.STATIC_DRAW);
  }
  setPan(dx, dy) {
    this.panX = dx;
    this.panY = dy;
  }
  draw() {
    const gl2 = this.gl;
    gl2.bindFramebuffer(gl2.FRAMEBUFFER, null);
    gl2.viewport(0, 0, 960, 600);
    gl2.disable(gl2.SCISSOR_TEST);
    gl2.useProgram(this.program);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.activeTexture(gl2.TEXTURE0);
    gl2.bindTexture(gl2.TEXTURE_2D, this.tex);
    const loc = gl2.getUniformLocation(this.program, "uTex");
    gl2.uniform1i(loc, 0);
    const sx = 2 * this.panX / 960, sy = -2 * this.panY / 600;
    if (sx || sy) {
      gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
      gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array([-1 + sx, -1 - sy, 1 + sx, -1 - sy, -1 + sx, 1 - sy, 1 + sx, 1 - sy]), gl2.STATIC_DRAW);
    }
    gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
    if (sx || sy) {
      gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl2.STATIC_DRAW);
    }
  }
};
async function loadBackground(gl2, base) {
  try {
    const res = await fetch(`${base}/bg.png`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const tex = gl2.createTexture();
    gl2.bindTexture(gl2.TEXTURE_2D, tex);
    gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA, gl2.RGBA, gl2.UNSIGNED_BYTE, bmp);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.NEAREST);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.NEAREST);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
    return new BackgroundImage(gl2, tex);
  } catch {
    return null;
  }
}

// src/ts/replay/overlay-renderer.ts
var VS3 = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec4 uRect;
uniform vec2 uView;
out vec2 vUV;
void main() {
  vec2 px = uRect.xy + aPos * uRect.zw;
  vec2 clip = vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  vUV = vec2(aPos.x, aPos.y);
}`;
var FS3 = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUV);
  if (c.a < 0.004) discard;
  outColor = c;
}`;
var OverlayRenderer = class {
  gl;
  program;
  vbo;
  textures = /* @__PURE__ */ new Map();
  overlays = [];
  constructor(gl2) {
    this.gl = gl2;
    const vs = gl2.createShader(gl2.VERTEX_SHADER);
    gl2.shaderSource(vs, VS3);
    gl2.compileShader(vs);
    const fs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(fs, FS3);
    gl2.compileShader(fs);
    const program = gl2.createProgram();
    gl2.attachShader(program, vs);
    gl2.attachShader(program, fs);
    gl2.linkProgram(program);
    this.program = program;
    const vbo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ARRAY_BUFFER, vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), gl2.STATIC_DRAW);
    this.vbo = vbo;
  }
  async load(base) {
    const gl2 = this.gl;
    try {
      const list = await fetch(`${base}/overlays.json`).then((r) => r.json());
      this.overlays = list;
      await Promise.all(list.map(async (o) => {
        const blob = await fetch(`${base}/overlays/${o.file}`).then((r) => r.blob());
        const bitmap = await createImageBitmap(blob);
        const tex = gl2.createTexture();
        gl2.bindTexture(gl2.TEXTURE_2D, tex);
        gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA, gl2.RGBA, gl2.UNSIGNED_BYTE, bitmap);
        gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
        gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
        gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
        gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
        bitmap.close();
        this.textures.set(o.file, tex);
      }));
    } catch (e) {
      console.warn("overlay load failed", e);
    }
  }
  draw() {
    const gl2 = this.gl;
    gl2.useProgram(this.program);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.disable(gl2.DEPTH_TEST);
    gl2.disable(gl2.STENCIL_TEST);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    const uRect = gl2.getUniformLocation(this.program, "uRect");
    const uView = gl2.getUniformLocation(this.program, "uView");
    const uTex = gl2.getUniformLocation(this.program, "uTex");
    gl2.uniform2f(uView, 960, 600);
    gl2.uniform1i(uTex, 0);
    for (const o of this.overlays) {
      const tex = this.textures.get(o.file);
      if (!tex) continue;
      gl2.activeTexture(gl2.TEXTURE0);
      gl2.bindTexture(gl2.TEXTURE_2D, tex);
      gl2.uniform4f(uRect, o.x, o.y, o.w, o.h);
      gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
    }
  }
};

// src/ts/game/provinces.ts
function worldToScreen(vp, x, y) {
  const cx = vp[0] * x + vp[4] * y + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[15] || 1;
  return [(cx / cw * 0.5 + 0.5) * 960, (1 - (cy / cw * 0.5 + 0.5)) * 600];
}
async function loadProvinces(base, mapName = "china") {
  const meta = await fetch(`${base}/map/${mapName}/provinces.json`).then((r) => r.json());
  const bin = await fetch(`${base}/map/${mapName}/provinces.bin`).then((r) => r.arrayBuffer());
  const positions = new Float32Array(bin, 0, meta.vertexFloatCount);
  const indices = new Uint16Array(bin, meta.vertexFloatCount * 4, meta.indexCount);
  const provinces = meta.provinces;
  const cell = 0.03;
  const vertexHash = /* @__PURE__ */ new Map();
  for (const p of provinces) {
    for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
      const x = positions[i * 2], y = positions[i * 2 + 1];
      const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      let arr = vertexHash.get(k);
      if (!arr) {
        arr = [];
        vertexHash.set(k, arr);
      }
      arr.push({ pid: p.id, x, y });
    }
  }
  const adj = provinces.map(() => /* @__PURE__ */ new Set());
  for (const p of provinces) {
    for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
      const x = positions[i * 2], y = positions[i * 2 + 1];
      const bx = Math.floor(x / cell), by = Math.floor(y / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const arr = vertexHash.get(`${bx + dx},${by + dy}`);
        if (!arr) continue;
        for (const v of arr) {
          if (v.pid === p.id) continue;
          if (Math.abs(v.x - x) <= 0.025 && Math.abs(v.y - y) <= 0.025) {
            adj[p.id].add(v.pid);
            adj[v.pid].add(p.id);
          }
        }
      }
    }
  }
  return { vp: meta.vp, screenSpace: meta.screenSpace === true, provinces, positions, indices, adjacency: adj.map((s) => [...s]) };
}

// src/ts/game/map-renderer.ts
var VS4 = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uCenter;
uniform vec2 uPan;
uniform float uZoom;
void main() {
  vec2 p = (aPos - uCenter) * uZoom + uCenter + uPan;
  gl_Position = vec4(p.x / 960.0 * 2.0 - 1.0, 1.0 - p.y / 600.0 * 2.0, 0.0, 1.0);
}`;
var FS4 = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;
var MapRenderer2 = class {
  gl;
  program;
  vbo;
  ibo;
  map;
  screen;
  center = [480, 300];
  pan = [0, 0];
  zoom = 1;
  constructor(gl2, map) {
    this.gl = gl2;
    this.map = map;
    const vs = gl2.createShader(gl2.VERTEX_SHADER);
    gl2.shaderSource(vs, VS4);
    gl2.compileShader(vs);
    const fs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(fs, FS4);
    gl2.compileShader(fs);
    const prog = gl2.createProgram();
    gl2.attachShader(prog, vs);
    gl2.attachShader(prog, fs);
    gl2.linkProgram(prog);
    this.program = prog;
    const n = map.positions.length / 2;
    this.screen = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const [x, y] = map.screenSpace ? [map.positions[i * 2], map.positions[i * 2 + 1]] : worldToScreen(map.vp, map.positions[i * 2], map.positions[i * 2 + 1]);
      this.screen[i * 2] = x;
      this.screen[i * 2 + 1] = y;
    }
    const inset = Number(new URLSearchParams(location.search).get("inset") || 1);
    if (inset > 0) {
      for (const p of map.provinces) {
        let cx = 0, cy = 0;
        for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
          cx += this.screen[i * 2];
          cy += this.screen[i * 2 + 1];
        }
        cx /= p.vertexCount;
        cy /= p.vertexCount;
        for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
          const x = this.screen[i * 2], y = this.screen[i * 2 + 1];
          const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
          const k = Math.max(0, d - inset) / d;
          this.screen[i * 2] = cx + dx * k;
          this.screen[i * 2 + 1] = cy + dy * k;
        }
      }
    }
    this.vbo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, this.screen, gl2.STATIC_DRAW);
    this.ibo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl2.bufferData(gl2.ELEMENT_ARRAY_BUFFER, map.indices, gl2.STATIC_DRAW);
    this.setView(480, 300, 1, 0, 0);
  }
  screenCoords() {
    return this.screen;
  }
  screenOf(provinceId) {
    const p = this.map.provinces[provinceId];
    if (this.map.screenSpace) return [(p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2];
    return worldToScreen(this.map.vp, (p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2);
  }
  setView(cx, cy, zoom2, panx, pany) {
    this.center = [cx, cy];
    this.zoom = zoom2;
    this.pan = [panx, pany];
  }
  project(x, y) {
    return [
      (x - this.center[0]) * this.zoom + this.center[0] + this.pan[0],
      (y - this.center[1]) * this.zoom + this.center[1] + this.pan[1]
    ];
  }
  draw(colors, only) {
    const gl2 = this.gl;
    gl2.disable(gl2.DEPTH_TEST);
    gl2.disable(gl2.STENCIL_TEST);
    gl2.disable(gl2.CULL_FACE);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.colorMask(true, true, true, true);
    gl2.viewport(0, 0, 960, 600);
    gl2.useProgram(this.program);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl2.uniform2f(gl2.getUniformLocation(this.program, "uCenter"), this.center[0], this.center[1]);
    gl2.uniform2f(gl2.getUniformLocation(this.program, "uPan"), this.pan[0], this.pan[1]);
    gl2.uniform1f(gl2.getUniformLocation(this.program, "uZoom"), this.zoom);
    const uColor = gl2.getUniformLocation(this.program, "uColor");
    for (const p of this.map.provinces) {
      if (only && !only.has(p.id)) continue;
      gl2.uniform4f(uColor, colors[p.id * 3], colors[p.id * 3 + 1], colors[p.id * 3 + 2], 1);
      gl2.drawElements(gl2.TRIANGLES, p.indexCount, gl2.UNSIGNED_SHORT, p.indexOffset * 2);
    }
  }
  inverse(sx, sy) {
    const [ox, oy] = worldToScreen(this.map.vp, 0, 0);
    const [ex, ey] = worldToScreen(this.map.vp, 1, 0);
    const [fx, fy] = worldToScreen(this.map.vp, 0, 1);
    const bx = ex - ox, by = ey - oy;
    const dx = fx - ox, dy = fy - oy;
    const det = bx * dy - by * dx;
    const px = sx - ox, py = sy - oy;
    return [(px * dy - py * dx) / det, (py * bx - px * by) / det];
  }
  pick(sx, sy) {
    const [px, py] = this.inverse(
      (sx - this.center[0] - this.pan[0]) / this.zoom + this.center[0],
      (sy - this.center[1] - this.pan[1]) / this.zoom + this.center[1]
    );
    for (const p of this.map.provinces) {
      if (px < p.bbox[0] || px > p.bbox[2] || py < p.bbox[1] || py > p.bbox[3]) continue;
      for (let i = 0; i < p.indexCount; i += 3) {
        const a = this.map.indices[p.indexOffset + i];
        const b = this.map.indices[p.indexOffset + i + 1];
        const c = this.map.indices[p.indexOffset + i + 2];
        if (this.pointInTri(px, py, a, b, c)) return p.id;
      }
    }
    return -1;
  }
  pointInTri(px, py, a, b, c) {
    const s = this.map.positions;
    const ax = s[a * 2], ay = s[a * 2 + 1];
    const bx = s[b * 2], by = s[b * 2 + 1];
    const cx = s[c * 2], cy = s[c * 2 + 1];
    const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
    const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
    const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  }
};

// src/ts/game/audio.ts
var FILES = {
  click: "Button_-_Click.m4a",
  open: "Open.m4a",
  purchase: "Purchase.m4a",
  get: "Get_1.m4a",
  get2: "Get_2.m4a",
  cheer: "Cheer.m4a",
  lose: "Lose_1.m4a",
  youLose: "You_Lose_(5).m4a",
  attack1: "Attack_1.m4a",
  attack2: "Attack_2.m4a",
  attack3: "Attack_3.m4a",
  damage1: "Damage_1.m4a",
  damage2: "Damage_2.m4a",
  damage3: "Damage_3.m4a",
  theme: "Rezoner-Pirates-Theme.m4a",
  happy: "Happy_walk.m4a",
  nuke: "etfx_explosion_nuke.m4a",
  power: "Special_&_Powerup_(11).m4a"
};
var GameAudio = class {
  base;
  muted = false;
  theme = null;
  constructor(base) {
    this.base = base;
  }
  url(key) {
    const f = FILES[key];
    return f ? `${this.base}/audio/${encodeURIComponent(f)}` : null;
  }
  play(key, volume = 0.5) {
    if (this.muted) return;
    const src = this.url(key);
    if (!src) return;
    try {
      const a = new Audio(src);
      a.volume = volume;
      void a.play().catch(() => {
      });
    } catch {
    }
  }
  playTheme() {
    if (this.muted || !FILES.theme) return;
    if (!this.theme) {
      this.theme = new Audio(this.url("theme"));
      this.theme.loop = true;
      this.theme.volume = 0.25;
    }
    void this.theme.play().catch(() => {
    });
  }
  setMuted(m) {
    this.muted = m;
    if (this.theme) {
      if (m) this.theme.pause();
      else void this.theme.play().catch(() => {
      });
    }
  }
};

// src/ts/game/ball-renderer.ts
var VS5 = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec4 uRect;
uniform vec2 uView;
out vec2 vUV;
void main() {
  vec2 px = uRect.xy + aPos * uRect.zw;
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);
  vUV = vec2(aPos.x, aPos.y);
}`;
var FS5 = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUV);
  if (c.a < 0.004) discard;
  outColor = c;
}`;
var BallRenderer = class {
  gl;
  program;
  vbo;
  shadowProgram;
  textures = /* @__PURE__ */ new Map();
  shadeTexture = null;
  constructor(gl2) {
    this.gl = gl2;
    const vs = gl2.createShader(gl2.VERTEX_SHADER);
    gl2.shaderSource(vs, VS5);
    gl2.compileShader(vs);
    const fs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(fs, FS5);
    gl2.compileShader(fs);
    const prog = gl2.createProgram();
    gl2.attachShader(prog, vs);
    gl2.attachShader(prog, fs);
    gl2.linkProgram(prog);
    this.program = prog;
    this.vbo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), gl2.STATIC_DRAW);
    const svs = gl2.createShader(gl2.VERTEX_SHADER);
    gl2.shaderSource(svs, VS5);
    gl2.compileShader(svs);
    const sfs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(sfs, `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 o;
void main() {
  vec2 d = (vUV - 0.5) * vec2(1.0, 2.4);
  float r = length(d);
  float a = smoothstep(0.5, 0.32, r) * 0.30;
  o = vec4(0.0, 0.0, 0.0, a);
}`);
    gl2.compileShader(sfs);
    this.shadowProgram = gl2.createProgram();
    gl2.attachShader(this.shadowProgram, svs);
    gl2.attachShader(this.shadowProgram, sfs);
    gl2.linkProgram(this.shadowProgram);
  }
  drawShadows(balls) {
    const gl2 = this.gl;
    gl2.useProgram(this.shadowProgram);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.uniform2f(gl2.getUniformLocation(this.shadowProgram, "uView"), 960, 600);
    const uRect = gl2.getUniformLocation(this.shadowProgram, "uRect");
    for (const b of balls) {
      gl2.uniform4f(uRect, b.x - b.size * 0.62, b.y + b.size * 0.18, b.size * 1.24, b.size * 0.55);
      gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
    }
  }
  async loadTexture(name, url) {
    const gl2 = this.gl;
    const blob = await fetch(url).then((r) => r.blob());
    const bitmap = await createImageBitmap(blob);
    const tex = gl2.createTexture();
    gl2.bindTexture(gl2.TEXTURE_2D, tex);
    gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA, gl2.RGBA, gl2.UNSIGNED_BYTE, bitmap);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
    bitmap.close();
    this.textures.set(name, tex);
  }
  drawFaces(balls) {
    const gl2 = this.gl;
    gl2.useProgram(this.program);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.uniform2f(gl2.getUniformLocation(this.program, "uView"), 960, 600);
    gl2.uniform1i(gl2.getUniformLocation(this.program, "uTex"), 0);
    const uRect = gl2.getUniformLocation(this.program, "uRect");
    const eyes = this.textures.get("eyes");
    const mouth = this.textures.get("mouth");
    if (!eyes || !mouth) return;
    for (const b of balls) {
      gl2.activeTexture(gl2.TEXTURE0);
      gl2.bindTexture(gl2.TEXTURE_2D, eyes);
      gl2.uniform4f(uRect, b.x - b.size * 0.31, b.y - b.size * 0.06, b.size * 0.62, b.size * 0.14);
      gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
      gl2.bindTexture(gl2.TEXTURE_2D, mouth);
      gl2.uniform4f(uRect, b.x - b.size * 0.14, b.y + b.size * 0.12, b.size * 0.28, b.size * 0.155);
      gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
    }
  }
  ensureShade() {
    const gl2 = this.gl;
    if (this.shadeTexture) return this.shadeTexture;
    const S = 64;
    const c = document.createElement("canvas");
    c.width = S;
    c.height = S;
    const g = c.getContext("2d");
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const nx = (x + 0.5) / S * 2 - 1, ny = (y + 0.5) / S * 2 - 1;
      const r = Math.hypot(nx, ny);
      let a = Math.max(0, Math.min(1, (r - 0.72) / 0.28)) * 0.38;
      if (ny > 0.2) a *= 1.25;
      const i = (y * S + x) * 4;
      img.data[i] = 0;
      img.data[i + 1] = 0;
      img.data[i + 2] = 0;
      img.data[i + 3] = Math.round(Math.min(1, a) * 255);
    }
    g.putImageData(img, 0, 0);
    const tex = gl2.createTexture();
    gl2.bindTexture(gl2.TEXTURE_2D, tex);
    gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA, gl2.RGBA, gl2.UNSIGNED_BYTE, c);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
    gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
    this.shadeTexture = tex;
    return tex;
  }
  drawShade(balls) {
    const gl2 = this.gl;
    const tex = this.ensureShade();
    gl2.useProgram(this.program);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.bindTexture(gl2.TEXTURE_2D, tex);
    gl2.uniform2f(gl2.getUniformLocation(this.program, "uView"), 960, 600);
    gl2.uniform1i(gl2.getUniformLocation(this.program, "uTex"), 0);
    const uRect = gl2.getUniformLocation(this.program, "uRect");
    for (const b of balls) {
      gl2.uniform4f(uRect, b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
      gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
    }
  }
  draw(balls) {
    const gl2 = this.gl;
    gl2.useProgram(this.program);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.uniform2f(gl2.getUniformLocation(this.program, "uView"), 960, 600);
    gl2.uniform1i(gl2.getUniformLocation(this.program, "uTex"), 0);
    const uRect = gl2.getUniformLocation(this.program, "uRect");
    for (const b of balls) {
      const tex = this.textures.get(b.tex);
      if (!tex) continue;
      gl2.activeTexture(gl2.TEXTURE0);
      gl2.bindTexture(gl2.TEXTURE_2D, tex);
      gl2.uniform4f(uRect, b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
      gl2.drawArrays(gl2.TRIANGLE_STRIP, 0, 4);
    }
  }
};

// src/ts/game/edge-renderer.ts
var VS6 = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos.x / 960.0 * 2.0 - 1.0, 1.0 - aPos.y / 600.0 * 2.0, 0.0, 1.0); }`;
var FS6 = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 o;
void main() { o = uColor; }`;
var EdgeRenderer = class {
  gl;
  program;
  vbo;
  ibo;
  count = 0;
  constructor(gl2, map, screen) {
    this.gl = gl2;
    const vs = gl2.createShader(gl2.VERTEX_SHADER);
    gl2.shaderSource(vs, VS6);
    gl2.compileShader(vs);
    const fs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(fs, FS6);
    gl2.compileShader(fs);
    const prog = gl2.createProgram();
    gl2.attachShader(prog, vs);
    gl2.attachShader(prog, fs);
    gl2.linkProgram(prog);
    this.program = prog;
    const edges = [];
    for (const p of map.provinces) {
      const counts = /* @__PURE__ */ new Map();
      for (let i = 0; i < p.indexCount; i += 3) {
        const a = map.indices[p.indexOffset + i];
        const b = map.indices[p.indexOffset + i + 1];
        const c = map.indices[p.indexOffset + i + 2];
        for (const [u, v] of [[a, b], [b, c], [c, a]]) {
          const key = u < v ? u * 1e5 + v : v * 1e5 + u;
          counts.set(key, (counts.get(key) || 0) + 1);
        }
      }
      for (const [key, n] of counts) {
        if (n !== 1) continue;
        const u = Math.floor(key / 1e5), v = key % 1e5;
        edges.push(u, v);
      }
    }
    this.count = edges.length;
    this.vbo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, screen, gl2.STATIC_DRAW);
    this.ibo = gl2.createBuffer();
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl2.bufferData(gl2.ELEMENT_ARRAY_BUFFER, new Uint16Array(edges), gl2.STATIC_DRAW);
  }
  draw(alpha = 0.55) {
    const gl2 = this.gl;
    gl2.useProgram(this.program);
    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 0, 0);
    gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl2.uniform4f(gl2.getUniformLocation(this.program, "uColor"), 0.78, 0.8, 0.81, alpha);
    gl2.drawElements(gl2.LINES, this.count, gl2.UNSIGNED_SHORT, 0);
  }
};

// src/ts/game/game.ts
var NEUTRAL = [1, 1, 1];
var BLUE = [0.27, 0.49, 0.75];
var RED = [0.85, 0.34, 0.32];
var SELECT = [1, 0.83, 0.32];
var THIRD = [0.55, 0.42, 0.72];
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var sfxMuted = false;
try {
  sfxMuted = localStorage.getItem("cbww.mute") === "1";
} catch {
}
var gameAudio = new GameAudio("assets");
function sfx(kind) {
  if (sfxMuted) return;
  if (kind === "click") gameAudio.play("click", 0.4);
  else if (kind === "attack") gameAudio.play(["attack1", "attack2", "attack3"][Math.floor(Math.random() * 3)], 0.45);
  else if (kind === "capture") gameAudio.play("get", 0.5);
  else gameAudio.play("damage1", 0.4);
}
var SHOW_EDGES = new URLSearchParams(location.search).get("edges") === "1";
var BALL_SHADE = false;
var BALL_SCALE = Number(new URLSearchParams(location.search).get("bs") || 1);
var NY_OFF = Number(new URLSearchParams(location.search).get("ny") || 6);
var NUM_ALL = new URLSearchParams(location.search).get("nums") === "1";
var FACE_REPLAY = new URLSearchParams(location.search).get("face") === "1";
var FACE_MASKS = new URLSearchParams(location.search).get("fm") === "1";
async function startGame(gl2, canvas2, base, country = "china") {
  const hideUi = new URLSearchParams(location.search).get("ui") !== "1";
  const noBg = new URLSearchParams(location.search).get("nobg") === "1";
  const replayMode = new URLSearchParams(location.search).get("mode") === "replay" || new URLSearchParams(location.search).has("tscene");
  const noEvents = new URLSearchParams(location.search).has("noevents");
  const aiLevel = new URLSearchParams(location.search).get("ai") || "normal";
  const mode = new URLSearchParams(location.search).get("mode") || "conquest";
  const timeLimit = Math.max(10, Number(new URLSearchParams(location.search).get("limit") || 180));
  const AI = {
    easy: { interval: 30, chance: 0.15, growth: 0.4 },
    normal: { interval: 20, chance: 0.2, growth: 0.5 },
    hard: { interval: 10, chance: 0.4, growth: 0.7 }
  }[aiLevel];
  const MAP_ALIAS = { united_states: "usa", us: "usa", uk: "china" };
  const wantedMap = new URLSearchParams(location.search).get("map") || MAP_ALIAS[country] || country;
  let mapName = wantedMap;
  let map;
  try {
    map = await loadProvinces(base, wantedMap);
  } catch {
    mapName = "china";
    map = await loadProvinces(base, "china");
  }
  let palette = { player: [0.85, 0.34, 0.32], enemy: [0.27, 0.49, 0.75] };
  try {
    const maps = await fetch(`${base}/map/maps.json`).then((r) => r.json());
    if (maps[mapName]) palette = maps[mapName];
  } catch {
  }
  const renderer = new MapRenderer2(gl2, map);
  let bgReplay = null;
  let bgImage = null;
  let bgSceneName = "";
  const SCENE_PAN = { canada60: [0, 0], russia60: [0, 0], australia60: [0, 0] };
  let bgSkip = [];
  const bgExtra = [];
  let bgStart = 0;
  const ballAnchors = /* @__PURE__ */ new Map();
  let anchorsLoaded = false;
  try {
    const anchorData = await fetch(`${base}/map/${mapName}/anchors.json`).then((r) => r.ok ? r.json() : null);
    if (anchorData) {
      for (const [k, v] of Object.entries(anchorData)) ballAnchors.set(Number(k), v);
      anchorsLoaded = ballAnchors.size > 0;
    }
  } catch {
  }
  try {
    const SCENE_ALIAS = { usa: "usa60", afghanistan: "gp-af", brazil: "brazil60", canada: "canada60", russia: "russia60", australia: "australia60" };
    const bgScene = new URLSearchParams(location.search).get("tscene") || (mapName === "china" ? "gameplay60" : SCENE_ALIAS[mapName] || mapName);
    bgImage = !replayMode || noBg ? null : await loadBackground(gl2, `${base}/scene/${bgScene}`);
    const sceneAssets = bgImage || noBg || !replayMode ? null : await loadScene(`${base}/scene/${bgScene}`);
    bgSceneName = bgScene;
    if (sceneAssets) {
      bgReplay = new SceneReplay(gl2, sceneAssets, { skipClear: true });
      await bgReplay.loadTextures(`${base}/scene/${bgScene}`);
      const keep = /* @__PURE__ */ new Set();
      sceneAssets.scene.draws.forEach((_, i) => keep.add(i));
      bgSkip = sceneAssets.scene.draws.map((_, i) => i).filter((i) => !keep.has(i));
      window.__BGINFO__ = { total: sceneAssets.scene.draws.length, skip: bgSkip.length };
    } else {
      window.__BGINFO__ = { total: 0, skip: 0, baked: true };
    }
    if (replayMode && !new URLSearchParams(location.search).get("tscene") && mapName === "china") {
      const SLICES = [["gp36", 0.5], ["gp84", 1.2], ["gp108", 1.6], ["gp120", 1.9], ["gp150", 2.2], ["gp180", 2.8], ["gp240", 3.5], ["gp300", 4.5], ["gp360", 5.8], ["gp600", 8], ["gp720", 11], ["gp900", 13], ["gp1200", 18], ["gp1500", 24], ["gp1800", 28], ["gp2400", 36], ["gp3000", 48], ["gp3600", 55], ["gp4200", 65], ["gp4800", 76], ["gp5400", 85], ["gp7200", 110], ["gp10800", 150], ["gp14400", 200], ["gp18000", 260], ["gp21600", 320], ["gp420", 6], ["gp1020", 14], ["gp1620", 23], ["gp2520", 36], ["gp5700", 81], ["gp1980", 28], ["gp5100", 72], ["gp10500", 149], ["gp13800", 196], ["gp5880", 90], ["gp7800", 120], ["gp10380", 160], ["gp17400", 275], ["gp12900", 202], ["gp14700", 232], ["gp16500", 262], ["gp18300", 292], ["gp9000", 135], ["gp12000", 190], ["gp15600", 248], ["gp19200", 305], ["gp20400", 322], ["gp9600", 148], ["gp6600", 100], ["gp9660", 152], ["gp11400", 182], ["gp8400", 132], ["gp19800", 315], ["gp21000", 342]];
      const loading = /* @__PURE__ */ new Set();
      const loadSlice = async (n, at) => {
        loading.add(n);
        try {
          const img = await loadBackground(gl2, `${base}/scene/${n}`);
          if (img) {
            bgExtra.push({ img, at });
            return;
          }
          const a = await loadScene(`${base}/scene/${n}`);
          const r = new SceneReplay(gl2, a, { skipClear: true });
          await r.loadTextures(`${base}/scene/${n}`);
          bgExtra.push({ replay: r, skip: [], at });
        } catch {
        }
      };
      for (const [n, at] of SLICES.slice(0, 3)) void loadSlice(n, at);
      window.__SLICE_KICK__ = (el) => {
        for (const [n, at] of SLICES) {
          if (at <= el + 4 && !loading.has(n) && !bgExtra.some((e) => e.at === at)) void loadSlice(n, at);
        }
      };
    }
    const mul4 = (a, b) => {
      const o = new Array(16).fill(0);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
      return o;
    };
    const xf4 = (m, x, y, z) => {
      const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w];
    };
    if (!anchorsLoaded && sceneAssets) for (const d of sceneAssets.scene.draws) {
      if (d.kind === "clear" || d.program !== 3474) continue;
      const flag = (d.textures || []).find((t) => t.target === 3553 && sceneAssets.textures[t.id]?.w === 256);
      if (!flag || d.count < 20 || d.count > 400) continue;
      const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
      const bi2 = pos ? sceneAssets.bufferIndex[pos.buffer] : null;
      const pb = bi2 ? sceneAssets.buffers.subarray(bi2.offset, bi2.offset + bi2.length) : null;
      const o2w = d.uniforms["hlslcc_mtx4x4unity_ObjectToWorld[0]"]?.value;
      const vp = d.uniforms["hlslcc_mtx4x4unity_MatrixVP[0]"]?.value;
      if (!pb || !o2w || !vp || !pos) continue;
      const dv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
      const m = mul4(vp, o2w);
      const stride = pos.stride || 12, off = pos.offset || 0, n = Math.min(80, Math.floor((pb.length - off) / stride));
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < n; i++) {
        const o = off + i * stride;
        if (o + 12 > pb.length) break;
        const [x, y] = xf4(m, dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true));
        const sx = (x * 0.5 + 0.5) * 960, sy = (1 - (y * 0.5 + 0.5)) * 600;
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
      if (x1 - x0 < 8 || y1 - y0 < 8) continue;
      const cxs = (x0 + x1) / 2, cys = (y0 + y1) / 2, sz = Math.max(x1 - x0, y1 - y0);
      let best = -1, bd = 1e9;
      for (const p of map.provinces) {
        const sc = renderer.screenOf(p.id);
        const dist = (sc[0] - cxs) ** 2 + (sc[1] - cys) ** 2;
        if (dist < bd) {
          bd = dist;
          best = p.id;
        }
      }
      if (best >= 0 && bd < 3600) ballAnchors.set(best, { x: cxs, y: cys, size: sz });
    }
  } catch {
    bgReplay = null;
  }
  const edges = new EdgeRenderer(gl2, map, renderer.screenCoords());
  const balls = new BallRenderer(gl2);
  const FLAGS = ["china", "russia", "usa", "mongolia", "canada", "brazil", "australia", "turkey", "france", "southkorea", "afghanistan", "algeria"];
  for (const f of FLAGS) await balls.loadTexture(f, `${base}/map/flags/${f}.png`);
  const enemyFlag = palette.enemyFlag || "mongolia";
  if (!FLAGS.includes(enemyFlag)) await balls.loadTexture(enemyFlag, `${base}/map/flags/${enemyFlag}.png`);
  const thirdFlag = palette.thirdFlag || enemyFlag;
  if (!FLAGS.includes(thirdFlag)) await balls.loadTexture(thirdFlag, `${base}/map/flags/${thirdFlag}.png`);
  await balls.loadTexture("eyes", `${base}/map/ui/eyes.png`);
  await balls.loadTexture("mouth", `${base}/map/ui/mouth.png`);
  const owner = new Uint8Array(map.provinces.length);
  const troops = new Float32Array(map.provinces.length);
  const rnd = mulberry(1337);
  const close = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.12;
  for (const p of map.provinces) {
    owner[p.id] = close(p.color, palette.player) ? 2 : close(p.color, palette.enemy) ? 1 : palette.third && close(p.color, palette.third) ? 3 : 0;
    troops[p.id] = owner[p.id] === 0 ? 0 : 10;
  }
  let selected = -1;
  const SAVE_KEY = `cbww.save.v2.${mapName}`;
  let savedCardLevels = null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw && !location.search.includes("new=1")) {
      const data = JSON.parse(raw);
      if (data.owner?.length === owner.length && data.country === country) {
        for (let i = 0; i < owner.length; i++) {
          owner[i] = data.owner[i];
          troops[i] = data.troops[i];
        }
        if (data.cards) savedCardLevels = data.cards;
      }
    }
  } catch {
  }
  let drag = null;
  let hover = null;
  let bonusUntil = 0;
  let eventOpen = false;
  const events = [];
  let nextEventAt = 20;
  let startedAt = performance.now();
  let gameOver = false;
  let growthUntil = 0;
  let streak = 0;
  let lastThreat = 0;
  let lastThreatSfx = 0;
  let streakUntil = 0;
  let nextAttackUntil = 0;
  const flights = [];
  const battles = [];
  const floats = [];
  const flashes = [];
  const shakes = [];
  const colors = new Float32Array(map.provinces.length * 3);
  const initialOwner = new Uint8Array(map.provinces.length);
  const save = () => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ owner: [...owner], troops: [...troops].map((t) => +t.toFixed(1)), country, cards: cards.map((c) => c.level) }));
    } catch {
    }
  };
  initialOwner.set(owner);
  const changed = () => {
    const s = /* @__PURE__ */ new Set();
    for (let i = 0; i < owner.length; i++) if (owner[i] !== initialOwner[i]) s.add(i);
    return s;
  };
  const refresh = () => {
    for (const p of map.provinces) {
      const c = owner[p.id] === 2 ? RED : owner[p.id] === 1 ? BLUE : owner[p.id] === 3 ? THIRD : NEUTRAL;
      colors[p.id * 3] = c[0];
      colors[p.id * 3 + 1] = c[1];
      colors[p.id * 3 + 2] = c[2];
    }
    if (selected >= 0) {
      colors[selected * 3] = SELECT[0];
      colors[selected * 3 + 1] = SELECT[1];
      colors[selected * 3 + 2] = SELECT[2];
    }
  };
  refresh();
  let faceQuads = [];
  let faceSprite = [];
  try {
    faceQuads = await fetch(`${base}/map/${mapName}/face_quads.json`).then((r) => r.ok ? r.json() : []);
  } catch {
    faceQuads = [];
  }
  if (faceQuads.length && FACE_MASKS) {
    const img = new Image();
    img.src = `${base}/scene/gameplay/textures/357.png`;
    try {
      await img.decode();
    } catch {
      faceQuads = [];
    }
    faceSprite = faceQuads.map((q) => {
      const w = Math.max(1, Math.round(q.w)), h = Math.max(1, Math.round(q.h));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.drawImage(img, q.u0 * img.width, q.v0 * img.height, (q.u1 - q.u0) * img.width, (q.v1 - q.v0) * img.height, 0, 0, w, h);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = `rgba(${Math.round(q.color[0] * 255)},${Math.round(q.color[1] * 255)},${Math.round(q.color[2] * 255)},${q.color[3] ?? 1})`;
      g.fillRect(0, 0, w, h);
      return c;
    });
  }
  const NUM_H = 11;
  const digitSprites = /* @__PURE__ */ new Map();
  for (const d of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
    const img = new Image();
    img.src = `${base}/map/ui/num_${d}.png`;
    try {
      await img.decode();
    } catch {
      continue;
    }
    const w = Math.max(3, Math.round(NUM_H * img.width / img.height));
    const S = 4;
    const tw = w * S, th = NUM_H * S;
    const tmp = document.createElement("canvas");
    tmp.width = tw;
    tmp.height = th;
    const tg = tmp.getContext("2d");
    tg.imageSmoothingEnabled = true;
    tg.drawImage(img, 0, 0, tw, th);
    const src = tg.getImageData(0, 0, tw, th);
    const dst = tg.createImageData(tw, th);
    for (let i = 0; i < src.data.length; i += 4) {
      const a = src.data[i + 3];
      if (a >= 150) {
        dst.data[i] = 255;
        dst.data[i + 1] = 255;
        dst.data[i + 2] = 255;
        dst.data[i + 3] = 255;
      } else if (a >= 60) {
        dst.data[i] = 38;
        dst.data[i + 1] = 38;
        dst.data[i + 2] = 42;
        dst.data[i + 3] = 255;
      } else {
        dst.data[i + 3] = 0;
      }
    }
    tg.putImageData(dst, 0, 0);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = NUM_H;
    const g = c.getContext("2d");
    g.imageSmoothingEnabled = true;
    g.drawImage(tmp, 0, 0, w, NUM_H);
    digitSprites.set(d, c);
  }
  const overlay = document.createElement("canvas");
  overlay.width = 960;
  overlay.height = 600;
  overlay.style.cssText = "position:absolute;inset:0;pointer-events:none";
  canvas2.parentElement?.appendChild(overlay);
  const ctx2d = overlay.getContext("2d");
  const topbar = document.createElement("div");
  topbar.style.cssText = "position:absolute;left:10px;top:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;z-index:6;max-width:calc(100% - 120px)";
  canvas2.parentElement?.appendChild(topbar);
  const picker = document.createElement("select");
  picker.title = "\u56FD\u5BB6\u65D7\u5E1C";
  picker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const f of FLAGS) {
    const o = document.createElement("option");
    o.value = f;
    o.textContent = f;
    o.selected = f === country;
    picker.appendChild(o);
  }
  picker.addEventListener("change", () => {
    location.search = `?game=1&country=${picker.value}`;
  });
  topbar.appendChild(picker);
  const aiPicker = document.createElement("select");
  aiPicker.title = "AI \u96BE\u5EA6";
  aiPicker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const lvl of ["easy", "normal", "hard"]) {
    const o = document.createElement("option");
    o.value = lvl;
    o.textContent = lvl;
    o.selected = lvl === aiLevel;
    aiPicker.appendChild(o);
  }
  aiPicker.addEventListener("change", () => {
    location.search = `?game=1&country=${country}&ai=${aiPicker.value}`;
  });
  topbar.appendChild(aiPicker);
  const modePicker = document.createElement("select");
  modePicker.title = "\u6E38\u620F\u6A21\u5F0F";
  modePicker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const m of ["conquest", "timed"]) {
    const o = document.createElement("option");
    o.value = m;
    o.textContent = m;
    o.selected = m === mode;
    modePicker.appendChild(o);
  }
  modePicker.addEventListener("change", () => {
    location.search = `?game=1&country=${country}&ai=${aiLevel}&mode=${modePicker.value}`;
  });
  topbar.appendChild(modePicker);
  const MAPS = ["china", "brazil", "canada", "russia", "australia", "usa", "afghanistan", "algeria"];
  const mapPicker = document.createElement("select");
  mapPicker.title = "\u533A\u57DF\u5730\u56FE";
  mapPicker.style.cssText = "font:12px ui-monospace,monospace;padding:4px 6px;border-radius:6px;border:1px solid #bbb;background:#fff";
  for (const m of MAPS) {
    const o = document.createElement("option");
    o.value = m;
    o.textContent = m;
    o.selected = m === mapName;
    mapPicker.appendChild(o);
  }
  mapPicker.addEventListener("change", () => {
    const nextCountry = FLAGS.includes(mapPicker.value) ? mapPicker.value : country;
    location.search = `?game=1&country=${nextCountry}&map=${mapPicker.value}`;
  });
  topbar.appendChild(mapPicker);
  const muteBtn = document.createElement("button");
  muteBtn.textContent = sfxMuted ? "\u{1F507}" : "\u{1F50A}";
  muteBtn.style.cssText = "position:absolute;right:12px;top:10px;font:14px system-ui;padding:3px 7px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer;z-index:5";
  muteBtn.addEventListener("click", () => {
    sfxMuted = !sfxMuted;
    try {
      localStorage.setItem("cbww.mute", sfxMuted ? "1" : "0");
    } catch {
    }
    muteBtn.textContent = sfxMuted ? "\u{1F507}" : "\u{1F50A}";
  });
  canvas2.parentElement?.appendChild(muteBtn);
  if (hideUi) muteBtn.style.display = "none";
  const resetBtn = document.createElement("button");
  resetBtn.textContent = "\u91CD\u5F00";
  resetBtn.title = "\u6E05\u6863\u91CD\u5F00";
  resetBtn.style.cssText = "font:12px ui-monospace,monospace;padding:4px 8px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer";
  resetBtn.addEventListener("click", () => {
    try {
      localStorage.removeItem("cbww.save.v1");
    } catch {
    }
    location.search = `?game=1&country=${country}&new=1`;
  });
  topbar.appendChild(resetBtn);
  const helpBtn = document.createElement("button");
  helpBtn.textContent = "?";
  helpBtn.title = "\u73A9\u6CD5\u8BF4\u660E";
  helpBtn.style.cssText = "font:12px ui-monospace,monospace;padding:4px 8px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer";
  helpBtn.addEventListener("click", () => {
    tutorial.style.display = "block";
    eventOpen = true;
  });
  topbar.appendChild(helpBtn);
  const cardBar = document.createElement("div");
  cardBar.style.cssText = "position:absolute;right:12px;bottom:10px;display:flex;gap:8px;z-index:6";
  canvas2.parentElement?.appendChild(cardBar);
  if (hideUi) cardBar.style.display = "none";
  const cards = [
    { name: "\u5F81\u5175", cd: 2e4, last: -1e9, icon: "assets/map/ui/plus.png", invert: true, level: 1, run: () => applyAll(2 + 2 * cards[0].level) },
    { name: "\u7A81\u88AD", cd: 25e3, last: -1e9, icon: "assets/map/ui/arrow.png", invert: false, level: 1, run: () => {
      nextAttackUntil = performance.now() + (8e3 + 4e3 * cards[1].level);
    } },
    { name: "\u589E\u957F", cd: 3e4, last: -1e9, icon: "assets/map/ui/star.png", invert: true, level: 1, run: () => {
      growthUntil = simTime + (12e3 + 8e3 * cards[2].level) / 1e3;
    } }
  ];
  if (savedCardLevels) cards.forEach((c, i) => {
    c.level = Math.max(1, Math.min(3, savedCardLevels[i] ?? 1));
  });
  const cardLabels = [];
  const cardButtons = cards.map((c) => {
    const b = document.createElement("button");
    b.style.cssText = "min-width:96px;padding:8px 10px;border-radius:10px;border:1px solid #b8c0c2;background:url('assets/map/ui/card.png') center/100% 100% no-repeat,#fff;cursor:pointer;font:600 12px system-ui;line-height:1.2;color:#333;display:flex;align-items:center;justify-content:center;gap:4px";
    const img = document.createElement("img");
    img.src = c.icon;
    img.style.cssText = "width:16px;height:16px;display:block" + (c.invert ? ";filter:invert(1)" : "");
    const span = document.createElement("span");
    span.textContent = c.name;
    b.appendChild(img);
    b.appendChild(span);
    cardLabels.push(span);
    b.addEventListener("click", () => {
      const now = performance.now();
      if (now - c.last < c.cd || gameOver) return;
      c.last = now;
      c.run();
      c.level = Math.min(3, c.level + 1);
      logEvent(`\u4F7F\u7528 ${c.name}`, "#555");
      sfx("capture");
    });
    cardBar.appendChild(b);
    return b;
  });
  const hud2 = document.createElement("div");
  hud2.style.cssText = "position:absolute;left:12px;bottom:10px;font:13px/1.4 ui-monospace,monospace;color:#333;background:rgba(255,255,255,.75);padding:6px 8px;border-radius:6px";
  canvas2.parentElement?.appendChild(hud2);
  if (hideUi) {
    topbar.style.display = "none";
    hud2.style.display = "none";
  }
  const logBox = document.createElement("div");
  logBox.style.cssText = "position:absolute;right:12px;top:48px;width:220px;max-height:132px;overflow:hidden;font:12px/1.5 ui-monospace,monospace;color:#333;background:rgba(255,255,255,.78);border-radius:8px;padding:6px 8px;display:flex;flex-direction:column-reverse;gap:2px;z-index:5";
  canvas2.parentElement?.appendChild(logBox);
  if (hideUi) logBox.style.display = "none";
  const logEvent = (text, color = "#333") => {
    const line = document.createElement("div");
    line.textContent = text;
    line.style.color = color;
    logBox.prepend(line);
    while (logBox.childElementCount > 5) logBox.lastElementChild?.remove();
  };
  const modal = document.createElement("div");
  modal.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:320px;background:rgba(255,255,255,.97);border:1px solid #cfd4d6;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:16px;font:14px/1.5 system-ui,sans-serif;display:none;z-index:10;text-align:center";
  canvas2.parentElement?.appendChild(modal);
  const applyAll = (n) => {
    for (const p of map.provinces) if (owner[p.id] === 2) troops[p.id] = Math.min(80, troops[p.id] + n);
    refresh();
  };
  const endModal = document.createElement("div");
  endModal.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:300px;background:rgba(255,255,255,.97);border:1px solid #cfd4d6;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.3);padding:18px;font:14px/1.6 system-ui,sans-serif;display:none;z-index:11;text-align:center";
  canvas2.parentElement?.appendChild(endModal);
  const showEnd = (win, reason = "") => {
    if (gameOver) return;
    gameOver = true;
    const secs = Math.round((performance.now() - startedAt) / 1e3);
    let mine = 0;
    for (let i = 0; i < owner.length; i++) if (owner[i] === 2) mine++;
    endModal.innerHTML = "";
    const t = document.createElement("div");
    t.textContent = win ? "\u80DC\u5229" : "\u5931\u8D25";
    t.style.cssText = "font-weight:800;font-size:26px;margin-bottom:6px;color:" + (win ? "#2e7d32" : "#b3261e");
    const info = document.createElement("div");
    info.textContent = `${reason ? reason + " \xB7 " : ""}\u7528\u65F6 ${secs} \u79D2 \xB7 \u5360\u9886 ${mine} \u7701`;
    info.style.cssText = "color:#555;margin-bottom:12px";
    const again = document.createElement("button");
    again.textContent = "\u518D\u6765\u4E00\u5C40";
    again.style.cssText = "display:block;width:100%;padding:9px;border-radius:8px;border:1px solid #b8c0c2;background:#f3f6f2;cursor:pointer;font:14px system-ui";
    again.addEventListener("click", () => {
      try {
        localStorage.removeItem("cbww.save.v1");
      } catch {
      }
      location.search = `?game=1&country=${country}&new=1`;
    });
    endModal.appendChild(t);
    endModal.appendChild(info);
    endModal.appendChild(again);
    endModal.style.display = hideUi ? "none" : "block";
    try {
      if (!sfxMuted) gameAudio.play(win ? "cheer" : "youLose", 0.6);
    } catch {
    }
  };
  const tutorial = document.createElement("div");
  tutorial.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:340px;background:rgba(255,255,255,.97);border:1px solid #cfd4d6;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.3);padding:18px;font:13px/1.7 system-ui,sans-serif;display:none;z-index:12";
  canvas2.parentElement?.appendChild(tutorial);
  tutorial.innerHTML = `<div style="font-weight:800;font-size:17px;margin-bottom:6px">\u73A9\u6CD5</div>
      \u6309\u4F4F\u81EA\u5DF1\u7684\u7EA2\u8272\u7701\u4EFD\uFF0C\u62D6\u5230\u76F8\u90BB\u7701\u4EFD\u677E\u5F00\u5373\u53EF\u51FA\u5175\uFF1B\u4E5F\u53EF\u4EE5\u5148\u70B9\u81EA\u5DF1\u7684\u7701\uFF0C\u518D\u70B9\u76EE\u6807\u7701\u3002<br/>
      \u5175\u529B\u6BCF\u79D2\u589E\u957F\uFF0C\u53F3\u952E\u62D6\u52A8\u5730\u56FE\uFF0C\u6EDA\u8F6E\u7F29\u653E\u3002<br/>
      \u53F3\u4E0B\u89D2\u4E09\u5F20\u5361\uFF1A\u5F81\u5175\u3001\u7A81\u88AD\u3001\u589E\u957F\uFF0C\u6709\u51B7\u5374\u3002<br/>
      \u6D88\u706D\u5168\u90E8\u84DD\u8272\u7701\u4EFD\u5373\u80DC\u5229\u3002`;
  {
    const ok = document.createElement("button");
    ok.textContent = "\u5F00\u59CB";
    ok.style.cssText = "display:block;width:100%;margin-top:10px;padding:8px;border-radius:8px;border:1px solid #b8c0c2;background:#f3f6f2;cursor:pointer;font:13px system-ui";
    ok.addEventListener("click", () => {
      tutorial.style.display = "none";
      eventOpen = false;
      try {
        localStorage.setItem("cbww.seen", "1");
      } catch {
      }
    });
    tutorial.appendChild(ok);
  }
  const hint = document.createElement("div");
  hint.textContent = "\u70B9\u81EA\u5DF1\u7684\u7701\u4EFD \u2192 \u70B9\u76F8\u90BB\u654C\u65B9\u7701\u4EFD\uFF08\u8FDE\u70B9\u4E24\u4E0B\uFF09\u8FDB\u653B\uFF1B\u53F3\u4E0A\u201C\u73A9\u6CD5\u201D\u770B\u5B8C\u6574\u8BF4\u660E";
  hint.style.cssText = "position:absolute;left:50%;bottom:14px;transform:translateX(-50%);padding:6px 12px;border-radius:999px;background:rgba(20,22,26,.82);color:#fff;font:12px/1.5 system-ui;pointer-events:none;opacity:0;transition:opacity .4s;z-index:9";
  canvas2.parentElement?.appendChild(hint);
  if (!hideUi) {
    requestAnimationFrame(() => {
      hint.style.opacity = "1";
    });
    window.setTimeout(() => {
      hint.style.opacity = "0";
    }, 7e3);
  }
  const openEvent = () => {
    if (eventOpen) return;
    eventOpen = true;
    const events2 = [
      { title: "\u5F81\u5175\u4EE4", a: { label: "\u5168\u56FD +3 \u5175", run: () => applyAll(3) }, b: { label: "\u653B\u51FB +50%\uFF0812 \u79D2\uFF09", run: () => {
        bonusUntil = performance.now() + 12e3;
      } } },
      { title: "\u8865\u7ED9\u8F66\u961F", a: { label: "\u5168\u56FD +5 \u5175", run: () => applyAll(5) }, b: { label: "\u653B\u51FB +50%\uFF0810 \u79D2\uFF09", run: () => {
        bonusUntil = performance.now() + 1e4;
      } } },
      { title: "\u58EB\u6C14\u9AD8\u6DA8", a: { label: "\u653B\u51FB +50%\uFF0815 \u79D2\uFF09", run: () => {
        bonusUntil = performance.now() + 15e3;
      } }, b: { label: "\u5168\u56FD +4 \u5175", run: () => applyAll(4) } }
    ];
    const ev = events2[Math.floor(rnd() * events2.length)];
    modal.innerHTML = "";
    const h = document.createElement("div");
    h.textContent = ev.title;
    h.style.cssText = "font-weight:700;font-size:16px;margin-bottom:4px";
    modal.appendChild(h);
    const sub = document.createElement("div");
    sub.textContent = "\u9009\u62E9\u4E00\u9879\u589E\u76CA";
    sub.style.cssText = "color:#666;margin-bottom:10px";
    modal.appendChild(sub);
    for (const opt of [ev.a, ev.b]) {
      const btn = document.createElement("button");
      btn.textContent = opt.label;
      btn.style.cssText = "display:block;width:100%;margin:6px 0;padding:8px;border-radius:8px;border:1px solid #b8c0c2;background:#f3f6f2;cursor:pointer;font:13px system-ui";
      btn.addEventListener("click", () => {
        opt.run();
        modal.style.display = "none";
        eventOpen = false;
        sfx("click");
      });
      modal.appendChild(btn);
    }
    modal.style.display = "block";
  };
  const attack = (from, to) => {
    if (owner[from] !== 2 || owner[to] === 2) return;
    if (!map.adjacency[from].includes(to)) return;
    if (troops[from] <= 1) return;
    const now = performance.now();
    const existing = battles.find((b) => b.from === from && b.to === to);
    if (existing) existing.press = (existing.press || 0) + 1;
    else {
      const mult = (now < bonusUntil ? 1.5 : 1) * (now < nextAttackUntil ? 2 : 1);
      battles.push({ from, to, rate: 3.5 * mult, press: 0 });
    }
    if (now < nextAttackUntil) nextAttackUntil = 0;
    flights.push({ from, to, t0: now, tex: owner[from] === 2 ? country : owner[from] === 3 ? thirdFlag : enemyFlag });
    shakes.push({ id: from, until: now + 260 }, { id: to, until: now + 320 });
    const [sx, sy] = renderer.screenOf(to);
    const [px, py] = renderer.project(sx, sy);
    floats.push({ x: px, y: py - 16, text: "\u8FDB\u653B", color: "#b3261e", t0: now });
    refresh();
  };
  canvas2.addEventListener("contextmenu", (e) => e.preventDefault());
  const toCanvas = (e) => {
    const rect = canvas2.getBoundingClientRect();
    return [(e.clientX - rect.left) * (960 / rect.width), (e.clientY - rect.top) * (600 / rect.height)];
  };
  canvas2.addEventListener("pointerdown", (e) => {
    if (gameOver) return;
    if (e.button === 2) {
      const start = { x: e.clientX, y: e.clientY, pan: [...renderer.pan] };
      const move = (ev) => {
        renderer.pan = [start.pan[0] + ev.clientX - start.x, start.pan[1] + ev.clientY - start.y];
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      return;
    }
    const [x, y] = toCanvas(e);
    const hit = renderer.pick(x, y);
    if (hit >= 0 && owner[hit] === 2) {
      drag = { from: hit, x, y, moved: false };
      selected = hit;
      refresh();
      sfx("click");
      return;
    }
    if (selected >= 0 && hit >= 0 && hit !== selected) {
      attack(selected, hit);
      sfx(owner[hit] === 2 ? "capture" : "attack");
      selected = owner[hit] === 2 ? hit : -1;
      refresh();
      return;
    }
    selected = hit >= 0 && owner[hit] === 2 ? hit : -1;
    refresh();
  });
  canvas2.addEventListener("pointermove", (e) => {
    const [hx, hy] = toCanvas(e);
    hover = [hx, hy];
    if (!drag) return;
    const [x, y] = toCanvas(e);
    if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 5) drag.moved = true;
    drag.x = x;
    drag.y = y;
  });
  canvas2.addEventListener("pointerleave", () => {
    hover = null;
  });
  canvas2.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const [x, y] = toCanvas(e);
    const target = renderer.pick(x, y);
    const from = drag.from;
    const moved = drag.moved;
    drag = null;
    if (moved && target >= 0 && target !== from && owner[target] !== 2) {
      attack(from, target);
      sfx(owner[target] === 2 ? "capture" : "attack");
      selected = owner[target] === 2 ? target : -1;
    } else if (!moved) {
      selected = from;
    }
    refresh();
  });
  canvas2.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = canvas2.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (960 / rect.width);
    const my = (e.clientY - rect.top) * (600 / rect.height);
    const z0 = renderer.zoom;
    const z1 = Math.min(4, Math.max(0.6, z0 * (e.deltaY < 0 ? 1.1 : 0.9)));
    const sx = (mx - renderer.center[0] - renderer.pan[0]) / z0 + renderer.center[0];
    const sy = (my - renderer.center[1] - renderer.pan[1]) / z0 + renderer.center[1];
    renderer.zoom = z1;
    renderer.pan = [mx - renderer.center[0] - (sx - renderer.center[0]) * z1, my - renderer.center[1] - (sy - renderer.center[1]) * z1];
  }, { passive: false });
  let simTime = 0;
  let paused = new URLSearchParams(location.search).has("autopause");
  let aiTimer = 0;
  let saveTimer = 0;
  const simStep = (dtSim) => {
    simTime += dtSim;
    if (eventOpen || gameOver) return;
    saveTimer += dtSim;
    if (saveTimer >= 1) {
      saveTimer -= 1;
      save();
    }
    const rate = simTime < growthUntil ? 1.2 : 0.67;
    for (const p of map.provinces) if (owner[p.id] === 2) troops[p.id] = Math.min(50, troops[p.id] + rate * dtSim);
    for (let i = battles.length - 1; i >= 0; i--) {
      const b = battles[i];
      if (owner[b.from] === 0 || owner[b.to] === owner[b.from]) {
        battles.splice(i, 1);
        continue;
      }
      const step = b.rate * dtSim;
      if (troops[b.to] > 1.05) troops[b.to] = Math.max(1, troops[b.to] - step);
      else {
        b.hold = (b.hold || 0) + dtSim;
        if ((b.press || 0) < 2) continue;
      }
      if (troops[b.to] <= 1.05 && (b.press || 0) >= 2) {
        owner[b.to] = owner[b.from];
        troops[b.to] = 1;
        troops[b.from] = Math.max(1, troops[b.from] - 1);
        battles.splice(i, 1);
        events.push({ kind: "capture", province: b.to, owner: owner[b.to], at: simTime });
        if (!hideUi) {
          const [sx2, sy2] = renderer.screenOf(b.to);
          const [px2, py2] = renderer.project(sx2, sy2);
          floats.push({ x: px2, y: py2 - 16, text: "\u5360\u9886", color: "#2e7d32", t0: performance.now() });
          logEvent(`\u5360\u9886 #${b.to}`, "#2e7d32");
        }
        flashes.push({ id: b.to, until: performance.now() + 260 });
        refresh();
      }
    }
    if (!replayMode) {
      aiTimer += dtSim;
      if (aiTimer >= AI.interval && !eventOpen) {
        aiTimer = 0;
        for (const p of map.provinces) {
          const me = owner[p.id];
          if (me !== 1 && me !== 3) continue;
          const targets = map.adjacency[p.id].filter((q) => owner[q] !== me && owner[q] !== 0);
          if (!targets.length) continue;
          const t = aiLevel === "hard" ? targets.reduce((a, b) => troops[a] <= troops[b] ? a : b) : targets[Math.floor(rnd() * targets.length)];
          if (rnd() < AI.chance) {
            const eb = battles.find((b) => b.from === p.id && b.to === t);
            if (eb) eb.press = (eb.press || 0) + 1;
            else {
              battles.push({ from: p.id, to: t, rate: 3.5, press: 1 });
              events.push({ kind: "order", from: p.id, to: t, at: simTime });
              if (owner[t] === 2) {
                const [sx3, sy3] = renderer.screenOf(t);
                const [px3, py3] = renderer.project(sx3, sy3);
                floats.push({ x: px3, y: py3 - 16, text: "\u906D\u5230\u8FDB\u653B", color: "#b3261e", t0: performance.now() });
                logEvent(`#${t} \u906D\u5230\u8FDB\u653B`, "#b3261e");
                sfx("attack");
              }
            }
            refresh();
          }
        }
      }
      for (const q of map.provinces) {
        const me = owner[q.id];
        if (me !== 1 && me !== 3 || troops[q.id] < 12) continue;
        const touchesEnemy = map.adjacency[q.id].some((r) => owner[r] !== me);
        if (touchesEnemy) continue;
        const front = map.adjacency[q.id].find((r) => owner[r] === me && map.adjacency[r].some((x) => owner[x] !== me));
        if (front === void 0) continue;
        const ratio = aiLevel === "easy" ? 0 : aiLevel === "hard" ? 0.55 : 0.4;
        const send = Math.floor((troops[q.id] - 1) * ratio);
        if (send <= 0) continue;
        troops[q.id] -= send;
        troops[front] += send;
        if (!hideUi) {
          const [fsx, fsy] = renderer.screenOf(front);
          const [fpx, fpy] = renderer.project(fsx, fsy);
          floats.push({ x: fpx, y: fpy - 14, text: `+${send}`, color: "#285a9c", t0: performance.now() });
        }
      }
      if (!noEvents && simTime > nextEventAt && !eventOpen) {
        nextEventAt = simTime + 25e3 + rnd() * 15e3;
        openEvent();
      }
    }
  };
  let last = performance.now();
  let acc = 0;
  let aiAcc = 0;
  const loop = (now) => {
    if (document.hidden) {
      last = now;
      requestAnimationFrame(loop);
      return;
    }
    const dt = Math.min(0.1, (now - last) / 1e3);
    last = now;
    const tNow = performance.now();
    acc += dt;
    const FIXED = 1 / 60;
    let guard = 0;
    if (!paused) while (acc >= FIXED && guard++ < 240) {
      acc -= FIXED;
      simStep(FIXED);
    }
    for (let i = shakes.length - 1; i >= 0; i--) if (tNow > shakes[i].until) shakes.splice(i, 1);
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      if (tNow > f.until) {
        flashes.splice(i, 1);
        refresh();
        continue;
      }
      const k = 0.55 * (1 - (tNow - (f.until - 260)) / 260);
      colors[f.id * 3] = Math.min(1, colors[f.id * 3] * (1 - k) + k);
      colors[f.id * 3 + 1] = Math.min(1, colors[f.id * 3 + 1] * (1 - k) + k);
      colors[f.id * 3 + 2] = Math.min(1, colors[f.id * 3 + 2] * (1 - k) + k);
    }
    gl2.clearColor(bgReplay ? 1 : 0.847, bgReplay ? 1 : 0.863, bgReplay ? 1 : 0.867, 1);
    gl2.clear(gl2.COLOR_BUFFER_BIT);
    const changedSet = changed();
    if (bgStart === 0) bgStart = performance.now();
    let activeReplay = bgReplay;
    let activeImage = bgImage;
    let activeSkip = bgSkip ?? [];
    let panX = 0, panY = 0;
    if (bgExtra.length) {
      const el = (performance.now() - bgStart) / 1e3;
      window.__SLICE_KICK__?.(el);
      const list = [{ name: "gameplay60", at: 0, replay: bgReplay, img: bgImage, skip: bgSkip }, ...bgExtra.map((e, i) => ({ name: ["gp120", "gp300", "gp600", "gp900", "gp1800", "gp2400", "gp3000", "gp3600", "gp4200", "gp4800", "gp5400"][i] || `x${i}`, at: e.at, replay: e.replay, img: e.img, skip: e.skip }))];
      list.sort((a, b) => a.at - b.at);
      let idx = 0;
      for (let i = 0; i < list.length; i++) if (el >= list[i].at) idx = i;
      const cur = list[idx];
      if (cur.img) {
        activeImage = cur.img;
        activeReplay = null;
      } else if (cur.replay) {
        activeImage = null;
        activeReplay = cur.replay;
        activeSkip = cur.skip ?? [];
      }
      const next = list[idx + 1];
      const DELTA = { gameplay60: [-14, 12], gp120: [-14, 11.5] };
      const CAPTURE = { gameplay60: 1, gp120: 2, gp300: 5, gp600: 10, gp900: 15, gp1800: 30, gp3600: 60, gp5400: 90 };
      if (next && cur.replay) {
        const d = DELTA[cur.name];
        if (d) {
          const c = CAPTURE[cur.name] ?? cur.at;
          const n = CAPTURE[next.name] ?? next.at;
          const k = (el - c) / Math.max(0.1, n - c);
          panX = d[0] * k;
          panY = d[1] * k;
        }
      }
      if (activeReplay && !bgExtra.length && SCENE_PAN[bgSceneName]) {
        panX = SCENE_PAN[bgSceneName][0];
        panY = SCENE_PAN[bgSceneName][1];
      }
      if (activeReplay) activeReplay.setPan(panX, panY);
      if (activeImage) activeImage.setPan(panX, panY);
    } else {
      if (activeReplay && SCENE_PAN[bgSceneName]) activeReplay.setPan(SCENE_PAN[bgSceneName][0], SCENE_PAN[bgSceneName][1]);
      if (activeImage && SCENE_PAN[bgSceneName]) activeImage.setPan(SCENE_PAN[bgSceneName][0], SCENE_PAN[bgSceneName][1]);
    }
    window.__PAN__ = [panX, panY];
    if (!noBg) {
      if (activeImage) {
        if (bgImage === null || activeImage !== bgImage) {
        }
        activeImage.draw();
        window.__BG_DRAWN__ = true;
      } else if (activeReplay) {
        activeReplay.draw(void 0, void 0, void 0, void 0, false, activeSkip, []);
        window.__BG_DRAWN__ = true;
      }
    }
    renderer.draw(colors, replayMode && (bgReplay || bgImage) ? changedSet : void 0);
    if (SHOW_EDGES) edges.draw(0.55);
    const ballsList = [];
    for (const p of map.provinces) {
      if (owner[p.id] === 0) continue;
      if (replayMode && !changedSet.has(p.id)) continue;
      const anchor = ballAnchors.get(p.id);
      const [sx, sy] = anchor ? [anchor.x, anchor.y] : renderer.screenOf(p.id);
      const [px, py] = renderer.project(sx, sy);
      const size = (anchor ? anchor.size : Math.min(34, Math.max(16, Math.sqrt(p.tris) * 3))) * BALL_SCALE;
      const shaking = shakes.some((sh) => sh.id === p.id && tNow < sh.until);
      const sx2 = shaking ? Math.sin(tNow % 80 / 80 * Math.PI * 2) * 3 : 0;
      ballsList.push({ x: px + sx2, y: py, size, tex: owner[p.id] === 2 ? country : owner[p.id] === 3 ? thirdFlag : enemyFlag });
    }
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      const k = Math.min(1, (tNow - f.t0) / 420);
      const a = renderer.screenOf(f.from), b = renderer.screenOf(f.to);
      const [ax, ay] = renderer.project(a[0], a[1]);
      const [bx, by] = renderer.project(b[0], b[1]);
      ballsList.push({ x: ax + (bx - ax) * k, y: ay + (by - ay) * k - Math.sin(Math.PI * k) * 14, size: 20, tex: f.tex });
      if (k >= 1) flights.splice(i, 1);
    }
    for (const b of battles) {
      const base2 = map.provinces[b.to];
      if (base2 && base2.color[0] > 0.99 && base2.color[1] > 0.99 && base2.color[2] > 0.99) continue;
      const anchor = ballAnchors.get(b.to);
      const [sx, sy] = anchor ? [anchor.x, anchor.y] : renderer.screenOf(b.to);
      const [px, py] = renderer.project(sx, sy);
      const k = 1 - Math.min(1, troops[b.to] / 20);
      ballsList.push({ x: px - 6 - 3 * k, y: py + 1, size: 18 + 4 * k, tex: country });
    }
    balls.drawShadows(ballsList);
    balls.draw(ballsList);
    if (BALL_SHADE) balls.drawShade(ballsList);
    const threatened = [];
    for (const p of map.provinces) {
      if (owner[p.id] !== 2) continue;
      const danger = map.adjacency[p.id].some((q) => owner[q] !== 2 && owner[q] !== 0 && troops[q] > troops[p.id] * 1.2);
      if (danger) threatened.push(p.id);
    }
    if (threatened.length > lastThreat && tNow - lastThreatSfx > 3e3) {
      lastThreatSfx = tNow;
      sfx("warn");
    }
    lastThreat = threatened.length;
    ctx2d.clearRect(0, 0, 960, 600);
    for (let i = 0; i < faceSprite.length; i++) {
      const q = faceQuads[i];
      ctx2d.drawImage(faceSprite[i], q.x, q.y);
    }
    if (false) {
      ctx2d.save();
      for (const b of ballsList) {
        const r = b.size * 0.5;
        if (BALL_OUTLINE) {
          ctx2d.beginPath();
          ctx2d.arc(b.x, b.y, r - 0.5, 0, Math.PI * 2);
          ctx2d.lineWidth = 1;
          ctx2d.strokeStyle = "rgba(30,30,30,0.55)";
          ctx2d.stroke();
        }
        const ex = r * 0.34, ey = -r * 0.1, er = r * 0.2, pr = r * 0.095;
        for (const sx of [-1, 1]) {
          ctx2d.beginPath();
          ctx2d.ellipse(b.x + sx * ex, b.y + ey, er, er * 1.15, 0, 0, Math.PI * 2);
          ctx2d.fillStyle = "#fff";
          ctx2d.fill();
          ctx2d.lineWidth = Math.max(1, r * 0.1);
          ctx2d.strokeStyle = "#1b1b1b";
          ctx2d.stroke();
          ctx2d.beginPath();
          ctx2d.arc(b.x + sx * ex, b.y + ey + er * 0.15, pr, 0, Math.PI * 2);
          ctx2d.fillStyle = "#1b1b1b";
          ctx2d.fill();
        }
        ctx2d.beginPath();
        ctx2d.arc(b.x, b.y + r * 0.16, r * 0.26, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx2d.lineWidth = Math.max(1.2, r * 0.11);
        ctx2d.strokeStyle = "#1b1b1b";
        ctx2d.stroke();
      }
      ctx2d.restore();
    }
    if (bgReplay && FACE_REPLAY) bgReplay.draw(void 0, void 0, void 0, 357, false, [], []);
    if (!hideUi && hover && !drag && !gameOver) {
      const id = renderer.pick(hover[0], hover[1]);
      if (id >= 0) {
        const team = owner[id] === 2 ? "\u6211\u65B9" : owner[id] === 1 ? "\u654C\u65B9" : "\u4E2D\u7ACB";
        const text = `${team} #${id} \xB7 ${Math.round(troops[id])}\u5175 \xB7 ${map.adjacency[id].length}\u90BB`;
        ctx2d.font = "12px system-ui, sans-serif";
        const w = ctx2d.measureText(text).width + 12;
        ctx2d.fillStyle = "rgba(255,255,255,.92)";
        ctx2d.fillRect(hover[0] + 12, hover[1] - 26, w, 20);
        ctx2d.strokeStyle = "rgba(150,160,165,.8)";
        ctx2d.strokeRect(hover[0] + 12, hover[1] - 26, w, 20);
        ctx2d.fillStyle = "#222";
        ctx2d.fillText(text, hover[0] + 18, hover[1] - 12);
      }
    }
    ctx2d.font = "bold 11px system-ui, sans-serif";
    ctx2d.textAlign = "center";
    ctx2d.lineWidth = 3;
    for (const p of map.provinces) {
      if (owner[p.id] === 0) continue;
      const [sx, sy] = renderer.screenOf(p.id);
      const [px, py] = renderer.project(sx, sy);
      if (px < -20 || py < -20 || px > 980 || py > 620) continue;
      if (replayMode && !changedSet.has(p.id) && !NUM_ALL) continue;
      const label = String(Math.round(troops[p.id]));
      const size = Math.min(34, Math.max(16, Math.sqrt(p.tris) * 3));
      const ny = py + size * 0.95 + NY_OFF;
      let nx = px;
      const widths = [];
      for (const ch of label) {
        const sp = digitSprites.get(ch);
        widths.push(sp ? sp.width : 7);
      }
      const total = widths.reduce((a, b) => a + b, 0);
      nx = px - total / 2;
      for (let ci = 0; ci < label.length; ci++) {
        const sp = digitSprites.get(label[ci]);
        if (sp) ctx2d.drawImage(sp, nx, ny - sp.height / 2);
        else {
          ctx2d.font = "bold 11px system-ui, sans-serif";
          ctx2d.strokeStyle = "rgba(255,255,255,.9)";
          ctx2d.strokeText(label[ci], nx + 3, ny + 4);
          ctx2d.fillStyle = "#222";
          ctx2d.fillText(label[ci], nx + 3, ny + 4);
        }
        nx += widths[ci];
      }
    }
    ctx2d.font = "bold 13px system-ui, sans-serif";
    if (!hideUi) for (const id of threatened) {
      const [tsx, tsy] = renderer.screenOf(id);
      const [tpx, tpy] = renderer.project(tsx, tsy);
      const pulse = 0.6 + 0.4 * Math.sin(tNow / 180);
      ctx2d.fillStyle = `rgba(211,47,47,${pulse.toFixed(2)})`;
      ctx2d.beginPath();
      ctx2d.arc(tpx, tpy - 22, 7, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.fillStyle = "#fff";
      ctx2d.fillText("!", tpx - 2, tpy - 17);
    }
    if (!hideUi && drag && drag.moved) {
      const [sx, sy] = renderer.screenOf(drag.from);
      const [px, py] = renderer.project(sx, sy);
      ctx2d.strokeStyle = "rgba(40,90,160,.85)";
      ctx2d.lineWidth = 3;
      ctx2d.setLineDash([8, 6]);
      ctx2d.beginPath();
      ctx2d.moveTo(px, py);
      ctx2d.lineTo(drag.x, drag.y);
      ctx2d.stroke();
      ctx2d.setLineDash([]);
      ctx2d.fillStyle = "rgba(40,90,160,.85)";
      ctx2d.beginPath();
      ctx2d.arc(drag.x, drag.y, 5, 0, Math.PI * 2);
      ctx2d.fill();
      const target = renderer.pick(drag.x, drag.y);
      if (target >= 0 && target !== drag.from && owner[target] !== 2 && map.adjacency[drag.from].includes(target)) {
        const mult = (performance.now() < bonusUntil ? 1.5 : 1) * (performance.now() < nextAttackUntil ? 2 : 1);
        const send = Math.floor((troops[drag.from] - 1) * mult);
        const win = send > troops[target];
        const text = win ? `\u80DC \xB7 \u4F59 ${Math.floor(send - troops[target])}` : `\u5DEE ${Math.ceil(troops[target] - send)}`;
        ctx2d.font = "bold 13px system-ui, sans-serif";
        ctx2d.fillStyle = win ? "#2e7d32" : "#b3261e";
        ctx2d.strokeStyle = "rgba(255,255,255,.95)";
        ctx2d.lineWidth = 3;
        ctx2d.strokeText(text, drag.x + 10, drag.y - 8);
        ctx2d.fillText(text, drag.x + 10, drag.y - 8);
      }
    }
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      const age = (tNow - f.t0) / 900;
      if (age > 1) {
        floats.splice(i, 1);
        continue;
      }
      if (hideUi) continue;
      ctx2d.globalAlpha = 1 - age;
      ctx2d.font = "bold 15px system-ui, sans-serif";
      ctx2d.fillStyle = f.color;
      ctx2d.strokeStyle = "rgba(255,255,255,.9)";
      ctx2d.lineWidth = 3;
      ctx2d.strokeText(f.text, f.x, f.y - age * 22);
      ctx2d.fillText(f.text, f.x, f.y - age * 22);
      ctx2d.globalAlpha = 1;
    }
    let red = 0, blue = 0, third = 0;
    for (const p of map.provinces) {
      if (owner[p.id] === 2) red++;
      else if (owner[p.id] === 1) blue++;
      else if (owner[p.id] === 3) third++;
    }
    cards.forEach((c, i) => {
      const left = Math.max(0, c.cd - (tNow - c.last)) / 1e3;
      cardLabels[i].textContent = left > 0 ? `${c.name} Lv${c.level} ${left.toFixed(0)}s` : `${c.name} Lv${c.level}`;
      cardButtons[i].disabled = left > 0 || gameOver;
    });
    const bonusLeft = Math.max(0, bonusUntil - tNow) / 1e3;
    const comboLeft = Math.max(0, streakUntil - tNow) / 1e3;
    const comboStr = streak > 1 && comboLeft > 0 ? ` \xB7 \u8FDE\u51FB x${streak}` : "";
    const timeLeft = mode === "timed" ? Math.max(0, timeLimit - (tNow - startedAt) / 1e3) : 0;
    const timeStr = mode === "timed" ? ` \xB7 \u23F1 ${Math.floor(timeLeft / 60)}:${String(Math.floor(timeLeft % 60)).padStart(2, "0")}` : "";
    const selInfo = selected >= 0 ? ` \xB7 \u9009\u4E2D #${selected} ${Math.round(troops[selected])}\u5175/${map.adjacency[selected].length}\u90BB` : "";
    hud2.textContent = `play \xB7 ${country} \xB7 AI ${aiLevel}${timeStr}${comboStr} \xB7 player ${red}${threatened.length ? ` \u26A0${threatened.length}` : ""} \xB7 enemy ${blue}${third ? ` \xB7 third ${third}` : ""}${bonusLeft > 0 ? ` \xB7 \u653B\u51FB+50% ${bonusLeft.toFixed(0)}s` : ""}${selInfo} \xB7 \u62D6\u62FD\u51FA\u5175 \xB7 \u53F3\u952E\u62D6\u52A8 \xB7 \u6EDA\u8F6E\u7F29\u653E`;
    if (!gameOver && (red === 0 || blue === 0 && third === 0)) showEnd(red > 0);
    if (mode === "timed" && !gameOver) {
      const left = timeLimit - (performance.now() - startedAt) / 1e3;
      if (left <= 0) showEnd(red >= blue + third, "\u65F6\u95F4\u5230");
    }
    requestAnimationFrame(loop);
  };
  window.__GAME__ = {
    owner,
    troops,
    adjacency: map.adjacency,
    renderer,
    map,
    select: (i) => {
      selected = i;
      refresh();
    },
    battles,
    initialOwner,
    events,
    simTime: () => simTime,
    advance: (sec) => {
      for (let i = 0; i < Math.round(sec * 60); i++) simStep(1 / 60);
    },
    setPaused: (v) => {
      paused = v;
    },
    ai: AI,
    aiAcc: () => aiAcc,
    eventOpen: () => eventOpen,
    attack,
    triggerEvent: openEvent,
    reset: () => {
      localStorage.removeItem(SAVE_KEY);
      location.reload();
    },
    info: () => ({
      mode,
      timeLimit,
      startedAt,
      now: performance.now(),
      gameOver,
      drag: drag ? { from: drag.from, x: drag.x, y: drag.y, moved: drag.moved } : null,
      selected,
      red: [...owner].filter((o) => o === 2).length,
      blue: [...owner].filter((o) => o === 1).length,
      third: [...owner].filter((o) => o === 3).length
    })
  };
  requestAnimationFrame(loop);
}

// src/ts/main.ts
var canvas = document.getElementById("game");
var hud = document.getElementById("hud");
var gl = createGL(canvas);
var params = new URLSearchParams(location.search);
var fit = params.get("fit") ?? "contain";
var zoom = Number(params.get("zoom") ?? 1);
var offsetX = Number(params.get("ox") ?? 0);
var offsetY = Number(params.get("oy") ?? 0);
var bg = (params.get("bg") ?? "d8dcdd").match(/../g).map((h) => parseInt(h, 16) / 255);
var flipY = params.get("flipY") === "1";
var land = (params.get("land") ?? "ffffff").match(/../g).map((h) => parseInt(h, 16) / 255);
async function loadMesh(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`mesh load failed: ${response.status} ${url}`);
  return await response.json();
}
if (params.get("game") === "1") {
  await startGame(gl, canvas, "assets", params.get("country") || "china");
  window.__READY__ = true;
  setInterval(() => {
  }, 1e3);
} else {
  const sceneName = params.get("scene");
  if (sceneName) {
    const base = `assets/scene/${sceneName}`;
    const baked = params.has("replay") || sceneName === "menu" ? null : await loadBackground(gl, base);
    if (baked) {
      baked.draw();
      window.__REPLAY__ = { setPan() {
      }, draw() {
        baked.draw();
      }, probeRegion() {
        return [];
      } };
      window.__READY__ = true;
    } else {
      const menuBaked = sceneName === "menu" ? await loadBackground(gl, base) : null;
      const assets = menuBaked ? { scene: { draws: [] }, textures: {}, bufferIndex: {}, buffers: new Uint8Array() } : await loadScene(base);
      const replay = menuBaked ? { draw() {
        menuBaked.draw();
      }, setPan() {
      }, setUseStencil() {
      }, probeRegion() {
        return [];
      } } : new SceneReplay(gl, assets, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil"), overlayFaces: params.has("faces"), debugErrors: params.has("glerr"), samplerFix: params.has("samplerfix") });
      if (!menuBaked) await replay.loadTextures(base);
      if (menuBaked) menuBaked.draw();
      const only = params.get("only");
      const from = params.get("from"), to = params.get("to");
      const texFilter = params.get("tex");
      const skip = (params.get("skip") || "").split(",").filter(Boolean).map(Number);
      const front = (params.get("front") || "").split(",").filter(Boolean).map(Number);
      if (sceneName === "gameplay" && params.has("tint") && !menuBaked) {
        const draws = assets.scene.draws;
        let split = draws.findIndex((d) => d.program === 3471 || d.program === 3474 || d.program === 80 || d.program === 83);
        if (split < 0) split = draws.length;
        replay.draw(void 0, 0, split - 1);
        const map = await loadProvinces("assets", "china");
        const mr = new MapRenderer2(gl, map);
        const colors = new Float32Array(map.provinces.length * 3);
        map.provinces.forEach((p, i) => {
          colors[i * 3] = p.color[0];
          colors[i * 3 + 1] = p.color[1];
          colors[i * 3 + 2] = p.color[2];
        });
        mr.draw(colors);
        replay.draw(void 0, split, draws.length - 1);
      } else {
        replay.draw(only == null ? void 0 : Number(only), from == null ? void 0 : Number(from), to == null ? void 0 : Number(to), texFilter == null ? void 0 : Number(texFilter), false, skip, front);
      }
      if (!only && !from && !to && !texFilter) {
        const overlays = new OverlayRenderer(gl);
        await overlays.load(base);
        const renderFull = (skipList) => {
          replay.draw(void 0, void 0, void 0, void 0, false, skipList);
          overlays.draw();
        };
        renderFull(skip);
        window.__RENDER__ = (skipList) => {
          renderFull(skipList);
          return canvas.toDataURL("image/png");
        };
        window.__DRAW_ONLY__ = (index) => {
          replay.draw(index);
          return canvas.toDataURL("image/png");
        };
      }
      window.__REDRAW__ = (n) => replay.draw(n);
      hud.textContent = "";
      window.__READY__ = true;
      window.__REPLAY__ = replay;
      if (sceneName === "menu") {
        const menuAudio = new GameAudio("assets");
        let themeStarted = false;
        canvas.addEventListener("pointerdown", () => {
          if (!themeStarted) {
            themeStarted = true;
            menuAudio.playTheme();
          }
        }, { once: false });
        let selectedCountry = "china";
        let showingSelection = false;
        let scrolledReplay = null;
        let scrolled2Replay = null;
        let scrolled3Replay = null;
        let scrolled1Replay = null;
        let scrollNotches = 0;
        let scrolled = false;
        let scrollTarget = -1;
        let zoomedReplay = null;
        let zoomed = false;
        const bgs = /* @__PURE__ */ new Map();
        const bgPending = /* @__PURE__ */ new Map();
        const keyOf = (n) => n.replace(/^assets\/scene\//, "");
        const bgFor = (name) => {
          const key = keyOf(name);
          if (bgs.has(key)) return Promise.resolve(bgs.get(key));
          const inflight = bgPending.get(key);
          if (inflight) return inflight;
          const p = loadBackground(gl, `assets/scene/${key}`).then((img) => {
            if (img) bgs.set(key, img);
            bgPending.delete(key);
            return img;
          });
          bgPending.set(key, p);
          return p;
        };
        const paint = (name, fallback) => {
          const img = bgs.get(keyOf(name));
          if (img) img.draw();
          else fallback?.draw();
        };
        void bgFor("menu");
        for (const n of ["menu_scrolled1", "menu_scrolled", "menu_scrolled2", "menu_scrolled3", "menu_zoomed"]) void bgFor(n);
        const staticMode = params.has("static");
        const animFrames = [];
        const animNames = [];
        let animIdx = 0;
        if (!staticMode) {
          void (async () => {
            for (const n of ["menu_f104", "menu_f108", "menu_f112", "menu_f116", "menu_f120", "menu_f124", "menu_f128"]) {
              const img = await bgFor(n);
              if (img) {
                animNames.push(n);
                window.__ANIM_N__ = animNames.length;
                continue;
              }
              try {
                const ab = `assets/scene/${n}`;
                const a = await loadScene(ab);
                const r = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
                await r.loadTextures(ab);
                animFrames.push(r);
                window.__ANIM_N__ = animFrames.length;
              } catch {
              }
            }
          })();
          window.setInterval(() => {
            if (zoomed || scrolled || showingSelection || !animFrames.length && !animNames.length) return;
            if (animNames.length) paint(animNames[animIdx % animNames.length]);
            else paint("__none__", animFrames[animIdx % animFrames.length]);
            animIdx++;
            window.__ANIM_TICK__ = (window.__ANIM_TICK__ || 0) + 1;
          }, 120);
        }
        const loadReplay = async (base2, slot) => {
          try {
            if (slot === "s0" && scrolled1Replay) return scrolled1Replay;
            if (slot === "s1" && scrolledReplay) return scrolledReplay;
            if (slot === "s2" && scrolled2Replay) return scrolled2Replay;
            if (slot === "s3" && scrolled3Replay) return scrolled3Replay;
            const a = await loadScene(base2);
            const r = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
            await r.loadTextures(base2);
            if (slot === "s0") scrolled1Replay = r;
            else if (slot === "s1") scrolledReplay = r;
            else if (slot === "s2") scrolled2Replay = r;
            else scrolled3Replay = r;
            return r;
          } catch {
            return null;
          }
        };
        const showScrolled = async (which) => {
          scrollTarget = which;
          const nm = which === 0 ? "menu_scrolled1" : which === 3 ? "menu_scrolled3" : which === 2 ? "menu_scrolled2" : "menu_scrolled";
          const sImg = await bgFor(nm);
          if (sImg) {
            if (scrollTarget !== which) return;
            sImg.draw();
            window.__SCROLL_DRAWN__ = which;
            return;
          }
          const r = which === 0 ? await loadReplay("assets/scene/menu_scrolled1", "s0") : which === 3 ? await loadReplay("assets/scene/menu_scrolled3", "s3") : which === 2 ? await loadReplay("assets/scene/menu_scrolled2", "s2") : await loadReplay("assets/scene/menu_scrolled", "s1");
          if (scrollTarget !== which) return;
          const name = which === 0 ? "menu_scrolled1" : which === 3 ? "menu_scrolled3" : which === 2 ? "menu_scrolled2" : "menu_scrolled";
          await bgFor(name);
          paint(name, r);
          window.__SCROLL_DRAWN__ = which;
        };
        const showZoomed = async () => {
          const zImg = await bgFor("menu_zoomed");
          if (zImg) {
            zImg.draw();
            window.__ZOOM_DRAWN__ = true;
            return;
          }
          try {
            if (!zoomedReplay) {
              const zb = "assets/scene/menu_zoomed";
              const a = await loadScene(zb);
              zoomedReplay = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
              await zoomedReplay.loadTextures(zb);
            }
            await bgFor("menu_zoomed");
            paint("menu_zoomed", zoomedReplay);
            window.__ZOOM_DRAWN__ = true;
          } catch {
          }
        };
        canvas.addEventListener("wheel", (e) => {
          scrollNotches = Math.max(0, scrollNotches + (e.deltaY > 0 ? 1 : -1));
          scrolled = scrollNotches >= 2;
          if (scrollNotches >= 20) void showScrolled(3);
          else if (scrollNotches === 1) void showScrolled(0);
          else if (scrollNotches >= 8) void showScrolled(2);
          else if (scrolled) void showScrolled(1);
          else if (scrollNotches === 0) paint("menu", replay);
        }, { passive: true });
        const selCache = /* @__PURE__ */ new Map();
        const drawSelected = async (name) => {
          const selBase = `assets/scene/menu_${name}`;
          showingSelection = true;
          const img = await bgFor(selBase);
          if (img) {
            img.draw();
            return;
          }
          try {
            let r = selCache.get(name);
            if (!r) {
              const a = await loadScene(selBase);
              r = new SceneReplay(gl, a, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil") });
              await r.loadTextures(selBase);
              selCache.set(name, r);
            }
            showingSelection = true;
            window.__SEL_BG__ = !!bgs.get(keyOf(selBase));
            await bgFor(selBase);
            window.__SEL_BG2__ = !!bgs.get(keyOf(selBase));
            paint(selBase, r);
          } catch {
          }
        };
        const rows = [[378, 408, "australia"], [408, 438, "brazil"], [438, 468, "canada"], [468, 500, "china"], [500, 532, "russia"]];
        const BALL_HITS = [
          { x: 209, y: 151, name: "canada" },
          { x: 741, y: 161, name: "russia" },
          { x: 208, y: 213, name: "united_states" },
          { x: 729, y: 258, name: "china" },
          { x: 340, y: 385, name: "brazil" },
          { x: 821, y: 435, name: "australia" }
        ];
        const ZOOM_BALL_HITS = [
          { x: 193, y: 473, name: "brazil" },
          { x: 441, y: 267, name: "algeria" }
        ];
        document.getElementById("zin")?.addEventListener("click", () => {
          zoomed = true;
          void showZoomed();
        });
        document.getElementById("zout")?.addEventListener("click", () => {
          zoomed = false;
          showingSelection = false;
          paint("menu", replay);
        });
        canvas.addEventListener("pointerdown", (e) => {
          const rect = canvas.getBoundingClientRect();
          const x = (e.clientX - rect.left) * (960 / rect.width);
          const y = (e.clientY - rect.top) * (600 / rect.height);
          const activeRows = scrollNotches >= 20 ? [[378, 408, "angola"], [408, 438, "anguilla"], [438, 468, "antigua"], [468, 500, "argentina"], [500, 532, "armenia"]] : scrollNotches >= 8 ? [[378, 408, "united_states"], [408, 438, "afghanistan"], [438, 468, "aland_islands"], [468, 500, "albania"], [500, 532, "algeria"]] : scrolled ? [[378, 408, "brazil"], [408, 438, "canada"], [438, 468, "china"], [468, 500, "russia"], [500, 532, "united_states"]] : rows;
          if (x > 22 && x < 50 && y > 68 && y < 104) {
            zoomed = true;
            void showZoomed();
            return;
          }
          if (x > 22 && x < 50 && y > 110 && y < 146) {
            zoomed = false;
            paint("menu", replay);
            return;
          }
          if (zoomed) {
            for (const b of ZOOM_BALL_HITS) {
              if ((x - b.x) ** 2 + (y - b.y) ** 2 < 26 * 26) {
                selectedCountry = b.name;
                void drawSelected(b.name);
                return;
              }
            }
            return;
          }
          for (const b of BALL_HITS) {
            if ((x - b.x) ** 2 + (y - b.y) ** 2 < 22 * 22) {
              selectedCountry = b.name;
              void drawSelected(b.name);
              return;
            }
          }
          const ry = scrollNotches === 1 ? y + 15 : y;
          for (const [y0, y1, name] of activeRows) {
            if (x > 338 && x < 632 && ry >= y0 && ry <= y1) {
              window.__SEL_CLICK__ = name;
              selectedCountry = name;
              void drawSelected(name);
              return;
            }
          }
          if (y < 330 && x > 60 && x < 940) {
            zoomed = true;
            void showZoomed();
            return;
          }
          if (x > 330 && x < 632 && y > 520 && y < 582) {
            const ui = new URLSearchParams(location.search).get("ui");
            location.href = `?game=1&country=${selectedCountry}${ui ? `&ui=${ui}` : ""}`;
          }
        });
      }
      window.__PROBE__ = (x, y, w, h) => {
        replay.setUseStencil(false);
        return replay.probeRegion(x, y, w, h);
      };
    }
  } else {
    let frame2 = function() {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      renderer.draw(camera, [land[0], land[1], land[2], 1]);
      const stats = renderer.stats();
      hud.textContent = `${mesh.name} \xB7 ${stats.vertices} verts \xB7 ${stats.triangles} tris \xB7 ${camera.scale.toFixed(1)} px/unit \xB7 fit=${fit} zoom=${zoom}`;
    };
    frame = frame2;
    const mesh = await loadMesh("assets/extracted/vector-batch-1.json");
    if (flipY) for (let i = 1; i < mesh.verts.length; i += 2) mesh.verts[i] = -mesh.verts[i];
    const renderer = new MapRenderer(gl, mesh);
    const camera = new Camera2D({
      viewWidth: canvas.width,
      viewHeight: canvas.height,
      bbox: mesh.bbox,
      fit,
      zoom,
      offsetX,
      offsetY
    });
    frame2();
    window.__READY__ = true;
  }
}
var frame;
//# sourceMappingURL=main.js.map
