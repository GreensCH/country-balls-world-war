import type { ProvinceMap } from "./provinces";

const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos.x / 960.0 * 2.0 - 1.0, 1.0 - aPos.y / 600.0 * 2.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 o;
void main() { o = uColor; }`;

export class EdgeRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vbo: WebGLBuffer;
  private ibo: WebGLBuffer;
  private count = 0;

  constructor(gl: WebGL2RenderingContext, map: ProvinceMap, screen: Float32Array) {
    this.gl = gl;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VS); gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FS); gl.compileShader(fs);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    this.program = prog;
    const edges: number[] = [];
    for (const p of map.provinces) {
      const counts = new Map<number, number>();
      for (let i = 0; i < p.indexCount; i += 3) {
        const a = map.indices[p.indexOffset + i];
        const b = map.indices[p.indexOffset + i + 1];
        const c = map.indices[p.indexOffset + i + 2];
        for (const [u, v] of [[a, b], [b, c], [c, a]]) {
          const key = u < v ? u * 100000 + v : v * 100000 + u;
          counts.set(key, (counts.get(key) || 0) + 1);
        }
      }
      for (const [key, n] of counts) {
        if (n !== 1) continue;
        const u = Math.floor(key / 100000), v = key % 100000;
        edges.push(u, v);
      }
    }
    this.count = edges.length;
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, screen, gl.STATIC_DRAW);
    this.ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(edges), gl.STATIC_DRAW);
  }

  draw(alpha = 0.55): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.uniform4f(gl.getUniformLocation(this.program, "uColor"), 0.78, 0.8, 0.81, alpha);
    gl.drawElements(gl.LINES, this.count, gl.UNSIGNED_SHORT, 0);
  }
}
