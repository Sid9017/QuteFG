import * as THREE from 'three';

// SF6 PS5 footage: FA GAMEZ, l9seXOvHU5M, 04:05.1 (hit), 04:06.6 (guard).
// Observed: nearly immediate bright core, radial warm streaks on hit; cold
// irregular arc on the near side of the defender on guard. The scale is
// deliberately reduced for the QuteFG preview. These are not the game's assets.
const Y = new THREE.Vector3(0,1,0);
const vertexShader = `
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragmentShader = `
uniform vec3 tint;
uniform float alpha;
varying vec3 vLocal;
void main() {
  float spine = 1.0 - smoothstep(0.0, 0.5, length(vLocal.xz));
  float tip = 1.0 - smoothstep(0.35, 1.0, abs(vLocal.y));
  // Retain the stronger tint at the sides; reserve white for a slim core
  // so the shard stays legible against the pale stage without a larger halo.
  vec3 color = mix(tint, vec3(1.0), pow(spine, 2.5) * tip * 0.76);
  gl_FragColor = vec4(color, alpha * tip * (0.90 + spine * 0.10));
  #include <colorspace_fragment>
}`;

export function createContactParticles(scene, depth) {
  const group = new THREE.Group();
  group.name = 'Local contact particles';
  scene.add(group);
  // Tapered double-ended prisms: visible from any angle, not screen quads.
  const shape = new THREE.OctahedronGeometry(1);
  const vector = new THREE.Vector3();
  const bursts = [];
  function release(burst) {
    group.remove(burst.group);
    for (const p of burst.parts) p.mesh.material.dispose();
  }
  function place(burst, p) {
    const age = burst.age - p.delay;
    const {mesh} = p;
    mesh.visible = age >= 0 && age < p.life;
    if (!mesh.visible) return;
    const t = age / p.life, ease = 1 - (1-t)**3;
    const radius = p.start + (p.end-p.start)*ease;
    mesh.position.copy(burst.origin).addScaledVector(p.travel, radius);
    const length = p.length * (0.67 + 0.33*Math.min(1, age/2)) * (1 - 0.62*t);
    mesh.scale.set(p.width*(1-0.5*t), length, p.width*(1-0.5*t));
    mesh.material.uniforms.alpha.value = p.alpha * (1-t)**0.9;
  }
  return {
    get count() { return bursts.reduce((n,b) => n+b.parts.filter(p=>p.mesh.visible).length,0); },
    spawn(e, direction, force) {
      let seed = (e.serial * 2654435761) >>> 0;
      const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      const [dx,dy] = direction;
      const forward = Math.atan2(dy,dx);
      const s = 0.7 + Math.min(force,1.2)*0.28;
      const burst = {group:new THREE.Group(), origin:new THREE.Vector3(e.x,e.y,depth), age:0, parts:[]};
      group.add(burst.group);
      function particle(travel, axis, {start, end, life, length, width, tint, alpha, delay=0}) {
        const mesh = new THREE.Mesh(shape,new THREE.ShaderMaterial({vertexShader, fragmentShader,
          transparent:true, depthWrite:false, uniforms:{alpha:{value:0}, tint:{value:new THREE.Color(tint)}}}));
        mesh.quaternion.setFromUnitVectors(Y,axis.clone().normalize());
        burst.group.add(mesh);
        const p = {mesh, travel, start:start*s, end:end*s, life, length:length*s, width:width*s, alpha, delay};
        burst.parts.push(p);
        place(burst,p);
      }
      if (e.blocked) {
        // Vertical crescent on the attacker's side of the shield. Short blue
        // dash clusters trace the rim, while a few fine shards bounce back.
        for (let i=0;i<13;i++) {
          const a = -1.17 + 2.34*i/12 + (random()-0.5)*0.14;
          const h = Math.cos(a), v = Math.sin(a);
          const travel = new THREE.Vector3(-e.dir*(0.15+0.50*h),v,0.36*h);
          vector.set(e.dir*0.50*v,h,-0.36*v);
          if (i%3===0) vector.addScaledVector(travel,0.7);
          particle(travel,vector,{start:.10,end:.33,life:8+Math.floor(random()*3), length:.054+random()*.025,
            width:.019+random()*.009,tint:i%3===0?'#42c8ff':'#105ed9',alpha:.95,delay:i%4===0?1:0});
        }
        for (let i=0;i<6;i++) {
          const angle=forward+Math.PI+(random()-0.5)*2.2;
          vector.set(Math.cos(angle),Math.sin(angle),(random()-0.5)*.56);
          particle(vector.clone(),vector,{start:.015,end:.24+random()*.1,life:5+Math.floor(random()*3),length:.047,
            width:.018,tint:'#249aed',alpha:.92});
        }
      } else {
        // Stagger the lengths and yaw so the bright first frame breaks into
        // individual streaks. The largest cluster points along the strike.
        for (let i=0;i<16;i++) {
          const a = i<7 ? forward+(random()-0.5)*1.8 : i*2.39996+random()*0.4;
          vector.set(Math.cos(a),Math.sin(a),(random()-0.5)*.7).normalize();
          particle(vector.clone(),vector,{start:.04+random()*.03,end:.21+random()*.21,
            life:5+Math.floor(random()*5),length:.061+random()*.072,width:.016+random()*.016,
            tint:i%3===0?'#ffb544':'#e2601d',alpha:.96,delay:i%5===0?1:0});
        }
      }
      // Small bright centre, made of the same tapering shards, with no disc.
      for (let i=0;i<3;i++) {
        const a=forward+i*Math.PI/3;
        vector.set(Math.cos(a),Math.sin(a),i===0?.45:0);
        particle(new THREE.Vector3(),vector,{start:0,end:0,life:4,length:.10,width:.042,
          tint:e.blocked?'#59d1ff':'#ffbd55',alpha:.98});
      }
      bursts.push(burst);
    },
    tick() {
      for (let i=bursts.length-1;i>=0;i--) {
        const b=bursts[i];
        b.age++;
        if (b.age>=11) { release(b); bursts.splice(i,1); }
        else for (const p of b.parts) place(b,p);
      }
    },
    clear() { bursts.forEach(release); bursts.length=0; },
  };
}
