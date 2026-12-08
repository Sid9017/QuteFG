import * as THREE from 'three';

// Flat, double-sided animation cels. Layer ordering also works from the reverse side.
const palette = [0x642451, 0xff9c22, 0xffe83d, 0xfffbe3].map(color =>
  new THREE.MeshBasicMaterial({color, side:THREE.DoubleSide, }));

function cel(parent, points, layer) {
  const shape = new THREE.Shape(points.map(([x,y]) => new THREE.Vector2(x,y)));
  const sheet = new THREE.Mesh(new THREE.ShapeGeometry(shape),palette[layer]);
  sheet.renderOrder=layer;
  sheet.userData.effectCel=true;
  parent.add(sheet);
  return sheet;
}

// Adjacent color bands share edges. This keeps the drawing intact in GLB viewers
// without relying on polygon offset, draw order, textures or custom shaders.
function layeredCel(parent, outlines) {
  for (let layer = 0; layer < outlines.length - 1; layer++) {
    const outer = outlines[layer], inner = outlines[layer + 1];
    const vertices = [];
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      for (const [x,y] of [outer[i],outer[j],inner[i],inner[i],outer[j],inner[j]]) {
        vertices.push(x,y,0);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    const band = new THREE.Mesh(geometry,palette[layer]);
    band.userData.effectCel = true;
    parent.add(band);
  }
  cel(parent,outlines[outlines.length - 1],3);
}

function ribbon(parent,path) {
  layeredCel(parent,[1.28,1,.76,.37].map(width=>[
    ...path.map(([x,y,w])=>[x,y+w*width]),
    ...path.map(([x,y,w])=>[x,y-w*width]).reverse(),
  ]));
}

function star(parent,span) {
  layeredCel(parent,[1.13,1.03,.91,.57].map(scale=>Array.from({length:16},(_,i)=>{
    const angle=i*Math.PI/8;
    const r=span*scale*(i%2===1?.17:(i%4===0?1:.56));
    return [Math.cos(angle)*r*1.15,Math.sin(angle)*r];
  })));
}

export function makeThunderbolt(side) {
  const root=new THREE.Group();
  root.rotation.y=side>0?-.96:-Math.PI+.96;
  const arc=new THREE.Group(), impact=new THREE.Group(), sparks=new THREE.Group();
  root.add(arc,impact,sparks);
  const main=[[0,0,.012],[.50,.34,.115],[.40,.025,.115],[1.03,.25,.14],
    [.89,-.08,.105],[1.49,.13,.114],[1.38,-.075,.065],[1.95,.04,.006]];
  ribbon(arc,main);
  ribbon(arc,[[.88,.16,.05],[1.08,.57,.065],[1.17,.42,.04],[1.48,.72,.003]]);
  ribbon(arc,[[.42,.08,.046],[.73,-.31,.068],[.76,-.18,.042],[1.12,-.43,.003]]);
  impact.position.set(1.93,.04,0);star(impact,.34);
  // An intersecting cel keeps the impact readable even along the beam's axis.
  const cross=new THREE.Group();cross.rotation.y=Math.PI/2;impact.add(cross);star(cross,.24);
  for(const [x,y,tilt,length] of [[.55,.51,.24,.30],[.75,.65,.24,.18],[1.15,-.48,-.17,.33],[1.50,.48,.2,.25]]){
    const fleck=cel(sparks,[[0,0],[length*.76,.024],[length,0],[length*.15,-.016]],2);
    fleck.position.set(x,y,.015);fleck.rotation.z=tilt;
  }
  function sample(release, burst, after) {
    const hidden=.0001;
    arc.scale.set(hidden+release, hidden+release*(.86+.14*burst), 1);
    impact.scale.setScalar(hidden+burst);
    sparks.scale.setScalar(hidden+after);
  }
  sample(0,0,0);
  return {root,sample};
}
