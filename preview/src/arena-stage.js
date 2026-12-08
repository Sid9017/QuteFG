import * as T from 'three';
import {deckHalfWidth} from './arena-layout.js';

// The terrace is a clipped rectangle, not a decal: even the corner paving slabs
// have bevelled edges. The top of the stage stays at the simulation's y=0.
function octagon(x,z,cut){return [[-x+cut,-z],[x-cut,-z],[x,-z+cut],[x,z-cut],[x-cut,z],[-x+cut,z],[-x,z-cut],[-x,-z+cut]];}
function prism(points,height,bevel=0){
  const shape=new T.Shape(points.map(([x,z])=>new T.Vector2(x,-z)));
  const g=new T.ExtrudeGeometry(shape,{depth:height,bevelEnabled:bevel>0,bevelSegments:1,bevelThickness:bevel,bevelSize:bevel});
  g.rotateX(-Math.PI/2);return g;
}
function clip(poly,axis,edge,sign){
  const result=[];
  for(let j=0;j<poly.length;j++){
    const a=poly[j],b=poly[(j+1)%poly.length],da=sign*(a[axis]-edge),db=sign*(b[axis]-edge);
    if(da>=0)result.push(a);
    if((da<0)!==(db<0)){const t=da/(da-db);result.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  }
  return result;
}
// Three strips per ridge give each silhouette real depth, with muted modelling
// rather than individually outlined peaks. Fog blends their bases into the sky.
function ridge(scene,z,profile,colors){
  const positions=[],vertexColors=[];
  const pt=(i,layer)=>[profile[i][0],layer===0?-7:profile[i][1]-(layer===1?1.9:0),z+[4.5,2,0][layer]];
  for(let j=0;j<2;j++)for(let i=0;i<profile.length-1;i++){
    for(const [k,l] of [[i,j],[i+1,j],[i,j+1],[i+1,j],[i+1,j+1],[i,j+1]]){
      positions.push(...pt(k,l));vertexColors.push(...new T.Color(colors[l]).toArray());
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(vertexColors,3));
  scene.add(new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})));
}
export function buildStage(scene){
  scene.background=new T.Color('#ccd6d5');scene.fog=new T.FogExp2('#cbd4d3',.025);
  const group=new T.Group();group.name='Cloud Pass Terrace';scene.add(group);
  const stone=new T.MeshStandardMaterial({roughness:.92,flatShading:true,side:T.DoubleSide});
  const box=new T.BoxGeometry(1,1,1);
  const platformScale=new T.Matrix4().makeScale(deckHalfWidth/5.65,1,.72);
  const batches=new Map(), dummy=new T.Object3D(), tint=new T.Color();
  function place(g,color,x,y,z,w=1,h=1,d=1,ry=0,rz=0){
    dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(0,ry,rz);dummy.updateMatrix();
    dummy.matrix.premultiply(platformScale);
    if(!batches.has(g))batches.set(g,[]);batches.get(g).push([dummy.matrix.clone(),color]);
  }
  function slab(points,y,h,color,bevel=.02){place(prism(points,h,bevel),color,0,y,0);}
  // Tapered foot, carved brackets, brass seam, raised cap and individual slate pavers.
  slab(octagon(5.3,2.62,.88),-1.04,.31,'#465964');
  slab(octagon(5.56,2.85,.9),-.77,.40,'#48626b');
  slab(octagon(5.64,2.93,.91),-.43,.075,'#c39562');
  slab(octagon(5.74,3.01,.94),-.36,.20,'#7b9294');
  slab(octagon(5.70,2.97,.94),-.15,.095,'#50646a',.012);
  const outline=octagon(5.65,2.92,.94), colors=['#9aa9a7','#a4afab','#9facaa','#929f9e'];
  for(let row=0;row<6;row++)for(let col=-4;col<5;col++){
    const z=-2.92+row*.976,x=col*1.58+(row%2)*.79;
    let p=clip(outline,0,x+.014,1);p=clip(p,0,x+1.566,-1);p=clip(p,1,z+.015,1);p=clip(p,1,z+.961,-1);
    if(p.length>=3)slab(p,-.059,.051,colors[(row*7+col+12)%4],.007);
  }
  for(const x of [-3.75,-2.25,-.75,.75,2.25,3.75]){
    place(box,'#344d58',x,-.61,2.85,.65,.21,.09);
    place(box,'#c5ac7c',x,-.60,2.915,.22,.13,.04,0,Math.PI/4);
  }
  // Recessed brass centre mark, three rings flush with the slabs.
  for(const [r,w,c] of [[1.12,.025,'#708582'],[1.04,.035,'#c7ae82'],[.87,.017,'#788e89']]){
    const ring=new T.RingGeometry(r-w,r,8);ring.rotateX(-Math.PI/2);place(ring,c,0,.004,0,1,1,1,Math.PI/8);
  }
  ridge(scene,-29,[[-50,1],[-29,2],[-21,3.4],[-16,3.0],[-11,4.7],[-7,4.1],[-2,2.4],[4,3.6],[8,3.2],[14,5.4],[20,3.0],[30,2.5],[50,1]],['#cbd4d3','#c1cdce','#b3c2c5']);
  ridge(scene,-13,[[-35,1],[-20,1.6],[-13,2.9],[-10,2.1],[-6,1.65],[-3,.85],[2,.45],[5,1.2],[9,2.45],[11,2.75],[16,1.5],[27,1],[35,.5]],['#c8d2d0','#b2c1c0','#a5b8b8']);
  // Batch repeated objects by geometry to keep the scenery light enough for the web preview.
  for(const [g,instances] of batches){
    const m=new T.InstancedMesh(g,stone,instances.length);instances.forEach(([matrix,c],i)=>{m.setMatrixAt(i,matrix);m.setColorAt(i,tint.set(c));});
    m.receiveShadow=true;group.add(m);
  }
  const sky=new T.HemisphereLight(0xfff5dc,0xb5cbd6,1.48);
  const key=new T.DirectionalLight(0xffdeb2,2.0);key.position.set(-4.5,7,4.8);key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-7,right:7,top:5.5,bottom:-5.5,near:.1,far:22});
  key.shadow.normalBias=.012;key.shadow.bias=-.00025;
  const fill=new T.DirectionalLight(0xc3e3ff,.65);fill.position.set(5,3,-4);scene.add(sky,key,fill);
}
