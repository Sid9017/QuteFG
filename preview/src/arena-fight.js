import {wall,limitRetreat} from './arena-layout.js';
import {createRegionSampler} from './arena-sample-rig.js';
import {duration, jumpHeight, takeoff, touchdown, isAirKick} from './arena-timing.js';
export {duration};
import {separateBodies, shieldSpacing, resolveStrike} from './arena-collision.js';

// 60 Hz simulation. Distances are arena units and timings are game frames.
export const pairs = [['luffy','link'], ['pikachu','bowser']];
const attacks = ['light','heavy','kick','skill'];
const script = [
  [52,0,'light'], [100,1,'heavy'], [163,0,'kick'], [214,1,'jump'], [235,0,'jump'],
  [279,0,'skill'], [364,1,'skill'], [369,0,'light'], [434,0,'jump'], [460,1,'kick'],
];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const emptyInput = {pressed:new Set(),guard:false,direction:0};
function fighter(id,i){return {id,x:i?2.0:-2.0,dir:i?-1:1,action:'idle',frame:0,
  flight:-1,usedAirKick:false,clock:0,spent:false,age:0,shift:0,guard:false,stepping:false};}
function act(f,action){f.action=action;f.frame=0;f.spent=false;f.shieldContact=null;f.age=0;
  if(action==='jump'){f.flight=0;f.usedAirKick=false;}
}
function ready(f){return ['idle','walk','guard'].includes(f.action);}
function phase(f){return duration[f.action]?Math.min(1,f.frame/duration[f.action]):(f.clock%48)/48;}
export function poseFrame(f){
  const lift=jumpHeight(f.id,f.flight??-1);
  if(f.shieldContact != null){
    const elapsed = f.frame - f.shieldContact;
    const rewind = Math.max(0, Math.round(f.shieldContact - elapsed * 1.5));
    return [f.action, rewind / duration[f.action],lift];
  }
  return [f.action, f.action==='guard'?.5:phase(f),lift];
}
export function createFight(){
  const sampleRegions=createRegionSampler();
  const regions=f=>sampleRegions(f,...poseFrame(f));
  const state={pair:0,players:pairs[0].map(fighter),beat:0,stop:0,effect:null,manual:0,serial:0};
  function reset(pair){state.pair=pair;state.players=pairs[pair].map(fighter);state.beat=0;state.stop=0;state.effect=null;}
  function travel(f,axis){
    f.x=clamp(f.x+axis*.047,-wall,wall); f.action=axis?'walk':'idle';f.stepping=!!axis;
  }
  function drive(f,other,control){
    if(f.flight>=0){
      if(f.flight>takeoff && f.flight<touchdown && f.action!=='hurt'){
        f.x=clamp(f.x+control.direction*.039,-wall,wall);
        if(!f.usedAirKick && (control.pressed.has('heavy') || control.pressed.has('light'))){
          act(f,control.pressed.has('heavy')?'airHeavy':'airLight');
          f.usedAirKick=true;
          return true;
        }
      }
      return false;
    }
    if(!ready(f))return false;
    for(const key of ['jump','skill','heavy','kick','light']){
      if(control.pressed.has(key)){act(f,key);return true;}
    }
    if(control.guard){f.action='guard';return false;}
    travel(f,control.direction);
    return false;
  }
  function auto(f,other,index){
    if(f.action==='jump' && !f.usedAirKick && f.flight===12 && state.beat<260){
      act(f,index?'airHeavy':'airLight');f.usedAirKick=true;return;
    }
    if(f.flight>=0||!ready(f))return;
    const event=script.find(([tick,i])=>tick===state.beat&&index===i);
    // The late jab demonstrates Link's parry in the human matchup.
    if(event && (event[0]!==434 || f.id==='luffy') && (event[0]!==369 || other.id==='link')){act(f,event[2]);return;}
    if(index===1 && state.beat>=46 && state.beat<=76){f.action='guard';return;}
    const gap=(other.x-f.x)*f.dir;
    const preparing=script.some(([tick,,move])=>attacks.includes(move) && state.beat>=tick-22 && state.beat<=tick+23);
    const ranged=state.beat>=255 && state.beat<=341;
    const kickWindow=script.some(([tick,,move])=>move==='kick' && state.beat>=tick-22 && state.beat<=tick+23);
    const contactDistance=kickWindow?1.02:state.pair===0?1.28:1.17;
    const distance=ranged?1.85:preparing?contactDistance:2.23;
    travel(f,Math.abs(gap-distance)>.05?Math.sign(gap-distance)*f.dir*.92:0);
  }
  // World positions of the striking part's tip over the last few frames
  // (oldest first), so effects can follow a punch, a blade arc or a kick.
  function strikePath(a,contact){
    const d=duration[a.action]; if(!d)return null;
    const caps=[];
    for(let k=6;k>=0;k--){
      const lift=jumpHeight(a.id,a.flight>=0?Math.max(0,a.flight-k):-1);
      const cap=sampleRegions(a,a.action,Math.min(1,Math.max(0,a.frame-k)/d),lift).hit.find(c=>c.part===contact.strike);
      if(cap)caps.push(cap);
    }
    if(caps.length<2)return null;
    const last=caps[caps.length-1], lx=(contact.x-a.x)*a.dir;
    const tipB=Math.hypot(last.bx-lx,last.by-contact.y)<=Math.hypot(last.ax-lx,last.ay-contact.y);
    return caps.map(c=>[a.x+a.dir*(tipB?c.bx:c.ax),tipB?c.by:c.ay]);
  }
  function applyContact(a,b,move,contact){
    a.spent=true;
    contact.path=strikePath(a,contact);
    if(contact.blocked && contact.target==='shield')a.shieldContact=a.frame;
    const freeze=contact.blocked?5:({light:4,kick:6,heavy:8,skill:9,airLight:5,airHeavy:8}[move]);
    state.stop=Math.max(state.stop,freeze);
    state.effect={...contact,move,attacker:a.id,defender:b.id,dir:a.dir,age:0,life:freeze+10,serial:++state.serial};
    if(!contact.blocked)act(b,'hurt');
    b.shift=contact.blocked?.038:move==='heavy'||move==='skill'||move==='airHeavy'?.11:.078;
  }
  let queued=null, queueLife=0;
  function tick(input=emptyInput){
    if(state.effect && ++state.effect.age>=state.effect.life)state.effect=null;
    if(input.pressed.size||input.guard||input.direction){
      if(!state.manual){state.players.forEach(f=>{if(f.flight<0)act(f,'idle');});state.stop=0;state.effect=null;}
      state.manual=480;
      const command=[...input.pressed].find(k=>attacks.includes(k)||k==='jump');
      if(command){queued=command;queueLife=10;}
    } else if(state.manual && --state.manual===0){reset(state.pair);queued=null;}
    if(state.stop>0){state.stop--;return;}
    if(++state.beat>=532){if(!state.manual)reset(1-state.pair);else state.beat=0;}
    const [a,b]=state.players;
    const oldA=a.x,oldB=b.x;
    for(const f of [a,b]){
      f.clock++;f.frame++;f.stepping=false;
      if(f.flight>=0){
        f.flight++;
        if(f.flight===touchdown && isAirKick(f.action)){act(f,'jump');f.frame=touchdown;}
        if(f.flight>=duration.jump){f.flight=-1;f.usedAirKick=false;}
      }
      if(f.id==='link' && f.action==='kick' && f.frame>=4 && f.frame<=16)f.x+=f.dir*.055;
      if(duration[f.action] && f.frame>=duration[f.action]){
        if(f.flight>=0){const frame=f.flight;act(f,'jump');f.frame=f.flight=frame;f.usedAirKick=true;}
        else act(f,'idle');
      }
      if(f.shift>.002){f.x=clamp(f.x-f.dir*f.shift,-wall,wall);f.shift*=.77;}
    }
    if(state.manual){
      const pressed=new Set(input.pressed);
      if(queued)pressed.add(queued);
      const consumed=drive(a,b,{...input,pressed});
      if(consumed||--queueLife<=0)queued=null;
      if(a.action==='jump' && a.flight===0 && (pressed.has('heavy')||pressed.has('light'))){
        queued=pressed.has('heavy')?'heavy':'light';queueLife=8;
      }
      // An input that missed the airborne window must not leak into a ground attack.
      if(a.flight>=0 && (a.usedAirKick || a.flight>=touchdown))queued=null;
      if(ready(b)){
        const gap=b.x-a.x;
        if(state.beat%78===10 && gap<1.55)act(b,state.beat%156===10?'heavy':'light');
        else if(state.beat%78>=44 && state.beat%78<68)b.action='guard';
        else travel(b,gap>1.35?-.65:0);
      }
    }else{auto(a,b,0);auto(b,a,1);}
    limitRetreat(a,b,oldA,oldB);
    const ra=regions(a), rb=regions(b);
    separateBodies(a,b,ra.push,rb.push);
    // Resolve both attacks against the same pose snapshot so simultaneous hits can trade.
    const moveA=a.action, moveB=b.action;
    const ab=resolveStrike(a,b,ra,rb), ba=resolveStrike(b,a,rb,ra);
    if(ab)applyContact(a,b,moveA,ab);
    if(ba)applyContact(b,a,moveB,ba);
    const shownA=ba?regions(a):ra, shownB=ab?regions(b):rb;
    separateBodies(a,b,shownA.push,shownB.push,shieldSpacing(shownA,shownB));
  }
  return {state,tick};
}
