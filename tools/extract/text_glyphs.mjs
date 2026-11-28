import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const sceneDir = process.argv[2] || 'src/assets/scene/gameplay';
const outDir = process.argv[3] || '/tmp/glyphs';
const scene = JSON.parse(readFileSync(`${sceneDir}/scene.json`, 'utf8'));
const bi = JSON.parse(readFileSync(`${sceneDir}/buffers.json`, 'utf8'));
const bin = readFileSync(`${sceneDir}/buffers.bin`);
const tex = JSON.parse(readFileSync(`${sceneDir}/textures.json`, 'utf8'));
const bufOf = (id) => { const b = bi[id]; return b ? bin.subarray(b.offset, b.offset + b.length) : null; };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };

const glyphs = [];
for (const [di, d] of scene.draws.entries()) {
  if (d.kind === 'clear' || d.program !== 80) continue;
  const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
  const uv = d.attrs.find((a) => a.index === 3 && a.size === 4 && a.type === 5126);
  const pb = bufOf(pos?.buffer), ub = bufOf(uv?.buffer), eb = bufOf(d.element);
  if (!pb || !ub || !eb) continue;
  const pdv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
  const udv = new DataView(ub.buffer, ub.byteOffset, ub.byteLength);
  const idx = new Uint16Array(eb.buffer, eb.byteOffset, eb.length / 2);
  const o2w = d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value;
  const vp = d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']?.value;
  if (!o2w || !vp) continue;
  const m = mul(vp, o2w);
  for (let t = 0; t < d.count; t += 6) {
    const seen = new Set();
    let sx0 = 1e9, sy0 = 1e9, sx1 = -1e9, sy1 = -1e9, u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9;
    for (let k = 0; k < 6; k++) {
      const vi = idx[t + k];
      if (seen.has(vi)) continue;
      seen.add(vi);
      const po = pos.offset + vi * (pos.stride || 12);
      const uo = uv.offset + vi * (uv.stride || 52);
      const [x, y] = xf(m, pdv.getFloat32(po, true), pdv.getFloat32(po + 4, true), pdv.getFloat32(po + 8, true));
      const sx = (x * 0.5 + 0.5) * 960, sy = (1 - (y * 0.5 + 0.5)) * 600;
      const uu = udv.getFloat32(uo, true), vv = udv.getFloat32(uo + 4, true);
      sx0 = Math.min(sx0, sx); sx1 = Math.max(sx1, sx); sy0 = Math.min(sy0, sy); sy1 = Math.max(sy1, sy);
      u0 = Math.min(u0, uu); u1 = Math.max(u1, uu); v0 = Math.min(v0, vv); v1 = Math.max(v1, vv);
    }
    if (seen.size !== 4) continue;
    glyphs.push({ draw: di, x: sx0, y: sy0, w: sx1 - sx0, h: sy1 - sy0, u0, v0, u1, v1, tex: d.textures?.[0]?.id });
  }
}
console.log('glyphs', glyphs.length, 'tex', [...new Set(glyphs.map(g => g.tex))]);
// cluster into lines by y center
glyphs.sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
const lines = [];
for (const g of glyphs) {
  const cy = g.y + g.h / 2;
  let line = lines.find((l) => Math.abs(l.cy - cy) < Math.max(4, g.h * 0.5));
  if (!line) { line = { cy, items: [] }; lines.push(line); }
  line.items.push(g);
}
for (const l of lines) l.items.sort((a, b) => a.x - b.x);
console.log('lines', lines.length);
for (const l of lines) console.log('line y≈' + l.cy.toFixed(0), 'glyphs', l.items.length, 'x', l.items.map(i => Math.round(i.x)).join(','));
writeFileSync(`${outDir}-glyphs.json`, JSON.stringify({ lines, glyphs }, null, 1));
