import { chromium } from "playwright-core";
import { INIT_SCRIPT } from "../lib_frames.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("tools/research/capture_frame.mjs", "utf8");
const HOOK = src.match(/const HOOK = `([\s\S]*?)`;\n\nconst browser/)[1];
const N = Number(process.argv[2] ?? 45);
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--mute-audio"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
await ctx.addInitScript(INIT_SCRIPT); await ctx.addInitScript(HOOK);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8788/reference/index.html", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__UNITY_READY__ === true, null, { timeout: 120000, polling: 100 });
const frames = [];
for (let i = 1; i <= N; i++) {
  const info = await p.evaluate((frame) => {
    window.__frameId = frame;
    window.__cap.start();
    window.__cg.pump(1);
    window.__cap.stop();
    return window.__cap.summarize();
  }, i);
  frames.push(info);
}
await b.close();
writeFileSync("/tmp/frame-scan.json", JSON.stringify(frames));
const counts = frames.map((f) => f.count);
console.log("draws per frame:", counts.join(","));
// find signatures present in early frames but absent at the end
const last = new Set(frames[frames.length - 1].sig);
const earlyOnly = new Map();
for (const f of frames.slice(0, -1)) for (const s of f.sig) if (!last.has(s)) earlyOnly.set(s, (earlyOnly.get(s) || 0) + 1);
console.log("signatures not in final frame:", earlyOnly.size);
console.log([...earlyOnly.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15));
