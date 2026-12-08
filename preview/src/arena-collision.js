import {wall} from './arena-layout.js';
export {wall};
const clearance = .065;
const clamp01 = value => Math.max(0, Math.min(1,value));

// The stage uses a fixed left/right lane. Limit inward travel first, then give any
// correction that a wall prevents to the other fighter in the same simulation tick.
export function separateBodies(a,b,pa,pb,shieldGap=0) {
  const aMin = -wall - pa.left, aMax = wall - pa.right;
  const bMin = -wall + pb.right, bMax = wall + pb.left;
  a.x = Math.max(aMin,Math.min(aMax,a.x));
  b.x = Math.max(bMin,Math.min(bMax,b.x));
  let minGap = Math.max(clearance,shieldGap);
  for (const left of pa.bands ?? [pa]) {
    for (const right of pb.bands ?? [pb]) {
      if (left.bottom < right.top && right.bottom < left.top) {
        minGap = Math.max(minGap,left.right + right.right + clearance);
      }
    }
  }
  const overlap = minGap - (b.x-a.x);
  if (overlap <= 0) return;
  const moveA = Math.min(a.x-aMin,overlap*.5);
  const moveB = Math.min(bMax-b.x,overlap-moveA);
  b.x += moveB;
  a.x -= Math.min(a.x-aMin,overlap-moveB);
}

// Treat the visible plate as a solid surface even on recovery frames. This also
// protects against crossing between sampled hitboxes during a fast elastic punch.
export function shieldSpacing(ra, rb) {
  const plate = ra.shield || rb.shield;
  if (!plate) return 0;
  const opponent = ra.shield ? rb : ra;
  let gap = 0;
  for (const face of plate.bands) {
    for (const band of (opponent.surface || opponent.push).bands) {
      if (face.bottom <= band.top && band.bottom <= face.top) {
        gap = Math.max(gap,face.right + band.right + 1.5/36);
      }
    }
  }
  return gap;
}

function worldCapsule(part, fighter) {
  return {...part,ax:fighter.x+fighter.dir*part.ax,bx:fighter.x+fighter.dir*part.bx};
}

// Closest points on two finite line segments, including parallel and point segments.
export function capsuleContact(a,b) {
  const ux=a.bx-a.ax, uy=a.by-a.ay, vx=b.bx-b.ax, vy=b.by-b.ay;
  const wx=a.ax-b.ax, wy=a.ay-b.ay, uu=ux*ux+uy*uy, vv=vx*vx+vy*vy;
  const uv=ux*vx+uy*vy, uw=ux*wx+uy*wy, vw=vx*wx+vy*wy;
  const det=uu*vv-uv*uv;
  let s=det>1e-12 ? clamp01((uv*vw-vv*uw)/det) : 0;
  let t=vv>1e-12 ? clamp01((uv*s+vw)/vv) : 0;
  if (uu>1e-12) s=clamp01((uv*t-uw)/uu);
  if (vv>1e-12) t=clamp01((uv*s+vw)/vv);
  const ax=a.ax+s*ux, ay=a.ay+s*uy, bx=b.ax+t*vx, by=b.ay+t*vy;
  const dx=bx-ax, dy=by-ay, r=a.r+b.r;
  if (dx*dx+dy*dy>r*r) return null;
  const w=r>0 ? a.r/r : .5;
  return {x:ax+w*dx,y:ay+w*dy};
}

const activeFrames = {
  light:[9,13], heavy:[15,23], kick:[13,18], airLight:[4,8], airHeavy:[10,16],
  luffy:[22,32], pikachu:[23,38], bowser:[25,34],
};
export function resolveStrike(a,b,attacking,defending) {
  const window = activeFrames[a.action==='skill'?a.id:a.action];
  if (!window || a.spent || a.frame<window[0] || a.frame>window[1]) return null;
  const strikes=attacking.hit.map(c=>worldCapsule(c,a));
  const parry=b.id==='link' && b.action==='skill' && b.frame>=12 && b.frame<=35;
  function check(regions,blocked) {
    for (const region of regions) {
      const target=worldCapsule(region,b);
      for (const strike of strikes) {
        const point=capsuleContact(strike,target);
        if(point) return {...point,blocked,strike:strike.part,target:region.part};
      }
    }
    return null;
  }
  return ((b.action==='guard'||parry) && check(defending.guard,true)) || check(defending.hurt,false);
}
