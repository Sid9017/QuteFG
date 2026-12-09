// Build-time only: reuse the preview's actual animated fist, boot, blade and shield regions.
// Install preview/package-lock.json first. The handheld reads the checked-in binary.
import {writeFileSync} from 'node:fs';
import {createRegionSampler} from '../preview/src/arena-sample-rig.js';
import {duration} from '../preview/src/arena-timing.js';
const sample=createRegionSampler({native:true}), records=[], offsets=[];
const actions=['idle','walk','jump','light','heavy','kick','airLight','airHeavy','guard','skill','hurt','ko'];
const fmt=x=>Math.round(x*512);
let length=0;
for(const reversed of [false,true]) for(const id of ['link','pikachu']) for(const action of actions){
  const n=duration[action]??(action==='idle'||action==='walk'?48:1);
  for(let i=0;i<n;i++){
    offsets.push(length);const r=sample({id,dir:(id==='link'?1:-1)*(reversed?-1:1)},action==='ko'?'hurt':action,action==='guard'?.5:action==='ko'?.5:i/n,0);
    const bytes=[];const short=x=>{const q=fmt(x); bytes.push(q&255,(q>>8)&255);};
    // One torso/feet push extent and a separate authority for a solid shield face.
    // Use height strips: e.g., Pikachu's ears must not push Link's boots sideways.
    for(const bands of [r.push.bands,r.shield?.bands??[]]){
      bytes.push(bands.length);for(const b of bands)for(const v of [b.left,b.right,b.bottom,b.top])short(v);
    }
    for(const parts of [r.hit,r.hurt,r.guard]){
      bytes.push(parts.length);for(const p of parts)for(const v of [p.ax,p.ay,p.bx,p.by,p.r])short(v);
    }
    length+=bytes.length;records.push(Buffer.from(bytes));
  }
}
const header=Buffer.alloc(8+offsets.length*4);header.write('QDC1');header.writeUInt32LE(offsets.length,4);
offsets.forEach((o,i)=>header.writeUInt32LE(header.length+o,8+i*4));
const data=Buffer.concat([header,...records]);writeFileSync(new URL('../assets/duel-regions.bin',import.meta.url),data);
console.log('Baked',offsets.length,'duel poses,',data.length,'bytes');
