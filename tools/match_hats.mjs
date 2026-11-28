import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const scene=JSON.parse(readFileSync('src/assets/scene/menu/scene.json','utf8'));
const bi=JSON.parse(readFileSync('src/assets/scene/menu/buffers.json','utf8'));
const bin=readFileSync('src/assets/scene/menu/buffers.bin');
const tex=JSON.parse(readFileSync('src/assets/scene/menu/textures.json','utf8'));
const A=PNG.sync.read(readFileSync('/tmp/replay-menu.png'));
const B=PNG.sync.read(readFileSync('reports/verify-2026-11-28T10-05-44/delivery/00_menu.png'));
const mul=(a,b)=>{const o=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;};
const xf=(m,x,y,z)=>{const w=m[3]*x+m[7]*y+m[11]*z+m[15];return [(m[0]*x+m[4]*y+m[8]*z+m[12])/w,(m[1]*x+m[5]*y+m[9]*z+m[13])/w];};
const centers=[];
scene.draws.forEach((d,idx)=>{
  if(d.kind==='clear'||d.program!==3474) return;
  const flagTex=d.textures.find(t=>t.target===3553 && tex[t.id]?.w===256);
  if(!flagTex||d.count<20||d.count>200) return;
  const pos=d.attrs.find(a=>a.size===3&&a.type===5126); const pb=bi[pos?.buffer]; if(!pb) return;
  const buf=bin.subarray(pb.offset,pb.offset+pb.length); const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  const o2w=d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value; const vp=d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']?.value; if(!o2w||!vp) return;
  const m=mul(vp,o2w); const stride=pos.stride||12, off=pos.offset||0; const n=Math.min(120,Math.floor((pb.length-off)/stride));
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(let i=0;i<n;i++){const o=off+i*stride; if(o+12>buf.length)break; const [x,y]=xf(m,dv.getFloat32(o,true),dv.getFloat32(o+4,true),dv.getFloat32(o+8,true)); const sx=(x*.5+.5)*960, sy=(1-(y*.5+.5))*600; x0=Math.min(x0,sx);x1=Math.max(x1,sx);y0=Math.min(y0,sy);y1=Math.max(y1,sy);}
  if(x1-x0<8||y1-y0<8) return;
  centers.push({idx, cx:Math.round((x0+x1)/2), cy:Math.round((y0+y1)/2), w:Math.round(x1-x0), h:Math.round(y1-y0), tex:flagTex.id});
});
const uniq=[];
for(const c of centers){ if(!uniq.some(u=>Math.abs(u.cx-c.cx)<8&&Math.abs(u.cy-c.cy)<8)) uniq.push(c); }
const balls=uniq.map(c=>{
  let s=0,n=0;
  for(let y=c.cy-34;y<=c.cy+22;y++)for(let x=c.cx-28;x<=c.cx+28;x++){
    if(x<0||y<0||x>=960||y>=600) continue;
    const i=(y*960+x)*4;
    s+=Math.abs(A.data[i]-B.data[i])+Math.abs(A.data[i+1]-B.data[i+1])+Math.abs(A.data[i+2]-B.data[i+2]); n++;
  }
  return {...c, diff: Math.round(s/Math.max(1,n))};
}).sort((a,b)=>b.diff-a.diff);
writeFileSync('/tmp/balls.json', JSON.stringify(balls,null,2));

const hats=readdirSync('assets/sprites').filter(f=>/hat/i.test(f)).map(f=>({f,img:PNG.sync.read(readFileSync('assets/sprites/'+f))}));
function contentBox(img){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){if(img.data[(y*img.width+x)*4+3]>20){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}return {x0,y0,w:x1-x0+1,h:y1-y0+1};}
const hatsBoxed=hats.map(h=>({...h,box:contentBox(h.img)})).filter(h=>h.box.w>5);
function composite(base, sprite, box, rect){
  const out=PNG.sync.read(PNG.sync.write(base));
  for(let dy=0;dy<rect.h;dy++)for(let dx=0;dx<rect.w;dx++){
    const sx=Math.floor(box.x0+dx/rect.w*box.w), sy=Math.floor(box.y0+dy/rect.h*box.h);
    if(sx<0||sy<0||sx>=sprite.width||sy>=sprite.height) continue;
    const si=(sy*sprite.width+sx)*4, a=sprite.data[si+3]/255;
    const px=rect.x+dx, py=rect.y+dy; if(px<0||py<0||px>=960||py>=600) continue;
    const di=(py*960+px)*4;
    out.data[di]=Math.round(sprite.data[si]*a+out.data[di]*(1-a));
    out.data[di+1]=Math.round(sprite.data[si+1]*a+out.data[di+1]*(1-a));
    out.data[di+2]=Math.round(sprite.data[si+2]*a+out.data[di+2]*(1-a));
  }
  return out;
}
const overlays=[];
for(const ball of balls.filter(b=>b.diff>50)){
  const {cx,cy}=ball;
  let x0=1e9,y0=1e9,x1=-1,y1=-1,n=0;
  for(let y=cy-46;y<cy+2;y++)for(let x=cx-32;x<=cx+32;x++){
    if(x<0||y<0||x>=960||y>=600) continue;
    const i=(y*960+x)*4;
    const d=Math.abs(A.data[i]-B.data[i])+Math.abs(A.data[i+1]-B.data[i+1])+Math.abs(A.data[i+2]-B.data[i+2]);
    if(d>60){ n++; if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y; }
  }
  if(n<30||x1<0) continue;
  const rect={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};
  if(rect.w<10||rect.h<6) continue;
  let best=null;
  for(const h of hatsBoxed) for(const pad of [-1,0,1]){
    const r={x:rect.x-pad,y:rect.y-pad,w:rect.w+pad*2,h:rect.h+pad*2};
    const img=composite(A,h.img,h.box,r);
    let s=0,m=0;
    for(let y=Math.max(0,rect.y-4);y<Math.min(599,rect.y+rect.h+4);y++)for(let x=Math.max(0,rect.x-4);x<Math.min(959,rect.x+rect.w+4);x++){
      const i=(y*960+x)*4;
      for(let c=0;c<3;c++){const d=img.data[i+c]-B.data[i+c]; s+=d*d; m++;}
    }
    const mse=s/m; if(!best||mse<best.mse) best={mse,h,r};
  }
  if(best) overlays.push({file:best.h.f, x:best.r.x, y:best.r.y, w:best.r.w, h:best.r.h, ball:[cx,cy], mse:Math.round(best.mse)});
}
console.log('balls', balls.length, 'hat matches', overlays.length);
console.log(overlays.slice(0,25));
writeFileSync('/tmp/hat-matches.json', JSON.stringify(overlays,null,2));
