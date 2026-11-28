import { createProgram, type ProgramInfo } from "../engine/gl";
import type { Camera2D } from "../engine/camera";

export interface MapMesh {
  name: string;
  verts: number[];
  indices: number[];
  bbox: [number, number, number, number];
  triangles: number;
}

const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform mat4 uMatrix;
void main() {
  gl_Position = uMatrix * vec4(aPos, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = uColor;
}`;

export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private program: ProgramInfo;
  private vbo: WebGLBuffer;
  private ibo: WebGLBuffer;
  private count: number;
  private vertexCount: number;

  constructor(gl: WebGL2RenderingContext, mesh: MapMesh) {
    this.gl = gl;
    this.program = createProgram(gl, VS, FS, ["uMatrix", "uColor"]);
    this.count = mesh.indices.length;
    this.vertexCount = mesh.verts.length / 2;

    const vbo = gl.createBuffer();
    const ibo = gl.createBuffer();
    if (!vbo || !ibo) throw new Error("buffer allocation failed");
    this.vbo = vbo;
    this.ibo = ibo;

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.verts), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.indices), gl.STATIC_DRAW);
  }

  draw(camera: Camera2D, color: [number, number, number, number]): void {
    const gl = this.gl;
    gl.useProgram(this.program.program);
    gl.uniformMatrix4fv(this.program.uniforms.uMatrix, false, camera.matrix());
    gl.uniform4fv(this.program.uniforms.uColor, color);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
  }

  stats(): { vertices: number; triangles: number } {
    return { vertices: this.vertexCount, triangles: this.count / 3 };
  }
}
