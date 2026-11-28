import { readFileSync, writeFileSync } from 'node:fs';
const sceneDir = process.argv[2] || '/tmp/gp60b';
const out = process.argv[3] || 'src/assets/map/china/face_quads.json';
const scene = JSON.parse(readFileSync(`${sceneDir}/scene.json`, 'utf8'));
const bi = JSON.parse(readFileSync(`${sceneDir}/buffers.json`, 'utf8'));
const bin = readFileSync(`${sceneDir}/buffers.bin`);
const bufOf = (id) => { const b = bi[id]; return b ? bin.subarray(b.offset, b.offset + b.length) : null; };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };
const quads = [];
for (const d of scene.draws) {
  if (d.kind === 'clear' || !(d.textures || []).some((t) => t.id === 357)) continue;
  const o2w = d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value;
  const vp = d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']?.value;
  const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
  const uv = d.attrs.find((a) => a.index === 2 && a.size === 2 && a.type === 5126);
  const pb = pos ? bufOf(pos.buffer) : null, ub = uv ? bufOf(uv.buffer) : null, eb = bufOf(d.element);
  if (!o2w || !vp || !pb || !eb) continue;
  const m = mul(vp, o2w);
  const pdv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
  const udv = ub ? new DataView(ub.buffer, ub.byteOffset, ub.byteLength) : null;
  const idx = new Uint16Array(eb.buffer, eb.byteOffset, eb.length / 2).slice(0, d.count);
  const color = d.uniforms._Color?.value || [1, 1, 1, 1];
  for (let t = 0; t + 5 < idx.length; t += 6) {
    const vs = [...new Set(idx.slice(t, t + 6))];
    if (vs.length < 4) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9;
    for (const vi of vs) {
      const o = (pos.offset || 0) + vi * (pos.stride || 52);
      if (o + 12 > pb.length) continue;
      const [x, y] = xf(m, pdv.getFloat32(o, true), pdv.getFloat32(o + 4, true), pdv.getFloat32(o + 8, true));
      const sx = (x * 0.5 + 0.5) * 960, sy = (1 - (y * 0.5 + 0.5)) * 600;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      if (udv) { const uo = (uv.offset || 0) + vi * (uv.stride || 24); if (uo + 8 > ub.length) continue; const uu = udv.getFloat32(uo, true), vv = udv.getFloat32(uo + 4, true); u0 = Math.min(u0, uu); u1 = Math.max(u1, uu); v0 = Math.min(v0, vv); v1 = Math.max(v1, vv); }
    }
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    quads.push({ x: +x0.toFixed(1), y: +y0.toFixed(1), w: +(x1 - x0).toFixed(1), h: +(y1 - y0).toFixed(1), u0: +u0.toFixed(4), v0: +v0.toFixed(4), u1: +u1.toFixed(4), v1: +v1.toFixed(4), color: color.map((v) => +v.toFixed(3)) });
  }
}
writeFileSync(out, JSON.stringify(quads, null, 1));
console.log('face quads', quads.length, quads.slice(0, 5));
