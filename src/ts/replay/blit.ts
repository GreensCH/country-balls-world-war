// Fullscreen background blit: draws a baked 960x600 PNG with exact 1:1 sampling.
const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 outColor;
void main() { outColor = texture(uTex, vUv); }`;

export class BackgroundImage {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vbo: WebGLBuffer;
  private tex: WebGLTexture;
  width = 960;
  height = 600;
  private panX = 0;
  private panY = 0;

  constructor(gl: WebGL2RenderingContext, tex: WebGLTexture) {
    this.gl = gl;
    this.tex = tex;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VS); gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FS); gl.compileShader(fs);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    this.program = prog;
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  }

  setPan(dx: number, dy: number): void { this.panX = dx; this.panY = dy; }

  draw(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, 960, 600);
    gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    const loc = gl.getUniformLocation(this.program, 'uTex');
    gl.uniform1i(loc, 0);
    // pan is applied via a 1px shift of the sampled quad in clip space
    const sx = (2 * this.panX) / 960, sy = (-2 * this.panY) / 600;
    if (sx || sy) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1 + sx, -1 - sy, 1 + sx, -1 - sy, -1 + sx, 1 - sy, 1 + sx, 1 - sy]), gl.STATIC_DRAW);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (sx || sy) {
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    }
  }
}

export async function loadBackground(gl: WebGL2RenderingContext, base: string): Promise<BackgroundImage | null> {
  try {
    const res = await fetch(`${base}/bg.png`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return new BackgroundImage(gl, tex);
  } catch {
    return null;
  }
}
