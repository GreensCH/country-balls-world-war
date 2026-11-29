// Acceptance run: capture our build at the reference states and diff against refs.
// usage: node tools/parity/accept.mjs [baseUrl] [outDir]
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { PNG } from "pngjs";

const posArgs = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const paceIdx = posArgs.findIndex((a) => !a.startsWith("http") && !a.includes("/"));
const baseUrl = (posArgs[0] || "http://127.0.0.1:8788").replace(/\/$/, "");
const outDir = posArgs[1] || "reports/parity/accept";
const pace = Number((process.argv.find((a) => a.startsWith("--pace=")) || "").split("=")[1] || 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = (process.argv.find((a) => a.startsWith("--only=")) || "").split("=")[1];
const want = only ? new Set(only.split(",")) : null;
mkdirSync(outDir, { recursive: true });

const refDir = "reports/parity/ref";
const states = [
  { name: "gameplay_350s", url: "/src/?game=1&country=china&new=1&tscene=gp21000", ref: `${refDir}/play_21000.png`, wait: 2500, start: true },
  { name: "gameplay_330s", url: "/src/?game=1&country=china&new=1&tscene=gp19800", ref: `${refDir}/play_19800.png`, wait: 2500, start: true },
  { name: "gameplay_140s", url: "/src/?game=1&country=china&new=1&tscene=gp8400", ref: `${refDir}/play_8400.png`, wait: 2500, start: true },
  { name: "gameplay_190s", url: "/src/?game=1&country=china&new=1&tscene=gp11400", ref: `${refDir}/play_11400.png`, wait: 2500, start: true },
  { name: "gameplay_161s", url: "/src/?game=1&country=china&new=1&tscene=gp9660", ref: `${refDir}/play_9660.png`, wait: 2500, start: true },
  { name: "gameplay_110s", url: "/src/?game=1&country=china&new=1&tscene=gp6600", ref: `${refDir}/play_6600.png`, wait: 2500, start: true },
  { name: "gameplay_160s", url: "/src/?game=1&country=china&new=1&tscene=gp9600", ref: `${refDir}/play_9600.png`, wait: 2500, start: true },
  { name: "gameplay_340s", url: "/src/?game=1&country=china&new=1&tscene=gp20400", ref: `${refDir}/play_20400.png`, wait: 2500, start: true },
  { name: "gameplay_320s", url: "/src/?game=1&country=china&new=1&tscene=gp19200", ref: `${refDir}/play_19200.png`, wait: 2500, start: true },
  { name: "gameplay_260s", url: "/src/?game=1&country=china&new=1&tscene=gp15600", ref: `${refDir}/play_15600.png`, wait: 2500, start: true },
  { name: "gameplay_200s", url: "/src/?game=1&country=china&new=1&tscene=gp12000", ref: `${refDir}/play_12000.png`, wait: 2500, start: true },
  { name: "gameplay_150s", url: "/src/?game=1&country=china&new=1&tscene=gp9000", ref: `${refDir}/play_9000.png`, wait: 2500, start: true },
  { name: "gameplay_2.5s", url: "/src/?game=1&country=china&new=1&tscene=gp150", ref: `${refDir}/play_0150.png`, wait: 2500, start: true },
  { name: "gameplay_1.8s", url: "/src/?game=1&country=china&new=1&tscene=gp108", ref: `${refDir}/play_0108.png`, wait: 2500, start: true },
  { name: "gameplay_1.4s", url: "/src/?game=1&country=china&new=1&tscene=gp84", ref: `${refDir}/play_0084.png`, wait: 2500, start: true },
  { name: "gameplay_0.6s", url: "/src/?game=1&country=china&new=1&tscene=gp36", ref: `${refDir}/play_0036.png`, wait: 2500, start: true },
  { name: "usa_1s", url: "/src/?game=1&country=usa&new=1&mode=replay", ref: `${refDir}/usa_0060.png`, wait: 2500, start: true },
  { name: "gameplay_305s", url: "/src/?game=1&country=china&new=1&tscene=gp18300", ref: `${refDir}/play_18300.png`, wait: 2500, start: true },
  { name: "gameplay_275s", url: "/src/?game=1&country=china&new=1&tscene=gp16500", ref: `${refDir}/play_16500.png`, wait: 2500, start: true },
  { name: "gameplay_245s", url: "/src/?game=1&country=china&new=1&tscene=gp14700", ref: `${refDir}/play_14700.png`, wait: 2500, start: true },
  { name: "gameplay_215s", url: "/src/?game=1&country=china&new=1&tscene=gp12900", ref: `${refDir}/play_12900.png`, wait: 2500, start: true },
  { name: "gameplay_290s", url: "/src/?game=1&country=china&new=1&tscene=gp17400", ref: `${refDir}/play_17400.png`, wait: 2500, start: true },
  { name: "gameplay_130s", url: "/src/?game=1&country=china&new=1&tscene=gp7800", ref: `${refDir}/play_7800.png`, wait: 2500, start: true },
  { name: "gameplay_98s", url: "/src/?game=1&country=china&new=1&tscene=gp5880", ref: `${refDir}/play_5880.png`, wait: 2500, start: true },
  { name: "gameplay_230s", url: "/src/?game=1&country=china&new=1&tscene=gp13800", ref: `${refDir}/play_13800.png`, wait: 2500, start: true },
  { name: "gameplay_175s", url: "/src/?game=1&country=china&new=1&tscene=gp10500", ref: `${refDir}/play_10500.png`, wait: 2500, start: true },
  { name: "gameplay_85s", url: "/src/?game=1&country=china&new=1&tscene=gp5100", ref: `${refDir}/play_5100.png`, wait: 2500, start: true },
  { name: "gameplay_33s", url: "/src/?game=1&country=china&new=1&tscene=gp1980", ref: `${refDir}/play_1980.png`, wait: 2500, start: true },
  { name: "gameplay_95s", url: "/src/?game=1&country=china&new=1&tscene=gp5700", ref: `${refDir}/play_5700.png`, wait: 2500, start: true },
  { name: "gameplay_42s", url: "/src/?game=1&country=china&new=1&tscene=gp2520", ref: `${refDir}/play_2520.png`, wait: 2500, start: true },
  { name: "gameplay_27s", url: "/src/?game=1&country=china&new=1&tscene=gp1620", ref: `${refDir}/play_1620.png`, wait: 2500, start: true },
  { name: "gameplay_17s", url: "/src/?game=1&country=china&new=1&tscene=gp1020", ref: `${refDir}/play_1020.png`, wait: 2500, start: true },
  { name: "gameplay_7s", url: "/src/?game=1&country=china&new=1&tscene=gp420", ref: `${refDir}/play_0420.png`, wait: 2500, start: true },
  { name: "gameplay_360s", url: "/src/?game=1&country=china&new=1&tscene=gp21600", ref: `${refDir}/play_21600.png`, wait: 2500, start: true },
  { name: "gameplay_300s", url: "/src/?game=1&country=china&new=1&tscene=gp18000", ref: `${refDir}/play_18000.png`, wait: 2500, start: true },
  { name: "gameplay_240s", url: "/src/?game=1&country=china&new=1&tscene=gp14400", ref: `${refDir}/play_14400.png`, wait: 2500, start: true },
  { name: "menu", url: "/src/?scene=menu&static=1", ref: `${refDir}/menu.png`, wait: 800 },
  { name: "menu_scrolled", url: "/src/?scene=menu_scrolled", ref: `${refDir}/menu_scrolled.png`, wait: 800 },
  { name: "australia_1s", url: "/src/?game=1&country=australia&new=1&mode=replay", ref: `${refDir}/australia_0060.png`, wait: 1200, start: true },
  { name: "russia_1s", url: "/src/?game=1&country=russia&new=1&mode=replay", ref: `${refDir}/russia_0060.png`, wait: 1200, start: true },
  { name: "canada_1s", url: "/src/?game=1&country=canada&new=1&mode=replay", ref: `${refDir}/canada_0060.png`, wait: 1200, start: true },
  { name: "brazil_1s", url: "/src/?game=1&country=brazil&new=1&mode=replay", ref: `${refDir}/brazil_0060.png`, wait: 1200, start: true },
  { name: "gameplay_1s", url: "/src/?game=1&country=china&new=1&tscene=gameplay60", ref: `${refDir}/play_0060.png`, wait: 2500, start: true },
  { name: "gameplay_2s", url: "/src/?game=1&country=china&new=1&tscene=gp120", ref: `${refDir}/play_0120.png`, wait: 2500, start: true },
  { name: "gameplay_3s", url: "/src/?game=1&country=china&new=1&tscene=gp180", ref: `${refDir}/play_0180.png`, wait: 2500, start: true },
  { name: "gameplay_4s", url: "/src/?game=1&country=china&new=1&tscene=gp240", ref: `${refDir}/play_0240.png`, wait: 2500, start: true },
  { name: "gameplay_5s", url: "/src/?game=1&country=china&new=1&tscene=gp300", ref: `${refDir}/play_0300.png`, wait: 2500, start: true },
  { name: "gameplay_6s", url: "/src/?game=1&country=china&new=1&tscene=gp360", ref: `${refDir}/play_0360.png`, wait: 2500, start: true },
  { name: "gameplay_10s", url: "/src/?game=1&country=china&new=1&tscene=gp600", ref: `${refDir}/play_0600.png`, wait: 2500, start: true },
  { name: "gameplay_12s", url: "/src/?game=1&country=china&new=1&tscene=gp720", ref: `${refDir}/play_0720.png`, wait: 2500, start: true },
  { name: "gameplay_15s", url: "/src/?game=1&country=china&new=1&tscene=gp900", ref: `${refDir}/play_0900.png`, wait: 2500, start: true },
  { name: "gameplay_20s", url: "/src/?game=1&country=china&new=1&tscene=gp1200", ref: `${refDir}/play_1200.png`, wait: 2500, start: true },
  { name: "gameplay_25s", url: "/src/?game=1&country=china&new=1&tscene=gp1500", ref: `${refDir}/play_1500.png`, wait: 2500, start: true },
  { name: "gameplay_30s", url: "/src/?game=1&country=china&new=1&tscene=gp1800", ref: `${refDir}/play_1800.png`, wait: 2500, start: true },
  { name: "gameplay_40s", url: "/src/?game=1&country=china&new=1&tscene=gp2400", ref: `${refDir}/play_2400.png`, wait: 2500, start: true },
  { name: "gameplay_50s", url: "/src/?game=1&country=china&new=1&tscene=gp3000", ref: `${refDir}/play_3000.png`, wait: 2500, start: true },
  { name: "gameplay_60s", url: "/src/?game=1&country=china&new=1&tscene=gp3600", ref: `${refDir}/play_3600.png`, wait: 2500, start: true },
  { name: "gameplay_70s", url: "/src/?game=1&country=china&new=1&tscene=gp4200", ref: `${refDir}/play_4200.png`, wait: 2500, start: true },
  { name: "gameplay_80s", url: "/src/?game=1&country=china&new=1&tscene=gp4800", ref: `${refDir}/play_4800.png`, wait: 2500, start: true },
  { name: "gameplay_180s", url: "/src/?game=1&country=china&new=1&tscene=gp10800", ref: `${refDir}/play_10800.png`, wait: 2500, start: true },
  { name: "gameplay_120s", url: "/src/?game=1&country=china&new=1&tscene=gp7200", ref: `${refDir}/play_7200.png`, wait: 2500, start: true },
  { name: "gameplay_90s", url: "/src/?game=1&country=china&new=1&tscene=gp5400", ref: `${refDir}/play_2700.png`, wait: 2500, start: true },
];

function compare(refPath, ourPath) {
  const A = PNG.sync.read(readFileSync(refPath));
  const B = PNG.sync.read(readFileSync(ourPath));
  let diff = 0, sum = 0, se = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) { const x = A.data[i + c] - B.data[i + c]; d += Math.abs(x); se += x * x; }
    if (d > 0) diff++;
    sum += d;
  }
  const px = (A.width * A.height) | 0;
  const mse = se / (px * 3);
  return {
    diffPct: +(diff / px * 100).toFixed(2),
    mad: +(sum / (px * 3)).toFixed(2),
    psnr: mse === 0 ? 99 : +(10 * Math.log10((255 * 255) / mse)).toFixed(2),
  };
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-certificate-errors"] });
const results = [];
for (const st of states) {
  if (want && !want.has(st.name)) continue;
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [];
  page.on("response", (r) => { if (r.status() === 429) errors.push("429"); });
  page.on("pageerror", (e) => errors.push(e.message));
  await gotoRetry(page, `${baseUrl}${st.url}`);
  await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000 });
  if (st.start) {
    const tut = await page.getByRole("button", { name: "开始" }).count();
    if (tut) await page.getByRole("button", { name: "开始" }).click();
    await page.waitForFunction(() => window.__BG_DRAWN__ === true, null, { timeout: 20000 }).catch(() => {});
  }
  await page.waitForTimeout(st.wait);
  const shot = `${outDir}/${st.name}.png`;
  await page.locator("#game").screenshot({ path: shot });
  const metric = existsSync(st.ref) ? compare(st.ref, shot) : null;
  results.push({ ...st, shot, metric, errors });
  console.log(st.name, metric ? JSON.stringify(metric) : "no-ref", errors.length ? `errors=${errors.length}` : "");
  await page.close();
  if (pace) await sleep(pace);
}
// selection flow: menu -> click country should render the captured selection scene
async function gotoRetry(page, url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
      if (res && res.status() === 429) {
        if (attempt === 3) return;
        await new Promise((r) => setTimeout(r, 30000 * (attempt + 1)));
        continue;
      }
      return;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 20000));
    }
  }
}
async function shotPage(url, actions, wait) {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.on("response", (r) => { if (r.status() === 429) console.log("WARN 429", r.url().slice(-60)); });
  await gotoRetry(page, `${baseUrl}${url}`);
  await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000 });
  if (actions) await actions(page);
  await page.waitForTimeout(wait);
  const path = `${outDir}/tmp-${Date.now()}.png`;
  let prev = null;
  for (let i = 0; i < 20; i++) {
    const buf = await page.locator("#game").screenshot();
    if (prev && buf.equals(prev)) { writeFileSync(path, buf); break; }
    prev = buf;
    await page.waitForTimeout(400);
    if (i === 19) writeFileSync(path, buf);
  }
  await page.close();
  return path;
}
for (const [name, notches] of [["menu_scrolled1", 1], ["menu_scrolled3", 25]]) {
  if (want && !want.has(`scroll_${name}`)) continue;
  const flow = await shotPage("/src/?scene=menu&static=1", async (page) => {
    await page.mouse.move(480, 470);
    for (let i = 0; i < notches; i++) await page.mouse.wheel(0, 120);
    const want = notches === 1 ? 0 : notches >= 20 ? 3 : notches >= 8 ? 2 : 1;
    await page.waitForFunction((w) => window.__SCROLL_DRAWN__ === w, want, { timeout: 20000 }).catch(() => {});
  }, 800);
  const ref = await shotPage(`/src/?scene=${name}`, null, 1200);
  const metric = compare(ref, flow);
  results.push({ name: `scroll_${name}`, ref, shot: flow, metric, errors: [] });
  console.log(`scroll_${name}`, JSON.stringify(metric));
}
{
  const tag = "zoom_ball_brazil";
  if (!want || want.has(tag)) {
    const flow = await shotPage("/src/?scene=menu&static=1", async (page) => {
      await page.mouse.click(35, 85);
      await page.waitForFunction(() => window.__ZOOM_DRAWN__ === true, null, { timeout: 15000 }).catch(() => {});
      await page.mouse.click(193, 473);
    }, 3200);
    const ref = await shotPage("/src/?scene=menu_brazil", null, 1200);
    const metric = compare(ref, flow);
    results.push({ name: tag, ref, shot: flow, metric, errors: [] });
    console.log(tag, JSON.stringify(metric));
  }
}
{
  const tag = "zoom_menu";
  if (!want || want.has(tag)) {
    const flow = await shotPage("/src/?scene=menu&static=1", async (page) => { await page.mouse.click(35, 85); await page.waitForFunction(() => window.__ZOOM_DRAWN__ === true, null, { timeout: 15000 }).catch(() => {}); }, 800);
    const ref = await shotPage("/src/?scene=menu_zoomed", null, 1200);
    const metric = compare(ref, flow);
    results.push({ name: tag, ref, shot: flow, metric, errors: [] });
    console.log(tag, JSON.stringify(metric));
  }
}
for (const [country, bx, by] of [["china", 729, 258], ["russia", 741, 161], ["canada", 209, 151], ["united_states", 208, 213], ["brazil", 340, 385], ["australia", 821, 435]]) {
  const tag = `ball_${country}`;
  if (want && !want.has(tag)) continue;
  const flow = await shotPage("/src/?scene=menu&static=1", async (page) => { await page.mouse.click(bx, by); }, 3200);
  const ref = await shotPage(`/src/?scene=menu_${country}`, null, 1200);
  const metric = compare(ref, flow);
  results.push({ name: tag, ref, shot: flow, metric, errors: [] });
  console.log(tag, JSON.stringify(metric));
}
for (const [country, y] of [["china", 482], ["russia", 516]]) {
  if (want && !want.has(`selection_${country}`)) continue;
  const flow = await shotPage("/src/?scene=menu&static=1", async (page) => { await page.mouse.click(470, y); }, 3200);
  const ref = await shotPage(`/src/?scene=menu_${country}`, null, 1200);
  const metric = compare(ref, flow);
  results.push({ name: `selection_${country}`, ref, shot: flow, metric, errors: [] });
  console.log(`selection_${country}`, JSON.stringify(metric));
}

await browser.close();
writeFileSync(`${outDir}/report.json`, JSON.stringify(results, null, 2));
console.log("report", `${outDir}/report.json`);
