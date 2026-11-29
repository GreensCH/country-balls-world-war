import { chromium } from "playwright-core";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

// 1. menu -> country select -> start
await page.goto("http://127.0.0.1:8788/src/?scene=menu&ui=1", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 30000 });
await page.mouse.click(470, 482);
await page.mouse.click(480, 551);
await page.waitForFunction(() => window.__GAME__, null, { timeout: 30000 });
check("menu start with country", page.url().includes("country=china"), page.url());

// 2. tutorial: hidden by default, opens from the 玩法 button
const visibleTutorial = (await page.getByRole("button", { name: "开始" }).isVisible().catch(() => false));
await page.locator('button[title="玩法说明"]').click();
const opened = await page.getByRole("button", { name: "开始" }).isVisible().catch(() => false);
if (opened) await page.getByRole("button", { name: "开始" }).click();
check("tutorial on demand", !visibleTutorial && opened);
await page.waitForTimeout(300);

// 3. event
const before = await page.evaluate(() => window.__GAME__.troops[78]);
await page.evaluate(() => window.__GAME__.triggerEvent());
await page.waitForTimeout(150);
const opt = page.getByRole("button", { name: /全国|攻击/ }).first();
const label = await opt.textContent();
await opt.click();
await page.waitForTimeout(250);
const after = await page.evaluate(() => window.__GAME__.troops[78]);
check("event applies effect", after > before, `${label}: ${before.toFixed(1)} -> ${after.toFixed(1)}`);

// 4. card
const t0 = await page.evaluate(() => window.__GAME__.troops[78]);
await page.getByRole("button", { name: /征兵/ }).click();
await page.waitForTimeout(200);
const t1 = await page.evaluate(() => window.__GAME__.troops[78]);
const cardLabel = await page.getByRole("button", { name: /征兵/ }).textContent();
check("card applies + cooldown", t1 >= t0 + 3 && /Lv/.test(cardLabel), `${t0.toFixed(1)} -> ${t1.toFixed(1)} · ${cardLabel}`);

// 5. drag attack
for (let i = 0; i < 3; i++) {
  await page.mouse.move(481, 325);
  await page.mouse.down();
  await page.mouse.move(500, 260, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
}
let o68 = 0;
for (let i = 0; i < 90; i++) {
  await page.waitForTimeout(200);
  o68 = await page.evaluate(() => window.__GAME__.owner[68]);
  if (o68 === 2) break;
}
check("drag attack captures", o68 === 2, `owner[68]=${o68}`);

// 6. win + restart
await page.evaluate(() => { const g = window.__GAME__; for (let i = 0; i < g.owner.length; i++) if (g.owner[i] === 1) g.owner[i] = 2; });
await page.waitForTimeout(400);
check("victory modal", (await page.getByText("胜利").count()) >= 1);
await page.getByText("再来一局").click();
await page.waitForTimeout(1000);
check("restart with new game", page.url().includes("new=1") && (await page.evaluate(() => !!window.__GAME__)));

check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length === 0 ? "ALL PASS" : failed.length + " FAILED"} (${results.length} checks)`);
process.exit(failed.length === 0 ? 0 : 1);
