const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec4 uRect;
uniform vec2 uView;
out vec2 vUV;
void main() {
  vec2 px = uRect.xy + aPos * uRect.zw;
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);
  vUV = vec2(aPos.x, aPos.y);
}`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUV);
  if (c.a < 0.004) discard;
  outColor = c;
}`;

export class BallRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vbo: WebGLBuffer;
  private shadowProgram: WebGLProgram;
  private textures = new Map<string, WebGLTexture>();
  private shadeTexture: WebGLTexture | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VS); gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FS); gl.compileShader(fs);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    this.program = prog;
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), gl.STATIC_DRAW);

    const svs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(svs, VS); gl.compileShader(svs);
    const sfs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(sfs, `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 o;
void main() {
  vec2 d = (vUV - 0.5) * vec2(1.0, 2.4);
  float r = length(d);
  float a = smoothstep(0.5, 0.32, r) * 0.30;
  o = vec4(0.0, 0.0, 0.0, a);
}`); gl.compileShader(sfs);
    this.shadowProgram = gl.createProgram()!;
    gl.attachShader(this.shadowProgram, svs);
    gl.attachShader(this.shadowProgram, sfs);
    gl.linkProgram(this.shadowProgram);
  }

  drawShadows(balls: { x: number; y: number; size: number }[]): void {
    const gl = this.gl;
    gl.useProgram(this.shadowProgram);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(gl.getUniformLocation(this.shadowProgram, "uView"), 960, 600);
    const uRect = gl.getUniformLocation(this.shadowProgram, "uRect");
    for (const b of balls) {
      gl.uniform4f(uRect, b.x - b.size * 0.62, b.y + b.size * 0.18, b.size * 1.24, b.size * 0.55);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  async loadTexture(name: string, url: string): Promise<void> {
    const gl = this.gl;
    const blob = await fetch(url).then((r) => r.blob());
    const bitmap = await createImageBitmap(blob);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    bitmap.close();
    this.textures.set(name, tex);
  }

  drawFaces(balls: { x: number; y: number; size: number }[]): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(gl.getUniformLocation(this.program, "uView"), 960, 600);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTex"), 0);
    const uRect = gl.getUniformLocation(this.program, "uRect");
    const eyes = this.textures.get("eyes");
    const mouth = this.textures.get("mouth");
    if (!eyes || !mouth) return;
    for (const b of balls) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, eyes);
      gl.uniform4f(uRect, b.x - b.size * 0.31, b.y - b.size * 0.06, b.size * 0.62, b.size * 0.14);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindTexture(gl.TEXTURE_2D, mouth);
      gl.uniform4f(uRect, b.x - b.size * 0.14, b.y + b.size * 0.12, b.size * 0.28, b.size * 0.155);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  private ensureShade(): WebGLTexture {
    const gl = this.gl;
    if (this.shadeTexture) return this.shadeTexture;
    const S = 64;
    const c = document.createElement("canvas");
    c.width = S; c.height = S;
    const g = c.getContext("2d")!;
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const nx = (x + 0.5) / S * 2 - 1, ny = (y + 0.5) / S * 2 - 1;
      const r = Math.hypot(nx, ny);
      let a = Math.max(0, Math.min(1, (r - 0.72) / 0.28)) * 0.38;
      if (ny > 0.2) a *= 1.25;
      const i = (y * S + x) * 4;
      img.data[i] = 0; img.data[i + 1] = 0; img.data[i + 2] = 0;
      img.data[i + 3] = Math.round(Math.min(1, a) * 255);
    }
    g.putImageData(img, 0, 0);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadeTexture = tex;
    return tex;
  }

  drawShade(balls: { x: number; y: number; size: number }[]): void {
    const gl = this.gl;
    const tex = this.ensureShade();
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform2f(gl.getUniformLocation(this.program, "uView"), 960, 600);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTex"), 0);
    const uRect = gl.getUniformLocation(this.program, "uRect");
    for (const b of balls) {
      gl.uniform4f(uRect, b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  draw(balls: { x: number; y: number; size: number; tex: string }[]): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(gl.getUniformLocation(this.program, "uView"), 960, 600);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTex"), 0);
    const uRect = gl.getUniformLocation(this.program, "uRect");
    for (const b of balls) {
      const tex = this.textures.get(b.tex);
      if (!tex) continue;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform4f(uRect, b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
}
