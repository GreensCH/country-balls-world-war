/*
 * GitHub Pages 同构自检：用尽量接近 Pages 的静态服务器托管站点目录，再用 Chrome 真跑一遍。
 *
 *   node tools/pages_check.mjs [root=dist/pages] [prefix=/<repo>/] [port=8899]
 *
 * 模拟 Pages 的行为：
 *  - 不压缩、不加 Content-Encoding
 *  - .wasm -> application/wasm，.data -> application/octet-stream，其余按扩展名
 *  - 缺失路径返回 404（并回落到 404.html），不做 SPA 回退
 *  - 站点挂在子路径下（project pages 的真实形态）
 *
 * 判定：页面自报 __READY__（源码复刻版）或 __UNITY_READY__（原版运行时）为 true、
 * 无脚本错误、无 404/5xx、无 MIME 错配，并截图留证。
 */
import http from "node:http";
import { existsSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { chromium } from "playwright-core";

const ROOT = resolve(process.argv[2] || "dist/pages");
const PREFIX = (process.argv[3] || "/country-balls-world-war/").replace(/\/?$/, "/");
const PORT = Number(process.argv[4] || process.env.PORT || 8899);
const OUT = resolve(process.argv[5] || "reports/pages-check.png");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".bin": "application/octet-stream",
  ".data": "application/octet-stream",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const requests = [];

function serveFile(file, pathname, res, status = 200) {
  const type = MIME[extname(file).toLowerCase()] || "application/octet-stream";
  const body = readFileSync(file);
  requests.push({ pathname, status, type, bytes: body.length });
  res.writeHead(status, { "content-type": type, "content-length": body.length, "cache-control": "max-age=600" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400).end("bad request");
    return;
  }
  if (!pathname.startsWith(PREFIX)) {
    requests.push({ pathname, status: 404, note: "outside prefix" });
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404");
    return;
  }
  let rel = pathname.slice(PREFIX.length);
  if (rel === "" || rel.endsWith("/")) rel += "index.html";
  const file = join(ROOT, normalize(rel).replace(/^([/\\])+/, ""));
  if (file.startsWith(ROOT + sep) && existsSync(file) && statSync(file).isFile()) {
    serveFile(file, pathname, res);
    return;
  }
  requests.push({ pathname, status: 404 });
  const fallback = join(ROOT, "404.html");
  if (existsSync(fallback)) serveFile(fallback, pathname, res, 404);
  else res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404 Not Found");
});

await new Promise((ok) => server.listen(PORT, "127.0.0.1", ok));
const url = `http://127.0.0.1:${PORT}${PREFIX}`;
console.log(`[pages-check] serving ${ROOT} at ${url}`);

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio", "--hide-scrollbars"],
});
const context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));

const started = Date.now();
let ready = false;
try {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForFunction(
    () => window.__READY__ === true || window.__UNITY_READY__ === true,
    null,
    { timeout: 240000, polling: 100 },
  );
  ready = true;
} catch (error) {
  logs.push(`[fatal] ${error.message}`);
}

mkdirSync(resolve("reports"), { recursive: true });
let hud = null;
if (ready) {
  await page.waitForTimeout(1200);
  hud = await page.evaluate(() => (document.getElementById("hud") || {}).textContent || null).catch(() => null);
  const canvas = page.locator("canvas").first();
  if (await canvas.count()) await canvas.screenshot({ path: OUT });
  else await page.screenshot({ path: OUT });
}

const finalUrl = page.url();
const fatal = await page.evaluate(() => window.__BOOT_ERROR__ || null).catch(() => "page crashed");
await browser.close();
server.close();

const missing = requests.filter((r) => r.status === 404 && !/\/favicon\.ico$/.test(r.pathname));
const served = requests.filter((r) => r.status === 200);
const wrongType = served.filter((r) => /\.(wasm|data|bin)$/i.test(r.pathname) && !/wasm|octet-stream/.test(r.type));
const heavy = served
  .filter((r) => (r.bytes || 0) > 512 * 1024)
  .sort((a, b) => b.bytes - a.bytes)
  .slice(0, 8)
  .map((r) => `${r.pathname} ${(r.bytes / 1048576).toFixed(1)}MB ${r.type}`);

const result = {
  ok: ready && !fatal && missing.length === 0 && wrongType.length === 0,
  url,
  finalUrl,
  ready,
  fatal,
  hud,
  elapsedSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
  requests: served.length,
  totalMB: Number((served.reduce((n, r) => n + (r.bytes || 0), 0) / 1048576).toFixed(1)),
  missing,
  wrongType,
  heavy,
  screenshot: ready ? OUT : null,
  logs,
};

console.log(JSON.stringify(result, null, 2));
process.exitCode = result.ok ? 0 : 1;
