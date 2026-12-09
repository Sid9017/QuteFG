import * as THREE from 'three';
import {cast} from './cast.js';
import {buildStage} from './arena-stage.js';
import {createArenaCamera,positionArenaCamera} from './arena-camera.js';
import {createCombatPose} from './arena-poses.js';
import {createFight, poseFrame} from './arena-fight.js';
import {createInput} from './arena-input.js';
import {electricFrame} from './arena-electric.js';
import {drawShockSkeleton} from './arena-shock.js';
import {createImpact, presets} from './arena-impact.js';

function start() {
  const canvas=document.getElementById('scene'), overlay=document.getElementById('electric');
  const ctx=overlay.getContext('2d');
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  const scene=new THREE.Scene();
  buildStage(scene);
  const camera=createArenaCamera();
  const silhouette=new THREE.MeshBasicMaterial({color:0x302037});
  const actors=Object.fromEntries(cast.map(({id,build})=>{
    const model=build(), wrapper=new THREE.Group(), meshes=[];
    wrapper.add(model.root);scene.add(wrapper);
    model.root.traverse(node=>{
      if (!node.isMesh) return;
      node.castShadow=!node.userData.effectCel;
      meshes.push([node,node.material]);
    });
    const ring=model.root.getObjectByName('BowserImpact');
    if(ring)ring.visible=false;
    return [id,{root:model.root,wrapper,meshes,pose:createCombatPose(model,id)}];
  }));
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
    camera.aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);camera.updateProjectionMatrix();
    overlay.width=canvas.width; overlay.height=canvas.height;
  }
  new ResizeObserver(resize).observe(canvas);resize();
  const fight=createFight(),input=createInput();
  const params=new URLSearchParams(location.search);
  const impact=createImpact(scene,params.get('fx'));
  let speed=params.has('pause')?0:params.has('slow')?.25:1;
  const picker=document.getElementById('fx-picker'), note=document.getElementById('fx-note'), slow=document.getElementById('fx-slow');
  for (const preset of presets) {
    const button=document.createElement('button');
    button.type='button'; button.dataset.fx=preset.id; button.innerHTML=`<kbd>${preset.key}</kbd>${preset.label}`;
    button.addEventListener('click',()=>choose(preset.id));
    picker.insertBefore(button,slow);
  }
  function choose(id) {
    impact.select(id);
    for (const button of picker.querySelectorAll('[data-fx]')) button.setAttribute('aria-pressed',String(button.dataset.fx===id));
    note.textContent=impact.preset.note;
    if (location.protocol !== 'file:') {
      const url=new URL(location.href); url.searchParams.set('fx',id); history.replaceState(null,'',url);
    }
  }
  function setSlow(on) { speed=on?.25:1; slow.setAttribute('aria-pressed',String(on)); }
  slow.addEventListener('click',()=>setSlow(speed===1));
  window.addEventListener('keydown',event=>{
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    const preset=presets.find(p=>'Digit'+p.key===event.code);
    if (preset) choose(preset.id);
    if (event.code==='KeyP') setSlow(speed===1);
  });
  choose(impact.preset.id); slow.setAttribute('aria-pressed',String(speed===.25));
  // Paused captures can step the same simulation used during normal playback.
  if(params.has('pause')) window.arenaPreview={fight,camera,impact,createFight,step(n=1){for(let i=0;i<n;i++){fight.tick(input());impact.tick(fight.state);}}};
  const showcase={'#straight':0,'#thunderbolt':1}[location.hash];
  if(showcase!==undefined){
    for(let i=0;i<1300 && !(fight.state.pair===showcase && fight.state.beat===266);i++)fight.tick();
  }
  let previous=performance.now(),debt=0,shocked=null;
  function render(now){
    const delta=Math.min((now-previous)/1000,.1);previous=now;debt+=delta*speed;
    while(debt>=1/60){fight.tick(input());impact.tick(fight.state);debt-=1/60;}
    const state=fight.state,fx=electricFrame(state),victim=fx.victim?.id;
    positionArenaCamera(camera,state.players[0].x,state.players[1].x);
    if(shocked!==victim){
      if(shocked)for(const [mesh,original] of actors[shocked].meshes)mesh.material=original;
      if(victim)for(const [mesh] of actors[victim].meshes)mesh.material=silhouette;
      shocked=victim;
    }
    for(const actor of Object.values(actors))actor.wrapper.visible=false;
    for(const fighter of state.players){
      const actor=actors[fighter.id];actor.wrapper.visible=true;
      actor.wrapper.position.x=fighter.x;actor.wrapper.rotation.y=fighter.dir*1.30;
      actor.pose(...poseFrame(fighter));
    }
    renderer.render(scene,camera);
    ctx.clearRect(0,0,overlay.width,overlay.height);
    if(victim)drawShockSkeleton(ctx,actors[victim].root,camera);
    Object.assign(canvas.dataset,{mode:state.manual?'manual':'demo',pair:String(state.pair),fx:impact.preset.id,particles:String(impact.particleCount),
      cameraX:camera.position.x.toFixed(3),actions:state.players.map(f=>f.action).join(','),positions:state.players.map(f=>f.x.toFixed(2)).join(','),
      lift:state.players.map(f=>poseFrame(f)[2].toFixed(2)).join(','),
      contact:state.effect?(state.effect.blocked?'block':'hit'):'',electric:victim?'xray':fx.phase});
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}
try{start();}catch(error){console.error(error);const message=document.createElement('p');message.textContent='打开三维擂台需要支持 WebGL 2 的浏览器。';document.body.replaceChildren(message);}
