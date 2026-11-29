import type { ProvinceMap } from "./provinces";
import { worldToScreen } from "./provinces";

const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uCenter;
uniform vec2 uPan;
uniform float uZoom;
void main() {
  vec2 p = (aPos - uCenter) * uZoom + uCenter + uPan;
  gl_Position = vec4(p.x / 960.0 * 2.0 - 1.0, 1.0 - p.y / 600.0 * 2.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vbo: WebGLBuffer;
  private ibo: WebGLBuffer;
  private map: ProvinceMap;
  private screen: Float32Array;
  center: [number, number] = [480, 300];
  pan: [number, number] = [0, 0];
  zoom = 1;

  constructor(gl: WebGL2RenderingContext, map: ProvinceMap) {
    this.gl = gl;
    this.map = map;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VS); gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FS); gl.compileShader(fs);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    this.program = prog;

    const n = map.positions.length / 2;
    this.screen = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const [x, y] = map.screenSpace
        ? [map.positions[i * 2], map.positions[i * 2 + 1]]
        : worldToScreen(map.vp, map.positions[i * 2], map.positions[i * 2 + 1]);
      this.screen[i * 2] = x; this.screen[i * 2 + 1] = y;
    }
    const inset = Number(new URLSearchParams(location.search).get("inset") || 1.0);
    if (inset > 0) {
      for (const p of map.provinces) {
        let cx = 0, cy = 0;
        for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) { cx += this.screen[i * 2]; cy += this.screen[i * 2 + 1]; }
        cx /= p.vertexCount; cy /= p.vertexCount;
        for (let i = p.vertexOffset; i < p.vertexOffset + p.vertexCount; i++) {
          const x = this.screen[i * 2], y = this.screen[i * 2 + 1];
          const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
          const k = Math.max(0, (d - inset)) / d;
          this.screen[i * 2] = cx + dx * k; this.screen[i * 2 + 1] = cy + dy * k;
        }
      }
    }
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.screen, gl.STATIC_DRAW);
    this.ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, map.indices, gl.STATIC_DRAW);
    this.setView(480, 300, 1, 0, 0);
  }

  screenCoords(): Float32Array { return this.screen; }

  screenOf(provinceId: number): [number, number] {
    const p = this.map.provinces[provinceId];
    if (this.map.screenSpace) return [(p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2];
    return worldToScreen(this.map.vp, (p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2);
  }

  setView(cx: number, cy: number, zoom: number, panx: number, pany: number): void {
    this.center = [cx, cy]; this.zoom = zoom; this.pan = [panx, pany];
  }

  project(x: number, y: number): [number, number] {
    return [(x - this.center[0]) * this.zoom + this.center[0] + this.pan[0],
            (y - this.center[1]) * this.zoom + this.center[1] + this.pan[1]];
  }

  draw(colors: Float32Array, only?: Set<number>): void {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.colorMask(true, true, true, true);
    gl.viewport(0, 0, 960, 600);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.uniform2f(gl.getUniformLocation(this.program, "uCenter"), this.center[0], this.center[1]);
    gl.uniform2f(gl.getUniformLocation(this.program, "uPan"), this.pan[0], this.pan[1]);
    gl.uniform1f(gl.getUniformLocation(this.program, "uZoom"), this.zoom);
    const uColor = gl.getUniformLocation(this.program, "uColor");
    for (const p of this.map.provinces) {
      if (only && !only.has(p.id)) continue;
      gl.uniform4f(uColor, colors[p.id * 3], colors[p.id * 3 + 1], colors[p.id * 3 + 2], 1);
      gl.drawElements(gl.TRIANGLES, p.indexCount, gl.UNSIGNED_SHORT, p.indexOffset * 2);
    }
  }

  private inverse(sx: number, sy: number): [number, number] {
    const [ox, oy] = worldToScreen(this.map.vp, 0, 0);
    const [ex, ey] = worldToScreen(this.map.vp, 1, 0);
    const [fx, fy] = worldToScreen(this.map.vp, 0, 1);
    const bx = ex - ox, by = ey - oy;
    const dx = fx - ox, dy = fy - oy;
    const det = bx * dy - by * dx;
    const px = sx - ox, py = sy - oy;
    return [(px * dy - py * dx) / det, (py * bx - px * by) / det];
  }

  pick(sx: number, sy: number): number {
    const [px, py] = this.inverse(
      (sx - this.center[0] - this.pan[0]) / this.zoom + this.center[0],
      (sy - this.center[1] - this.pan[1]) / this.zoom + this.center[1],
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

  private pointInTri(px: number, py: number, a: number, b: number, c: number): boolean {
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
}
