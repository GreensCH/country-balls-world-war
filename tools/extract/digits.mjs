import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';

// usage: node digits.mjs <glyphJson> <refPng> <labelsJson> <outDir>
const glyphJson = process.argv[2];
const refPng = process.argv[3];
const labelsJson = process.argv[4];
const outDir = process.argv[5] || 'src/assets/font';
mkdirSync(outDir, { recursive: true });

const data = JSON.parse(readFileSync(glyphJson, 'utf8'));
const ref = PNG.sync.read(readFileSync(refPng));
const labels = JSON.parse(readFileSync(labelsJson, 'utf8'));

const glyphs = data.glyphs.filter((g) => g.w > 1 && g.h > 1);
// group glyphs into numbers: same row (|dy| < 4) and horizontal gap < 4px
glyphs.sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
const groups = [];
for (const g of glyphs) {
  const cy = g.y + g.h / 2;
  const last = groups[groups.length - 1];
  if (last && Math.abs(last.cy - cy) < 4 && g.x - (last.items[last.items.length - 1].x + last.items[last.items.length - 1].w) < 4 && last.items.length < 3) {
    last.items.push(g); last.cy = (last.cy + cy) / 2;
  } else {
    groups.push({ cy, items: [g] });
  }
}
console.log('numbers found', groups.length, 'labels', typeof labels === 'string' ? labels : labels.length);
if (typeof labels !== 'string' && groups.length !== labels.length) console.log('WARN count mismatch');

const digits = new Map();
for (let i = 0; i < Math.min(groups.length, labels.length); i++) {
  const g = groups[i].items;
  const str = typeof labels === 'string' ? labels : labels[i];
  if (g.length !== 2) { console.log('skip group', i, 'glyphs', g.length); continue; }
  const parts = g;
  if (parts.length !== str.length) { console.log('skip group', i, 'glyphs', g.length, 'label', str); continue; }
  for (let k = 0; k < parts.length; k++) {
    const ch = str[k];
    const r = parts[k];
    const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
    const w = Math.max(1, Math.ceil(r.w)), h = Math.max(1, Math.ceil(r.h));
    const crop = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(ref.width - 1, x0 + x), sy = Math.min(ref.height - 1, y0 + y);
      const si = (sy * ref.width + sx) * 4, di = (y * w + x) * 4;
      crop.data[di] = ref.data[si]; crop.data[di + 1] = ref.data[si + 1]; crop.data[di + 2] = ref.data[si + 2]; crop.data[di + 3] = 255;
    }
    if (!digits.has(ch)) digits.set(ch, []);
    digits.get(ch).push({ png: crop, x: r.x, y: r.y, w: r.w, h: r.h });
    if (!existsSync(`${outDir}/digit_${ch}.png`)) writeFileSync(`${outDir}/digit_${ch}.png`, PNG.sync.write(crop));
  }
}

const order = ['0','1','2','3','4','5','6','7','8','9'];
const T = 32;
const sheet = new PNG({ width: T * 10, height: T });
for (let i = 0; i < sheet.data.length; i += 4) { sheet.data[i] = 25; sheet.data[i + 1] = 25; sheet.data[i + 2] = 25; sheet.data[i + 3] = 255; }
const meta = {};
order.forEach((ch, idx) => {
  const list = digits.get(ch);
  if (!list || !list.length) return;
  const g = list[0];
  for (let y = 0; y < T - 4; y++) for (let x = 0; x < T - 4; x++) {
    const sx = Math.floor(x / (T - 4) * g.png.width), sy = Math.floor(y / (T - 4) * g.png.height);
    const si = (sy * g.png.width + sx) * 4, di = ((y + 2) * sheet.width + idx * T + x + 2) * 4;
    sheet.data[di] = g.png.data[si]; sheet.data[di + 1] = g.png.data[si + 1]; sheet.data[di + 2] = g.png.data[si + 2]; sheet.data[di + 3] = 255;
  }
  meta[ch] = { w: g.w, h: g.h, instances: list.length, samples: list.map((s) => [Math.round(s.x), Math.round(s.y)]) };
});
writeFileSync(`${outDir}/digits.png`, PNG.sync.write(sheet));
writeFileSync(`${outDir}/digits.json`, JSON.stringify(meta, null, 1));
console.log('digits extracted', [...digits.keys()].join(','), 'meta', Object.keys(meta).join(','));
