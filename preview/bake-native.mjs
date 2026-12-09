// npm ci --prefix preview && node preview/bake-native.mjs (offline at runtime).
// QFM2 retains indexed triangles, palette, bind-space vertices and up to two bone
// weights. Clips are sampled from the actual combat rigs, not rendered pictures.
import * as T from 'three';
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildLink } from './src/heroes.js';
import { buildPikachu } from './src/beasts.js';
import { buildStage } from './src/arena-stage.js';
import { createCombatPose } from './src/arena-poses.js';
import { duration } from './src/arena-timing.js';
const out = new URL('../assets/models/', import.meta.url);
mkdirSync(out, {recursive:true});
class Bytes {
  a=[]; u8(x){if(!Number.isInteger(x)||x<0||x>255)throw Error(`u8 ${x}`);this.a.push(x)}
  u16(x){if(!Number.isInteger(x)||x<0||x>65535)throw Error(`u16 ${x}`);this.a.push(x&255,x>>8)}
  i16(x){if(x< -32768||x>32767)throw Error(`i16 ${x}`);this.u16(x&65535)}
  tag(s){this.a.push(...Buffer.from(s))}
  save(name){writeFileSync(new URL(name,out),Buffer.from(this.a));return this.a.length}
}
const vec=()=>new T.Vector3(), mat=()=>new T.Matrix4();
const rgb=c=>c.clone().convertLinearToSRGB().toArray().map(v=>Math.round(Math.min(1,v)*255));
const qi=(v,f)=>Math.round(v*f);
// One entry per distinct tuple, including crease normals and palette boundaries.
function indexed(){const seen=new Map(),verts=[],idx=[];return {verts,idx,add(v){let k=v.join(','),i=seen.get(k);if(i==null){i=verts.length;seen.set(k,i);verts.push(v)}idx.push(i)}}}
function corners(mesh,fn){
  const g=mesh.geometry, mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];
  const groups=mats.length>1?g.groups:[{start:0,count:g.index?.count??g.attributes.position.count,materialIndex:0}];
  for(const {start,count,materialIndex} of groups){const material=mats[materialIndex];for(let k=start;k<start+count;k++){
    const i=g.index?g.index.getX(k):k,c=material.color.clone();
    if(material.vertexColors)c.multiply(new T.Color().fromBufferAttribute(g.attributes.color,i));
    fn(i,vec().fromBufferAttribute(g.attributes.position,i),g.attributes.normal?vec().fromBufferAttribute(g.attributes.normal,i):vec().set(0,1,0),c,material);
  }}
}
function bakeActor(id,model){
  const {root}=model, sample=createCombatPose(model,id,{native:true}), mesh=indexed(), slots=[],slotKeys=new Map();
  const slot=(key,read)=>{if(!slotKeys.has(key)){slotKeys.set(key,slots.length);slots.push(read)}return slotKeys.get(key)};
  const rigid=n=>slot(n,()=>n.matrixWorld);
  const get=name=>{const n=root.getObjectByName(name);if(!n)throw Error(name);return n};
  const sockets=(id==='link'?['Hips','Chest','Head',...['Left','Right'].flatMap(side=>['shoulder','elbow','wrist','hip','knee','ankle'].map(j=>side+'_'+j)), 'Right_prop'].map(s=>'Link_'+s):['PikaHead']).map(s=>rigid(get(s)));
  root.updateMatrixWorld(true);
  root.traverse(n=>{
    if(!n.isMesh)return;
    if(id==='pikachu') {
      // Native cheek and bolt artwork is drawn in screen space, never baked into the mesh.
      for(let p=n;p;p=p.parent) if(p.userData.effectCel||/^(PikaDischarge|Thunderbolt)/.test(p.name))return;
    }
    let parent=n;while(!parent.name)parent=parent.parent;
    if(n.userData.effectCel)parent=n.parent; // animated unnamed arc/impact/sparks nodes
    const first=mesh.idx.length;
    const rel=mat().copy(parent.matrixWorld).invert().multiply(n.matrixWorld);
    const normalMat=new T.Matrix3().getNormalMatrix(rel),slot0=n.isSkinnedMesh?0:rigid(parent);
    const skin=n.isSkinnedMesh?n.skeleton.bones.map((b,i)=>{
      const bind=mat().multiplyMatrices(n.skeleton.boneInverses[i],n.bindMatrix);
      return slot(`${n.uuid}:${i}`,()=>mat().multiplyMatrices(b.matrixWorld,bind));
    }):null;
    corners(n,(i,p,normal,c,material)=>{
      let a=slot0,b=slot0,w=0;
      if(skin){const {skinWeight,skinIndex}=n.geometry.attributes;
        const influences=Array.from({length:4},(_,j)=>[skin[skinIndex.getComponent(i,j)],skinWeight.getComponent(i,j)]).filter(x=>x[1]>1e-7);
        if(influences.length>2)throw Error('unexpected skin weights');
        a=influences[0][0];b=influences[1]?.[0]??a;w=qi(influences[1]?.[1]??0,255);
      }else{p.applyMatrix4(rel);normal.applyNormalMatrix(normalMat)}
      mesh.add([...p.toArray().map(x=>qi(x,4096)),...normal.toArray().map(x=>qi(x,127)),...rgb(c),material.isMeshBasicMaterial?0:material.emissiveIntensity&&material.emissive.getHex()?64:255,a,b,w]);
    });
    // The original lightning artwork is paper-thin and explicitly double sided.
    if(n.userData.effectCel){const end=mesh.idx.length;for(let k=first;k<end;k+=3)mesh.idx.push(mesh.idx[k],mesh.idx[k+2],mesh.idx[k+1])}
  });
  // Reuse identical transforms over all actions (many feet/props are at rest).
  const palette=[],known=new Map(),clips=[];
  for(const action of ['idle','walk','jump','light','heavy','kick','airLight','airHeavy','guard','skill','hurt']){
    // Every playable 60 Hz tick hits an original rig key, including rapid strikes.
    const keys=[],count=action==='guard'?1:1+(duration[action]??48);
    for(let i=0;i<count;i++){
      const t=count===1?.5:i/(count-1);
      sample(action,t,0); // vertical flight belongs exclusively to the duel
      root.updateMatrixWorld(true);
      for(const read of slots){const e=read().elements;
        const m=[0,4,8,12,1,5,9,13,2,6,10,14].map(k=>qi(e[k],4096)),key=m.join(',');
        if(!known.has(key)){known.set(key,palette.length);palette.push(m)}keys.push(known.get(key));
      }
    }clips.push([count,keys]);
  }
  const b=new Bytes();b.tag('QFM2');b.u16(mesh.verts.length);b.u16(mesh.idx.length);b.u8(slots.length);b.u8(sockets.length);b.u16(palette.length);
  sockets.forEach(i=>b.u8(i));
  for(const v of mesh.verts){v.slice(0,3).forEach(x=>b.i16(x));v.slice(3,6).forEach(x=>b.u8(x&255));v.slice(6).forEach(x=>b.u8(x))}
  mesh.idx.forEach(x=>b.u16(x));palette.flat().forEach(x=>b.i16(x));
  for(const [n,keys] of clips){b.u8(n);keys.forEach(x=>b.u16(x))}
  console.log(id,mesh.verts.length,'vertices',mesh.idx.length/3,'triangles',slots.length,'pose matrices/frame',b.save(id+'.qfm'),'bytes');
}
function bakeStage(){
  const scene=new T.Scene();buildStage(scene);scene.updateMatrixWorld(true);
  const mesh=indexed();
  scene.traverse(n=>{if(!n.isMesh)return;
    for(let inst=0;inst<(n.isInstancedMesh?n.count:1);inst++){
      const world=n.matrixWorld.clone(),tint=new T.Color(0xffffff);
      if(n.isInstancedMesh){const local=mat();n.getMatrixAt(inst,local);n.getColorAt(inst,tint);world.multiply(local)}
      const nm=new T.Matrix3().getNormalMatrix(world);
      corners(n,(_,p,normal,c,m)=>{
        p.applyMatrix4(world);normal.applyNormalMatrix(nm);
        mesh.add([...p.toArray().map(x=>qi(x,512)),...normal.toArray().map(x=>qi(x,127)),...rgb(c.multiply(tint)),m.isMeshBasicMaterial?0:235]);
      });
    }
  });
  const b=new Bytes();b.tag('QFS2');b.u16(mesh.verts.length);b.u16(mesh.idx.length);
  for(const v of mesh.verts){v.slice(0,3).forEach(x=>b.i16(x));v.slice(3).forEach(x=>b.u8(x&255))}mesh.idx.forEach(x=>b.u16(x));
  console.log('terrace',mesh.verts.length,'vertices',mesh.idx.length/3,'triangles',b.save('terrace.qfs'),'bytes');
}
bakeActor('link',buildLink());bakeActor('pikachu',buildPikachu());bakeStage();
