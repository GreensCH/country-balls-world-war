interface Overlay {
  file: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const VS = `#version 300 es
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

export class OverlayRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vbo: WebGLBuffer;
  private textures = new Map<string, WebGLTexture>();
  private overlays: Overlay[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VS); gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FS); gl.compileShader(fs);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
    this.program = program;
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), gl.STATIC_DRAW);
    this.vbo = vbo;
  }

  async load(base: string): Promise<void> {
    const gl = this.gl;
    try {
      const list = await fetch(`${base}/overlays.json`).then((r) => r.json() as Promise<Overlay[]>);
      this.overlays = list;
      await Promise.all(list.map(async (o) => {
        const blob = await fetch(`${base}/overlays/${o.file}`).then((r) => r.blob());
        const bitmap = await createImageBitmap(blob);
        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        bitmap.close();
        this.textures.set(o.file, tex);
      }));
    } catch (e) {
      console.warn("overlay load failed", e);
    }
  }

  draw(): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const uRect = gl.getUniformLocation(this.program, "uRect");
    const uView = gl.getUniformLocation(this.program, "uView");
    const uTex = gl.getUniformLocation(this.program, "uTex");
    gl.uniform2f(uView, 960, 600);
    gl.uniform1i(uTex, 0);
    for (const o of this.overlays) {
      const tex = this.textures.get(o.file);
      if (!tex) continue;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform4f(uRect, o.x, o.y, o.w, o.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
}
