// UI regression: cards bar / event modal / victory modal must match stored baselines.
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { PNG } from "pngjs";

const URL = process.env.UI_URL || "http://127.0.0.1:8788/src/?game=1&country=china&ui=1&new=1";
const DIR = "reports/ui";
if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });

const ratio = (aPath, bPath) => {
  const A = PNG.sync.read(readFileSync(aPath));
  const B = PNG.sync.read(readFileSync(bPath));
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    if (Math.abs(A.data[i] - B.data[i]) > 12 || Math.abs(A.data[i + 1] - B.data[i + 1]) > 12 || Math.abs(A.data[i + 2] - B.data[i + 2]) > 12) n++;
  }
  return (n / (A.data.length / 4)) * 100;
};

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 30000 });
await page.waitForTimeout(8000);

const results = [];
const snap = async (name) => {
  const path = `${DIR}/${name}.png`;
  await page.screenshot({ path });
  const base = `${DIR}/${name}.base.png`;
  if (!existsSync(base)) { writeFileSync(base, readFileSync(path)); results.push({ name, ok: true, note: "baseline created" }); return; }
  const d = ratio(base, path);
  results.push({ name, ok: d < 2, note: `${d.toFixed(2)}%` });
};

await snap("cards-bar");
await page.evaluate(() => window.__GAME__.triggerEvent());
await page.waitForTimeout(400);
await snap("event-modal");
await page.evaluate(() => { const g = window.__GAME__; for (let i = 0; i < g.owner.length; i++) g.owner[i] = 2; });
await page.waitForTimeout(900);
await snap("victory-modal");

await browser.close();
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}  ${r.note}`);
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? `FAILED ${bad}/${results.length}` : `ALL PASS (${results.length} checks)`);
process.exit(bad ? 1 : 0);
