import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { INIT_SCRIPT } from "../lib_frames.mjs";

const OUT = process.argv[2] || "reports/parity/ref";
mkdirSync(OUT, { recursive: true });
const src = readFileSync("tools/research/capture_frame.mjs", "utf8");
const HOOK = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/)[1];

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT);
await ctx.addInitScript(HOOK);
const page = await ctx.newPage();
await page.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });

const manifest = [];
async function shot(name) {
  const canvasPath = `${OUT}/${name}.png`;
  const fullPath = `${OUT}/${name}.full.png`;
  await page.locator("#unity-canvas").screenshot({ path: canvasPath });
  await page.screenshot({ path: fullPath });
  manifest.push({ name, canvas: canvasPath, full: fullPath, sha: createHash("sha256").update(readFileSync(canvasPath)).digest("hex").slice(0, 16) });
  console.log("shot", name, manifest[manifest.length - 1].sha);
}

await page.evaluate(() => window.__cg.pump(45));
await shot("menu");

await page.mouse.move(480, 470);
for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 120); await page.evaluate(() => window.__cg.pump(8)); }
await page.evaluate(() => window.__cg.pump(20));
await shot("menu_scrolled");

// scroll back to top by scrolling up a lot, then pick China
await page.mouse.move(480, 470);
for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -600); await page.evaluate(() => window.__cg.pump(4)); }
await page.evaluate(() => window.__cg.pump(20));
await page.mouse.click(425, 483);
await page.evaluate(() => window.__cg.pump(45));
await page.mouse.click(480, 551);
await page.evaluate(() => window.__cg.pump(60));
await shot("gameplay_china_0");
await page.evaluate(() => window.__cg.pump(180));
await shot("gameplay_china_3s");

writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2));
console.log("done", manifest.length, "states");
await browser.close();
