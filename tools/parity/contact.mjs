// Build a contact sheet from an accept report: ref | ours | diff per state.
// usage: node tools/parity/contact.mjs [reportDir] [out.png]
import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const dir = process.argv[2] || "reports/parity/accept";
const outPath = process.argv[3] || `${dir}/contact.png`;
const report = JSON.parse(readFileSync(`${dir}/report.json`, "utf8"));

const rows = report.filter((r) => r.ref && r.shot);
const TH = 150, GAP = 8, PAD = 8, LABEL = 18;
const TW = Math.round(TH * 960 / 600);
const W = PAD * 2 + TW * 3 + GAP * 2;
const H = PAD * 2 + rows.length * (TH + LABEL + GAP);

const out = new PNG({ width: W, height: H });
for (let i = 0; i < out.data.length; i += 4) { out.data[i] = 24; out.data[i + 1] = 26; out.data[i + 2] = 28; out.data[i + 3] = 255; }

function thumb(src, x0, y0) {
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const sx = Math.floor(x * src.width / TW), sy = Math.floor(y * src.height / TH);
    const si = (sy * src.width + sx) * 4, di = ((y0 + y) * W + x0 + x) * 4;
    out.data[di] = src.data[si]; out.data[di + 1] = src.data[si + 1]; out.data[di + 2] = src.data[si + 2]; out.data[di + 3] = 255;
  }
}
function diffThumb(a, b, x0, y0) {
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const sx = Math.floor(x * a.width / TW), sy = Math.floor(y * a.height / TH);
    const i = (sy * a.width + sx) * 4;
    const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    const v = Math.min(255, d * 2);
    const di = ((y0 + y) * W + x0 + x) * 4;
    out.data[di] = v; out.data[di + 1] = v > 40 ? 0 : v; out.data[di + 2] = 0; out.data[di + 3] = 255;
  }
}

let y = PAD;
for (const r of rows) {
  const ref = PNG.sync.read(readFileSync(r.ref));
  const ours = PNG.sync.read(readFileSync(r.shot));
  thumb(ref, PAD, y + LABEL);
  thumb(ours, PAD + TW + GAP, y + LABEL);
  diffThumb(ref, ours, PAD + (TW + GAP) * 2, y + LABEL);
  const label = `${r.name}  diff ${r.metric ? r.metric.diffPct : "?"}%  mad ${r.metric ? r.metric.mad : "?"}`;
  // draw a tiny label as 5x7 pixel text is overkill; stamp into filename space instead
  console.log(label);
  y += TH + LABEL + GAP;
}
writeFileSync(outPath, PNG.sync.write(out));
console.log("contact", outPath, `${W}x${H}`, "rows", rows.length);
