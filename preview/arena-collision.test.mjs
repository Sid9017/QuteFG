import assert from 'node:assert/strict';
import test from 'node:test';
import {createRegionSampler} from './src/arena-sample-rig.js';
import {separateBodies, resolveStrike, capsuleContact, wall} from './src/arena-collision.js';
import {createFight, poseFrame, pairs} from './src/arena-fight.js';

const sample = createRegionSampler();
const body = (id,dir,x=0) => ({id,dir,x,action:'idle',frame:0,clock:0});
const pose = (id,dir,action,t) => sample(body(id,dir),action,t);
const capsule = (ax,ay,bx,by,r) => ({ax,ay,bx,by,r,part:'test'});

function assertSeparate(a,b,pa,pb) {
  for(const left of pa.bands ?? [pa]) for(const right of pb.bands ?? [pb]) {
    if(left.bottom<right.top && right.bottom<left.top) {
      assert.ok(a.x+left.right<b.x-right.right,`${a.id}/${b.id} overlapped near height ${left.bottom}`);
    }
  }
}

test('capsules distinguish a grazing contact, a near miss, and intersecting limbs', () => {
  const shin=capsule(0,0,1,0,.1);
  assert.ok(capsuleContact(shin,capsule(1.19,0,1.19,0,.1)));
  assert.equal(capsuleContact(shin,capsule(1.21,0,1.21,0,.1)),null);
  assert.ok(capsuleContact(shin,capsule(.5,-1,.5,1,.01)));
  assert.equal(capsuleContact(shin,capsule(.5,.21,1.5,.21,.1)),null);
});

test('core silhouettes separate in the centre and at both walls for every matchup', () => {
  const ids=pairs.flat();
  for (const left of ids) for (const right of ids) {
    for (const [move,t] of [['idle',0],['walk',.21],['heavy',.45],['guard',.5],['skill',.45],['hurt',.15]]) {
      const pa=pose(left,1,move,t).push, pb=pose(right,-1,'guard',.5).push;
      for(const x of [-wall,0,wall]) {
        const a=body(left,1,x), b=body(right,-1,x);
        separateBodies(a,b,pa,pb);
        assert.ok(a.x+pa.left>=-wall-1e-8 && b.x-pb.left<=wall+1e-8);
        assertSeparate(a,b,pa,pb);
      }
    }
  }
});

test('a fist at the edge misses after a small retreat, and cannot hit during recovery',()=>{
  const a={...body('luffy',1),action:'light',frame:11};
  const b=body('link',-1);
  const ra=sample(a,...poseFrame(a)), rb=sample(b,...poseFrame(b));
  let last=null;
  for(let i=50;i<=300;i++){
    b.x=i/100;
    if(resolveStrike(a,b,ra,rb))last=b.x;
  }
  assert.ok(last>1 && last<3);
  b.x=last;assert.ok(resolveStrike(a,b,ra,rb));b.x+=.02;assert.equal(resolveStrike(a,b,ra,rb),null);
  b.x=last;a.frame=21;assert.equal(resolveStrike(a,b,ra,rb),null);
});

test('a ground slam catches planted feet and passes below all four jumping poses',()=>{
  const attacker={...body('bowser',1),action:'skill',frame:31};
  const strike=sample(attacker,...poseFrame(attacker));
  for(const id of pairs.flat()) {
    const rival=body(id,-1,1.3);
    assert.ok(resolveStrike(attacker,rival,strike,sample(rival,'idle',.5)),id);
    rival.action='jump';
    assert.equal(resolveStrike(attacker,rival,strike,sample(rival,'jump',.5)),null,id);
  }
});

test('holding forward against the corner keeps both fighters inside the stage',()=>{
  const fight=createFight();
  const input={direction:1,guard:false,pressed:new Set()};
  let reachedWall=false;
  for(let step=0;step<720;step++) {
    fight.tick(input);
    const [a,b]=fight.state.players;
    const pa=sample(a,...poseFrame(a)).push, pb=sample(b,...poseFrame(b)).push;
    assertSeparate(a,b,pa,pb);
    assert.ok(b.x-pb.left<=wall+1e-8);
    reachedWall ||= b.x-pb.left>=wall-1e-4;
  }
  assert.ok(reachedWall);
});

test('shield stays between the two silhouettes through hitstop, recoil and corner pressure',()=>{
  const fight=createFight();
  let blocked=false;
  for(let n=0;n<1040;n++){
    fight.tick(n<420?undefined:{direction:1,guard:false,pressed:new Set(n%50===0?['light']:[])});
    const [a,b]=fight.state.players;
    const ra=sample(a,...poseFrame(a)), rb=sample(b,...poseFrame(b));
    for(const plate of rb.shield.bands) for(const skin of ra.surface.bands){
      if(plate.bottom<=skin.top && skin.bottom<=plate.top) {
        assert.ok(a.x+skin.right<=b.x-plate.right,`shield overrun at tick ${n}`);
      }
    }
    if(a.shieldContact!=null){
      blocked=true;
      assert.ok(poseFrame(a)[1]<=a.shieldContact/24,`jab followed through the shield at ${n}`);
    }
  }
  assert.ok(blocked);
});

test('scripted rounds keep body separation across hits, freezes and movement',()=>{
  const fight=createFight();
  const contacts=pairs.map(()=>new Set());
  for(let n=0;n<1250;n++){
    fight.tick();const s=fight.state, [a,b]=s.players;
    const pa=sample(a,...poseFrame(a)).push, pb=sample(b,...poseFrame(b)).push;
    assertSeparate(a,b,pa,pb);
    if(s.effect)contacts[s.pair].add(`${s.effect.move}:${s.effect.blocked?'block':'hit'}`);
  }
  for(const group of contacts) for(const result of ['light:block','heavy:hit','kick:hit','skill:hit'])assert.ok(group.has(result),`missing ${result} in ${Array.from(group)}`);
});
