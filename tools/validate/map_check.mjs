// Validate province datasets: screen-space bbox, color distribution, adjacency.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const W = 960, H = 600;
const readMaybe = (p) => (existsSync(`${p}.gz`) ? gunzipSync(readFileSync(`${p}.gz`)) : readFileSync(p));
const w2s = (vp, x, y) => {
  const cx = vp[0] * x + vp[4] * y + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[15] || 1;
  return [((cx / cw) * 0.5 + 0.5) * W, (1 - ((cy / cw) * 0.5 + 0.5)) * H];
};

for (const dir of readdirSync('src/assets/map')) {
  const metaPath = `src/assets/map/${dir}/provinces.json`;
  if (!existsSync(metaPath)) continue;
  const meta = JSON.parse(readMaybe(metaPath).toString());
  const bin = readMaybe(`src/assets/map/${dir}/provinces.bin`);
  const pos = new Float32Array(bin.buffer, bin.byteOffset, meta.vertexFloatCount);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.length; i += 2) {
    const [x, y] = meta.screenSpace ? [pos[i], pos[i + 1]] : w2s(meta.vp, pos[i], pos[i + 1]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const inside = x1 > 0 && x0 < W && y1 > 0 && y0 < H;
  const colors = {};
  for (const p of meta.provinces) { const k = p.color.map((v) => v.toFixed(2)).join(','); colors[k] = (colors[k] || 0) + 1; }
  const colored = Object.entries(colors).filter(([k]) => k !== '1.00,1.00,1.00').reduce((s, [, n]) => s + n, 0);
  let adjSum = 0;
  if (meta.provinces.every((p) => Array.isArray(p.adj))) {
    adjSum = meta.provinces.reduce((s, p) => s + p.adj.length, 0);
  } else {
    const dist = (a, b) => {
      const dx = Math.max(0, Math.max(a.bbox[0] - b.bbox[2], b.bbox[0] - a.bbox[2]));
      const dy = Math.max(0, Math.max(a.bbox[1] - b.bbox[3], b.bbox[1] - a.bbox[3]));
      return Math.hypot(dx, dy);
    };
    for (let i = 0; i < meta.provinces.length; i++) {
      for (let j = 0; j < meta.provinces.length; j++) {
        if (i !== j && dist(meta.provinces[i], meta.provinces[j]) < 8) adjSum++;
      }
    }
  }
  const adjAvg = meta.provinces.length ? adjSum / meta.provinces.length : 0;
  console.log(
    dir.padEnd(14),
    `provinces=${String(meta.provinces.length).padStart(4)}`,
    `screenSpace=${!!meta.screenSpace}`,
    `bbox=${[x0, y0, x1, y1].map((v) => Math.round(v)).join(',')}`.padEnd(26),
    inside ? 'ONSCREEN' : 'OFFSCREEN',
    `colored=${colored}`,
    `adj=${adjAvg.toFixed(1)}`,
  );
}
