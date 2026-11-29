// Architecture checks requested in the refactor brief:
//  1) zoom keeps hit-testing aligned with what is drawn
//  2) identical inputs reproduce identical ownership (fixed-step sim)
//  3) UI visibility must not change AI behaviour
import { chromium } from "playwright-core";

const BASE = process.env.ARCH_URL || "http://127.0.0.1:8788/src/";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const out = [];
const check = (name, ok, detail) => { out.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`); };

const open = async (q) => {
  const p = await browser.newPage({ viewport: { width: 960, height: 600 } });
  await p.goto(`${BASE}?${q}`, { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 30000 });
  return p;
};

// 1) zoom alignment
{
  const p = await open("game=1&country=china&mode=replay");
  const probe = await p.evaluate(() => {
    const g = window.__GAME__;
    const id = g.map.provinces.find((x) => g.owner[x.id] === 2)?.id ?? 0;
    const [sx, sy] = g.renderer.screenOf(id);
    const [px, py] = g.renderer.project(sx, sy);
    return { id, sx, sy, px, py };
  });
  // zoom in around a fixed point twice, then check pick(project(screenOf(id))) still resolves to id
  await p.mouse.move(480, 300);
  await p.mouse.wheel(0, -120);
  await p.mouse.wheel(0, -120);
  await p.waitForTimeout(200);
  const after = await p.evaluate(({ sx, sy, id }) => {
    const g = window.__GAME__;
    const [px, py] = g.renderer.project(sx, sy);
    return { pick: g.renderer.pick(px, py), px, py, zoom: g.renderer.zoom };
  }, { sx: probe.sx, sy: probe.sy, id: probe.id });
  check("zoom-hit-alignment", after.pick === probe.id && after.zoom > 1.1, `id=${probe.id} pick=${after.pick} zoom=${after.zoom.toFixed(2)}`);
  await p.close();
}

// 2) determinism: identical scripted advance twice
{
  const run = async () => {
    const p = await open("game=1&country=china&noevents=1&autopause=1&seed=1337");
    const res = await p.evaluate(() => {
      const g = window.__GAME__;
      g.setPaused(true);
      g.advance(3);
      let pair = null;
      for (let i = 0; i < g.owner.length && !pair; i++) {
        if (g.owner[i] !== 2) continue;
        const e = (g.adjacency[i] || []).find((j) => g.owner[j] === 1);
        if (e != null) pair = [i, e];
      }
      if (pair) { g.attack(pair[0], pair[1]); g.attack(pair[0], pair[1]); g.attack(pair[0], pair[1]); }
      g.advance(12);
      return { owner: Array.from(g.owner), troops: Array.from(g.troops).map((t) => +t.toFixed(3)), ev: g.events.length };
    });
    await p.close();
    return res;
  };
  const a = await run();
  const b = await run();
  const same = a.owner.every((v, i) => v === b.owner[i]) && a.troops.every((v, i) => v === b.troops[i]);
  const owned = a.owner.filter((v) => v !== 0).length;
  check("deterministic-sim", same, `events=${a.ev} owned=${owned}`);
}

// 3) UI toggle must not change AI behaviour
{
  const run = async (ui) => {
    const p = await open(`game=1&country=china&noevents=1&autopause=1&${ui ? "ui=1&" : ""}seed=1337`);
    const res = await p.evaluate(() => { window.__GAME__.advance(45); return { owner: Array.from(window.__GAME__.owner) }; });
    await p.close();
    return res.owner;
  };
  const withUi = await run(true);
  const noUi = await run(false);
  const same = withUi.every((v, i) => v === noUi[i]);
  check("ui-independent-ai", same, `owner diffs=${withUi.reduce((n, v, i) => n + (v === noUi[i] ? 0 : 1), 0)}`);
}

await browser.close();
const bad = out.filter((r) => !r.ok).length;
console.log(bad ? `FAILED ${bad}/${out.length}` : `ALL PASS (${out.length} checks)`);
process.exit(bad ? 1 : 0);
