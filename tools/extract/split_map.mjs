import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'src/assets/map/china/split';
const map = JSON.parse(readFileSync(`${dir}/provinces.json`, 'utf8'));
const bin = readFileSync(`${dir}/provinces.bin`);
const pos = new Float32Array(bin.buffer, bin.byteOffset, map.vertexFloatCount);
const idx = new Uint16Array(bin.buffer, bin.byteOffset + map.vertexFloatCount * 4, map.indexCount);
const key = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
// edge -> provinces
const edgeMap = new Map();
for (const p of map.provinces) {
  for (let i = 0; i < p.indexCount; i += 3) {
    const tri = [idx[p.indexOffset + i], idx[p.indexOffset + i + 1], idx[p.indexOffset + i + 2]];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3];
      const ka = key(pos[a * 2], pos[a * 2 + 1]), kb = key(pos[b * 2], pos[b * 2 + 1]);
      const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (!edgeMap.has(ek)) edgeMap.set(ek, new Set());
      edgeMap.get(ek).add(p.id);
    }
  }
}
const adj = new Map();
for (const p of map.provinces) adj.set(p.id, new Set());
for (const [, ids] of edgeMap) {
  if (ids.size < 2) continue;
  const arr = [...ids];
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) { adj.get(arr[i]).add(arr[j]); adj.get(arr[j]).add(arr[i]); }
}
const bboxDist = (a, b) => {
  const dx = Math.max(0, Math.max(a.bbox[0] - b.bbox[2], b.bbox[0] - a.bbox[2]));
  const dy = Math.max(0, Math.max(a.bbox[1] - b.bbox[3], b.bbox[1] - a.bbox[3]));
  return Math.hypot(dx, dy);
};
for (const p of map.provinces) {
  if (adj.get(p.id).size === 0) {
    for (const q of map.provinces) if (q.id !== p.id && bboxDist(p, q) < 8) { adj.get(p.id).add(q.id); adj.get(q.id).add(p.id); }
  }
  p.adj = [...adj.get(p.id)].sort((a, b) => a - b);
}
writeFileSync(`${dir}/provinces.json`, JSON.stringify(map));
console.log('provinces', map.provinces.length, 'avg adj', (map.provinces.reduce((s, p) => s + p.adj.length, 0) / map.provinces.length).toFixed(1));
