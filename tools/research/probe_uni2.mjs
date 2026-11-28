import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { readFileSync } from "node:fs";
const src = readFileSync("tools/research/capture_frame.mjs","utf8");
const HOOK = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/)[1];
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
await p.evaluate((n) => window.__cg.pump(n), 44);
const r = await p.evaluate(() => {
  window.__cap.start(); window.__cg.pump(1); window.__cap.stop();
  const a = window.__cap.listAssets();
  return { uniforms: window.__cap.dumpUniforms(), programs: a.programs.map(x => x.id), sample: a.draws.slice(0,3).map(d => ({ prog: d.program, u: Object.keys(d.uniforms) })) };
});
console.log(JSON.stringify(r, null, 2).slice(0, 3000));
await b.close();
