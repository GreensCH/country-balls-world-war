import { chromium } from "playwright-core";
import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
const TARGET=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
function decode(dataUrl){ return PNG.sync.read(Buffer.from(dataUrl.split(',')[1],'base64')); }
function diff(img){ let n=0,s=0; for(let i=0;i<img.data.length;i+=4){const d=Math.abs(img.data[i]-TARGET.data[i])+Math.abs(img.data[i+1]-TARGET.data[i+1])+Math.abs(img.data[i+2]-TARGET.data[i+2]); if(d>0)n++; s+=d;} return {n, s, pct:+(n/(960*600)*100).toFixed(2), mad:+(s/(960*600*3)).toFixed(2)}; }
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
await p.goto("http://127.0.0.1:8788/src/?scene=menu", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000, polling: 100 });
const baseUrl = await p.evaluate(() => window.__RENDER__([]));
const base = diff(decode(baseUrl));
console.log("base", base);
// top diff cells
const cells=[];
for(let cy=0;cy<10;cy++)for(let cx=0;cx<16;cx++){
  let s=0,n=0;
  for(let y=cy*60;y<cy*60+60;y++)for(let x=cx*60;x<cx*60+60;x++){const i=(y*960+x)*4;for(let c=0;c<3;c++)s+=Math.abs(TARGET.data[i+c]);n++;}
  cells.push({cx,cy,s});
}
// rank by current replay diff per cell instead of target brightness
const cur=decode(baseUrl);
const cellDiff=[];
for(let cy=0;cy<10;cy++)for(let cx=0;cx<16;cx++){
  let s=0,n=0;
  for(let y=cy*60;y<cy*60+60;y++)for(let x=cx*60;x<cx*60+60;x++){const i=(y*960+x)*4;for(let c=0;c<3;c++)s+=Math.abs(cur.data[i+c]-TARGET.data[i+c]);n++;}
  cellDiff.push({cx,cy,mad:s/n});
}
cellDiff.sort((a,b)=>b.mad-a.mad);
const top=cellDiff.slice(0,8);
console.log("top cells", top.map(c=>[c.cx,c.cy,+c.mad.toFixed(1)]));
const candidates=new Set();
for(const c of top){
  const res = await p.evaluate((r) => window.__PROBE__(r.x,r.y,r.w,r.h), {x:c.cx*60,y:c.cy*60,w:60,h:60});
  for(const r of res.sort((a,b)=>b.painted-a.painted).slice(0,6)) candidates.add(r.index);
}
console.log("candidates", [...candidates]);
let accepted=[];
let best=base;
for(const idx of candidates){
  const url=await p.evaluate((skip)=>window.__RENDER__(skip), [idx]);
  const d=diff(decode(url));
  if(d.n<best.n-50||d.s<best.s-2000){ accepted.push({idx, from:[best.pct,best.mad], to:[d.pct,d.mad]}); best=d; }
}
console.log("accepted", accepted);
console.log("best", best);
writeFileSync('/tmp/hidden-search.json', JSON.stringify(accepted,null,2));
await b.close();
