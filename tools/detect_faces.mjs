import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
const A=PNG.sync.read(readFileSync('/tmp/replay-canvas.png'));
const B=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
const balls=JSON.parse(readFileSync('/tmp/balls.json','utf8'));
const out=[];
for(const b of balls){
  const r=Math.max(b.w,b.h)/2;
  let wx0=1e9,wy0=1e9,wx1=-1,wy1=-1,wn=0;
  let dx0=1e9,dy0=1e9,dx1=-1,dy1=-1,dn=0;
  for(let y=Math.max(0,Math.floor(b.cy-r));y<Math.min(600,b.cy+r);y++)for(let x=Math.max(0,Math.floor(b.cx-r));x<Math.min(960,b.cx+r);x++){
    if((x-b.cx)**2+(y-b.cy)**2>r*r*0.95) continue;
    const i=(y*960+x)*4;
    const bright=(B.data[i]>=235&&B.data[i+1]>=235&&B.data[i+2]>=235);
    const diff=Math.abs(A.data[i]-B.data[i])+Math.abs(A.data[i+1]-B.data[i+1])+Math.abs(A.data[i+2]-B.data[i+2]);
    if(bright && diff>30){ wn++; if(x<wx0)wx0=x;if(x>wx1)wx1=x;if(y<wy0)wy0=y;if(y>wy1)wy1=y; }
    const dark=(B.data[i]<70&&B.data[i+1]<70&&B.data[i+2]<70);
    if(dark && diff>30 && y>b.cy){ dn++; if(x<dx0)dx0=x;if(x>dx1)dx1=x;if(y<dy0)dy0=y;if(y>dy1)dy1=y; }
  }
  if(wn>=6 && wx1>wx0) out.push({kind:'eyes', ball:[b.cx,b.cy], rect:[wx0,wy0,wx1-wx0+1,wy1-wy0+1]});
  if(dn>=6 && dx1>dx0) out.push({kind:'mouth', ball:[b.cx,b.cy], rect:[dx0,dy0,dx1-dx0+1,dy1-dy0+1]});
}
console.log('detected', out.length);
console.log(out.slice(0,25));
writeFileSync('/tmp/faces-detected.json', JSON.stringify(out,null,2));
