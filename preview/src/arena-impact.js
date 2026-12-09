import {createContactParticles} from './arena-contact-particles.js';

const strength = {light:.62, airLight:.66, kick:.82, heavy:1, airHeavy:1, skill:1.2};
const LANE_Z = .32; // Keep the burst at the front-facing fist and shield lane.

// Use the striking tip's recent motion, not just the fighter's facing.
function direction(e) {
  const p=e.path;
  if (p?.length>=3) {
    const [x0,y0]=p[p.length-3], [x1,y1]=p[p.length-1], d=Math.hypot(x1-x0,y1-y0);
    if (d>.02) return [(x1-x0)/d,(y1-y0)/d];
  }
  return [e.dir,0];
}

export const presets = [
  {id:'off', key:'0', label:'关闭粒子', note:'对照：不绘制接触粒子，定帧和动作不变。'},
  {id:'particles', key:'1', label:'局部透明粒子', note:'命中时暖色短芒向外散开；防御时蓝色碎芒留在身前。'},
];

export function createImpact(scene, initial='particles') {
  const particles=createContactParticles(scene, LANE_Z);
  let preset=presets.find(p=>p.id===initial) ?? presets[1], seen=0;
  return {
    get preset() { return preset; },
    get particleCount() { return particles.count; },
    select(id) { preset=presets.find(p=>p.id===id) ?? preset; particles.clear(); },
    tick(state) {
      particles.tick();
      const e=state.effect;
      if (!e || e.serial===seen) return;
      seen=e.serial;
      if (preset.id==='particles') particles.spawn(e,direction(e),strength[e.move]??.8);
    },
  };
}
