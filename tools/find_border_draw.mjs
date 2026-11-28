import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
const TARGET=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
function decode(u){ return PNG.sync.read(Buffer.from(u.split(',')[1],'base64')); }
const REGION={x:480,y:220,w:80,h:80};
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
await p.goto("http://127.0.0.1:8788/src/?scene=menu", { waitUntil: "networkidle" });
await p.waitForFunction(() => window.__READY__ === true, null, { timeout: 60000, polling: 100 });
const cands = await p.evaluate((r) => window.__PROBE__(r.x,r.y,r.w,r.h), REGION);
const list = cands.sort((a,b)=>b.painted-a.painted).map(c=>c.index).slice(0,25);
console.log('candidates', list.length);
const rows=[];
for (const idx of list){
  const url=await p.evaluate((i)=>window.__DRAW_ONLY__(i), idx);
  const img=decode(url);
  let white=0, colored=0;
  for(let y=REGION.y;y<REGION.y+REGION.h;y++)for(let x=REGION.x;x<REGION.x+REGION.w;x++){
    const i=(y*960+x)*4; const r=img.data[i],g=img.data[i+1],bl=img.data[i+2];
    if(r>=250&&g>=250&&bl>=250) white++;
    else if(r<250||g<250||bl<250) colored++;
  }
  rows.push({idx,white,colored});
}
rows.sort((a,b)=>b.white-a.white);
console.log(rows.slice(0,15));
await b.close();
