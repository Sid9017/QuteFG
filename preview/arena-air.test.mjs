import test from 'node:test';
import assert from 'node:assert/strict';
import {createFight,poseFrame} from './src/arena-fight.js';
import {duration,jumpHeight,touchdown} from './src/arena-timing.js';
const input=(keys=[],direction=0)=>({pressed:new Set(keys),direction,guard:false});

for(const [key,move] of [['light','airLight'],['heavy','airHeavy']]){
  test(`jump then ${key} uses the same flight path and lands on time`,()=>{
    const f=createFight(),p=f.state.players[0];
    f.tick(input(['jump']));
    let high=0;
    for(let i=1;i<=duration.jump;i++){
      const keys=i===10?[key]:i===14?['jump',key]:[];
      f.tick(input(keys));
      if(i===10){assert.equal(p.action,move);assert.equal(p.frame,0);}
      if(i===14){assert.equal(p.action,move);assert.equal(p.frame,4);}
      const lift=poseFrame(p)[2];
      assert.equal(lift,jumpHeight('luffy',i));high=Math.max(high,lift);
      if(i===touchdown){assert.equal(lift,0);assert.notEqual(p.action,move);}
    }
    assert.ok(high>1.7);assert.equal(p.flight,-1);assert.equal(p.action,'idle');
    f.tick(input([key]));assert.equal(p.action,key);
  });
  test(`simultaneous X and ${key} buffers the kick until takeoff`,()=>{
    const f=createFight(),p=f.state.players[0];f.tick(input(['jump',key]));
    assert.equal(p.action,'jump');for(let i=0;i<4;i++)f.tick();
    assert.equal(p.action,move);assert.ok(poseFrame(p)[2]>0);
  });
}

test('both airborne attacks register foot contact; empty space produces no hit',()=>{
  for(const [key,move,gap,delay,direction] of [['light','airLight',1.2,30,.65],['heavy','airHeavy',2,22,0]]){
    for(const far of [false,true]){
      const f=createFight(),[p,opponent]=f.state.players;
      const distance=far?5:gap;p.x=-distance/2;opponent.x=distance/2;
      f.tick(input(['jump'],direction));let hit;
      for(let i=1;i<=50;i++){
        f.tick(input(i===delay?[key]:[],far?0:direction));
        if(f.state.effect?.move===move)hit=f.state.effect;
      }
      if(far)assert.equal(hit,undefined);
      else{assert.equal(hit?.attacker,'luffy');assert.match(hit.strike,/foot/);}
    }
  }
});
