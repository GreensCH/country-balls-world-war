// Bake pipeline report: per-scene background size/dimensions, ball table sanity, totals.
import { readdirSync, existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';

const rows = [];
let total = 0;
for (const d of readdirSync('src/assets/scene').sort()) {
  const dir = `src/assets/scene/${d}`;
  const bg = `${dir}/bg.png`;
  if (!existsSync(bg)) continue;
  const buf = readFileSync(bg);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  const bytes = statSync(bg).size;
  total += bytes;
  let balls = 0, named = 0, outOfBounds = 0;
  try {
    const list = JSON.parse(readFileSync(`${dir}/balls.json`, 'utf8'));
    balls = list.length;
    named = list.filter((b) => b.name).length;
    outOfBounds = list.filter((b) => { const r = b.r || 16; return b.x + r < 0 || b.x - r > 960 || b.y + r < 0 || b.y - r > 600; }).length;
  } catch { /* no ball table */ }
  rows.push({ scene: d, w, h, kb: +(bytes / 1024).toFixed(0), balls, named, outOfBounds, ok: w === 960 && h === 600 && outOfBounds === 0 });
}

rows.sort((a, b) => b.kb - a.kb);
mkDirSafe();
writeFileSync('reports/bake/report.json', JSON.stringify({ totalKb: +(total / 1024).toFixed(0), scenes: rows }, null, 2));
const lines = rows.map((r) => `| ${r.scene} | ${r.w}×${r.h} | ${r.kb} | ${r.balls} | ${r.named} | ${r.outOfBounds} | ${r.ok ? '✅' : '❌'} |`);
writeFileSync('reports/bake/report.md', [
  '# Bake report',
  '',
  `场景数：${rows.length}，bg 总量：${(total / 1024).toFixed(0)} KB`,
  '',
  '| 场景 | 尺寸 | KB | 球 | 已命名 | 越界 | 结论 |',
  '| --- | --- | ---: | ---: | ---: | ---: | --- |',
  ...lines,
  '',
].join('\n'));
const bad = rows.filter((r) => !r.ok);
console.log(`scenes=${rows.length} totalKB=${(total / 1024).toFixed(0)} bad=${bad.length}`);
for (const b of bad.slice(0, 8)) console.log('BAD', b.scene, b.w, b.h, b.outOfBounds);
process.exit(bad.length ? 1 : 0);

function mkDirSafe() {
  try { mkdirSync('reports/bake', { recursive: true }); } catch { /* exists */ }
}
