import { readFileSync, writeFileSync } from 'node:fs';
const sceneDir = process.argv[2];
const mapDir = process.argv[3];
const scene = JSON.parse(readFileSync(`${sceneDir}/scene.json`, 'utf8'));
const bi = JSON.parse(readFileSync(`${sceneDir}/buffers.json`, 'utf8'));
const bin = readFileSync(`${sceneDir}/buffers.bin`);
const tex = JSON.parse(readFileSync(`${sceneDir}/textures.json`, 'utf8'));
const map = JSON.parse(readFileSync(`${mapDir}/provinces.json`, 'utf8'));
const bufOf = (id) => { const b = bi[id]; return b ? bin.subarray(b.offset, b.offset + b.length) : null; };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };
const w2s = map.screenSpace ? (x, y) => [x, y] : (x, y) => { const vp = map.vp; const cx = vp[0] * x + vp[4] * y + vp[12], cy = vp[1] * x + vp[5] * y + vp[13], cw = vp[3] * x + vp[7] * y + vp[15] || 1; return [((cx / cw) * 0.5 + 0.5) * 960, (1 - ((cy / cw) * 0.5 + 0.5)) * 600]; };
const anchors = {};
for (const d of scene.draws) {
  if (d.kind === 'clear' || d.program !== 3474) continue;
  const flag = (d.textures || []).find((t) => t.target === 3553 && tex[t.id]?.w === 256);
  if (!flag || d.count < 20 || d.count > 400) continue;
  const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
  const pb = pos ? bufOf(pos.buffer) : null;
  const o2w = d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value;
  const vp = d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']?.value;
  if (!pb || !o2w || !vp || !pos) continue;
  const dv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
  const m = mul(vp, o2w);
  const stride = pos.stride || 12, off = pos.offset || 0, n = Math.min(80, Math.floor((pb.length - off) / stride));
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < n; i++) { const o = off + i * stride; if (o + 12 > pb.length) break; const [x, y] = xf(m, dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)); const sx = (x * 0.5 + 0.5) * 960, sy = (1 - (y * 0.5 + 0.5)) * 600; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
  if (x1 - x0 < 8 || y1 - y0 < 8) continue;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, size = Math.max(x1 - x0, y1 - y0);
  // screen-space point-in-triangle test; prefer colored (non-white) provinces
  const posArr = new Float32Array(bin.buffer, bin.byteOffset, map.vertexFloatCount);
  const idxArr = new Uint16Array(bin.buffer, bin.byteOffset + map.vertexFloatCount * 4, map.indexCount);
  let best = -1;
  let bestColored = -1;
  for (const p of map.provinces) {
    let inside = false;
    for (let i = 0; i < p.indexCount && !inside; i += 3) {
      const ia = idxArr[p.indexOffset + i], ib = idxArr[p.indexOffset + i + 1], ic = idxArr[p.indexOffset + i + 2];
      const [ax, ay] = w2s(posArr[ia * 2], posArr[ia * 2 + 1]);
      const [bx2, by2] = w2s(posArr[ib * 2], posArr[ib * 2 + 1]);
      const [cx2, cy2] = w2s(posArr[ic * 2], posArr[ic * 2 + 1]);
      const d1 = (cx - bx2) * (ay - by2) - (ax - bx2) * (cy - by2);
      const d2 = (cx - cx2) * (by2 - cy2) - (bx2 - cx2) * (cy - cy2);
      const d3 = (cx - ax) * (cy2 - ay) - (cx2 - ax) * (cy - ay);
      const neg = d1 < 0 || d2 < 0 || d3 < 0, pos2 = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(neg && pos2)) inside = true;
    }
    if (!inside) continue;
    if (best < 0) best = p.id;
    const c = p.color;
    if (!(c[0] > 0.99 && c[1] > 0.99 && c[2] > 0.99)) { bestColored = p.id; break; }
  }
  if (bestColored >= 0) best = bestColored;
  if (best < 0) {
    // fallback: nearest centroid in screen space
    let bd = 1e9;
    for (const p of map.provinces) { const sc = w2s((p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2); const dist = (sc[0] - cx) ** 2 + (sc[1] - cy) ** 2; if (dist < bd) { bd = dist; best = p.id; } }
  }
  if (best >= 0) anchors[best] = { x: +cx.toFixed(1), y: +cy.toFixed(1), size: +size.toFixed(1) };
}
writeFileSync(`${mapDir}/anchors.json`, JSON.stringify(anchors, null, 1));
console.log('anchors', Object.keys(anchors).length);
