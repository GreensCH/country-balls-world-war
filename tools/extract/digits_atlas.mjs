import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { PNG } from 'pngjs';

const glyphJson = process.argv[2];
const atlasPath = process.argv[3];
const labelsJson = process.argv[4];
const outDir = process.argv[5] || 'src/assets/font';
mkdirSync(outDir, { recursive: true });

const data = JSON.parse(readFileSync(glyphJson, 'utf8'));
const atlas = PNG.sync.read(readFileSync(atlasPath));
const labels = JSON.parse(readFileSync(labelsJson, 'utf8'));

const glyphs = data.glyphs.filter((g) => g.w > 1 && g.h > 1);
glyphs.sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x);
const groups = [];
for (const g of glyphs) {
  const cy = g.y + g.h / 2;
  const last = groups[groups.length - 1];
  if (last && Math.abs(last.cy - cy) < 4 && g.x - (last.items[last.items.length - 1].x + last.items[last.items.length - 1].w) < 4 && last.items.length < 3) { last.items.push(g); last.cy = (last.cy + cy) / 2; }
  else groups.push({ cy, items: [g] });
}

function cellCrop(g) {
  const x0 = Math.round(g.u0 * atlas.width), x1 = Math.round(g.u1 * atlas.width);
  const y0 = Math.round(g.v0 * atlas.height), y1 = Math.round(g.v1 * atlas.height);
  // ink bbox by alpha
  let ix0 = 1e9, iy0 = 1e9, ix1 = -1, iy1 = -1;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const a = atlas.data[(y * atlas.width + x) * 4 + 3];
    if (a > 24) { if (x < ix0) ix0 = x; if (x > ix1) ix1 = x; if (y < iy0) iy0 = y; if (y > iy1) iy1 = y; }
  }
  if (ix1 < 0) return null;
  const w = ix1 - ix0 + 1, h = iy1 - iy0 + 1;
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = atlas.data[((iy0 + y) * atlas.width + (ix0 + x)) * 4 + 3];
    const di = (y * w + x) * 4;
    png.data[di] = 255; png.data[di + 1] = 255; png.data[di + 2] = 255; png.data[di + 3] = a;
  }
  return png;
}

const digitCells = new Map();
const meta = {};
for (let i = 0; i < groups.length; i++) {
  const g = groups[i].items;
  if (g.length !== 2) continue;
  const str = typeof labels === 'string' ? labels : labels[i];
  for (let k = 0; k < 2; k++) {
    const ch = str[str.length - 1 - k];
    const png = cellCrop(g[k]);
    if (!png) continue;
    if (!digitCells.has(ch)) { digitCells.set(ch, png); writeFileSync(`${outDir}/cell_${ch}.png`, PNG.sync.write(png)); meta[ch] = { w: png.width, h: png.height }; }
  }
}
writeFileSync(`${outDir}/digits-atlas.json`, JSON.stringify(meta, null, 1));
console.log('cells', [...digitCells.keys()].join(','), meta);
