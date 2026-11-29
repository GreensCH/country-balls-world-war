// Inventory: time slices ↔ scene dirs ↔ bg size ↔ acceptance state.
import { readFileSync, existsSync, statSync } from 'node:fs';

const g = readFileSync('src/ts/game/game.ts', 'utf8');
const m = g.match(/const SLICES: \[string, number\]\[\] = \[([\s\S]*?)\];/);
const slices = [...(m ? m[1] : '').matchAll(/\["(\w+)",\s*([\d.]+)\]/g)].map((x) => ({ scene: x[1], at: Number(x[2]) }));
const acc = readFileSync('tools/parity/accept.mjs', 'utf8');
const rows = slices.map((s) => {
  const dir = `src/assets/scene/${s.scene}`;
  const bg = `${dir}/bg.png`;
  const kb = existsSync(bg) ? Math.round(statSync(bg).size / 1024) : 0;
  const hasBg = kb > 0;
  const namedState = acc.includes(`tscene=${s.scene}`);
  return { ...s, kb, hasBg, namedState };
});
rows.sort((a, b) => a.at - b.at);
const pad = (v, n) => String(v).padEnd(n);
console.log(pad('切点(s)', 8) + pad('场景', 10) + pad('KB', 6) + pad('bg', 4) + '验收');
for (const r of rows) console.log(pad(r.at, 8) + pad(r.scene, 10) + pad(r.kb, 6) + pad(r.hasBg ? '✓' : '✗', 4) + (r.namedState ? '✓' : '—'));
console.log(`\n共 ${rows.length} 个切片，bg 合计 ${rows.reduce((s, r) => s + r.kb, 0)}KB`);
const bad = rows.filter((r) => !r.hasBg).length;
process.exit(bad ? 1 : 0);
