import * as THREE from 'three';
import { kaykitCredit, kaykitParts } from './human-reference.js';

const TAU = Math.PI * 2;
const sides = [-1, 1];
const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const ink = 0x231f24, leaf = 0x598848, forest = 0x367045, leather = 0x754b38;
const gold = 0xe8b657, straw = 0xe5b867, red = 0xbd423d, denim = 0x496b91;
const materials = new Map();
const painted = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
const hipHeight = .505, thighLength = .217, shinLength = .18, ankleHeight = .124;
const neckHeight = 1.215;

function material(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({color, roughness: 1}));
  return materials.get(color);
}

function group(parent, x = 0, y = 0, z = 0, bone = false) {
  const node = bone ? new THREE.Bone() : new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

function addMesh(parent, geom, color) {
  const mesh = new THREE.Mesh(geom, color === undefined ? painted : material(color));
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function bytes(encoded) {
  return Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
}

// Restore the original normals and give each original atlas swatch a costume colour.
function referenceGeometry(part, palette) {
  const data = kaykitParts[part];
  const raw = new DataView(bytes(data.vertices).buffer), count = raw.byteLength / 10;
  const positions = [], normals = [], colors = [], color = new THREE.Color(), normal = vec(0, 0, 0);
  for (let i = 0; i < count; i++) {
    const offset = i * 10;
    for (let a = 0; a < 3; a++) positions.push(raw.getInt16(offset + a * 2, true) / 1000);
    normal.set(raw.getInt8(offset + 6), raw.getInt8(offset + 7), raw.getInt8(offset + 8)).normalize();
    normals.push(...normal.toArray());
    colors.push(...color.setHex(palette[raw.getUint8(offset + 9)]).toArray());
  }
  const index = new DataView(bytes(data.indices).buffer);
  const geom = new THREE.BufferGeometry();
  geom.setIndex(Array.from({length: index.byteLength / 2}, (_, i) => index.getUint16(i * 2, true)));
  for (const [key, values] of Object.entries({ position: positions, normal: normals, color: colors })) {
    geom.setAttribute(key, new THREE.Float32BufferAttribute(values, 3));
  }
  return geom;
}

// Open rings share normals across the sides. Separate cap vertices keep the rim crisp.
function rings(parent, color, sections) {
  const n = sections[0].length, last = sections.length - 1;
  const vertices = sections.flat().map(point => [...point]), indices = [];
  for (let j = 0; j < last; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + (i + 1) % n;
      indices.push(a, b, b + n, a, b + n, a + n);
    }
  }
  for (const j of [0, last]) {
    const offset = vertices.length;
    vertices.push(...sections[j]);
    for (let i = 1; i < n - 1; i++) {
      if (j === 0) indices.push(offset, offset + i + 1, offset + i);
      else indices.push(offset, offset + i, offset + i + 1);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices.flat(), 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return addMesh(parent, geom, color);
}

function profile(parent, color, rows, sides = 12) {
  return rings(parent, color, rows.map(([y, rx, rz, z = 0, x = 0]) =>
    Array.from({length: sides}, (_, i) => {
      const a = (i + .5) * TAU / sides;
      return [x + rx * Math.sin(a), y, z + rz * Math.cos(a)];
    })));
}

function plate(parent, color, points, z, depth, bevel = .007) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geom = new THREE.ExtrudeGeometry(shape, {depth, bevelEnabled: !!bevel, bevelSize: bevel,
    bevelThickness: bevel, bevelSegments: 1, curveSegments: 1});
  const node = addMesh(parent, geom, color);
  node.position.z = z;
  return node;
}

function linkCap(head) {
  // Let the stocking cap trail backward (local -Z), into negative space in the side view.
  const sections = [
    [0, 1.91, 0, .522, .514, .13], [0, 2.015, -.016, .516, .492, .08],
    [.021, 2.116, -.089, .446, .405, .41], [.075, 2.17, -.217, .347, .284, .94],
    [.048, 2.15, -.42, .265, .195, 1.57], [.072, 2.09, -.63, .199, .147, 1.95],
    [.085, 1.98, -.82, .125, .106, 2.07], [.074, 1.87, -1.01, .066, .060, 2.03],
    [.056, 1.84, -1.14, .013, .014, 1.84],
  ];
  const ring = ([x, y, z, rx, rz, bend]) => Array.from({length: 14}, (_, i) => {
    const a = (i + .5) * TAU / 14, d = Math.cos(a) * rz;
    return [x + rx * Math.sin(a), y + Math.sin(bend) * d, z + Math.cos(bend) * d];
  });
  // The front edge rises above the eyes and exposes the fringe.
  const tube=rings(head, forest, sections.map(ring));
  const geom=tube.geometry, weights=[], indices=[];
  // Blend adjacent hinges without hinge seams; the first four rings never deform.
  const pairs=[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,1,.12],[0,1,.82],[1,2,.20],[1,2,.88],[2,2,0]];
  for(let i=0;i<geom.attributes.position.count;i++){
    const section=i<sections.length*14?Math.floor(i/14):i<(sections.length+1)*14?0:sections.length-1;
    const [a,b,w]=pairs[section];indices.push(a,b,0,0);weights.push(1-w,w,0,0);
  }
  geom.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indices,4));
  geom.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  const root=group(head,0,0,0,true), fold=group(root,.048,2.15,-.42,true), tip=group(fold,.037,-.17,-.40,true);
  root.name='Link_CapRoot';fold.name='Link_CapFold';tip.name='Link_CapTip';
  const cloth=new THREE.SkinnedMesh(geom,tube.material);head.remove(tube);head.add(cloth);
  cloth.frustumCulled=false;cloth.castShadow=cloth.receiveShadow=true;cloth.userData.softCap=true;
  head.updateWorldMatrix(true,true);cloth.bind(new THREE.Skeleton([root,fold,tip]));
  rings(head, leaf, [[0,1.906,0,.523,.515,.13],[0,1.922,-.002,.53,.522,.13],
    [0,1.973,-.008,.527,.515,.10]].map(ring));
  return (action,t)=>{
    // Deterministic secondary motion: a delayed second link and a smaller return swing.
    // Relative time, not an incremental spring, keeps hitstop and frame scrubbing stable.
    function swing(u){
      if(u<=0||u>=1)return 0;
      if(action==='walk')return .30*Math.sin(TAU*u)-.08*Math.sin(2*TAU*u);
      if(action==='idle')return .045*Math.sin(TAU*u);
      if(action==='guard')return .14*envelope(u,0,.15,.18,.45)-.08*envelope(u,.36,.52,.55,.76);
      if(action==='jump')return -.29*envelope(u,.04,.20,.24,.33)+.47*envelope(u,.26,.46,.53,.68)-.36*envelope(u,.64,.81,.85,.93)+.10*envelope(u,.88,.94,.95,1);
      const power=({heavy:1.13,skill:.95,hurt:.9,light:.66,airLight:.66,airHeavy:1.13})[action]??.86;
      return power*(-.23*envelope(u,.04,.24,.29,.40)+.49*envelope(u,.28,.44,.48,.64)-.30*envelope(u,.56,.70,.73,.88)+.08*envelope(u,.80,.88,.90,1));
    }
    const loop=action==='idle'||action==='walk';
    const lag=loop?(t+.92)%1:Math.max(0,(t-.08)/.92);
    const a=swing(t), b=swing(lag);
    fold.rotation.set(a,.10*a,.045*a);tip.rotation.set(.97*b,.28*b,.04*b);
  };
}

function strawHat(head) {
  const hat = group(head, 0, 1.928, -.025);
  hat.rotation.set(-.055, 0, -.042);
  const brim = [[-.036,.61,.546],[-.026,.662,.601],[.008,.675,.612],[.027,.653,.591],
    [.019,.554,.51],[.042,.424,.402]];
  rings(hat, straw, brim.map(([y, rx, rz]) => Array.from({length: 18}, (_, i) => {
    const a = TAU * i / 18;
    return [rx * Math.sin(a), y + .019 * Math.cos(2*a+.38) * (rx/.675)**2, rz * Math.cos(a)];
  })));
  profile(hat, straw, [[.022,.441,.411],[.108,.438,.402],[.206,.403,.372],
    [.266,.331,.307],[.288,.257,.243]], 16);
  profile(hat, red, [[.039,.446,.417],[.047,.451,.421],[.108,.443,.41],[.119,.434,.404]], 16);
}

function heroHead(parent, link, skin) {
  const head = group(parent, 0, -neckHeight, 0);
  const hair = link ? 0xdeac4d : 0x302c2b;
  addMesh(head, referenceGeometry(link ? 'rogueHead' : 'knightHead', {0:skin, 1:hair, 2:ink}));
  if (link) return linkCap(head);
  // Broad uneven fringe folds forward from under the hat. Each lock has one raised ridge.
  for (const [ax, ay, az, bx, by, bz, tx, ty, tz] of [
    [-.43,1.916,.22,-.30,1.928,.38,-.401,1.715,.295],
    [-.36,1.925,.358,-.114,1.929,.467,-.268,1.776,.416],
    [-.19,1.926,.447,.075,1.928,.48,-.039,1.758,.464],
    [.014,1.928,.478,.288,1.924,.395,.185,1.804,.432],
    [.22,1.922,.427,.413,1.90,.25,.365,1.753,.301],
  ]) {
    const g = new THREE.BufferGeometry();
    const mid = [(ax+bx+tx)/3,(ay+by+ty)/3+.012,(az+bz+tz)/3+.043];
    const a=[ax,ay,az], b=[bx,by,bz], t=[tx,ty,tz];
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a,...t,...mid,...t,...b,...mid,...b,...a,...mid],3));
    g.computeVertexNormals(); addMesh(head,g,hair);
  }
  strawHat(head);
}

function clothes(body, link, skin) {
  const torso = group(body, 0, -hipHeight, 0);
  if (link) {
    addMesh(torso, referenceGeometry('rogueTunic', {8:leaf,15:0xd5cbae,5:leather,6:0x975f3d,3:gold,9:forest}));
    return;
  }
  // A single closed vest follows the shoulders and waist. The central panel is bare chest.
  const rows = [[.47,.314,.245,.27],[.545,.341,.256,.27],[.75,.32,.251,.38],
    [.98,.352,.266,.48],[1.105,.326,.235,.64],[1.177,.235,.193,.77],[1.215,.154,.15,.82]];
  const outline = (y,rx,rz,gap) => {
    const angles = [-gap,0,gap,...Array.from({length:11},(_,i)=>gap+(i+1)*(TAU-2*gap)/12)];
    return angles.map(a=>[rx*Math.sin(a), y,rz*Math.cos(a)]);
  };
  const vest = rings(torso,red,rows.map(row=>outline(...row)));
  const geom=vest.geometry, n=14;
  geom.clearGroups();
  vest.material=[material(skin),material(red)];
  for(let row=0;row<rows.length-1;row++) {
    geom.addGroup(row*n*6,12,0);
    geom.addGroup(row*n*6+12,(n-2)*6,1);
  }
  geom.addGroup((rows.length-1)*n*6,geom.index.count-(rows.length-1)*n*6,1);
  profile(torso,denim,[[.385,.331,.254],[.449,.35,.264],[.535,.323,.251]]);
  profile(torso,gold,[[.47,.341,.269],[.486,.355,.279],[.563,.346,.267],[.574,.331,.255]]);
  const tail = plate(torso,gold,[[.196,.554],[.277,.543],[.301,.441],[.354,.319],[.268,.347],[.224,.43]],.206,.041,.009);
  tail.rotation.y=.12;
  for (const [x,y,z] of [[-.132,.625,.225],[-.168,.825,.21]]) {
    const button = addMesh(torso, new THREE.CylinderGeometry(.019,.019,.014,8), gold);
    button.position.set(x,y,z);
    button.rotation.set(Math.PI/2,0,.3);
  }
}

function sword(wrist) {
  const grip = group(wrist,.016,-.122,.039);
  grip.rotation.set(.52,-.18,-.69);
  profile(grip,0x574a79,[[-.183,.027,.027],[-.148,.045,.042],[-.11,.032,.03],[.117,.032,.03]],8);
  plate(grip,0x514774,[[-.184,.106],[-.156,.174],[-.077,.213],[0,.19],[.077,.213],[.156,.174],
    [.184,.106],[.087,.143],[0,.133],[-.087,.143]],-.021,.042);
  plate(grip,gold,[[-.044,.17],[0,.218],[.044,.17],[0,.134]],.022,.012);
  const rows=[[.184,.042,.026],[.25,.077,.029],[.322,.061,.025],[.832,.051,.018],[1.006,.001,.001]];
  const faces=[0xd6e6e3,0x91a8b3,0xb3c8ce,0xeef0dc];
  for(let f=0;f<4;f++) {
    const corners=rows.map(([y,w,d])=>[[0,y,d],[w,y,0],[0,y,-d],[-w,y,0]]);
    const positions=corners.flatMap(row=>[...row[f],...row[(f+1)%4]]);
    const geom=new THREE.BufferGeometry(); geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geom.setIndex(rows.slice(1).flatMap((_,i)=>[2*i,2*i+1,2*i+3,2*i,2*i+3,2*i+2]));
    geom.computeVertexNormals(); addMesh(grip,geom,faces[f]);
  }
  return grip;
}

function shield(wrist) {
  const grip = group(wrist, -.035, -.129, .014);
  grip.rotation.set(.49, -.18, .22);
  const mount = group(grip, 0, .08, .202);
  const outline=[[0,.349],[.095,.297],[.211,.299],[.265,.243],[.241,-.033],[.171,-.193],
    [0,-.35],[-.171,-.193],[-.241,-.033],[-.265,.243],[-.211,.299],[-.095,.297]];
  plate(mount,0xbac9c9,outline,-.042,.075,.016);
  plate(mount,0x385a82,outline.map(([x,y])=>[x*.872,y*.875]),.035,.012,.006);
  for(const [x,y] of [[0,.174],[-.045,.101],[.045,.101]]) {
    plate(mount,gold,[[x,y+.048],[x+.043,y-.026],[x-.043,y-.026]],.051,.005,.001);
  }
  plate(mount,red,[[-.023,.045],[0,.071],[.022,.037],[.014,-.006],[.047,-.044],[0,-.166],[-.047,-.044],[-.008,-.006]],.051,.005,.001);
  for(const s of sides) {
    const wing=[[.018,-.035],[.172,.043],[.143,-.019],[.09,-.044],[.146,-.034],[.108,-.081],[.044,-.103]];
    plate(mount,red,wing.map(([x,y])=>[x*s,y]),.051,.005,.001);
  }
  return grip;
}

// The three bones share one continuous surface, including the elastic forearm. Bone
// weights crossfade only at the two bends, keeping the glove and boot silhouettes rigid.
function skinLimb(parent, geom, bones, weights) {
  const positions=geom.getAttribute('position'), indices=[], values=[];
  for(let i=0;i<positions.count;i++) {
    const [elbow,wrist]=weights(-positions.getY(i));
    indices.push(0,1,2,0); values.push(1-elbow,elbow-wrist,wrist,0);
  }
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices,4));
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(values,4));
  const mesh=new THREE.SkinnedMesh(geom,painted);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  parent.add(mesh);
  parent.updateWorldMatrix(true,true);
  mesh.bind(new THREE.Skeleton(bones));
}

function mirror(geom) {
  geom.scale(-1,1,1);
  const index=geom.index.array;
  for(let i=0;i<index.length;i+=3) [index[i+1],index[i+2]]=[index[i+2],index[i+1]];
}

function arm(body,s,link,skin) {
  const shoulder=group(body,s*(link ? .318 : .289),1.107-hipHeight,0,true);
  shoulder.rotation.order='YXZ';
  const elbow=group(shoulder,0,-.242,0,true);
  const wrist=group(elbow,0,-.259,0,true);
  const forearm=group(elbow,0,0,0,true);
  const palette = link ? {8:leaf,5:forest,9:0xae8151,21:leather} : {0:skin};
  const geom = referenceGeometry(link ? 'rogueArm' : 'bareArm', palette);
  geom.translate(-.212,-1.107,0).rotateZ(-Math.PI/2);
  if(s<0) mirror(geom);
  skinLimb(shoulder,geom,[shoulder,forearm,wrist], d=>[ease(.17,.29,d),ease(.454,.526,d)]);
  const prop=link ? (s===1 ? sword(wrist) : shield(wrist)) : null;
  shoulder.rotation.set(-.09, s*.05, s*(link ? .31 : .23), 'YXZ');
  elbow.rotation.x=link ? -.32 : -.41;
  return {shoulder,elbow,forearm,wrist,prop};
}

function leg(pelvis,s,link,skin) {
  const hip=group(pelvis,s*.17,0,0,true), knee=group(hip,0,-thighLength,0,true);
  const ankle=group(knee,0,-shinLength,0,true);
  if(link) {
    const geom=referenceGeometry('rogueLeg',{19:leather,0:0xd8cbb0,15:0xd8cbb0});
    const restLegHeight = thighLength + shinLength + ankleHeight;
    geom.translate(-.17,-hipHeight,0).scale(1.1,restLegHeight/hipHeight,1.04);
    if(s<0) mirror(geom);
    skinLimb(hip,geom,[hip,knee,ankle],d=>[ease(.15,.272,d),ease(.30,.408,d)]);
  } else {
    profile(hip,denim,[[-.264,.14,.136],[-.239,.15,.144],[-.065,.151,.15],[.049,.127,.12]],10);
    profile(hip,0x9fb5bc,[[-.276,.131,.127],[-.27,.15,.144],[-.22,.154,.148]],10);
    profile(knee,skin,[[-.196,.076,.08],[-.15,.092,.093],[-.056,.108,.099],[.04,.086,.091]],10);
    const foot=group(ankle); foot.rotation.y=s*.07;
    profile(foot,0x875d3e,[[-ankleHeight,.127,.186,.055],[-.111,.144,.205,.056],[-.080,.142,.201,.056]],10);
    profile(foot,skin,[[-.08,.132,.183,.054],[-.06,.135,.183,.054],[-.036,.132,.169,.046],[0,.10,.111,.019],[.032,.079,.084]],10);
    const arch = [[-.135,-.08,.064],[-.11,-.026,.088],[-.063,.003,.111],
      [0,.012,.127],[.063,.003,.111],[.11,-.026,.088],[.135,-.08,.064]];
    rings(foot, leather, arch.map(([x,y,z]) => [[x,y-.01,z+.029],[x,y-.01,z-.029],
      [x,y,z-.029],[x,y,z+.029]]));
  }
  return {hip,knee,ankle};
}

// Two-link sagittal solve keeps the soles level and the grounded foot planted through weight shifts.
function placeFoot({ hip, knee, ankle }, height, forward, lift, roll = 0) {
  const down = height - ankleHeight - lift;
  const cosine = (down * down + forward * forward - thighLength ** 2 - shinLength ** 2) / (2 * thighLength * shinLength);
  const bend = Math.acos(THREE.MathUtils.clamp(cosine, -1, 1));
  hip.rotation.x = -Math.atan2(forward, down) - Math.atan2(shinLength * Math.sin(bend), thighLength + shinLength * Math.cos(bend));
  knee.rotation.x = bend;
  ankle.rotation.x = -hip.rotation.x - bend + roll;
}

function ease(a, b, t) {
  const u = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

function envelope(t, start, peak, hold, end) {
  return ease(start, peak, t) * (1 - ease(hold, end, t));
}

// The arm bones point down at rest. A quarter turn aims their local -Y along fighter +Z.
const forwardPunch = new THREE.Quaternion().setFromAxisAngle(vec(1,0,0), -Math.PI/2);
const straightElbow = new THREE.Quaternion();

function piratePunch(rig, t, charged) {
  const { body, head, pelvis, arms } = rig;
  const [strike, guard] = arms;
  const load = charged ? envelope(t, 0, .28, .46, .57) : envelope(t, 0, .16, .19, .33);
  const hit = charged ? envelope(t, .46, .60, .68, .93) : envelope(t, .19, .34, .39, .72);
  const recoil = charged ? envelope(t, .70, .83, .85, 1) : envelope(t, .48, .68, .71, 1);
  const tremble = charged ? Math.sin(TAU * 8 * t) * load * .026 : 0;
  // Settle the punching shoulder before the rubber arm extends. Keep the same
  // shoulder position until it retracts so the fist returns along its outgoing line.
  const coil = charged ? envelope(t, 0, .28, .34, .46) : load;
  const drive = charged ? envelope(t, .34, .46, .93, 1) : hit;
  pelvis.position.y -= .078 * coil + .040 * drive;
  body.rotation.set(-.13 * coil + .16 * drive, -.64 * coil + .38 * drive, -.12 * coil + .10 * drive);
  head.rotation.y = -.67 * body.rotation.y;
  head.rotation.z = -.08 * hit;
  strike.shoulder.rotation.x += .89 * load - 1.40 * hit + .10 * recoil;
  strike.shoulder.rotation.y += -.39 * load - .90 * hit;
  strike.shoulder.rotation.z -= .35 * load + .14 * hit + tremble;
  strike.elbow.rotation.x += -1.39 * load + .41 * hit - .48 * recoil;
  if (charged) {
    const localAim = body.quaternion.clone().invert().multiply(forwardPunch);
    strike.shoulder.quaternion.slerp(localAim, drive);
    strike.elbow.quaternion.slerp(straightElbow, drive);
  }
  const extension = 1 + (charged ? 7.8 : 3.0) * hit;
  strike.forearm.scale.set(1 - .20 * hit, extension, 1 - .20 * hit);
  strike.wrist.position.y *= extension;
  strike.wrist.scale.setScalar(1 + (charged ? .55 : .22) * hit + .14 * load);
  strike.wrist.rotation.y = -.92 * hit;
  guard.shoulder.rotation.x -= .67 * load - .39 * hit;
  guard.shoulder.rotation.z += .22 * hit;
  guard.elbow.rotation.x -= .80 * load + .72 * hit;
  placeFoot(rig.legs[0], pelvis.position.y, -.065 * load + .085 * hit, 0);
  placeFoot(rig.legs[1], pelvis.position.y, .060 * load - .085 * hit, 0);
}

function swordAction(rig, t, parry) {
  const { body, head, pelvis, arms } = rig;
  const [guard, blade] = arms;
  const load = envelope(t, 0, .22, .29, .49);
  const hit = parry ? envelope(t, .22, .42, .56, .83) : envelope(t, .29, .50, .56, .92);
  const follow = envelope(t, .47, .68, .74, 1);
  pelvis.position.y -= .045 * load + .063 * hit;
  if (parry) {
    body.rotation.y = .30 * load - .45 * hit + .11 * follow;
    body.rotation.x = -.06 * load + .12 * hit;
    guard.shoulder.rotation.x -= .40 * load + .99 * hit;
    guard.shoulder.rotation.y += .28 * load + .82 * hit - .22 * follow;
    guard.shoulder.rotation.z += .12 * hit - .42 * follow;
    guard.elbow.rotation.x -= .80 * load + .32 * hit + .22 * follow;
    // Counter-rotate the forearm's lift so the enamel face stays presented to the opponent.
    guard.prop.rotation.x += 1.01 * load + 1.22 * hit + .22 * follow;
    guard.prop.rotation.y -= .30 * hit;
    guard.prop.rotation.z += .17 * hit - .20 * follow;
    blade.shoulder.rotation.z += .20 * load + .18 * hit;
    blade.elbow.rotation.x -= .28 * hit;
  } else {
    body.rotation.set(-.08 * load + .13 * hit, .57 * load - .75 * hit, -.08 * load + .12 * hit);
    blade.shoulder.rotation.x -= 1.5 * load + 1.00 * hit;
    blade.shoulder.rotation.z += .80 * load - .72 * hit;
    blade.shoulder.rotation.y += .48 * load - .66 * hit;
    blade.elbow.rotation.x -= .79 * load - .26 * hit;
    // Guide the blade through the open space ahead of the figure during the cross-body cut.
    const { frame, goal, direction, up } = rig.bladeAim;
    const cut = ease(.30, .52, t);
    direction.set(.86 - 1.68 * cut, .61 - .62 * cut, -.06 + .76 * Math.sin(Math.PI * cut) + .64 * cut).normalize();
    frame.copy(body.quaternion).multiply(blade.shoulder.quaternion).multiply(blade.elbow.quaternion).multiply(blade.wrist.quaternion);
    goal.setFromUnitVectors(up, direction).premultiply(frame.invert());
    blade.prop.quaternion.slerp(goal, envelope(t, 0, .21, .63, 1));
    guard.shoulder.rotation.x -= .33 * load - .14 * hit;
    guard.elbow.rotation.x -= .34 * load + .15 * hit;
    guard.prop.rotation.x += .50 * load;
  }
  head.rotation.y = -.65 * body.rotation.y;
  placeFoot(rig.legs[0], pelvis.position.y, .092 * hit, 0);
  placeFoot(rig.legs[1], pelvis.position.y, -.072 * hit, 0);
}

function locomotion(rig, action, t) {
  const { motion, pelvis, body, head, arms, legs } = rig;
  const wave = Math.sin(TAU * t), breath = 1 - Math.cos(TAU * t);
  if (action === 'idle') {
    pelvis.position.y -= .007 * breath;
    body.rotation.set(-.018 * breath, .043 * wave, .012 * wave);
    head.rotation.set(.014 * breath, -.063 * wave, -.015 * wave);
    sides.forEach((s, i) => {
      arms[i].shoulder.rotation.x += s * .052 * wave;
      arms[i].elbow.rotation.x -= .024 * breath;
      placeFoot(legs[i], pelvis.position.y, 0, 0);
    });
  } else if (action === 'walk') {
    const phase = TAU * t;
    pelvis.position.y += .013 * Math.cos(phase * 2);
    pelvis.position.x = .030 * wave;
    body.rotation.set(.045, -.13 * wave, -.037 * wave);
    head.rotation.set(-.032, .11 * wave, .024 * wave);
    sides.forEach((s, i) => {
      const swing = s * wave, lift = Math.max(0, s * Math.cos(phase)) ** 2;
      placeFoot(legs[i], pelvis.position.y, .132 * swing, .105 * lift);
      arms[i].shoulder.rotation.x += .52 * swing;
      arms[i].elbow.rotation.x -= .17 * Math.max(0, -swing);
    });
  } else if (action === 'jump') {
    const crouch = envelope(t, 0, .14, .16, .27) + .74 * envelope(t, .77, .85, .86, 1);
    const u = THREE.MathUtils.clamp((t - .20) / .60, 0, 1), air = 4 * u * (1 - u);
    motion.position.y = .59 * air;
    pelvis.position.y -= .15 * crouch;
    body.rotation.x = .22 * crouch - .09 * air;
    head.rotation.x = -.15 * crouch - .05 * air;
    sides.forEach((s, i) => {
      placeFoot(legs[i], pelvis.position.y, (.035 + .046 * s) * air, (.10 + .032 * s) * air, .21 * air);
      const shieldArm = s < 0 && arms[i].prop;
      arms[i].shoulder.rotation.x += (shieldArm ? 0 : .55) * crouch - .79 * air;
      arms[i].shoulder.rotation.z += s * .62 * air;
      arms[i].elbow.rotation.x -= .20 * air;
    });
  }
}

function buildHero(link) {
  const root = new THREE.Group();
  const name = link ? 'Link' : 'Luffy', skin = link ? 0xf2bc95 : 0xeeb08a;
  root.name = name;
  root.userData.geometryCredit = kaykitCredit;
  const animated = [];
  function joint(node, label) {
    node.name = `${name}_${label}`;
    animated.push(node);
    return node;
  }
  const motion = joint(group(root), 'Motion');
  const pelvis = joint(group(motion, 0, hipHeight, 0), 'Hips');
  const body = joint(group(pelvis), 'Chest');
  const head = joint(group(body, 0, neckHeight - hipHeight, 0), 'Head');
  clothes(body, link, skin);
  const poseCap=heroHead(head, link, skin);
  const arms = [], legs = [];
  for (const s of sides) {
    const side = s === 1 ? 'Left' : 'Right';
    const upper = arm(body, s, link, skin), lower = leg(pelvis, s, link, skin);
    for (const [label, node] of Object.entries({ ...upper, ...lower })) {
      if (node) joint(node, `${side}_${label}`);
    }
    placeFoot(lower, hipHeight, 0, 0);
    arms.push(upper);
    legs.push(lower);
  }
  const rig = { motion, pelvis, body, head, arms, legs };
  if (link) rig.bladeAim = { frame: new THREE.Quaternion(), goal: new THREE.Quaternion(), direction: vec(0, 0, 0), up: vec(0, 1, 0) };
  const rest = animated.map(node => ({ node, p: node.position.clone(), q: node.quaternion.clone(), s: node.scale.clone() }));
  function pose(action, t) {
    for (const { node, p, q, s } of rest) {
      node.position.copy(p);
      node.quaternion.copy(q);
      node.scale.copy(s);
    }
    const phase = THREE.MathUtils.clamp(t, 0, 1);
    poseCap?.(action,phase);
    if (phase === 0 || phase === 1) {
      if (action === 'walk') locomotion(rig, action, 0);
      return;
    }
    if (action === 'attack' || action === 'skill') {
      if (link) swordAction(rig, phase, action === 'skill');
      else piratePunch(rig, phase, action === 'skill');
    } else locomotion(rig, action, phase);
  }
  return { root, pose, poseCap };
}

export function buildLink() { return buildHero(true); }
export function buildLuffy() { return buildHero(false); }
