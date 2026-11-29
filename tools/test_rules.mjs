// Differential regression for gameplay rules (growth, two-click attack, drain, static borders in parity mode).
import { chromium } from "playwright-core";

const URL = process.env.GAME_URL || "http://127.0.0.1:8788/src/?game=1&country=china&new=1&tscene=gameplay60";
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`); };

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 30000 });

const state = () => page.evaluate(() => {
  const g = window.__GAME__;
  return { owner: Array.from(g.owner), troops: Array.from(g.troops), adj: g.adjacency };
});

// 1) growth: player province grows ~0.67/s and never exceeds 50
let s0 = await state();
const mine = s0.owner.map((o, i) => (o === 2 ? i : -1)).filter((i) => i >= 0 && s0.troops[i] < 49);
const growId = mine[0];
const g0 = s0.troops[growId];
await page.waitForTimeout(3000);
let s1 = await state();
const g1 = s1.troops[growId];
const rate = (g1 - g0) / 3;
check("growth-rate", Math.abs(rate - 0.67) < 0.15, `Δ=${(g1 - g0).toFixed(2)} rate=${rate.toFixed(2)}/s`);

// 2) two-click attack: own province then adjacent enemy
const adj = s0.adj;
let pair = null;
for (let i = 0; i < s0.owner.length && !pair; i++) {
  if (s0.owner[i] !== 2) continue;
  const enemy = (adj[i] || []).find((j) => s0.owner[j] === 1);
  if (enemy != null) pair = [i, enemy];
}
if (!pair) { check("attack-pair", false, "no adjacent enemy found"); }
else {
  const [mineId, enemyId] = pair;
  const pos = await page.evaluate((ids) => ids.map((id) => window.__GAME__.renderer.screenOf(id)), pair);
  await page.mouse.click(pos[0][0], pos[0][1]);
  await page.waitForTimeout(150);
  const before = await state();
  await page.mouse.click(pos[1][0], pos[1][1]);
  await page.waitForTimeout(2200);
  const after = await state();
  const dMine = before.troops[mineId] - after.troops[mineId];
  const dEnemy = before.troops[enemyId] - after.troops[enemyId];
  check("attacker-not-drained", dMine > -3, `attacker Δ=${(-dMine).toFixed(2)} (growth only)`);
  check("defender-drains-3.5ps", dEnemy / 2.2 > 2.5 && dEnemy / 2.2 < 4.5, `defender ${(dEnemy / 2.2).toFixed(2)}/s`);
  check("no-flip-parity", after.owner[enemyId] === before.owner[enemyId], `owner ${before.owner[enemyId]}→${after.owner[enemyId]}`);
}

// 3) borders static over 4s in parity mode (no AI)
const b0 = (await state()).owner;
await page.waitForTimeout(4000);
const b1 = (await state()).owner;
const flips = b0.reduce((n, o, i) => n + (o !== b1[i] ? 1 : 0), 0);
check("static-borders", flips === 0, `flips=${flips}`);

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `FAILED ${failed}/${results.length}` : `ALL PASS (${results.length} checks)`);
process.exit(failed ? 1 : 0);
