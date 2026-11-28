import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
const errs = [];
p.on("pageerror", e => errs.push("PAGEERR " + e.message));
p.on("console", m => { if (m.type() === "error") errs.push("CONSOLE " + m.text().slice(0, 200)); });
await p.goto("http://127.0.0.1:8788/src/?scene=menu", { waitUntil: "networkidle" });
try { await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000, polling: 100 }); } catch (e) { console.log("not ready"); }
await p.waitForTimeout(1000);
await p.screenshot({ path: "/tmp/replay-menu.png" });
console.log(await p.evaluate(() => document.getElementById("hud").textContent));
console.log(errs.slice(0, 10).join("\n") || "no errors");
await b.close();
