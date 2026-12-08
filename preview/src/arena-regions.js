import {Vector3} from 'three';

// The stage turns the model around Y. Multiplying world X by the facing
// sign gives a common axis on which positive always means forward.
const sinYaw = Math.sin(1.30), cosYaw = Math.cos(1.30);
const origin = [0, 0, 0];

function capsule(node, a, b, r, part, endNode = node) {
  return {node, a, b, r, part, endNode};
}

function project(node, offset, side) {
  const m = node.matrixWorld.elements, [x, y, z] = offset;
  const worldX = m[0]*x + m[4]*y + m[8]*z + m[12];
  const worldY = m[1]*x + m[5]*y + m[9]*z + m[13];
  const worldZ = m[2]*x + m[6]*y + m[10]*z + m[14];
  return [worldZ*sinYaw + worldX*side, worldY];
}

function sampleCapsule({node, a, endNode, b, r, part}, side) {
  const [ax, ay] = project(node, a, side), [bx, by] = project(endNode, b, side);
  // Local X is transverse even on the stretching forearm and enlarged fist.
  const m = node.matrixWorld.elements;
  return {ax, ay, bx, by, r: r * Math.hypot(m[0], m[1], m[2]), part};
}

// Cache the rigid core's unique vertices once. A rotated mesh bounding box
// overestimates the nose and hat brim, especially when a fighter leans in.
function support(mesh, maxRestY = Infinity) {
  const {attributes: {position}, index} = mesh.geometry;
  const unique = new Map(), points = [], vertex = [], sources = [];
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) > maxRestY) { vertex.push(-1); continue; }
    const p = [position.getX(i), position.getY(i), position.getZ(i)], key = p.join(',');
    if (!unique.has(key)) { unique.set(key, points.length); points.push(p); sources.push(i); }
    vertex.push(unique.get(key));
  }
  const seen = new Set(), edges = [];
  const at = i => vertex[index ? index.getX(i) : i];
  for (let i = 0; i < (index?.count ?? vertex.length); i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = at(i+j), b = at(i+(j+1)%3), key = Math.min(a,b)*points.length + Math.max(a,b);
      if (a >= 0 && b >= 0 && a !== b && !seen.has(key)) { seen.add(key); edges.push(a,b); }
    }
  }
  return {mesh, points, edges, sources, xy: new Float64Array(2*points.length)};
}

const skinPoint = new Vector3();
function pushBounds(core, feet, side, action, bandHeight = .22) {
  const strips = new Map();
  function include(i, u, v) {
    const band = strips.get(i);
    if (!band) { strips.set(i, {left:u, right:u, bottom:v, top:v}); return; }
    band.left = Math.min(band.left, u); band.right = Math.max(band.right, u);
    band.bottom = Math.min(band.bottom, v); band.top = Math.max(band.top, v);
  }
  let soleY = Infinity;
  const planted = [];
  for (const {node,a,b,lower,kicks} of feet) {
    const y = Math.min(project(node,a,side)[1], project(node,b,side)[1]);
    soleY = Math.min(soleY,y);
    if (y <= .045 && !(action === 'kick' && kicks)) planted.push(...lower);
  }
  for (const {mesh, points, sources, edges, xy} of [...core, ...planted]) {
    const m = mesh.matrixWorld.elements;
    const dx = side*m[0] + sinYaw*m[2], dy = side*m[4] + sinYaw*m[6];
    const dz = side*m[8] + sinYaw*m[10], ox = side*m[12] + sinYaw*m[14];
    for (let i = 0; i < points.length; i++) {
      const [x,y,z] = mesh.isSkinnedMesh ? mesh.getVertexPosition(sources[i], skinPoint) : points[i];
      const u = xy[2*i] = dx*x + dy*y + dz*z + ox;
      const v = xy[2*i+1] = m[1]*x + m[5]*y + m[9]*z + m[13];
      include(Math.floor(v/bandHeight), u, v);
    }
    // Extrema of a clipped triangle occur at a vertex or where one of its
    // edges crosses a slice plane. Include each crossing on *both* sides.
    for (let e = 0; e < edges.length; e += 2) {
      const a = 2*edges[e], b = 2*edges[e+1], y0 = xy[a+1], y1 = xy[b+1];
      const lo = Math.floor(Math.min(y0,y1)/bandHeight), hi = Math.floor(Math.max(y0,y1)/bandHeight);
      for (let i = lo+1; i <= hi; i++) {
        const y = i*bandHeight, x = xy[a]+(xy[b]-xy[a])*(y-y0)/(y1-y0);
        include(i-1, x,y); include(i, x,y);
      }
    }
  }
  const bands = [...strips.values()].sort((a,b) => a.bottom-b.bottom);
  let left = Infinity, right = -Infinity;
  for (const band of bands) { left = Math.min(left,band.left); right = Math.max(right,band.right); }
  return {left, right, bottom:Math.min(soleY,bands[0].bottom), top:bands.at(-1).top, bands};
}

function heroRegions(root, link, regions) {
  const {hurt, hit, guard, parry, core, soles} = regions;
  const node = label => root.getObjectByName(`${root.name}_${label}`);
  const chest = node('Chest'), head = node('Head');
  // A swinging cloth tip is cosmetic, not a wall that pushes the other fighter.
  head.traverse(o => { if (o.isMesh && !o.userData.softCap) core.push(support(o)); });
  // Clothes are on a rigid, unnamed child of Chest. The articulated limbs
  // are separate named bones, and must be free to reach across the push box.
  chest.children.find(o => !o.name && o.isGroup).traverse(o => { if (o.isMesh) core.push(support(o)); });
  hurt.push(capsule(chest, [0,.06,0], [0,.49,0], link ? .30 : .26, 'torso'),
    capsule(head, [0,.33,0], [0,link ? .56 : .47,0], .39, 'head'),
    capsule(head, [0,.29,.18], [0,.49,.20], .29, 'face'));
  for (const side of ['Right','Left']) {
    const limb = name => node(`${side}_${name}`);
    const shoulder = limb('shoulder'), elbow = limb('elbow'), wrist = limb('wrist');
    const hip = limb('hip'), knee = limb('knee'), ankle = limb('ankle');
    const forearm = capsule(limb('forearm'), origin, origin, link ? .12 : .095, `${side} forearm`, wrist);
    const fist = capsule(wrist, [0,-.073,0], [0,-.162,0], link ? .105 : .098, `${side} fist`);
    const foot = capsule(ankle, [0,-.051,-.065], [0,-.051,link ? .201 : .183], .072, `${side} foot`);
    const lower = [];
    if (link) lower.push(support(hip.children.find(o => o.isSkinnedMesh), -.17));
    else knee.traverse(o => { if (o.isMesh) lower.push(support(o)); });
    soles.push({node: ankle, a: [0,-.124,-.11], b: [0,-.124,link ? .25 : .23], lower, kicks:side === 'Right'});
    hurt.push(capsule(shoulder, origin, origin, link ? .132 : .106, `${side} upper arm`, elbow), forearm, fist,
      capsule(hip, origin, origin, link ? .115 : .135, `${side} thigh`, knee),
      capsule(knee, origin, origin, link ? .114 : .085, `${side} shin`, ankle), foot);
    if (side === 'Right') hit.kick.push(foot);
    if (!link) {
      if (side === 'Right') { hit.light.push(fist); hit.skill.push(fist); }
      else hit.heavy.push(fist);
      guard.push(forearm, fist);
    }
  }
  if (link) {
    const sword = node('Left_prop');
    const blade = capsule(sword, [0,.192,0], [0,.969,0], .043, 'sword blade');
    hit.light.push(blade); hit.heavy.push(blade);
    const plate = node('Right_prop').children[0];
    plate.traverse(o => { if (o.isMesh) regions.shieldPlate.push(support(o)); });
    // Slice the tapered shield face. Each strip stays thin when viewed edge-on.
    for (const [y, halfWidth] of [[-.27,.066],[-.17,.154],[-.07,.206],[.03,.225],[.13,.234],[.23,.221],[.29,.12]]) {
      const strip = capsule(plate, [-halfWidth,y,.018], [halfWidth,y,.018], .056, 'shield');
      guard.push(strip); parry.push(strip);
    }
  }
}

function bindDischarge(bolt, effects) {
  const [arc, burst] = bolt.children[0].children;
  const shapes = [];
  // Each four-layer ribbon stores its upper outline followed by its reversed
  // lower outline. Their midpoints recover the authored path and both forks.
  for (let layer = 0; layer < arc.children.length; layer += 4) {
    const pos = arc.children[layer].geometry.attributes.position;
    const count = pos.count / 12, points = [];
    for (let i = 0; i < count; i++) {
      const upper = 6*i, lower = 6*(2*count - 1 - i);
      points.push([pos.getX(upper), (pos.getY(upper) + pos.getY(lower))/2,
        (pos.getY(upper) - pos.getY(lower))/2]);
    }
    for (let i = 1; i < count; i++) {
      const [x0,y0,w0] = points[i-1], [x1,y1,w1] = points[i];
      shapes.push(capsule(arc, [x0,y0,0], [x1,y1,0], (w0+w1)/2, 'lightning arc'));
    }
  }
  effects.push({node: arc, shapes}, {node: burst, shapes: [
    capsule(burst, [-.37,0,0], [.37,0,0], .045, 'lightning burst'),
    capsule(burst, [0,-.327,0], [0,.327,0], .045, 'lightning burst'),
  ]});
}

function beastRegions(root, pika, regions) {
  const {hurt, hit, guard, effects, core, soles} = regions;
  const node = name => root.getObjectByName((pika ? 'Pika' : 'Bowser') + name);
  const body = node('Body'), head = node('Head');
  for (const mesh of [body.children[0], head.children[0]]) core.push(support(mesh));
  if (pika) {
    hurt.push(capsule(body, [0,.12,0], [0,.35,0], .26, 'body'),
      capsule(head, [0,-.055,-.075], [0,-.025,.095], .275, 'head'));
    const tail = node('LightningTail');
    const stem = capsule(tail, [0,0,0], [.36,.27,0], .062, 'tail base');
    const bend = capsule(tail, [.36,.27,0], [.30,.47,0], .085, 'tail bend');
    const tip = capsule(tail, [.28,.47,0], [.709,.701,0], .122, 'lightning tail tip');
    hurt.push(stem,bend,tip); hit.heavy.push(bend,tip);
  } else {
    for (const mesh of [node('Breastplate'), node('Shell').children[0], node('Muzzle'), node('Jaw').children[0]]) {
      core.push(support(mesh));
    }
    hurt.push(capsule(body, [0,.17,.045], [0,.72,.06], .43, 'body'),
      capsule(node('Shell'), [0,-.40,-.26], [0,.39,-.26], .44, 'shell'),
      capsule(head, [0,.045,-.065], [0,.095,.14], .32, 'head'),
      capsule(node('Muzzle'), [0,-.062,.30], [0,-.062,.46], .15, 'muzzle'),
      capsule(node('Jaw'), [0,-.063,.09], [0,-.063,.27], .105, 'jaw'),
      capsule(node('Tail'), origin, [.19,.046,-.83], .10, 'tail'));
    const ring = node('Impact');
    // Project the horizontal shock ring down the viewing axis. It stays at
    // floor level while Bowser's body rises, falls, and recovers above it.
    effects.push({node: ring, groundRing: true});
  }
  for (const side of ['L','R']) {
    const foot = node('Foot'+side), arm = node((pika ? 'Paw' : 'Arm')+side);
    const toe = capsule(foot, [0,pika ? .075 : .10,-.075], [0,pika ? .075 : .09,pika ? .195 : .292],
      pika ? .078 : .102, `${side} foot`);
    hurt.push(toe, capsule(foot, [0,.12,0], [0,pika ? .195 : .35,-.02], pika ? .091 : .176, `${side} leg`));
    const lower = foot.children.filter(o => o.isMesh).map(o => support(o));
    soles.push({node: foot, a: [0,0,-.16], b: [0,0,pika ? .245 : .285], lower, kicks:side === 'L'});
    if (side === 'L') hit.kick.push(toe);
    if (pika) {
      const paw = capsule(arm, [0,-.207,.027], [0,-.246,.039], .081, `${side} paw`);
      const forearm = capsule(arm, origin, [0,-.20,.025], .083, `${side} arm`);
      hurt.push(forearm, paw);
      const sign = side === 'L' ? -1 : 1;
      hurt.push(capsule(node('Ear'+side), [0,.035,0], [.074*sign,.53,-.02], .061, `${side} ear`));
      guard.push(forearm,paw);
      if (side === 'L') hit.light.push(paw);
      bindDischarge(root.getObjectByName('Thunderbolt'+side), effects);
    } else {
      const hand = node('Forearm'+side);
      const forearm = capsule(hand, origin, [0,-.28,.038], .17, `${side} forearm`);
      const claw = capsule(hand, [0,-.29,.061], [0,-.366,.073], .159, `${side} claw`);
      hurt.push(capsule(arm, origin, origin, .204, `${side} upper arm`, hand), forearm, claw);
      guard.push(forearm,claw);
      hit[side === 'L' ? 'light' : 'heavy'].push(claw);
    }
  }
}

export function bindRegions(model, id) {
  const regions = {hurt: [], hit: {light: [], heavy: [], kick: [], skill: []}, guard: [], parry: [], effects: [], core: [], soles: [], shieldPlate: []};
  if (id === 'link' || id === 'luffy') heroRegions(model.root, id === 'link', regions);
  else beastRegions(model.root, id === 'pikachu', regions);
  // The human matchup needs the drawn silhouette of the opponent, including skinned
  // fists and boots. A coarse body pushbox alone misses the hand in front of a shield.
  const opponentSurface = [];
  if (id === 'luffy') model.root.traverse(node => {
    if (node.isMesh) opponentSurface.push(support(node));
  });
  return function sample(action, t, dir = 1) {
    const side = cosYaw * dir;
    const sampleShape = shape => sampleCapsule(shape, side);
    const limbAction=action==='airHeavy'||action==='airLight'?'kick':action;
    const hit = (regions.hit[limbAction] ?? []).map(sampleShape);
    if (action === 'skill') {
      for (const effect of regions.effects) {
        if (effect.node.scale.x <= .001) continue;
        if (effect.groundRing) {
          const [x,y] = project(effect.node, origin, side), extent = effect.node.scale.x;
          hit.push({ax:x-extent, ay:y+.035, bx:x+extent, by:y+.035, r:.052, part:'ground shockwave'});
        } else hit.push(...effect.shapes.map(sampleShape));
      }
    }
    const guard = action === 'guard' ? regions.guard : action === 'skill' && t > .16 && t < .80 ? regions.parry : [];
    const shield = regions.shieldPlate.length ? pushBounds(regions.shieldPlate, [], side, action, .055) : null;
    const surface = opponentSurface.length ? pushBounds(opponentSurface, [], side, action, .055) : null;
    return {hurt: regions.hurt.map(sampleShape), hit, guard: guard.map(sampleShape), shield, surface,
      push: pushBounds(regions.core, regions.soles, side, action)};
  };
}
