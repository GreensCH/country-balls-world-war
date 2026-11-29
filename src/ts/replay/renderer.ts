import type { SceneAssets } from "./loader";
import type { SceneDraw } from "./types";

interface GpuProgram {
  program: WebGLProgram;
  locations: Map<string, WebGLUniformLocation | null>;
  activeAttribs: Set<number>;
}

const GL_TYPES = {
  FLOAT: 5126,
  INT: 5124,
  VEC2: 35664,
  VEC3: 35665,
  VEC4: 35666,
  MAT2: 35674,
  MAT3: 35675,
  MAT4: 35676,
  SAMPLER_2D: 35678,
};

export class SceneReplay {
  private gl: WebGL2RenderingContext;
  private assets: SceneAssets;
  private programs = new Map<number, GpuProgram>();
  private buffers = new Map<number, WebGLBuffer>();
  private textures = new Map<number, WebGLTexture>();
  private white: WebGLTexture;
  private flipY: boolean;
  private useDepth: boolean;
  private useStencil: boolean;
  private overlayFaces: boolean;
  private debugErrors = false;
  private samplerFix = false;
  private skipClear = false;
  private panX = 0;
  private panY = 0;

  constructor(gl: WebGL2RenderingContext, assets: SceneAssets, options: { flipY?: boolean; depth?: boolean; stencil?: boolean; overlayFaces?: boolean; debugErrors?: boolean; samplerFix?: boolean; skipClear?: boolean } = {}) {
    this.gl = gl;
    this.assets = assets;
    this.flipY = options.flipY !== false;
    this.useDepth = options.depth !== false;
    this.useStencil = options.stencil !== false;
    this.overlayFaces = options.overlayFaces === true;
    this.debugErrors = options.debugErrors === true;
    this.samplerFix = (options as { samplerFix?: boolean }).samplerFix === true;
    this.skipClear = options.skipClear === true;
    this.white = this.createWhiteTexture();
    this.compilePrograms();
    this.uploadBuffers();
  }

  private createWhiteTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error("texture alloc failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return tex;
  }

  private compilePrograms(): void {
    const gl = this.gl;
    const bindings = new Map<number, Record<string, number>>();
    for (const draw of this.assets.scene.draws) {
      if (draw.attribBindings && !bindings.has(draw.program)) bindings.set(draw.program, draw.attribBindings);
    }
    for (const info of this.assets.scene.programs) {
      const program = gl.createProgram();
      if (!program) throw new Error("program alloc failed");
      for (const shader of info.shaders) {
        if (!shader.source) continue;
        const type = shader.type === 35633 ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER;
        const sh = gl.createShader(type);
        if (!sh) throw new Error("shader alloc failed");
        gl.shaderSource(sh, shader.source);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          console.error("shader compile failed", info.id, gl.getShaderInfoLog(sh));
          throw new Error("shader compile failed");
        }
        gl.attachShader(program, sh);
      }
      const attribs = bindings.get(info.id) || {};
      for (const [name, index] of Object.entries(attribs)) gl.bindAttribLocation(program, index, name);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.error("link failed", info.id, gl.getProgramInfoLog(program));
        throw new Error("link failed");
      }
      const activeAttribs = new Set<number>();
      const attribCount = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number;
      for (let i = 0; i < attribCount; i++) {
        const attrib = gl.getActiveAttrib(program, i);
        if (!attrib) continue;
        activeAttribs.add(gl.getAttribLocation(program, attrib.name));
      }
      this.programs.set(info.id, { program, locations: new Map(), activeAttribs });
    }
  }

  private uploadBuffers(): void {
    const gl = this.gl;
    for (const [idText, meta] of Object.entries(this.assets.bufferIndex)) {
      const id = Number(idText);
      const data = this.assets.buffers.subarray(meta.offset, meta.offset + meta.length);
      const buf = gl.createBuffer();
      if (!buf) throw new Error("buffer alloc failed");
      gl.bindBuffer(meta.target, buf);
      gl.bufferData(meta.target, data, gl.STATIC_DRAW);
      this.buffers.set(id, buf);
    }
  }

  async loadTextures(base: string): Promise<void> {
    const gl = this.gl;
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
          const tex = gl.createTexture();
          if (!tex) return;
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, this.flipY);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          bitmap.close();
          this.textures.set(id, tex);
        } catch (error) {
          console.warn("texture upload failed", id, error);
        }
      })
    );
  }

  private location(program: GpuProgram, name: string): WebGLUniformLocation | null {
    if (!program.locations.has(name)) {
      program.locations.set(name, this.gl.getUniformLocation(program.program, name));
    }
    return program.locations.get(name) ?? null;
  }

  setPan(dxPixels: number, dyPixels: number): void {
    this.panX = dxPixels;
    this.panY = dyPixels;
  }

  private applyUniforms(program: GpuProgram, draw: SceneDraw): void {
    const gl = this.gl;
    for (const [name, uniform] of Object.entries(draw.uniforms)) {
      const loc = this.location(program, name);
      if (!loc) continue;
      const v = uniform.value;
      switch (uniform.type) {
        case GL_TYPES.MAT4: {
          const m = new Float32Array(v);
          if (name.startsWith("hlslcc_mtx4x4unity_MatrixVP") && (this.panX !== 0 || this.panY !== 0)) {
            m[12] += (2 * this.panX) / 960;
            m[13] -= (2 * this.panY) / 600;
          }
          gl.uniformMatrix4fv(loc, false, m);
          break;
        }
        case GL_TYPES.VEC4: {
          const m = new Float32Array(v);
          if (name.startsWith("hlslcc_mtx4x4unity_MatrixVP") && m.length >= 16 && (this.panX !== 0 || this.panY !== 0)) {
            m[12] += (2 * this.panX) / 960;
            m[13] -= (2 * this.panY) / 600;
          }
          gl.uniform4fv(loc, m);
          break;
        }
        case GL_TYPES.VEC3:
          gl.uniform3fv(loc, new Float32Array(v));
          break;
        case GL_TYPES.VEC2:
          gl.uniform2fv(loc, new Float32Array(v));
          break;
        case GL_TYPES.FLOAT:
          gl.uniform1fv(loc, new Float32Array(v));
          break;
        case GL_TYPES.INT:
          gl.uniform1iv(loc, new Int32Array(v));
          break;
        case GL_TYPES.SAMPLER_2D: {
          let unit = v[0] | 0;
          if (this.samplerFix && name === "_MainTex") {
            const candidates = draw.textures.filter((t) => t.id !== 4);
            if (candidates.length) unit = candidates[candidates.length - 1].unit;
          }
          gl.uniform1i(loc, unit);
          break;
        }
        default:
          break;
      }
    }
  }

  private applyState(draw: SceneDraw): void {
    const gl = this.gl;
    const state = draw.state || {};
    if (state.viewport) gl.viewport(state.viewport[0], state.viewport[1], state.viewport[2], state.viewport[3]);
    else gl.viewport(0, 0, 960, 600);
    if (state.scissorTest && state.scissor) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(state.scissor[0], state.scissor[1], state.scissor[2], state.scissor[3]);
    } else {
      gl.disable(gl.SCISSOR_TEST);
    }
    if (state.blendEnabled) {
      gl.enable(gl.BLEND);
      if (state.blend && state.blend.length === 4) gl.blendFuncSeparate(state.blend[0], state.blend[1], state.blend[2], state.blend[3]);
      else if (state.blend && state.blend.length === 2) gl.blendFunc(state.blend[0], state.blend[1]);
      if (state.blendEquation) gl.blendEquation(state.blendEquation);
    } else {
      gl.disable(gl.BLEND);
    }
    if (state.colorMask) gl.colorMask(!!state.colorMask[0], !!state.colorMask[1], !!state.colorMask[2], !!state.colorMask[3]);

    if (this.useDepth && state.depthTest) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(state.depthFunc ?? gl.LEQUAL);
      gl.depthMask(state.depthMask ?? true);
    } else {
      gl.disable(gl.DEPTH_TEST);
    }

    if (this.useStencil && state.stencilTest) {
      gl.enable(gl.STENCIL_TEST);
      const fn = state.stencilFunc;
      if (fn && fn.length === 4) {
        if (fn[0] === gl.BACK) gl.stencilFunc(fn[1], fn[2], fn[3]);
        else gl.stencilFuncSeparate(fn[0], fn[1], fn[2], fn[3]);
      } else if (fn && fn.length === 3) gl.stencilFunc(fn[0], fn[1], fn[2]);
      const op = state.stencilOp;
      if (op && op.length === 4) {
        if (op[0] === gl.BACK) gl.stencilOp(op[1], op[2], op[3]);
        else gl.stencilOpSeparate(op[0], op[1], op[2], op[3]);
      } else if (op && op.length === 3) gl.stencilOp(op[0], op[1], op[2]);
      if (state.stencilMask != null) gl.stencilMask(state.stencilMask);
    } else {
      gl.disable(gl.STENCIL_TEST);
    }
    if (this.debugErrors) {
      const e = gl.getError();
      if (e !== 0) console.warn("state error", e, JSON.stringify({ fn: state.stencilFunc, op: state.stencilOp, mask: state.stencilMask, st: state.stencilTest }));
    }

    if (state.cull) gl.enable(gl.CULL_FACE);
    else gl.disable(gl.CULL_FACE);
  }

  setUseStencil(v: boolean): void { this.useStencil = v; }

  probeRegion(x: number, y: number, w: number, h: number): { index: number; dark: number; painted: number; min: number }[] {
    const gl = this.gl;
    const out: { index: number; dark: number; painted: number; min: number }[] = [];
    const px = new Uint8Array(w * h * 4);
    for (let index = 0; index < this.assets.scene.draws.length; index++) {
      const draw = this.assets.scene.draws[index];
      if (draw.kind === "clear") continue;
      this.draw(index, undefined, undefined, undefined, true);
      gl.readPixels(x, 600 - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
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

  draw(only?: number, from?: number, to?: number, texFilter?: number, quiet = false, skip?: number[], front?: number[], programs?: number[]): void {
    const gl = this.gl;
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.stencilMask(0xff);
    if (this.skipClear) {
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    } else {
      if (quiet) gl.clearColor(1, 0, 1, 1); else gl.clearColor(216 / 255, 220 / 255, 221 / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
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
      if ((draw as unknown as { hidden?: boolean }).hidden) continue;
      if (texFilter != null && !draw.textures.some((t) => t.id === texFilter)) continue;
      if (programs && !programs.includes(draw.program)) continue;
      if (draw.kind === "clear") {
        const mask = draw.mask || 0;
        const touchesDepthStencil = (mask & (gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)) !== 0;
        // Unity clears the backbuffer colour at the end of its frame; replaying
        // that would erase the scene.
        if (!touchesDepthStencil && (hadDraw || this.skipClear)) continue;
        this.applyState(draw);
        const st = draw.state || {};
        if (st.clearColor) gl.clearColor(st.clearColor[0], st.clearColor[1], st.clearColor[2], st.clearColor[3]);
        if (st.clearDepthValue != null) gl.clearDepth(st.clearDepthValue);
        if (st.clearStencilValue != null) gl.clearStencil(st.clearStencilValue);
        gl.clear(mask || gl.COLOR_BUFFER_BIT);
        continue;
      }
      hadDraw = true;
      const gpuProgram = this.programs.get(draw.program);
      if (!gpuProgram) continue;
      this.applyState(draw);
      gl.useProgram(gpuProgram.program);

      for (let i = 0; i < 16; i++) gl.disableVertexAttribArray(i);
      for (const attr of draw.attrs) {
        const buffer = this.buffers.get(attr.buffer);
        if (!buffer || attr.index < 0 || attr.index > 15) continue;
        if (!gpuProgram.activeAttribs.has(attr.index)) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(attr.index);
        gl.vertexAttribPointer(attr.index, attr.size, attr.type, attr.normalized, attr.stride, attr.offset);
      }

      for (const tex of draw.textures) {
        if (tex.target && tex.target !== 3553) continue;
        gl.activeTexture(gl.TEXTURE0 + tex.unit);
        gl.bindTexture(gl.TEXTURE_2D, this.textures.get(tex.id) || this.white);
      }

      this.applyUniforms(gpuProgram, draw);

      if (draw.kind === "elements" && draw.element != null) {
        const element = this.buffers.get(draw.element);
        if (!element) continue;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, element);
        gl.drawElements(draw.mode, draw.count, draw.type || gl.UNSIGNED_SHORT, draw.offset || 0);
      } else {
        gl.drawArrays(draw.mode, draw.first || 0, draw.count);
      }
      if (this.debugErrors) {
        const err = gl.getError();
        if (err !== 0 && (this as unknown as { errCount?: number }).errCount !== 99) {
          (this as unknown as { errCount?: number }).errCount = ((this as unknown as { errCount?: number }).errCount || 0) + 1;
          console.warn("gl error", err, "draw", drawIndex, "program", draw.program, "count", draw.count, "kind", draw.kind);
        }
      }
    }
    if (this.overlayFaces) {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.STENCIL_TEST);
      for (const draw of this.assets.scene.draws) {
        if (draw.kind === "clear" || !draw.state.colorMask?.[0]) continue;
        const usesFaces = draw.textures.some((t) => t.id === 357);
        if (!usesFaces || draw.count > 100 || !draw.state.stencilTest) continue;
        const gpuProgram = this.programs.get(draw.program);
        if (!gpuProgram) continue;
        this.applyState({ ...draw, state: { ...draw.state, stencilTest: false, depthTest: false } });
        gl.useProgram(gpuProgram.program);
        for (let i = 0; i < 16; i++) gl.disableVertexAttribArray(i);
        for (const attr of draw.attrs) {
          const buffer = this.buffers.get(attr.buffer);
          if (!buffer || !gpuProgram.activeAttribs.has(attr.index)) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.enableVertexAttribArray(attr.index);
          gl.vertexAttribPointer(attr.index, attr.size, attr.type, attr.normalized, attr.stride, attr.offset);
        }
        for (const tex of draw.textures) {
          if (tex.target && tex.target !== 3553) continue;
          gl.activeTexture(gl.TEXTURE0 + tex.unit);
          gl.bindTexture(gl.TEXTURE_2D, this.textures.get(tex.id) || this.white);
        }
        this.applyUniforms(gpuProgram, draw);
        if (draw.kind === "elements" && draw.element != null) {
          const element = this.buffers.get(draw.element);
          if (!element) continue;
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, element);
          gl.drawElements(draw.mode, draw.count, draw.type || gl.UNSIGNED_SHORT, draw.offset || 0);
        } else {
          gl.drawArrays(draw.mode, draw.first || 0, draw.count);
        }
      }
    }
    gl.bindVertexArray(null);
  }
}
