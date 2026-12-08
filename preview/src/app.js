import {cast,actions,durations,label} from './cast.js';
import {makeRoom} from './room.js';

function start(){
  const el=id=>document.getElementById(id);
  const room=makeRoom(el('scene'));
  const models=cast.map(f=>f.build());
  let selected=0, action='idle', elapsed=0, walkingManually=false;
  const held=new Set();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const roster=cast.map((fighter,i)=>{
    const button=document.createElement('button');button.className='fighter';button.dataset.id=fighter.id;
    button.setAttribute('aria-controls','detail');
    const img=new Image();img.alt='';models[i].pose('idle',0);img.src=room.portrait(models[i].root);
    const words=document.createElement('span');const name=document.createElement('strong'), en=document.createElement('small');name.textContent=fighter.name;en.textContent=fighter.en;words.append(name,en);button.append(img,words);
    button.onclick=()=>{
      select(i);
      if (innerWidth <= 650) el('detail').scrollIntoView({block:'start'});
    };
    el('roster').append(button);return button;
  });
  const keys=['I','W','空格','J','K'];
  const moves=actions.map((id,i)=>{
    const button=document.createElement('button');button.className='move';button.dataset.action=id;
    const word=document.createElement('span'),key=document.createElement('kbd');key.textContent=keys[i];button.append(word,key);
    button.onclick=()=>play(id);el('moves').append(button);return button;
  });
  let paused=false, inLineup=false;
  function leaveLineup(){
    if(!inLineup)return;
    inLineup=false;room.hideLineup();room.actor.add(models[selected].root);room.reset();el('lineup').textContent='四人同台';
  }
  el('lineup').onclick=()=>{
    if(inLineup){leaveLineup();play('idle');return;}
    play('idle');held.clear();room.showLineup(models);inLineup=true;el('lineup').textContent='返回单人';el('status').textContent='阵容全览';
  };
  function setPaused(value){
    if(value&&!paused&&(action==='idle'||action==='walk'))elapsed%=durations[action];
    paused=value;el('pause').textContent=value?'继续':'暂停';el('pause').setAttribute('aria-pressed',String(value));
  }
  el('pause').onclick=()=>setPaused(!paused);
  el('phase').oninput=()=>{setPaused(true);elapsed=Number(el('phase').value)/1000*durations[action];};
  function play(next,manual=false){
    leaveLineup();setPaused(false);
    action=next;elapsed=0;walkingManually=manual;
    const word=label(cast[selected],action);el('status').textContent=word;
    moves.forEach((button,i)=>button.setAttribute('aria-pressed',String(actions[i]===next)));
    models[selected].pose(action,0);
  }
  function select(index, openDetail=true){
    el('detail').hidden=!openDetail;
    leaveLineup();held.clear();room.actor.clear();room.reset();selected=index;const fighter=cast[index];
    room.actor.add(models[index].root);
    el('name').textContent=fighter.name;el('role').textContent=fighter.role;el('latin').textContent=fighter.en;el('tip').textContent=fighter.tip;
    roster.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
    moves.forEach((button,i)=>button.firstChild.textContent=label(fighter,actions[i]));play('idle');room.draw();
  }
  el('reset').onclick=()=>{held.clear();room.reset();play('idle');};
  window.addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.target.type==='range')return;
    if(e.key==='Escape'&&!el('detail').hidden){
      leaveLineup();held.clear();el('detail').hidden=true;roster[selected].focus();return;
    }
    if(e.code.startsWith('Arrow')&&!el('detail').hidden){held.add(e.code);e.preventDefault();return;}
    if(e.code==='Space' && document.activeElement?.matches('button:focus-visible'))return;
    if(e.repeat)return;const digit=Number(e.key);
    if(digit>=1&&digit<=4){select(digit-1);return;}
    const next={KeyI:'idle',KeyW:'walk',Space:'jump',KeyJ:'attack',KeyK:'skill'}[e.code];if(next){e.preventDefault();play(next);}
  });
  window.addEventListener('keyup',e=>held.delete(e.code));window.addEventListener('blur',()=>held.clear());
  select(0,false);
  let last=performance.now();
  function tick(now){
    const dt=Math.min((now-last)/1000,.065);last=now;
    if(el('detail').hidden){requestAnimationFrame(tick);return;}
    if(inLineup){
      if(!reduced.matches)models.forEach((model,i)=>model.pose('idle',(now/1800+i*.17)%1));
      room.draw();requestAnimationFrame(tick);return;
    }
    const dx=Number(held.has('ArrowRight'))-Number(held.has('ArrowLeft'));
    const dz=Number(held.has('ArrowDown'))-Number(held.has('ArrowUp'));
    if(action==='idle'||action==='walk'){
      if(dx||dz){
        if(!walkingManually)play('walk',true);
        const p=room.actor.position, speed=dt*1.45/Math.hypot(dx,dz);
        p.x+=dx*speed;p.z+=dz*speed;if(p.length()>1.22)p.setLength(1.22);
        room.actor.rotation.y=Math.atan2(dx,dz);
      }else if(walkingManually){play('idle');}
    }
    if(!paused)elapsed+=dt;
    let phase=elapsed/durations[action];
    if(!paused && phase>=1 && action!=='idle' && action!=='walk'){play('idle');phase=0;}
    phase=paused?Math.min(phase,1):phase%1;
    if(!paused)el('phase').value=Math.round(phase*1000);
    models[selected].pose(action,reduced.matches&&action==='idle'&&!paused?0:phase);
    room.draw();requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
try{start();}catch(error){const notice=document.querySelector('#error');notice.hidden=false;notice.textContent='三维预览启动失败。请使用支持 WebGL 2 的浏览器打开此文件。';console.error(error);}
