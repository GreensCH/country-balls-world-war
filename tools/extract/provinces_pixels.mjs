import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { PNG } from 'pngjs';

const sceneDir = process.argv[2] || 'src/assets/scene/gameplay';
const outDir = process.argv[3] || 'src/assets/map/china';
mkdirSync(outDir, { recursive: true });
const scene = JSON.parse(readFileSync(`${sceneDir}/scene.json`, 'utf8'));
const bi = JSON.parse(readFileSync(`${sceneDir}/buffers.json`, 'utf8'));
const bin = readFileSync(`${sceneDir}/buffers.bin`);
const bufOf = (id) => { const b = bi[id]; return b ? bin.subarray(b.offset, b.offset + b.length) : null; };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };
const W = 960, H = 600;
const refPath = process.argv[4] || 'reports/parity/ref/play_0060.png';
const ref = PNG.sync.read(readFileSync(refPath));
const isBorder = (x, y) => { const i = (y * W + x) * 4; const r = ref.data[i], g = ref.data[i + 1], b = ref.data[i + 2]; return r + g + b > 735; };

const vp0 = scene.draws.find((d) => d.kind !== 'clear' && d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]'])?.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]'].value;

// collect per-draw province batches
const batches = [];
scene.draws.forEach((d, idx) => {
  if (d.kind === 'clear' || d.program !== 2550) return;
  const o2w = d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value;
  const vp = d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']?.value;
  const pos = d.attrs.find((a) => a.size === 3 && a.type === 5126);
  const eb = bufOf(d.element);
  const pb = pos ? bufOf(pos.buffer) : null;
  if (!o2w || !vp || !pos || !eb || !pb) return;
  const color = d.uniforms._Color?.value?.slice(0, 3) || [1, 1, 1];
  batches.push({ idx, o2w, vp, pos, pb, eb, color });
});

const provinces = [];
let vBase = 0, iBase = 0;
const posOut = [], idxOut = [];

for (const b of batches) {
  const m = mul(b.vp, b.o2w);
  const dv = new DataView(b.pb.buffer, b.pb.byteOffset, b.pb.byteLength);
  const stride = b.pos.stride || 12, off = b.pos.offset || 0;
  const nVerts = Math.floor((b.pb.length - off) / stride);
  const idx = new Uint16Array(b.eb.buffer, b.eb.byteOffset, b.eb.length / 2).slice(0, b.eb.length / 2);
  const sx = new Float32Array(nVerts), sy = new Float32Array(nVerts);
  for (let i = 0; i < nVerts; i++) {
    const [x, y] = xf(m, dv.getFloat32(off + i * stride, true), dv.getFloat32(off + i * stride + 4, true), dv.getFloat32(off + i * stride + 8, true));
    sx[i] = (x * 0.5 + 0.5) * W; sy[i] = (1 - (y * 0.5 + 0.5)) * H;
  }
  // rasterize mask
  const mask = new Int32Array(W * H).fill(-1);
  const triCount = Math.floor(idx.length / 3);
  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3], bb2 = idx[t * 3 + 1], c = idx[t * 3 + 2];
    const ax = sx[a], ay = sy[a], bx = sx[bb2], by = sy[bb2], cx = sx[c], cy = sy[c];
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const miny = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-9) continue;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const w1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den;
      const w2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den;
      const w3 = 1 - w1 - w2;
      if (w1 >= 0 && w2 >= 0 && w3 >= 0) mask[y * W + x] = t;
    }
  }
  // connected components on pixels
  const label = new Int32Array(W * H).fill(-1);
  let comp = 0;
  const stack = [];
  for (let p = 0; p < W * H; p++) {
    if (mask[p] < 0 || label[p] >= 0) continue;
    if (isBorder(p % W, (p / W) | 0)) continue;
    stack.length = 0; stack.push(p); label[p] = comp;
    while (stack.length) {
      const q = stack.pop(); const qx = q % W, qy = (q / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = qx + dx, ny = qy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const r = ny * W + nx; if (mask[r] < 0 || label[r] >= 0) continue;
        if (isBorder(nx, ny)) continue; label[r] = comp; stack.push(r);
      }
    }
    comp++;
  }
  // assign triangles to components by centroid
  const triComp = new Int32Array(triCount).fill(-1);
  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3], bb2 = idx[t * 3 + 1], c = idx[t * 3 + 2];
    const cx = (sx[a] + sx[bb2] + sx[c]) / 3, cy = (sy[a] + sy[bb2] + sy[c]) / 3;
    const px = Math.max(0, Math.min(W - 1, Math.round(cx))), py = Math.max(0, Math.min(H - 1, Math.round(cy)));
    triComp[t] = label[py * W + px];
  }
  // group triangles by component
  const groups = new Map();
  for (let t = 0; t < triCount; t++) { const g = triComp[t]; if (g < 0) continue; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
  for (const [g, tris] of groups) {
    const remap = new Map(); const verts = []; const idxs = [];
    let sumx = 0, sumy = 0, n = 0, minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k];
      let r = remap.get(vi);
      if (r === undefined) { r = verts.length / 2; remap.set(vi, r); verts.push(sx[vi], sy[vi]); sumx += sx[vi]; sumy += sy[vi]; n++; minx = Math.min(minx, sx[vi]); maxx = Math.max(maxx, sx[vi]); miny = Math.min(miny, sy[vi]); maxy = Math.max(maxy, sy[vi]); }
      idxs.push(r);
    }
    if (n < 3) continue;
    provinces.push({ id: provinces.length, color: b.color, centroid: [+(sumx / n).toFixed(2), +(sumy / n).toFixed(2)], bbox: [+minx.toFixed(2), +miny.toFixed(2), +maxx.toFixed(2), +maxy.toFixed(2)], vertexOffset: vBase, vertexCount: verts.length / 2, indexOffset: iBase, indexCount: idxs.length, tris: tris.length });
    for (const v of verts) posOut.push(v);
    for (const i of idxs) idxOut.push(vBase + i);
    vBase += verts.length / 2; iBase += idxs.length;
  }
  console.log('batch', b.idx, 'color', b.color.map(v => +v.toFixed(2)), 'comps', groups.size);
}
// remaining component (draw 21?) handled above
const posBuf = Buffer.alloc(posOut.length * 4); posOut.forEach((v, i) => posBuf.writeFloatLE(v, i * 4));
const idxBuf = Buffer.alloc(idxOut.length * 2); idxOut.forEach((v, i) => idxBuf.writeUInt16LE(v, i * 2));
writeFileSync(`${outDir}/provinces.bin`, Buffer.concat([posBuf, idxBuf]));
writeFileSync(`${outDir}/provinces.json`, JSON.stringify({ vp: [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1], screenSpace: true, vertexFloatCount: posOut.length, indexCount: idxOut.length, provinces }, null, 1));
console.log('provinces', provinces.length, 'verts', posOut.length / 2, 'indices', idxOut.length);
