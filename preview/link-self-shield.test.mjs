import assert from 'node:assert/strict';
import test from 'node:test';
import {Box3, Matrix4, Ray, Triangle, Vector3} from 'three';
import {buildLink, buildLuffy} from './src/heroes.js';
import {createCombatPose} from './src/arena-poses.js';

// Keep the rendered triangles, including the bevel and the skin weights at the wrist.
function surface(mesh) {
  const {position} = mesh.geometry.attributes, index = mesh.geometry.index;
  const points = Array.from({length:position.count}, () => new Vector3());
  const vertex = i => points[index ? index.getX(i) : i];
  const triangles = [];
  for (let i = 0; i < (index?.count ?? points.length); i += 3) {
    triangles.push(new Triangle(vertex(i), vertex(i + 1), vertex(i + 2)));
  }
  return {mesh, points, triangles, bounds:new Box3()};
}

function poseSurface(part, inverseMount) {
  const transform = new Matrix4().multiplyMatrices(inverseMount, part.mesh.matrixWorld);
  part.points.forEach((p,i) => part.mesh.getVertexPosition(i,p).applyMatrix4(transform));
  part.bounds.setFromPoints(part.points);
}

const ray = new Ray(), crossing = new Vector3();
function crosses(a, b, triangle) {
  ray.origin.copy(a);
  ray.direction.subVectors(b,a);
  const length = ray.direction.length();
  if (!length) return false;
  ray.direction.divideScalar(length);
  return ray.intersectTriangle(triangle.a,triangle.b,triangle.c,false,crossing) !== null &&
    crossing.distanceToSquared(a) <= length * length;
}
function cutsFace(edges, face) {
  return crosses(edges.a,edges.b,face) || crosses(edges.b,edges.c,face) || crosses(edges.c,edges.a,face);
}
const triBounds = new Box3();
function boundsOf(triangle, box) {
  return box.makeEmpty().expandByPoint(triangle.a).expandByPoint(triangle.b).expandByPoint(triangle.c);
}
function intersects(part, plate) {
  if (!part.bounds.intersectsBox(plate.bounds)) return false;
  return part.triangles.some(body => {
    boundsOf(body, triBounds);
    if (!triBounds.intersectsBox(plate.bounds)) return false;
    return plate.triangles.some((shield,i) => triBounds.intersectsBox(plate.faceBounds[i]) &&
      (cutsFace(body,shield) || cutsFace(shield,body)));
  });
}

test('Link clears his shield plate through every arena action', () => {
  const model = buildLink(), pose = createCombatPose(model,'link');
  const mount = model.root.getObjectByName('Link_Right_prop').children[0];
  const plates = mount.children.map(surface);
  const bodies = [];
  model.root.traverse(mesh => {
    if (!mesh.isMesh || mesh.parent === mount) return;
    let owner = mesh.parent;
    while (!owner.name) owner = owner.parent;
    bodies.push({...surface(mesh), label:owner.name});
  });
  model.root.updateMatrixWorld(true);
  const inverseMount = new Matrix4().copy(mount.matrixWorld).invert();
  for (const plate of plates) {
    poseSurface(plate,inverseMount);
    plate.faceBounds = plate.triangles.map(t => boundsOf(t,new Box3()));
  }
  const arm = bodies.find(part => part.label === 'Link_Right_shoulder');
  const fist = arm.points.filter((_,i) => arm.mesh.geometry.attributes.skinWeight.getZ(i) > .95);
  assert.ok(fist.length > 0);
  const back = Math.min(...plates.map(p => p.bounds.min.z));
  const failures = new Map();
  for (const action of ['idle','walk','jump','light','heavy','kick','guard','hurt','skill']) {
    for (let frame = 0; frame <= 120; frame++) {
      pose(action, frame / 120);
      model.root.updateMatrixWorld(true);
      inverseMount.copy(mount.matrixWorld).invert();
      for (const part of bodies) {
        poseSurface(part,inverseMount);
        if (plates.some(plate => intersects(part,plate))) {
          const key = `${action} ${part.label}`;
          if (!failures.has(key)) failures.set(key,[]);
          failures.get(key).push(frame);
        }
      }
      // Catch a fist wholly in front of the plate, even with no intersecting surfaces.
      assert.ok(fist.every(p => p.z < back), `${action} ${frame}/120: knuckles past shield back`);
    }
  }
  assert.deepEqual([...failures].map(([key,frames]) => `${key} at ${frames[0]}..${frames.at(-1)} / 120`), []);
});

test('Luffy’s rubber fist extends and retracts on the same shoulder-high line', () => {
  for (const arena of [false,true]) {
    const model = buildLuffy(), pose = arena ? createCombatPose(model,'luffy') : model.pose;
    const shoulder = model.root.getObjectByName('Luffy_Right_shoulder');
    const wrist = model.root.getObjectByName('Luffy_Right_wrist');
    let anchor, peak = 0, start, end, samples = 0;
    for (let i = 0; i <= 240; i++) {
      pose('skill', i/240);
      if (model.root.getObjectByName('Luffy_Right_forearm').scale.y <= 1) continue;
      const p = wrist.getWorldPosition(new Vector3());
      anchor ??= p.clone();
      assert.ok(Math.hypot(p.x - anchor.x,p.y - anchor.y) < 1e-8, 'wrist left its line');
      const delta = p.sub(shoulder.getWorldPosition(new Vector3()));
      start ??= delta.z;
      end = delta.z;
      peak = Math.max(peak,delta.z);
      assert.ok(delta.normalize().z > 1 - 1e-8, 'arm not pointing along fighter +Z');
      samples++;
    }
    assert.ok(samples > 80 && peak > 2.5 && start < .52 && end < .52, 'missing launch or return');
  }
});
