import {makeThunderbolt} from './thunderbolt.js';
import * as THREE from 'three';

const TAU = 2 * Math.PI;
const HIDDEN = 0.0001;
const up = new THREE.Vector3(0, 1, 0);
// Clockwise from the front as seen from below. The long front edge gives
// faces, knuckles and boot toes a single plane on which to catch the light.
const block = [[-0.65, 1], [0.65, 1], [1, 0.52], [1, -0.52],
  [0.65, -1], [-0.65, -1], [-1, -0.52], [-1, 0.52]];
const diamond = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const hex = Array.from({ length: 6 }, (_, i) => {
  const a = TAU * (i + 0.5) / 6;
  return [Math.sin(a), Math.cos(a)];
});

function paint(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 });
}

function joint(parent, name, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

function mesh(parent, geometry, material) {
  const node = new THREE.Mesh(geometry, material);
  node.castShadow = true;
  node.receiveShadow = true;
  parent.add(node);
  return node;
}

// Sections are [height, half-width, half-depth, offset X, offset Z]. Each
// triangle owns its vertices so the exported NORMAL accessor carries the cuts.
function carve(parent, material, sections, outline = block, bands = []) {
  const positions = [], groups = [];
  const rings = sections.map(([y, w, d, x = 0, z = 0]) =>
    outline.map(([u, v]) => [x + u * w, y, z + v * d]));
  function triangle(a, b, c, slot) {
    const offset = positions.length / 3;
    positions.push(...a, ...b, ...c);
    if (Array.isArray(material)) {
      const last = groups[groups.length - 1];
      if (last && last.slot === slot) last.count += 3;
      else groups.push({ offset, count: 3, slot });
    }
  }
  for (let row = 0; row < rings.length - 1; row++) {
    const bottom = rings[row], top = rings[row + 1], slot = bands[row] ?? 0;
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      if (sections[row][1]) triangle(bottom[i], bottom[j], top[i], slot);
      if (sections[row + 1][1]) triangle(bottom[j], top[j], top[i], slot);
    }
  }
  for (const row of [0, rings.length - 1]) {
    if (!sections[row][1]) continue;
    const ring = rings[row], slot = bands[row === 0 ? 0 : row - 1] ?? 0;
    for (let i = 1; i < ring.length - 1; i++) {
      if (row === 0) triangle(ring[0], ring[i + 1], ring[i], slot);
      else triangle(ring[0], ring[i], ring[i + 1], slot);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  for (const { offset, count, slot } of groups) geometry.addGroup(offset, count, slot);
  geometry.computeVertexNormals();
  return mesh(parent, geometry, material);
}

function spike(parent, material, base, tip, radius) {
  const direction = new THREE.Vector3(...tip).sub(new THREE.Vector3(...base));
  const node = carve(parent, material, [[0, radius, radius], [direction.length(), 0, 0]], hex);
  node.position.set(...base);
  node.quaternion.setFromUnitVectors(up, direction.normalize());
  return node;
}

function cutout(parent, material, points, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geometry.translate(0, 0, -depth / 2);
  return mesh(parent, geometry, material);
}

function eyeMark(eye, ink, w, h) {
  cutout(eye, ink, [[-w, h * 0.65], [-w * 0.65, h], [w, h], [w, -h * 0.65],
    [w * 0.65, -h], [-w, -h]], 0.009);
}

function pulse(t, start, peak, end) {
  if (t <= start || t >= end) return 0;
  const u = t < peak ? (t - start) / (peak - start) : (end - t) / (end - peak);
  return u * u * (3 - 2 * u);
}

function restPose(nodes) {
  const rest = nodes.map(n => [n, n.position.clone(), n.quaternion.clone(), n.scale.clone()]);
  return () => {
    for (const [node, p, q, s] of rest) {
      node.position.copy(p);
      node.quaternion.copy(q);
      node.scale.copy(s);
    }
  };
}

export function buildPikachu() {
  const gold = paint(0xf6c339), ink = paint(0x352d32), red = paint(0xd94837);
  const brown = paint(0x98562e), spark = paint(0xffed94);
  spark.emissive.setHex(0xffcc43);
  spark.emissiveIntensity = 0.4;
  const root = new THREE.Group();
  root.name = 'Pikachu';
  const rig = joint(root, 'PikaMotion'), body = joint(rig, 'PikaBody', 0, 0.24);
  carve(body, gold, [[-0.1, 0.28, 0.21], [0.06, 0.39, 0.30],
    [0.30, 0.38, 0.30], [0.54, 0.28, 0.235, 0, 0.012]]);
  for (const y of [0.125, 0.245]) {
    const stripe = cutout(body, brown, [[-0.23, 0.029], [0.23, 0.029], [0.17, -0.008],
      [0.035, -0.015], [-0.075, -0.048], [-0.045, -0.015], [-0.18, -0.015]], 0.005);
    stripe.position.set(0, y, -0.30);
  }
  const tail = joint(body, 'PikaLightningTail', 0.12, 0.035, -0.235);
  tail.rotation.y = 0.4;
  cutout(tail, brown, [[-0.04, 0.02], [0.025, -0.05], [0.30, 0.14], [0.22, 0.23]], 0.09);
  cutout(tail, gold, [[0.19, 0.18], [0.28, 0.105], [0.49, 0.28], [0.39, 0.39],
    [0.79, 0.57], [0.67, 0.86], [0.19, 0.55], [0.305, 0.385], [0.145, 0.30], [0.23, 0.24]], 0.105);
  const head = joint(body, 'PikaHead', 0, 0.745, 0.045);
  carve(head, gold, [[-0.32, 0.31, 0.21], [-0.20, 0.48, 0.315],
    [-0.065, 0.49, 0.345], [0.15, 0.42, 0.335], [0.275, 0.32, 0.255]]);
  const ears = [], arms = [], feet = [], eyes = [], arcs = [], bolts = [];
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'L' : 'R';
    const ear = joint(head, `PikaEar${side}`, s * 0.26, 0.215, -0.06);
    ear.rotation.z = -s * (s < 0 ? 0.60 : 0.34);
    ear.rotation.x = s < 0 ? -0.17 : 0.04;
    carve(ear, [gold, ink], [[0, 0.082, 0.058], [0.17, 0.119, 0.083],
      [0.37, 0.09, 0.065, s * 0.026], [0.60, 0, 0, s * 0.09, -0.025]], diamond, [0, 0, 1]);
    ears.push(ear);
    const eye = joint(head, `PikaEye${side}`, s * 0.203, 0.028, 0.342);
    eye.rotation.x = -0.047;
    eyeMark(eye, ink, 0.034, 0.047);
    eyes.push(eye);
    // Lay each red patch along the clipped corner of the cheek.
    const cheek = cutout(head, red, [[-0.085, 0.022], [-0.047, 0.069], [0.05, 0.066],
      [0.089, 0.015], [0.07, -0.046], [-0.003, -0.068], [-0.076, -0.041]], 0.012);
    cheek.position.set(s * 0.396, -0.12, 0.268);
    cheek.rotation.set(0.20, s * 0.75, 0, 'YXZ');
    const arm = joint(body, `PikaPaw${side}`, s * 0.30, 0.465, 0.09);
    arm.rotation.set(-0.46, 0, s * 0.38);
    carve(arm, gold, [[-0.30, 0.077, 0.070, 0, 0.047], [-0.24, 0.105, 0.10, 0, 0.039],
      [-0.11, 0.086, 0.095], [0.035, 0.101, 0.094]]);
    arms.push(arm);
    const foot = joint(rig, `PikaFoot${side}`, s * 0.217, 0, 0.015);
    foot.rotation.y = s * 0.16;
    carve(foot, gold, [[0, 0.15, 0.19, 0, 0.055], [0.087, 0.15, 0.20, 0, 0.065],
      [0.15, 0.135, 0.142, 0, 0.013], [0.28, 0.12, 0.112, 0, -0.039]]);
    feet.push(foot);
    const arc = joint(head, `PikaDischarge${side}`, s * 0.445, -0.12, 0.23);
    cutout(arc, spark, [[0, 0], [s * 0.13, 0.10], [s * 0.136, 0.042], [s * 0.28, 0.14],
      [s * 0.102, -0.033], [s * 0.092, 0.025]], 0.018);
    arc.scale.setScalar(HIDDEN);
    arcs.push(arc);
    const bolt = joint(head, `Thunderbolt${side}`, s * 0.40, -0.12, 0.28);
    const effect = makeThunderbolt(s);
    bolt.add(effect.root);
    bolt.scale.setScalar(HIDDEN);
    bolts.push({bolt, effect});
  }
  cutout(head, ink, [[-0.038, 0.014], [0.038, 0.014], [0, -0.022]], 0.012)
    .position.set(0, -0.067, 0.346);
  const reset = restPose([rig, body, head, tail, ...ears, ...arms, ...feet, ...eyes, ...arcs, ...bolts.map(({bolt}) => bolt)]);
  function pose(action, t) {
    reset();
    for (const {effect} of bolts) effect.sample(0, 0, 0);
    if (t <= 0 || t >= 1) return;
    const wave = Math.sin(TAU * t), bounce = wave * wave;
    if (action === 'idle') {
      body.scale.y += 0.027 * bounce;
      head.rotation.z = 0.045 * wave;
      tail.rotation.z += 0.09 * wave;
      ears[1].rotation.x += 0.2 * pulse(t, 0.55, 0.65, 0.77);
      const blink = 1 - 0.92 * pulse(t, 0.70, 0.746, 0.80);
      for (const eye of eyes) eye.scale.y = blink;
    } else if (action === 'walk') {
      body.position.y += 0.082 * bounce;
      head.rotation.z = 0.073 * wave;
      tail.rotation.z += 0.16 * wave;
      for (let i = 0; i < 2; i++) {
        const step = i ? wave : -wave;
        feet[i].position.y += 0.145 * Math.max(0, step);
        feet[i].position.z += 0.14 * step;
        feet[i].rotation.x -= 0.27 * Math.max(0, step);
        arms[i].rotation.x += 0.47 * step;
        ears[i].rotation.x -= 0.16 * bounce;
      }
    } else if (action === 'jump') {
      const prep = pulse(t, 0, 0.14, 0.25), air = pulse(t, 0.18, 0.5, 0.81);
      const land = pulse(t, 0.76, 0.85, 1);
      rig.position.y = 0.78 * air;
      rig.scale.y += 0.09 * air - 0.19 * (prep + land);
      head.rotation.x = -0.17 * air;
      tail.rotation.z -= 0.32 * air;
      for (let i = 0; i < 2; i++) {
        arms[i].rotation.z += (i ? 1 : -1) * 0.97 * air;
        feet[i].rotation.x += 0.49 * air;
        ears[i].rotation.x -= 0.43 * air;
      }
    } else if (action === 'attack') {
      const wind = pulse(t, 0, 0.25, 0.43), hit = pulse(t, 0.28, 0.47, 0.82);
      const recoil = pulse(t, 0.65, 0.81, 1);
      body.rotation.y = -0.62 * wind + 0.88 * hit - 0.14 * recoil;
      rig.position.z = -0.1 * wind + 0.34 * hit;
      arms[0].rotation.x -= 1.25 * hit;
      arms[0].rotation.z += 0.35 * hit;
      arms[1].rotation.x += 0.42 * hit;
      head.rotation.y = -body.rotation.y * 0.56;
      tail.rotation.z -= 0.41 * hit;
    } else if (action === 'skill') {
      const charge = pulse(t, 0, 0.30, 0.46);
      const release = THREE.MathUtils.smoothstep(t, 0.31, 0.43)
        * (1 - THREE.MathUtils.smoothstep(t, 0.72, 0.91));
      body.position.y -= 0.07 * charge;
      body.scale.y -= 0.13 * charge;
      body.rotation.x = 0.16 * charge - 0.17 * release;
      head.rotation.x = -0.08 * charge + 0.13 * release;
      tail.rotation.z -= 0.40 * charge + 0.18 * release;
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1;
        ears[i].rotation.z += side * (0.43 * charge - 0.24 * release);
        arms[i].rotation.z += side * (0.23 * charge + 0.8 * release);
        arcs[i].scale.setScalar(HIDDEN + charge + 0.8 * release);
        const {bolt, effect} = bolts[i];
        const impact = pulse(t, 0.42, 0.52, 0.76);
        const after = pulse(t, 0.46, 0.67, 0.94);
        bolt.scale.setScalar(1);
        effect.sample(release, impact, after);
      }
    }
  }
  return { root, pose };
}

function makeShell(body, green, ivory) {
  // Build the shield in its own XY plane, with a pale edge running all the
  // way around the same hull. Five large spikes break its back silhouette.
  const shell = joint(body, 'BowserShell', 0, 0.72, -0.27);
  const perimeter = Array.from({ length: 10 }, (_, i) => {
    const a = TAU * (i + 0.5) / 10;
    return [Math.sin(a), Math.cos(a)];
  });
  const dome = carve(shell, [green, ivory], [[-0.13, 0.71, 0.75], [-0.035, 0.90, 0.91],
    [0, 0.95, 0.96], [0.075, 0.95, 0.96], [0.34, 0.81, 0.85],
    [0.59, 0.48, 0.51], [0.68, 0.22, 0.25]], perimeter, [0, 1, 1, 0, 0, 0]);
  dome.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) {
    spike(shell, ivory, [s * 0.43, 0.60, -0.29], [s * 0.77, 1.09, -0.54], 0.185);
    spike(shell, ivory, [s * 0.73, -0.13, -0.30], [s * 1.15, -0.21, -0.64], 0.19);
  }
  spike(shell, ivory, [0, 0.08, -0.62], [0, 0.26, -1.12], 0.20);
}

export function buildBowser() {
  const ochre = paint(0xdd9c38), green = paint(0x447d45), shell = paint(0x376c49);
  const sand = paint(0xf2cb84), ivory = paint(0xf9e5b6), mane = paint(0xc44a2d);
  const iron = paint(0x3c3840), ink = paint(0x302b2e), shock = paint(0xe8b96c);
  const root = new THREE.Group();
  root.name = 'Bowser';
  const rig = joint(root, 'BowserMotion'), body = joint(rig, 'BowserBody', 0, 0.41);
  carve(body, ochre, [[-0.15, 0.40, 0.33], [0.09, 0.54, 0.415], [0.64, 0.71, 0.47],
    [0.87, 0.70, 0.43], [1.05, 0.48, 0.34]]);
  makeShell(body, shell, ivory);
  const breast = carve(body, sand, [[-0.015, 0.26, 0.11, 0, 0.30], [0.16, 0.43, 0.14, 0, 0.35],
    [0.64, 0.53, 0.15, 0, 0.395], [0.83, 0.48, 0.13, 0, 0.40], [0.98, 0.32, 0.10, 0, 0.33]]);
  breast.name = 'BowserBreastplate';
  const tail = joint(body, 'BowserTail', 0, -0.015, -0.32);
  carve(tail, ochre, [[0, 0.19, 0.17], [0.45, 0.15, 0.12, 0.045],
    [0.91, 0, 0, 0.21, 0.10]], hex).rotation.x = -1.52;
  const head = joint(body, 'BowserHead', 0, 1.245, 0.28);
  carve(head, green, [[-0.24, 0.37, 0.25], [-0.09, 0.49, 0.365],
    [0.19, 0.51, 0.36], [0.34, 0.40, 0.28], [0.39, 0.25, 0.205]]);
  const jaw = joint(head, 'BowserJaw', 0, -0.17, 0.17);
  carve(jaw, [sand, ink], [[-0.14, 0.29, 0.18, 0, 0.11], [-0.075, 0.40, 0.23, 0, 0.13],
    [-0.02, 0.40, 0.235, 0, 0.14], [0.034, 0.38, 0.216, 0, 0.14]], block, [0, 0, 1]);
  const snout = carve(head, sand, [[-0.182, 0.36, 0.18, 0, 0.377], [-0.116, 0.455, 0.215, 0, 0.37],
    [0.018, 0.465, 0.218, 0, 0.36], [0.095, 0.37, 0.17, 0, 0.31]]);
  snout.name = 'BowserMuzzle';
  const arms = [], hands = [], feet = [], eyes = [];
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'L' : 'R';
    spike(head, ivory, [s * 0.32, -0.115, 0.525], [s * 0.325, -0.256, 0.54], 0.056);
    const eye = joint(head, `BowserEye${side}`, s * 0.225, 0.16, 0.366);
    eye.rotation.z = s * 0.12;
    eyeMark(eye, ink, 0.044, 0.051);
    eyes.push(eye);
    const brow = cutout(head, mane, [[s * 0.069, 0.205], [s * 0.31, 0.306],
      [s * 0.425, 0.30], [s * 0.32, 0.226], [s * 0.09, 0.17]], 0.092);
    brow.position.z = 0.333;
    const horn = carve(head, ivory, [[0, 0.13, 0.115], [0.16, 0.111, 0.097, s * 0.09],
      [0.35, 0, 0, s * 0.125, -0.08]], hex);
    horn.position.set(s * 0.417, 0.185, -0.06);
    const arm = joint(body, `BowserArm${side}`, s * 0.588, 0.88, 0.11);
    arm.rotation.set(-0.30, s * 0.10, s * 0.30);
    carve(arm, ochre, [[-0.41, 0.17, 0.18], [-0.24, 0.219, 0.22],
      [-0.01, 0.253, 0.245], [0.14, 0.182, 0.187]]);
    const hand = joint(arm, `BowserForearm${side}`, 0, -0.34, 0.015);
    hand.rotation.x = -0.46;
    carve(hand, [ochre, iron], [[-0.475, 0.19, 0.16, 0, 0.066], [-0.412, 0.25, 0.207, 0, 0.06],
      [-0.251, 0.25, 0.21, 0, 0.04], [-0.191, 0.188, 0.17, 0, 0.018],
      [-0.18, 0.206, 0.187], [-0.048, 0.208, 0.195], [0.055, 0.156, 0.16]], block, [0, 0, 0, 1, 1, 0]);
    const thumb = carve(hand, ochre, [[-0.07, 0.073, 0.072], [0, 0.087, 0.084], [0.09, 0.067, 0.065]]);
    thumb.position.set(-s * 0.173, -0.294, 0.185);
    thumb.rotation.z = -s * 0.35;
    arms.push(arm);
    hands.push(hand);
    const foot = joint(rig, `BowserFoot${side}`, s * 0.39, 0, 0.034);
    foot.rotation.y = s * 0.21;
    carve(foot, ochre, [[0, 0.238, 0.25, 0, 0.035], [0.12, 0.255, 0.26, 0, 0.043],
      [0.21, 0.223, 0.19, 0, 0.005], [0.38, 0.231, 0.20, 0, -0.01], [0.53, 0.20, 0.18, -s * 0.025, -0.046]]);
    for (const x of [-0.122, 0.122]) {
      spike(foot, ivory, [x, 0.09, 0.265], [x * 1.15, 0.038, 0.393], 0.066);
    }
    feet.push(foot);
  }
  // The mane is one flame cut in profile, swept over the skull and nape.
  const crest = cutout(head, mane, [[-0.22, 0.325], [-0.14, 0.49], [0.09, 0.635], [0.07, 0.50],
    [0.35, 0.56], [0.22, 0.38], [0.48, 0.36], [0.33, 0.17], [0.42, 0.035], [0.235, -0.07], [-0.05, 0.27]], 0.19);
  crest.rotation.y = Math.PI / 2;
  const impact = joint(root, 'BowserImpact', 0, 0.008, 0);
  const groundRing = mesh(impact, new THREE.RingGeometry(0.90, 1, 10), shock);
  groundRing.rotation.x = -Math.PI / 2;
  impact.scale.setScalar(HIDDEN);
  const reset = restPose([rig, body, head, jaw, tail, impact, ...arms, ...hands, ...feet, ...eyes]);
  function pose(action, t) {
    reset();
    if (t <= 0 || t >= 1) return;
    const wave = Math.sin(TAU * t), bounce = wave * wave;
    if (action === 'idle') {
      body.scale.set(1 + 0.016 * bounce, 1 + 0.015 * bounce, 1 + 0.026 * bounce);
      head.rotation.y = 0.054 * wave;
      jaw.rotation.x = 0.052 * bounce;
      tail.rotation.y = 0.102 * wave;
      for (const eye of eyes) eye.scale.y = 1 - 0.88 * pulse(t, 0.53, 0.58, 0.64);
    } else if (action === 'walk') {
      body.position.x = 0.089 * wave;
      body.position.y += 0.047 * bounce;
      body.rotation.z = -0.061 * wave;
      body.rotation.y = 0.127 * wave;
      head.rotation.y = -0.078 * wave;
      tail.rotation.y = -0.24 * wave;
      for (let i = 0; i < 2; i++) {
        const step = i ? -wave : wave;
        feet[i].position.y += 0.103 * Math.max(step, 0);
        feet[i].position.z += 0.159 * step;
        feet[i].rotation.x -= 0.15 * Math.max(step, 0);
        arms[i].rotation.x += 0.37 * step;
      }
    } else if (action === 'attack') {
      const wind = pulse(t, 0, 0.22, 0.39), rake = pulse(t, 0.25, 0.42, 0.67);
      const backhand = pulse(t, 0.5, 0.69, 1);
      body.rotation.y = -0.52 * wind + 0.62 * rake - 0.66 * backhand;
      rig.position.z = -0.08 * wind + 0.29 * rake + 0.21 * backhand;
      head.rotation.y = -body.rotation.y * 0.57;
      arms[0].rotation.z -= 0.98 * wind - 0.87 * rake;
      arms[0].rotation.x -= 0.47 * wind + 1.12 * rake;
      hands[0].rotation.z += 0.53 * rake;
      arms[1].rotation.z += 0.69 * rake - 0.94 * backhand;
      arms[1].rotation.x -= 0.44 * rake + 1.36 * backhand;
      hands[1].rotation.z -= 0.58 * backhand;
      jaw.rotation.x = 0.29 * (rake + backhand);
    } else if (action === 'jump' || action === 'skill') {
      const slam = action === 'skill';
      const prep = pulse(t, 0, 0.22, 0.36), air = pulse(t, 0.26, 0.53, 0.74);
      const drop = pulse(t, 0.54, 0.68, 0.77), land = pulse(t, 0.69, 0.765, 1);
      rig.position.y = (slam ? 0.98 : 0.62) * air;
      rig.position.z = (slam ? 0.32 : 0.11) * (air + 0.55 * land);
      rig.scale.set(1 + 0.1 * (prep + land), 1 - 0.2 * prep - (slam ? 0.29 : 0.18) * land, 1 + 0.09 * land);
      body.rotation.x = 0.17 * prep - 0.24 * air + (slam ? 0.43 : 0.18) * drop + 0.12 * land;
      head.rotation.x = -0.18 * prep - 0.13 * drop;
      jaw.rotation.x = 0.25 * air + 0.17 * land;
      tail.rotation.x = -0.26 * air;
      for (let i = 0; i < 2; i++) {
        arms[i].rotation.z += (i ? 1 : -1) * ((slam ? 1.83 : 0.91) * air + 0.35 * land);
        arms[i].rotation.x -= (slam ? 1.03 : 0.39) * (air + drop);
        hands[i].rotation.x -= 0.45 * air;
        feet[i].position.y += 0.13 * air;
        feet[i].rotation.x += 0.39 * air;
      }
      if (slam) {
        const ring = pulse(t, 0.72, 0.83, 0.98);
        const expansion = THREE.MathUtils.smoothstep(t, 0.72, 0.97);
        impact.scale.set(HIDDEN + ring * (0.95 + expansion), HIDDEN + ring, HIDDEN + ring * (0.95 + expansion));
      }
    }
  }
  return { root, pose };
}
