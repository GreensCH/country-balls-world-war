/*
 * 线上页面自检：把真实 URL 丢进 Chrome，等页面自报 ready，截图 + 统计失败请求。
 *
 *   node tools/live_check.mjs <url> [out.png] [--insecure]
 *
 * 用于 GitHub Pages 部署后的验收：确认重定向、静态资源、WebGL 初始化都真的通。
 * 若首次打开因证书错误失败（本机走 fake-IP/代理时常见），会自动带
 * --ignore-certificate-errors 重试一次，并在报告的 note 里写明。
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium } from "playwright-core";

const url = process.argv[2];
const out = resolve(process.argv[3] || "reports/pages-live.png");
const forceInsecure = process.argv.includes("--insecure");
if (!url) {
  console.error("用法: node tools/live_check.mjs <url> [out.png] [--insecure]");
  process.exit(2);
}

async function run(insecure) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--mute-audio",
      "--hide-scrollbars",
      ...(insecure ? ["--ignore-certificate-errors"] : []),
    ],
  });
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const failed = [];
  const logs = [];
  page.on("requestfailed", (r) => {
    const reason = r.failure()?.errorText || "";
    // meta refresh 跳转时浏览器会中断仍在加载的子资源，属正常，不计入失败
    if (reason === "net::ERR_ABORTED") return;
    failed.push(`${reason} ${r.url()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !/favicon\.ico$/.test(r.url())) failed.push(`${r.status()} ${r.url()}`);
  });
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));

  const started = Date.now();
  let ready = false;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForFunction(() => window.__READY__ === true || window.__UNITY_READY__ === true, null, { timeout: 180000, polling: 150 });
    ready = true;
  } catch (error) {
    logs.push(`[fatal] ${error.message}`);
  }

  let hud = null;
  if (ready) {
    await page.waitForTimeout(1500);
    hud = await page.evaluate(() => (document.getElementById("hud") || {}).textContent || null).catch(() => null);
    mkdirSync(dirname(out), { recursive: true });
    const canvas = page.locator("canvas").first();
    if (await canvas.count()) await canvas.screenshot({ path: out });
    else await page.screenshot({ path: out });
  }

  const finalUrl = page.url();
  await browser.close();
  return {
    ok: ready && failed.length === 0,
    requested: url,
    finalUrl,
    ready,
    hud,
    insecure,
    elapsedSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    failed,
    logs,
    screenshot: ready ? out : null,
  };
}

let report = await run(forceInsecure);
const certBlocked = !report.ready && JSON.stringify(report.logs).includes("ERR_CERT");
if (certBlocked && !forceInsecure) {
  const retry = await run(true);
  report = { ...retry, note: "首次因本机证书拦截失败，已用 --ignore-certificate-errors 重试" };
}
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.ok ? 0 : 1;
