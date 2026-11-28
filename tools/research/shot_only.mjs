import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
for (const idx of [1020, 777, 780, 1024]) {
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  await p.goto(`http://127.0.0.1:8788/src/?scene=menu&only=${idx}`, { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000, polling: 100 });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `/tmp/only-${idx}.png` });
  await p.close();
}
await b.close();
