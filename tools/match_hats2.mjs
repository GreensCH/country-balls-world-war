import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const A=PNG.sync.read(readFileSync('/tmp/replay-menu.png'));
const B=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
const balls=JSON.parse(readFileSync('/tmp/balls.json','utf8'));
const hats=readdirSync('assets/sprites').filter(f=>/hat/i.test(f)).map(f=>({f,img:PNG.sync.read(readFileSync('assets/sprites/'+f))}));
function contentBox(img){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){if(img.data[(y*img.width+x)*4+3]>20){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}return {x0,y0,w:x1-x0+1,h:y1-y0+1};}
const hatsBoxed=hats.map(h=>({...h,box:contentBox(h.img)})).filter(h=>h.box.w>5);

function crop(img,x0,y0,w,h){const out=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sx=x0+x,sy=y0+y;if(sx<0||sy<0||sx>=960||sy>=600)continue;const si=(sy*960+sx)*4,di=(y*w+x)*4;out[di]=img.data[si];out[di+1]=img.data[si+1];out[di+2]=img.data[si+2];out[di+3]=255;}return out;}
function mseRegion(img, target, x0,y0,w,h){
  let s=0,n=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const sx=x0+x, sy=y0+y; if(sx<0||sy<0||sx>=960||sy>=600) continue;
    const i=(sy*960+sx)*4;
    for(let c=0;c<3;c++){const d=img[i+c]-target[i+c]; s+=d*d; n++;}
  }
  return n?s/n:Infinity;
}
const results=[];
for(const ball of balls.filter(b=>b.diff>55).slice(0,14)){
  const {cx,cy}=ball; const r=Math.max(ball.w,ball.h)/2;
  let best=null;
  for(const h of hatsBoxed){
    const ar=h.box.h/h.box.w;
    for(const scale of [0.9,1.0,1.1,1.25,1.4]){
      const hw=Math.round(ball.w*scale), hh=Math.max(4,Math.round(hw*ar));
      for(let dx=-6;dx<=6;dx+=2){
        const hx=cx-Math.floor(hw/2)+dx;
        for(let dy=-8;dy<=8;dy+=2){
          const hy=Math.round(cy-r-hh+2)+dy;
          const w=hw, h2=hh;
          const px=crop(A,hx,hy,w,h2), pt=crop(B,hx,hy,w,h2), base=crop(A,hx,hy,w,h2);
          const baseMse=mseRegion(base,pt,0,0,w,h2);
          // composite sprite into cropped buffer
          const buf=Uint8Array.from(px);
          for(let yy=0;yy<h2;yy++)for(let xx=0;xx<w;xx++){
            const sxx=Math.floor(h.box.x0+xx/w*h.box.w), syy=Math.floor(h.box.y0+yy/h2*h.box.h);
            const si=(syy*h.img.width+sxx)*4, a=h.img.data[si+3]/255;
            const di=(yy*w+xx)*4;
            buf[di]=Math.round(h.img.data[si]*a+buf[di]*(1-a));
            buf[di+1]=Math.round(h.img.data[si+1]*a+buf[di+1]*(1-a));
            buf[di+2]=Math.round(h.img.data[si+2]*a+buf[di+2]*(1-a));
          }
          const mse=mseRegion(buf,pt,0,0,w,h2);
          if(!best||mse<best.mse) best={mse,hf:h.f,hx,hy,hw,hh,baseMse,ball:[cx,cy],scale};
        }
      }
    }
  }
  if(best && best.mse<best.baseMse*0.92) results.push(best);
}
console.log('accepted hats', results.length);
console.log(results.map(r=>({ball:r.ball,f:r.hf,rect:[r.hx,r.hy,r.hw,r.hh],mse:Math.round(r.mse),base:Math.round(r.baseMse)})));
writeFileSync('/tmp/hat2.json', JSON.stringify(results,null,2));
