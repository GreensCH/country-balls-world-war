import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
await p.goto("http://127.0.0.1:8788/src/");
const res = await p.evaluate(async () => {
  const scene = await (await fetch("assets/scene/menu/scene.json")).json();
  const canvas = document.createElement("canvas"); canvas.width = 960; canvas.height = 600;
  const gl = canvas.getContext("webgl2");
  const out = [];
  for (const prog of scene.programs) {
    const shaders = prog.shaders.map(s => {
      const sh = gl.createShader(s.type === 35633 ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
      gl.shaderSource(sh, s.source); gl.compileShader(sh);
      return { sh, ok: gl.getShaderParameter(sh, gl.COMPILE_STATUS), log: (gl.getShaderInfoLog(sh)||'').slice(0,300) };
    });
    const program = gl.createProgram();
    for (const s of shaders) gl.attachShader(program, s.sh);
    gl.linkProgram(program);
    out.push({ id: prog.id, shaders: shaders.map(s => ({ ok: s.ok, log: s.log })), link: gl.getProgramParameter(program, gl.LINK_STATUS), linkLog: (gl.getProgramInfoLog(program)||'').slice(0,300) });
  }
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
