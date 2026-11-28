import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
const A=PNG.sync.read(readFileSync('/tmp/replay-menu.png'));
const B=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
const balls=JSON.parse(readFileSync('/tmp/balls.json','utf8'));
const hats=readdirSync('assets/sprites').filter(f=>/hat/i.test(f)).map(f=>({f,img:PNG.sync.read(readFileSync('assets/sprites/'+f))}));
function contentBox(img){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){const a=img.data[(y*img.width+x)*4+3];if(a>20){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}return {x0,y0,w:x1-x0+1,h:y1-y0+1};}
const hatsB=hats.map(h=>({...h,box:contentBox(h.img)})).filter(h=>h.box.w>5);
function patch(img,x0,y0,w,h){const out=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sx=x0+x,sy=y0+y;const si=((Math.min(599,Math.max(0,sy)))*960+Math.min(959,Math.max(0,sx)))*4;const di=(y*w+x)*4;out[di]=img.data[si];out[di+1]=img.data[si+1];out[di+2]=img.data[si+2];out[di+3]=255;}return out;}
function mse(buf,tgt,w,h,step){let s=0,n=0;for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const i=(y*w+x)*4;for(let c=0;c<3;c++){const d=buf[i+c]-tgt[i+c];s+=d*d;n++;}}return n?s/n:Infinity;}
const results=[];
const candidates=balls.filter(b=>b.diff>50).slice(0,16);
for(const ball of candidates){
  if(Math.abs(ball.cx-741)<12&&Math.abs(ball.cy-161)<12) continue; // Russia done manually
  const r=Math.max(ball.w,ball.h)/2;
  const W=72,H=64;
  const wx=ball.cx-36, wy=Math.round(ball.cy-r-52);
  const target=patch(B,wx,wy,W,H);
  const base=patch(A,wx,wy,W,H);
  const baseMse=mse(base,target,W,H,2);
  let best=null;
  for(const h of hatsB){
    const ar=h.box.h/h.box.w;
    for(let bw=Math.round(ball.w*0.95); bw<=Math.round(ball.w*1.5); bw+=3){
      const bh=Math.max(4,Math.round(bw*ar));
      for(let dx=-8;dx<=8;dx+=2){
        const hx=ball.cx-Math.floor(bw/2)+dx;
        for(let dy=-8;dy<=8;dy+=2){
          const hy=Math.round(ball.cy-r-bh+6)+dy;
          const buf=Uint8Array.from(base);
          for(let yy=0;yy<bh;yy++)for(let xx=0;xx<bw;xx++){
            const px=hx+xx, py=hy+yy;
            const lx=px-wx, ly=py-wy; if(lx<0||ly<0||lx>=W||ly>=H) continue;
            const sx=Math.min(h.img.width-1,Math.floor(h.box.x0+xx/bw*h.box.w));
            const sy=Math.min(h.img.height-1,Math.floor(h.box.y0+yy/bh*h.box.h));
            const si=(sy*h.img.width+sx)*4, a=h.img.data[si+3]/255; if(a<=0) continue;
            const di=(ly*W+lx)*4;
            buf[di]=Math.round(h.img.data[si]*a+buf[di]*(1-a));
            buf[di+1]=Math.round(h.img.data[si+1]*a+buf[di+1]*(1-a));
            buf[di+2]=Math.round(h.img.data[si+2]*a+buf[di+2]*(1-a));
          }
          const m=mse(buf,target,W,H,2);
          if(!best||m<best.mse) best={mse:m,hf:h.f,hx,hy,bw,bh,ball:[ball.cx,ball.cy],baseMse};
        }
      }
    }
  }
  if(best) results.push(best);
}
console.log('candidates', results.length);
console.log(results.map(r=>({ball:r.ball,f:r.hf,rect:[r.hx,r.hy,r.bw,r.bh],mse:Math.round(r.mse),base:Math.round(r.baseMse),gain:+(1-r.mse/r.baseMse).toFixed(2)})));
writeFileSync('/tmp/hat3.json', JSON.stringify(results,null,2));
