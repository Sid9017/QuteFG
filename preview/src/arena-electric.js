// Animation-sheet ink. All fills are whole scanlines; no gradients, fractional
// strokes, filters, or antialiasing. Coordinates below are native arena pixels.
const ink = '#2d1d39', amber = '#f68e27', yellow = '#ffe42e', hot = '#fffbd5';
const ivory = '#fff4c7', farBone = '#bda2b6';
const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
function cut(ctx,color,points) {
  ctx.fillStyle = color;
  const ys = points.map(p=>p[1]), bottom = Math.ceil(Math.max(...ys));
  for (let y=Math.floor(Math.min(...ys)); y<bottom; y++) {
    const scan=y+.5, xs=[];
    for (let i=0,j=points.length-1;i<points.length;j=i++) {
      const a=points[j], b=points[i];
      if ((a[1]>scan)!==(b[1]>scan)) xs.push(a[0]+(b[0]-a[0])*(scan-a[1])/(b[1]-a[1]));
    }
    xs.sort((a,b)=>a-b);
    for (let i=0;i<xs.length;i+=2) {
      const x=Math.ceil(xs[i]-.5); ctx.fillRect(x,y,Math.ceil(xs[i+1]-.5)-x,1);
    }
  }
}

// First exposure: cheeks build little stepped forks; second: a long, split
// white-hot shape; third: isolated scraps travel away from the cheek.
const ribbons = [
  [[0,0,0],[.22,-6,2],[.16,1,1],[.51,-5,3],[.40,3,2],[.78,-3,2],[.70,2,1],[1,0,0]],
  [[0,0,0],[.27,3,2],[.18,-4,2],[.52,4,3],[.44,-6,2],[.82,2,2],[.74,-2,1],[1,0,0]],
  [[0,0,0],[.22,-2,2],[.16,4,1],[.50,-7,3],[.40,2,2],[.79,-5,2],[.70,2,1],[1,0,0]],
];
const forks = [
  [[.42,0,2],[.53,-11,2],[.56,-8,1],[.79,-17,0]],
  [[.48,1,2],[.63,11,2],[.65,7,1],[.87,14,0]],
  [[.18,0,1],[.29,8,2],[.32,5,1],[.48,12,0]],
];
function lightning(ctx,points,dx,dy) {
  for (const [scale,color] of [[1.8,ink],[1.35,amber],[1,yellow],[.40,hot]]) {
    const edge=s=>points.map(([t,h,r])=>[dx*t,dy*t+h+s*r*scale]);
    cut(ctx,color,[...edge(-1),...edge(1).reverse()]);
  }
}
const star = [[-12,0],[-3,-2],[-5,-8],[-1,-4],[2,-13],[2,-3],[9,-6],[4,-1],[13,1],[3,3],[6,8],[1,4],[-2,11],[-2,3],[-8,5],[-4,1]];
function flare(ctx,x,y,size,flip=1) {
  for (const [s,color] of [[1.15,ink],[1,yellow],[.55,hot]]) cut(ctx,color,star.map(([a,b])=>[x+a*s*size*flip,y+b*s*size]));
}
export function electricFrame(state) {
  const pika=state.players.find(f=>f.id==='pikachu'), e=state.effect;
  const contact=e?.attacker==='pikachu' && e.move==='skill' ? e : null;
  const victim=contact && !contact.blocked && contact.age<17 && !(contact.age>=6 && contact.age<8)
    ? state.players.find(f=>f.id===contact.defender && f.id==='bowser' && f.action==='hurt') : null;
  const frame=pika?.action==='skill' ? pika.frame : 0;
  // Once a confirmed arc dies, never extend it again as a full-length whiff.
  const recovering=pika?.spent && (!contact || contact.age>=16);
  const phase=frame<8 || frame>44 ? '' : frame<22 ? 'charge' : frame<38 && !recovering ? 'release' : 'decay';
  return {pika,contact,victim,phase};
}
// Centres of the painted blush patch on the chibi charge, release and recovery cels.
const cheekKeys=[[8,-3,-31],[12,-2,-28],[19,-2,-27],[22,-7,-31],[25,-9,-33],[35,-9,-33],[40,-8,-33],[44,-6,-33]];
export function drawDischarge(ctx,fx,screenX,screenY) {
  const {pika,contact,victim,phase}=fx;
  if (victim) {
    const row=pegsAt(victim.frame), alt=Math.floor(contact.age/2)%2;
    // Tiny corona forks break the contour at the horn and tail; never paint
    // a generic full-screen hit flash or a ring around unrelated attacks.
    for (const [i,flip] of [[8,-1],[38,1]]) {
      ctx.save(); ctx.translate(screenX(victim.x)+row[i],screenY(0)+row[i+1]); ctx.scale(flip,1);
      const arc=alt?[[1,-1],[5,-8],[5,-4],[11,-10],[5,-2],[5,-5]]:[[0,0],[2,-7],[4,-5],[8,-12],[5,-3],[3,-4]];
      cut(ctx,yellow,arc); ctx.restore();
    }
  }
  if (!phase) return;
  const frame=pika.frame, tick=Math.floor((frame+(contact?.age??0))/2), cel=tick%3;
  const i=cheekKeys.findIndex(key=>key[0]>=frame), b=cheekKeys[i], a=cheekKeys[Math.max(0,i-1)];
  const t=a===b?0:(frame-a[0])/(b[0]-a[0]);
  const x=screenX(pika.x)+pika.dir*Math.round(a[1]+t*(b[1]-a[1]));
  const y=screenY(0)+Math.round(a[2]+t*(b[2]-a[2]));
  ctx.save(); ctx.translate(x,y); ctx.scale(pika.dir,1);
  if (phase==='charge') {
    flare(ctx,0,0,frame<14?.38:frame<19?.54:.79,tick%2?1:-1);
    if (frame>=14) cut(ctx,yellow,[[2,-2],[7,-9],[6,-5],[13,-10],[6,-2],[7,-5]]);
  } else if (phase==='release') {
    let end=contact?[screenX(contact.x),screenY(contact.y)]:[x+pika.dir*(frame===22?32:70),y-3];
    if (victim?.frame>0) {
      // Use exact collision coordinates on impact, then keep the current
      // attached to the struck part as the flinch and knockback move it.
      const row=pegsAt(victim.frame), part=contact.target;
      const peg=/head|jaw|muzzle/.test(part)?0:/tail/.test(part)?36:/shell/.test(part)?16:
        /^L /.test(part)?28:/^R /.test(part)?34:18;
      end=[screenX(victim.x)+row[peg],screenY(0)+row[peg+1]];
    }
    const dx=(end[0]-x)*pika.dir, dy=end[1]-y;
    lightning(ctx,forks[cel],dx,dy); lightning(ctx,ribbons[cel],dx,dy);
    flare(ctx,0,0,cel===1?.66:.46);
    if (contact && contact.age<8) flare(ctx,dx,dy,contact.age<3?.96:.63,cel===1?-1:1);
  } else {
    const drift=Math.max(0,frame-38), shrink=Math.min(1,(45-frame)/7);
    for (const [u,v,len] of [[8,2,18],[32,-4,15],[55,0,11]]) {
      ctx.save(); ctx.translate(u+drift,v);
      lightning(ctx,[[0,0,0],[.55,-3,1.4],[.46,-1,1],[1,-4,0]],len*shrink,0); ctx.restore();
    }
  }
  ctx.restore();
}

// Registration pegs for the X-ray cels, measured against Bowser's baked hurt
// drawings. Each row: skull origin/forward/up, two horns, jaw, four rib-cage
// corners, shoulder/elbow/wrist for each side, and tail base/tip. The flinch
// holds on 2–4; there is no need for a second identical drawing on that hold.
const hurtPegs = [
  [-10,-58,-29,-58,-10,-83,2,-69,8,-80,-1,-68,3,-76,-29,-47,8,-38,-10,-38,5,-17,-9,-17,-6,-44,-16,-38,-29,-42,-2,-44,-10,-36,-22,-38,11,-12,40,-14],
  [0,-59,-18,-65,7,-82,14,-66,24,-74,11,-66,17,-71,-21,-51,13,-36,-4,-39,8,-16,-6,-19,0,-42,-7,-34,-19,-36,6,-47,1,-40,-10,-42,13,-10,41,-9],
  [11,-57,-4,-69,26,-75,27,-57,38,-61,24,-59,31,-61,-11,-55,20,-32,3,-39,10,-15,-3,-20,7,-37,3,-28,-7,-27,16,-48,15,-43,9,-47,14,-8,42,-2],
  [7,-57,-9,-68,20,-77,23,-60,33,-64,20,-60,27,-64,-15,-53,18,-33,1,-38,10,-15,-4,-19,5,-38,-2,-30,-14,-31,12,-47,8,-43,-1,-48,14,-8,43,-4],
  [0,-57,-17,-65,10,-79,16,-62,25,-69,13,-63,19,-67,-21,-49,14,-34,-3,-37,9,-15,-5,-17,1,-39,-9,-32,-21,-36,7,-46,-1,-42,-13,-47,14,-9,43,-8],
  [-7,-56,-26,-60,-2,-79,7,-64,15,-73,4,-64,9,-70,-27,-45,10,-35,-7,-35,8,-15,-7,-15,-4,-39,-15,-34,-27,-39,1,-44,-9,-40,-22,-44,14,-10,42,-13],
  [-14,-54,-33,-54,-14,-78,-2,-65,5,-75,-5,-64,-1,-71,-31,-40,6,-35,-11,-33,6,-15,-8,-13,-8,-40,-19,-34,-32,-38,-4,-42,-14,-36,-27,-40,13,-10,41,-17],
];
function pegsAt(frame) { return hurtPegs[[0,1,2,2,2,3,4,5,6][Math.min(8,frame)]]; }
function drawBones(ctx,frame) {
  const row=pegsAt(frame);
  const p=Array.from({length:row.length/2},(_,i)=>row.slice(i*2,i*2+2));
  const [head,forward,up,hornA,tipA,hornB,tipB,jaw,back,front,hip,belly]=p;
  function bone(a,b,w,color=ivory) {
    const d=Math.hypot(b[0]-a[0],b[1]-a[1]); if (!d) return;
    function at(t,r) { const [x,y]=mix(a,b,t); return [x-r*(b[1]-a[1])/d,y+r*(b[0]-a[0])/d]; }
    cut(ctx,color,[[.02,-.5],[.12,-1.05],[.37,-.46],[.70,-.46],[.86,-1],[.99,-.60],[.96,.78],[.82,1],[.68,.46],[.32,.46],[.13,1],[.02,.58]].map(([t,r])=>at(t,r*w)));
  }
  function arm(i,color) { bone(p[i],p[i+1],2.3,color); bone(p[i+1],p[i+2],2,color); }
  for (const [knee,ankle,toe,color] of [[[-7,-13],[-7,-4],[-17,-3],farBone],[[4,-13],[4,-4],[-5,-3],ivory]]) {
    bone(mix(hip,belly,.5),knee,2.7,color); bone(knee,ankle,2.2,color); bone(ankle,toe,1.9,color);
  }
  for (let i=0;i<6;i++) bone(mix(p[18],p[19],i/6),mix(p[18],p[19],(i+.88)/6),2.5-i*.28);
  arm(12,farBone);
  const trunk=(u,v)=>mix(mix(back,front,u),mix(hip,belly,u),v);
  for (let i=0;i<7;i++) bone(trunk(0,i/7),trunk(0,(i+.88)/7),2.8);
  for (let i=0;i<4;i++) {
    const y=.015+i*.193;
    cut(ctx,ivory,[[0,y],[.40,y-.04],[.80,y+.002],[1,y+.115],[.89,y+.175],[.61,y+.177],[.79,y+.108],[.53,y+.06],[.13,y+.068],[0,y+.104]].map(([u,v])=>trunk(u,v)));
  }
  cut(ctx,ivory,[[0,.87],[.27,.80],[.53,.90],[.95,.80],[.91,.99],[.55,1.08],[.19,.99]].map(([u,v])=>trunk(u,v)));
  arm(15,ivory);
  function horn(a,b,color) { cut(ctx,color,[[a[0]-2,a[1]+1],[a[0]+2,a[1]+1],[b[0]+1,b[1]],[mix(a,b,.55)[0]-2,mix(a,b,.55)[1]]]); }
  horn(hornB,tipB,farBone);
  const skull=(coords,color)=>cut(ctx,color,coords.map(([u,v])=>[head[0]+(forward[0]-head[0])*u+(up[0]-head[0])*v,head[1]+(forward[1]-head[1])*u+(up[1]-head[1])*v]));
  skull([[-.48,.06],[-.46,.37],[-.25,.59],[.13,.62],[.39,.46],[.51,.17],[.49,.05],[.91,.04],[1.08,-.075],[1.02,-.20],[.84,-.22],[.77,-.36],[.70,-.21],[.51,-.23],[.41,-.37],[.35,-.23],[.16,-.29],[.01,-.17],[-.22,-.22]],ivory);
  skull([[-.21,.27],[-.045,.39],[.19,.34],[.23,.20],[.09,.065],[-.09,.07],[-.21,.16]],ink);
  skull([[.73,-.02],[.91,-.035],[.82,-.13],[.72,-.11]],ink);
  bone(mix(head,jaw,.36),jaw,2.1);
  horn(hornA,tipA,ivory);
}

// Cache only the few confirmed-hit cels. Destination-in clips the drawing to
// the exact atlas alpha, including raised arms, horns, open jaw and moving tail.
export function createXrayPainter(image) {
  const cache=new Map();
  return function xrayCel(key,frame,rect) {
    if (cache.has(key)) return cache.get(key);
    const [sx,sy,w,h,ox,oy]=rect, canvas=document.createElement('canvas');
    canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext('2d'); ctx.imageSmoothingEnabled=false;
    ctx.fillStyle=ink; ctx.fillRect(0,0,w,h);
    ctx.save(); ctx.translate(-ox,-oy); drawBones(ctx,frame); ctx.restore();
    ctx.globalCompositeOperation='destination-in'; ctx.drawImage(image,sx,sy,w,h,0,0,w,h);
    cache.set(key,canvas); return canvas;
  };
}
