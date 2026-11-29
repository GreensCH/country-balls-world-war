// Extract clickable ball positions (+ flag texture id + name) from a captured scene draw list.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const readMaybe = (p) => (existsSync(`${p}.gz`) ? gunzipSync(readFileSync(`${p}.gz`)) : readFileSync(p));
const hash = (p) => createHash('sha1').update(readFileSync(p)).digest('hex');

export function extractBalls(dir, flagDir = 'src/assets/map/flags') {
  const scene = JSON.parse(readMaybe(`${dir}/scene.json`).toString());
  const bi = JSON.parse(readFileSync(`${dir}/buffers.json`, 'utf8'));
  const binBuf = readMaybe(`${dir}/buffers.bin`);
  const tex = JSON.parse(readFileSync(`${dir}/textures.json`, 'utf8'));
  const flagH = new Map();
  if (existsSync(flagDir)) for (const f of readdirSync(flagDir)) flagH.set(hash(`${flagDir}/${f}`), f.replace('.png', ''));
  const texHash = (file) => {
    for (const base of [`${dir}/textures`, 'src/assets/scene/menu/textures']) {
      const p = `${base}/${file}`;
      if (existsSync(p)) return hash(p);
    }
    return null;
  };
  const bufOf = (id) => { const b = bi[id]; return b ? binBuf.subarray(b.offset, b.offset + b.length) : null; };
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };
  const balls = [];
  for (const d of scene.draws) {
    if (d.kind === 'clear' || d.program !== 3474) continue;
    const t = (d.textures || []).find((t) => t.target === 3553 && tex[t.id] && tex[t.id].w === 256);
    if (!t) continue;
    const h = texHash(tex[t.id].file);
    const name = h ? flagH.get(h) : null;
    const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
    const pb = pos ? bufOf(pos.buffer) : null;
    const o2w = d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value;
    const vp = d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']?.value;
    if (!pb || !o2w || !vp) continue;
    const dv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
    const m = mul(vp, o2w);
    const stride = pos.stride || 12, off = pos.offset || 0, n = Math.min(80, Math.floor((pb.length - off) / stride));
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < n; i++) {
      const o = off + i * stride;
      if (o + 12 > pb.length) break;
      const [x, y] = xf(m, dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true));
      const sx = (x * 0.5 + 0.5) * 960, sy = (1 - (y * 0.5 + 0.5)) * 600;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    if (x1 - x0 < 6) continue;
    balls.push({ x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2), r: Math.round(Math.max(x1 - x0, y1 - y0) / 2), tex: t.id, name });
  }
  return balls;
}
