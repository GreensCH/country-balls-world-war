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
async function loadScene(base) {
  const [scene, bufferIndex, textureIndex, buffers] = await Promise.all([
    fetch(`${base}/scene.json`).then((r) => r.json()),
    fetch(`${base}/buffers.json`).then((r) => r.json()),
    fetch(`${base}/textures.json`).then((r) => r.json()),
    fetch(`${base}/buffers.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b))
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
  constructor(gl2, assets, options = {}) {
    this.gl = gl2;
    this.assets = assets;
    this.flipY = options.flipY !== false;
    this.useDepth = options.depth !== false;
    this.useStencil = options.stencil !== false;
    this.overlayFaces = options.overlayFaces === true;
    this.debugErrors = options.debugErrors === true;
    this.samplerFix = options.samplerFix === true;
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
          const response = await fetch(`${base}/textures/${meta.file}`);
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
  applyUniforms(program, draw) {
    const gl2 = this.gl;
    for (const [name, uniform] of Object.entries(draw.uniforms)) {
      const loc = this.location(program, name);
      if (!loc) continue;
      const v = uniform.value;
      switch (uniform.type) {
        case GL_TYPES.MAT4:
          gl2.uniformMatrix4fv(loc, false, new Float32Array(v));
          break;
        case GL_TYPES.VEC4:
          gl2.uniform4fv(loc, new Float32Array(v));
          break;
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
  draw(only, from, to, texFilter, quiet = false, skip, front) {
    const gl2 = this.gl;
    if (quiet) gl2.clearColor(1, 0, 1, 1);
    else gl2.clearColor(216 / 255, 220 / 255, 221 / 255, 1);
    gl2.clearDepth(1);
    gl2.clearStencil(0);
    gl2.stencilMask(255);
    gl2.clear(gl2.COLOR_BUFFER_BIT | gl2.DEPTH_BUFFER_BIT | gl2.STENCIL_BUFFER_BIT);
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
      if (draw.kind === "clear") {
        const mask = draw.mask || 0;
        const touchesDepthStencil = (mask & (gl2.DEPTH_BUFFER_BIT | gl2.STENCIL_BUFFER_BIT)) !== 0;
        if (!touchesDepthStencil && hadDraw) continue;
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

// src/ts/replay/overlay-renderer.ts
var VS2 = `#version 300 es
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
var FS2 = `#version 300 es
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
    gl2.shaderSource(vs, VS2);
    gl2.compileShader(vs);
    const fs = gl2.createShader(gl2.FRAGMENT_SHADER);
    gl2.shaderSource(fs, FS2);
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
var sceneName = params.get("scene");
if (sceneName) {
  const base = `assets/scene/${sceneName}`;
  const assets = await loadScene(base);
  const replay = new SceneReplay(gl, assets, { flipY: !params.has("noflip"), depth: params.has("depth"), stencil: !params.has("nostencil"), overlayFaces: params.has("faces"), debugErrors: params.has("glerr"), samplerFix: params.has("samplerfix") });
  await replay.loadTextures(base);
  const only = params.get("only");
  const from = params.get("from"), to = params.get("to");
  const texFilter = params.get("tex");
  const skip = (params.get("skip") || "").split(",").filter(Boolean).map(Number);
  const front = (params.get("front") || "").split(",").filter(Boolean).map(Number);
  replay.draw(only == null ? void 0 : Number(only), from == null ? void 0 : Number(from), to == null ? void 0 : Number(to), texFilter == null ? void 0 : Number(texFilter), false, skip, front);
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
  hud.textContent = `scene ${sceneName}: ${assets.scene.draws.length} draws \xB7 ${Object.keys(assets.textures).length} textures \xB7 ${Object.keys(assets.scene.programs).length} programs`;
  window.__READY__ = true;
  window.__REPLAY__ = replay;
  window.__PROBE__ = (x, y, w, h) => {
    replay.setUseStencil(false);
    return replay.probeRegion(x, y, w, h);
  };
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
var frame;
//# sourceMappingURL=main.js.map
