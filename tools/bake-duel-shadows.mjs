// node tools/bake-duel-shadows.mjs. No GL, npm packages or device dependencies.
// Bake only directional shadow COVERAGE from the actual indexed, weighted QFM2
// triangles. Actors themselves remain 3D geometry. Atlas order is clip/key order.
import {readFileSync, writeFileSync} from 'node:fs';
import {deflateSync, crc32} from 'node:zlib';
const dest = new URL('../assets/models/', import.meta.url);
const W=192,H=48,COLS=10,S=2,SW=W*S,SH=H*S;
function png(path,pixels,w,h){
  const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8; // grayscale
  const scan=Buffer.alloc(h*(w+1));for(let y=0;y<h;y++)pixels.copy(scan,y*(w+1)+1,y*w,(y+1)*w);
  const chunk=(type,data)=>{const b=Buffer.alloc(data.length+12);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8);b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b};
  writeFileSync(path,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(scan,{level:9})),chunk('IEND',Buffer.alloc(0))]));
}
for(const [id,facing,tag] of [['link',1,''],['pikachu',-1,''],['link',-1,'-reversed'],['pikachu',1,'-reversed']]){
  const b=readFileSync(new URL(id+'.qfm',dest));let o=4;
  const u8=()=>b[o++],u16=()=>(o+=2,b.readUInt16LE(o-2)),q=()=>(o+=2,b.readInt16LE(o-2)/4096);
  if(b.toString('ascii',0,4)!=='QFM2')throw Error('expected QFM2');
  const n=u16(),count=u16(),joints=u8(),sockets=u8(),nm=u16();o+=sockets;
  const verts=Array.from({length:n},()=>{const x=q(),y=q(),z=q();o+=6;return {x,y,z,cast:u8(),a:u8(),b:u8(),w:u8()/255}});
  const idx=Uint16Array.from({length:count},u16),pal=Array.from({length:nm},()=>Array.from({length:12},q));
  const frames=[];for(let clip=0;clip<11;clip++){const count=u8();for(let k=0;k<count;k++)frames.push(Array.from({length:joints},()=>pal[u16()]));}
  if(o!==b.length)throw Error('bad QFM2');
  const width=W*COLS,height=H*Math.ceil(frames.length/COLS),atlas=Buffer.alloc(width*height),mask=new Uint8Array(SW*SH);
  const px=new Float32Array(n),py=new Float32Array(n),ca=Math.cos(facing*1.3),sa=Math.sin(facing*1.3);
  frames.forEach((pose,key)=>{
    mask.fill(0);
    verts.forEach((v,i)=>{if(!v.cast)return;
      const row=(j,k)=>{const m=pose[j];return m[k]*v.x+m[k+1]*v.y+m[k+2]*v.z+m[k+3]};
      const p=k=>{const a=row(v.a,k);return .85*(v.w?a+(row(v.b,k)-a)*v.w:a)};
      const x=p(0),y=p(4),z=p(8);
      px[i]=((ca*x+sa*z+y*4.5/7)+1.6)*(SW/4);
      py[i]=((-sa*x+ca*z-y*4.8/7)+2.125)*(SH/3);
      if(px[i]<1||px[i]>=SW-1||py[i]<1||py[i]>=SH-1)throw Error(`${id} caster escapes tile at key ${key}`);
    });
    for(let t=0;t<count;t+=3){let a=idx[t],b=idx[t+1],c=idx[t+2];if(!verts[a].cast)continue;
      if(py[b]<py[a])[a,b]=[b,a];if(py[c]<py[b])[b,c]=[c,b];if(py[b]<py[a])[a,b]=[b,a];
      const slope=(a,b)=>(px[b]-px[a])/(py[b]-py[a]);
      const lo=Math.ceil(py[a]-.5),mid=Math.ceil(py[b]-.5),hi=Math.ceil(py[c]-.5),ac=slope(a,c),ab=slope(a,b),bc=slope(b,c);
      for(let y=lo;y<hi;y++){const v=y+.5,l=px[a]+(v-py[a])*ac,r=y<mid?px[a]+(v-py[a])*ab:px[b]+(v-py[b])*bc;
        mask.fill(1,y*SW+Math.ceil(Math.min(l,r)-.5),y*SW+Math.ceil(Math.max(l,r)-.5));}
    }
    const ox=key%COLS*W,oy=Math.floor(key/COLS)*H;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(2*y)*SW+2*x;atlas[(oy+y)*width+ox+x]=Math.round(255*.25*(mask[i]+mask[i+1]+mask[i+SW]+mask[i+SW+1]));}
  });
  png(new URL(id+tag+'-shadows.png',dest),atlas,width,height);console.log(`${id+tag}: ${frames.length} poses, ${width}x${height} grayscale coverage`);
}
