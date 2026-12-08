import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {createArenaCamera,positionArenaCamera} from './src/arena-camera.js';
import {deckHalfWidth,wall,maxFighterGap,limitRetreat} from './src/arena-layout.js';

test('camera follows only the horizontal midpoint, without turning or zooming',()=>{
  const c=createArenaCamera(), initial=c.quaternion.clone();
  for(const [a,b,x] of [[-2,2,0],[-3,3,0],[-.5,2,.75],[-.5,2,.75],[-2,.5,-.75]]){
    positionArenaCamera(c,a,b);assert.equal(c.position.x,x);assert.equal(c.position.y,3.12);
    assert.equal(c.position.z,11.65);assert.ok(initial.equals(c.quaternion));assert.equal(c.zoom,1);
  }
});
test('deck is wider than one view and both airborne fighters stay in frame at the limits',()=>{
  const c=createArenaCamera();
  const edge=new Vector3(deckHalfWidth,0,0).project(c).x;
  assert.ok(edge>1.1&&edge<1.3);
  for(let a=-wall+.25;a<wall-1.1;a+=.25){
    for(let b=a+1;b<wall-.25 && b-a<=maxFighterGap;b+=.25){
      positionArenaCamera(c,a,b);
      for(const x of [a,b])for(const y of [0,4.25]){
        const p=new Vector3(x,y,0).project(c);assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1);
      }
    }
  }
  positionArenaCamera(c,3,5);const end=c.position.x;positionArenaCamera(c,4,6);assert.equal(c.position.x,end);
  positionArenaCamera(c,-6,-4);assert.equal(c.position.x,-end);
});
test('screen-edge retreat limit does not drag the stationary opponent',()=>{
  const a={x:-4.1},b={x:4.2};limitRetreat(a,b,-3.9,4.2);
  assert.equal(b.x,4.2);assert.ok(Math.abs(b.x-a.x-maxFighterGap)<1e-9);
  a.x+=.2;const inside=a.x;limitRetreat(a,b,inside-.2,b.x);assert.equal(a.x,inside);
});
