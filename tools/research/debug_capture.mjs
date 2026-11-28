import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { readFileSync } from "node:fs";
// reuse the hook source from capture_frame by extracting the template literal
const src = readFileSync("tools/research/capture_frame.mjs", "utf8");
const m = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/);
if (!m) throw new Error("hook not found");
const HOOK = m[1];
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
p.on("pageerror", e => console.log("PAGEERR", e.message.slice(0,300)));
p.on("console", m => { if (/error|exception|fail/i.test(m.text())) console.log("CONSOLE", m.type(), m.text().slice(0,300)); });
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
for (let i=0;i<6;i++) {
  await p.waitForTimeout(5000);
  const st = await p.evaluate(() => ({ ready: window.__UNITY_READY__, err: window.__hookErr, cg: typeof window.__cg, cap: typeof window.__cap }));
  console.log(i, st);
  if (st.ready) break;
}
await b.close();
