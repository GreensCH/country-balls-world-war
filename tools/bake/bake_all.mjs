// Bake captured scenes to a single background PNG (+ clickable ball table), optionally pruning sources.
import { chromium } from "playwright-core";
import { readdirSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { extractBalls } from "./extract_balls.mjs";

const BASE = process.env.BAKE_BASE || "http://127.0.0.1:8788";
const prune = process.argv.includes("--prune");
const only = process.argv.filter((a) => !a.startsWith("-")).slice(2);
const dirs = readdirSync("src/assets/scene").filter((d) => {
  if (only.length && !only.includes(d)) return false;
  const p = `src/assets/scene/${d}`;
  return existsSync(`${p}/scene.json`) || existsSync(`${p}/scene.json.gz`) || existsSync(`${p}/bg.png`);
});

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const d of dirs) {
  const dir = `src/assets/scene/${d}`;
  const balls = extractBalls(dir);
  if (balls.length) writeFileSync(`${dir}/balls.json`, JSON.stringify(balls));
  if (existsSync(`${dir}/bg.png`)) { console.log(d.padEnd(18), "bg exists"); continue; }
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  try {
    await page.goto(`${BASE}/src/?scene=${d}`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000 });
    await page.waitForTimeout(250);
    await page.locator("#game").screenshot({ path: `${dir}/bg.png` });
    console.log(d.padEnd(18), "baked", balls.length, "balls");
  } catch (e) {
    console.log(d.padEnd(18), "FAILED", String(e).slice(0, 80));
  } finally {
    await page.close();
  }
  const keepSources = d.startsWith("menu");
  if (prune && !keepSources) {
    for (const f of ["scene.json", "scene.json.gz", "buffers.bin", "buffers.bin.gz", "buffers.json", "textures.json", "overlays.json"]) {
      const p = `${dir}/${f}`;
      if (existsSync(p)) rmSync(p);
    }
    if (existsSync(`${dir}/textures`)) rmSync(`${dir}/textures`, { recursive: true });
  }
}
await browser.close();
