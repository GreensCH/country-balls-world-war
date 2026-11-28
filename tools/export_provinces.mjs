import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const sceneDir = process.argv[2] || 'src/assets/scene/gameplay';
const outDir = process.argv[3] || 'src/assets/map/china';
const scene=JSON.parse(readFileSync(`${sceneDir}/scene.json`,'utf8'));
const bi=JSON.parse(readFileSync(`${sceneDir}/buffers.json`,'utf8'));
const bin=readFileSync(`${sceneDir}/buffers.bin`);
function bufOf(id){const b=bi[id]; if(!b)return null; return bin.subarray(b.offset,b.offset+b.length);}
const vpDraw=scene.draws.find(d=>d.kind!=='clear'&&d.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]']);
const VP=vpDraw.uniforms['hlslcc_mtx4x4unity_MatrixVP[0]'].value;

const provinces=[]; const posOut=[]; const idxOut=[];
let vBase=0, iBase=0;
for(const [drawIndex,d] of scene.draws.entries()){
  if(d.kind==='clear'||d.program!==2550) continue;
  const pos=d.attrs.find(a=>a.size===3&&a.type===5126);
  const pb=bufOf(pos?.buffer), eb=bufOf(d.element);
  if(!pb||!eb) continue;
  const stride=pos.stride||12, off=pos.offset||0;
  const dv=new DataView(pb.buffer,pb.byteOffset,pb.byteLength);
  const idxArr=new Uint16Array(eb.buffer, eb.byteOffset, eb.length/2).slice(0,d.count);
  const nVerts=Math.floor((pb.length-off)/stride);
  const parent=new Int32Array(nVerts); for(let i=0;i<nVerts;i++)parent[i]=i;
  const find=(x)=>{while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}return x;};
  const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[a]=b;};
  for(let t=0;t<d.count;t+=3){union(idxArr[t],idxArr[t+1]);union(idxArr[t+1],idxArr[t+2]);}
  const groups=new Map();
  for(let t=0;t<d.count;t+=3){const r=find(idxArr[t]); if(!groups.has(r))groups.set(r,[]); groups.get(r).push(t);}
  const o2w=d.uniforms['hlslcc_mtx4x4unity_ObjectToWorld[0]']?.value||[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const color=d.uniforms._Color?.value?.slice(0,3)||[1,1,1];
  for(const tris of groups.values()){
    const remap=new Map(); const verts=[]; const idxs=[];
    let sx=0,sy=0,n=0,minx=1e9,miny=1e9,maxx=-1e9,maxy=-1e9;
    for(const t of tris){
      for(let k=0;k<3;k++){
        const vi=idxArr[t+k];
        let r=remap.get(vi);
        if(r===undefined){
          r=verts.length/2; remap.set(vi,r);
          const o=off+vi*stride;
          const lx=dv.getFloat32(o,true), ly=dv.getFloat32(o+4,true), lz=dv.getFloat32(o+8,true);
          const x=o2w[0]*lx+o2w[4]*ly+o2w[8]*lz+o2w[12];
          const y=o2w[1]*lx+o2w[5]*ly+o2w[9]*lz+o2w[13];
          verts.push(x,y); sx+=x;sy+=y;n++;
          if(x<minx)minx=x;if(x>maxx)maxx=x;if(y<miny)miny=y;if(y>maxy)maxy=y;
        }
        idxs.push(r);
      }
    }
    provinces.push({ id: provinces.length, color, tris: tris.length,
      centroid:[+(sx/n).toFixed(4), +(sy/n).toFixed(4)], bbox:[+minx.toFixed(3),+miny.toFixed(3),+maxx.toFixed(3),+maxy.toFixed(3)],
      vertexOffset: vBase, vertexCount: verts.length/2, indexOffset: iBase, indexCount: idxs.length });
    for(const v of verts) posOut.push(v);
    for(const i of idxs) idxOut.push(i + vBase);
    vBase += verts.length/2; iBase += idxs.length;
  }
}
mkdirSync(outDir,{recursive:true});
const posBuf=Buffer.alloc(posOut.length*4); posOut.forEach((v,i)=>posBuf.writeFloatLE(v,i*4));
const idxBuf=Buffer.alloc(idxOut.length*2); idxOut.forEach((v,i)=>idxBuf.writeUInt16LE(v,i*2));
writeFileSync(`${outDir}/provinces.bin`, Buffer.concat([posBuf, idxBuf]));
writeFileSync(`${outDir}/provinces.json`, JSON.stringify({ vp: VP, vertexFloatCount: posOut.length, indexCount: idxOut.length, provinces }, null, 1));
const byColor={}; for(const p of provinces){const k=p.color.map(v=>v.toFixed(2)).join(','); byColor[k]=(byColor[k]||0)+1;}
console.log('provinces', provinces.length, 'verts', posOut.length/2, 'indices', idxOut.length, 'colors', byColor);
