import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
const A=PNG.sync.read(readFileSync('/tmp/replay-menu.png'));
const B=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
const balls=JSON.parse(readFileSync('/tmp/balls.json','utf8'));
const sprites=readdirSync('assets/sprites').filter(f=>/^BallEmotions_1_\d+__/.test(f)).map(f=>({f,img:PNG.sync.read(readFileSync('assets/sprites/'+f))}));
function contentBox(img){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){if(img.data[(y*img.width+x)*4+3]>20){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}return {x0,y0,w:x1-x0+1,h:y1-y0+1};}
const S=sprites.map(s=>({...s,box:contentBox(s.img)})).filter(s=>s.box.w>4&&s.box.h>2);
function patch(img,x0,y0,w,h){const out=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sx=x0+x,sy=y0+y;const si=((Math.min(599,Math.max(0,sy)))*960+Math.min(959,Math.max(0,sx)))*4;const di=(y*w+x)*4;out[di]=img.data[si];out[di+1]=img.data[si+1];out[di+2]=img.data[si+2];out[di+3]=255;}return out;}
function mse(buf,tgt,w,h,step){let s=0,n=0;for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const i=(y*w+x)*4;for(let c=0;c<3;c++){const d=buf[i+c]-tgt[i+c];s+=d*d;n++;}}return n?s/n:Infinity;}
function searchWindow(ball, wx,wy,W,H, baseImg, target, scaleMin, scaleMax){
  const base=patch(baseImg,wx,wy,W,H);
  const baseMse=mse(base,target,W,H,2);
  let best=null;
  for(const s of S){
    const ar=s.box.h/s.box.w;
    for(let bw=Math.round(ball.w*scaleMin); bw<=Math.round(ball.w*scaleMax); bw+=2){
      const bh=Math.max(2,Math.round(bw*ar));
      if(bh>H) continue;
      for(let dx=-6;dx<=6;dx+=2)for(let dy=-4;dy<=4;dy+=2){
        const hx=ball.cx-Math.floor(bw/2)+dx, hy=wy+Math.floor((H-bh)/2)+dy;
        const buf=Uint8Array.from(base);
        for(let yy=0;yy<bh;yy++)for(let xx=0;xx<bw;xx++){
          const lx=hx+xx-wx, ly=hy+yy-wy; if(lx<0||ly<0||lx>=W||ly>=H) continue;
          const sx=Math.min(s.img.width-1,Math.floor(s.box.x0+xx/bw*s.box.w));
          const sy=Math.min(s.img.height-1,Math.floor(s.box.y0+yy/bh*s.box.h));
          const si=(sy*s.img.width+sx)*4, a=s.img.data[si+3]/255; if(a<=0) continue;
          const di=(ly*W+lx)*4;
          buf[di]=Math.round(s.img.data[si]*a+buf[di]*(1-a));
          buf[di+1]=Math.round(s.img.data[si+1]*a+buf[di+1]*(1-a));
          buf[di+2]=Math.round(s.img.data[si+2]*a+buf[di+2]*(1-a));
        }
        const m=mse(buf,target,W,H,2);
        if(!best||m<best.mse) best={mse:m,baseMse,file:s.f,hx,hy,bw,bh,box:s.box,ball:[ball.cx,ball.cy]};
      }
    }
  }
  return best;
}
const out=[];
for(const ball of balls.filter(b=>b.diff>45).slice(0,14)){
  const r=Math.max(ball.w,ball.h)/2;
  // eyes window
  const ew=60, eh=18, ex=ball.cx-ew/2, ey=Math.round(ball.cy-r*0.35);
  const eTarget=patch(B,ex,ey,ew,eh);
  const eye=searchWindow(ball,Math.round(ex),ey,ew,eh,A,eTarget,0.5,0.95);
  if(eye && eye.mse<eye.baseMse*0.85) out.push({kind:'eyes',...eye});
  // mouth window (on top of A + eyes if any)
  let baseImg=A;
  if(eye && eye.mse<eye.baseMse*0.85){ /* evaluation later */ }
  const mw=44, mh=18, mx=ball.cx-mw/2, my=Math.round(ball.cy+r*0.15);
  const mTarget=patch(B,mx,my,mw,mh);
  const mouth=searchWindow(ball,Math.round(mx),my,mw,mh,baseImg,mTarget,0.25,0.6);
  if(mouth && mouth.mse<mouth.baseMse*0.85) out.push({kind:'mouth',...mouth});
}
console.log('accepted', out.length);
console.log(out.map(o=>({k:o.kind,ball:o.ball,f:o.file,rect:[o.hx,o.hy,o.bw,o.bh],mse:Math.round(o.mse),base:Math.round(o.baseMse),gain:+(1-o.mse/o.baseMse).toFixed(2)})));
writeFileSync('/tmp/faces.json', JSON.stringify(out,null,2));
