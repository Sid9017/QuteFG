import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene, Vector3} from 'three';
import {createContactParticles} from './src/arena-contact-particles.js';
import {createFight} from './src/arena-fight.js';
import {createImpact} from './src/arena-impact.js';

for (const blocked of [false,true]) test(`${blocked?'guard':'hit'} shards are local, translucent and short-lived`, () => {
  const scene = new Scene();
  const depth = .32, origin = new Vector3(0,1,depth);
  const fx = createContactParticles(scene, depth);
  fx.spawn({x:0,y:1,dir:1,blocked,serial:1}, [1,0], 1.2);
  const parts = scene.children[0].children[0].children;
  assert.ok(fx.count > 0);
  for (let i=0;i<11;i++) {
    for (const p of parts.filter(p=>p.visible)) {
      assert.ok(p.position.distanceTo(origin) + p.scale.y < .5);
      assert.ok(p.material.transparent);
      assert.ok(p.material.depthTest);
      assert.equal(p.material.depthWrite,false);
      assert.ok(p.material.uniforms.alpha.value < 1);
      if (blocked) assert.ok(p.position.x <= origin.x);
    }
    fx.tick();
  }
  assert.equal(fx.count,0);
  assert.equal(scene.children[0].children.length,0);
});

test('live contact starts particles, and the comparison preset clears them',()=>{
  const fx = createImpact(new Scene());
  const fight = createFight();
  for (let i=0;i<100&&!fight.state.effect;i++) {fight.tick(); fx.tick(fight.state);}
  assert.equal(fight.state.effect?.blocked,true);
  assert.equal(fight.state.stop,5);
  assert.ok(fx.particleCount>0);
  fx.select('off');
  assert.equal(fx.particleCount,0);
  for (let i=0;i<100;i++) {fight.tick(); fx.tick(fight.state);}
  assert.equal(fx.particleCount,0);
});
