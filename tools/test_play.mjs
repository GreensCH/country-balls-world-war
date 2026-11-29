// Playability smoke test: two-click attack in meta mode must capture a province.
import { chromium } from "playwright-core";
const URL = process.env.PLAY_URL || "http://127.0.0.1:8788/src/?game=1&country=china&ui=1";
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
p.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 160)));
await p.goto(URL, { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 30000 });

const s0 = await p.evaluate(() => ({ owner: Array.from(window.__GAME__.owner), adj: window.__GAME__.adjacency }));
let pair = null;
for (let i = 0; i < s0.owner.length && !pair; i++) {
  if (s0.owner[i] !== 2) continue;
  const e = (s0.adj[i] || []).find((j) => s0.owner[j] === 1);
  if (e != null) pair = [i, e];
}
if (!pair) { console.log("FAIL no pair"); process.exit(1); }
const [mine, enemy] = pair;
const pts = await p.evaluate((ids) => ids.map((id) => window.__GAME__.renderer.screenOf(id)), pair);
for (let rep = 0; rep < 3; rep++) {
  await p.mouse.click(pts[0][0], pts[0][1]);
  await p.waitForTimeout(120);
  await p.mouse.click(pts[1][0], pts[1][1]);
  await p.waitForTimeout(2500);
}
await p.waitForTimeout(4000);
const s1 = await p.evaluate(() => Array.from(window.__GAME__.owner));
await p.locator("#game").screenshot({ path: "/tmp/play-capture.png" });
const flipped = s1[enemy] === 2;
console.log(`${flipped ? "PASS" : "FAIL"} capture  province ${enemy}: ${s0.owner[enemy]} → ${s1[enemy]} (attacker ${mine})`);
await b.close();
process.exit(flipped ? 0 : 1);
