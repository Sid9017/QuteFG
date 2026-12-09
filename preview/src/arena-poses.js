import {duration, jumpHeight, isAirKick} from './arena-timing.js';
import { Quaternion, Vector3 } from 'three';

const TAU = Math.PI * 2;
const clamp = t => Math.max(0, Math.min(1, t));
const mix = (a, b, w) => a + (b - a) * w;
function ease(t, a, b) {
  const u = clamp((t - a) / (b - a));
  return u * u * (3 - 2 * u);
}
function beat(t, start, peak, hold, end) {
  return ease(t, start, peak) * (1 - ease(t, hold, end));
}
function turn(node, w, x, y, z) {
  const r = node.rotation;
  r.set(mix(r.x, x, w), mix(r.y, y, w), mix(r.z, z, w), r.order);
}

// Sample the signature clips at their own charge, release and impact frames.
// Bowser needs room for the airborne apex before the accelerated descent.
const skillKeys = {
  link:    [[0,0], [.28,.22], [.35,.27], [.45,.46], [.57,.56], [1,1]],
  luffy:   [[0,0], [.28,.28], [.35,.46], [.45,.60], [.50,.68], [1,1]],
  pikachu: [[0,0], [.30,.30], [.36,.32], [.45,.52], [.56,.67], [1,1]],
  bowser:  [[0,0], [.13,.22], [.28,.53], [.35,.58], [.45,.765], [.56,.83], [1,1]],
};
function skillTime(id, t) {
  const keys = skillKeys[id];
  for (let i = 1; i < keys.length; i++) {
    const [end, to] = keys[i];
    if (t <= end) {
      const [start, from] = keys[i - 1];
      return mix(from, to, (t - start) / (end - start));
    }
  }
  return 1;
}

// Every sample starts with the model's own rest reset, including its effect nodes.
function basePose(model, id, action, t) {
  if (action === 'skill') model.pose('skill', skillTime(id, t));
  else if (action === 'walk' || action === 'idle') model.pose(action, t);
  else model.pose('idle', 0);
}

// Keep the boot flat at a stage-space depth while the hips drive the upper body.
// Lengths come from the actual rig. Both heroes use the same sole-to-ankle height.
function plant({hip, knee, ankle}, hips, depth, lift) {
  const a = -knee.position.y, b = -ankle.position.y;
  const down = hips.position.y - .124 - lift, forward = depth - hips.position.z;
  const cosine = (down * down + forward * forward - a * a - b * b) / (2 * a * b);
  const bend = Math.acos(Math.max(-1, Math.min(1, cosine)));
  const thigh = -Math.atan2(forward, down) - Math.atan2(b * Math.sin(bend), a + b * Math.cos(bend));
  hip.rotation.x = thigh;
  knee.rotation.x = bend;
  ankle.rotation.x = -thigh - bend;
}

function heroPose(model, id) {
  const link = id === 'link';
  const node = name => model.root.getObjectByName(`${model.root.name}_${name}`);
  const hips = node('Hips'), chest = node('Chest'), head = node('Head');
  const limbs = ['Right', 'Left'].map(side => Object.fromEntries(
    ['shoulder','elbow','forearm','wrist','prop','hip','knee','ankle'].map(j => [j, node(`${side}_${j}`)])));
  const [right, left] = limbs;
  const up = new Vector3(0, 1, 0), direction = new Vector3();
  const frame = new Quaternion(), goal = new Quaternion();
  function blade(w, x, y, z) {
    frame.copy(chest.quaternion).multiply(left.shoulder.quaternion).multiply(left.elbow.quaternion).multiply(left.wrist.quaternion);
    goal.setFromUnitVectors(up, direction.set(x,y,z).normalize()).premultiply(frame.invert());
    left.prop.quaternion.slerp(goal, w);
  }
  function arm(limb, w, pitch, yaw, roll, bend) {
    turn(limb.shoulder, w, pitch, yaw, roll);
    turn(limb.elbow, w, bend, 0, 0);
  }
  function stretch(limb, amount) {
    limb.forearm.scale.y += amount;
    limb.wrist.position.y *= 1 + amount;
  }
  return (action, t) => {
    const walking = action === 'walk', skill = action === 'skill';
    basePose(model, id, action, t);
    // Let Luffy's full retraction finish before blending back into his arena stance.
    const stance = skill ? 1 - beat(t, 0,.22,link ? .73 : .90,1) : 1;
    hips.position.y -= .048 * stance;
    chest.rotation.y += (link ? .17 : -.20) * stance;
    chest.rotation.x += .08 * stance;
    head.rotation.y -= (link ? .12 : -.14) * stance;
    right.shoulder.rotation.x -= (link ? .50 : .54) * stance;
    right.elbow.rotation.x -= (link ? .58 : .93) * stance;
    left.shoulder.rotation.x -= (link ? .19 : .44) * stance;
    left.elbow.rotation.x -= (link ? .24 : 1.1) * stance;
    if (link) right.prop.rotation.x += 1.00 * stance;
    const heavy = action === 'heavy', kick = action === 'kick';
    const wind = beat(t, .02, heavy || kick ? .27 : .30, .345, .45);
    const hit = beat(t, heavy ? .31 : .35, .45, heavy ? .53 : .47, heavy ? .91 : .69);
    const chamber = beat(t, .035,.27,.61,.91);
    if (action === 'light' || heavy) {
      const attack = link ? left : heavy ? left : right;
      const other = attack === right ? left : right;
      const side = attack === right ? -1 : 1;
      hips.position.z += (heavy ? -.065 : -.026) * wind + (heavy ? .11 : .065) * hit;
      hips.position.y -= (heavy ? .080 : .025) * wind + .035 * hit;
      chest.rotation.y += side * ((heavy ? .83 : .30) * wind - (heavy ? .82 : .44) * hit);
      chest.rotation.x += (heavy ? -.26 : -.10) * wind + (heavy ? .31 : .17) * hit;
      chest.rotation.z += side * (.13 * wind - .16 * hit);
      head.rotation.y -= .58 * chest.rotation.y * Math.max(wind, hit);
      arm(other, Math.max(wind,hit), -.51, -.12 * side, -.25 * side, -1.46);
      arm(attack, wind, link && heavy ? -2.40 : .24, side * .34, side * (heavy ? .79 : .36), -1.47);
      arm(attack, hit, heavy ? -1.76 : -1.54, side * (heavy ? .46 : .20), side * .10, heavy ? -.32 : -.09);
      if (link) {
        blade(wind, .63, heavy ? 1 : .32, heavy ? -.69 : .72);
        blade(hit, heavy ? -.28 : -.10, heavy ? -.25 : .035, 1);
        if (heavy) blade(.70 * beat(t,.50,.64,.69,.89), -.78,-.70,.37);
      } else {
        stretch(attack, (heavy ? 2.35 : 1.03) * hit);
        attack.wrist.scale.setScalar(1 + (heavy ? .40 : .12) * hit);
      }
    } else if (action === 'guard') {
      const brace = beat(t,0,.20,.77,1);
      hips.position.y -= .078 * brace;
      hips.position.z -= .042 * brace;
      turn(chest, brace, .25, link ? .43 : -.28, -.09);
      turn(head, brace, -.13, link ? -.29 : .20, .05);
      arm(right, brace, link ? -1.13 : -.94, .50, -.12, link ? -.66 : -1.35);
      arm(left, brace, -.69, -.36, .26, -1.33);
      if (link) turn(right.prop, brace, 1.81,-.73,.03);
    } else if (kick) {
      hips.position.y -= .055 * chamber;
      hips.position.z += -.032 * wind + .075 * hit;
      chest.rotation.x -= .20 * chamber + .27 * hit;
      chest.rotation.y += .40 * chamber - .65 * hit;
      head.rotation.x += .24 * hit;
      arm(left, chamber, -.22,-.30,.71,-.66);
      if (link) arm(right, chamber, .18,-.12,-.46,-.89);
      else arm(right, chamber, -.86,.23,-.29,-1.14);
    } else if (action === 'hurt') {
      const flinch = beat(t,0,.14,.23,.64), fold = beat(t,.23,.52,.63,1);
      hips.position.y -= .047 * flinch + .084 * fold;
      hips.position.z -= .064 * flinch;
      chest.rotation.x += -.53 * flinch + .40 * fold;
      chest.rotation.z += .23 * flinch - .11 * fold;
      head.rotation.x += -.29 * flinch + .17 * fold;
      arm(right, flinch, -.33,-.38,-.83,-.52);
      arm(left, flinch, -.49,.34,.74,-.39);
      arm(right, fold, link ? .10 : -.50,.42,-.08,-1.56);
    }
    const stride = walking ? Math.sin(TAU*t) : 0, swing = walking ? Math.cos(TAU*t) : 0;
    for (let i = 0; i < limbs.length; i++) {
      const s = i ? 1 : -1;
      plant(limbs[i], hips, s * (-.067 + .119 * stride), .086 * Math.max(0,s*swing)**2);
    }
    if (kick) {
      // Fold the shin underneath, snap the heel through, fold again, then set down.
      turn(right.hip, chamber, -1.76,.12,-.12);
      turn(right.knee, chamber, 2.23,0,0);
      turn(right.ankle, chamber, -.48,0,0);
      turn(right.hip, hit, -1.78,.10,-.07);
      turn(right.knee, hit, .11,0,0);
      turn(right.ankle, hit, 1.35,0,0);
    }
  };
}

function beastPose(model, id) {
  const pika = id === 'pikachu';
  const node = name => model.root.getObjectByName((pika ? 'Pika' : 'Bowser') + name);
  const body = node('Body'), head = node('Head'), tail = node(pika ? 'LightningTail' : 'Tail');
  const arms = ['L','R'].map(s => node((pika ? 'Paw' : 'Arm') + s));
  const feet = ['L','R'].map(s => node('Foot' + s));
  const tips = ['L','R'].map(s => node((pika ? 'Ear' : 'Forearm') + s));
  const jaw = pika ? null : node('Jaw');
  const bolts = pika ? ['L','R'].map(s => model.root.getObjectByName('Thunderbolt' + s)) : [];
  return (action,t) => {
    const skill = action === 'skill';
    basePose(model, id, action, t);
    const stance = skill ? 1 - beat(t,0,.13,.77,1) : 1;
    const heavy = action === 'heavy', kick = action === 'kick';
    const wind = beat(t,.015,heavy || kick ? .275 : .30,.345,.45);
    const hit = beat(t,heavy ? .31 : .35,.45,heavy ? .53 : .47,heavy ? .90 : .68);
    body.position.y -= (pika ? .023 : .055) * stance;
    body.rotation.y -= .16 * stance;
    head.rotation.y += .10 * stance;
    for (let i = 0; i < 2; i++) {
      arms[i].rotation.x -= (i ? .49 : .65) * stance;
      feet[i].position.z += (i ? -.052 : .052) * stance;
      if (!pika) tips[i].rotation.x -= .30 * stance;
    }
    if (action === 'light' || heavy) {
      body.position.y -= (heavy ? .10 : .028) * wind;
      body.position.z += (heavy ? -.094 : -.035) * wind + (pika ? .11 : .14) * hit;
      if (pika && heavy) {
        // Pivot on the staggered feet. Present the broad lightning tip at contact.
        body.rotation.y += .76 * wind - 2.16 * hit;
        body.rotation.z += .19 * wind - .23 * hit;
        tail.rotation.y += .51 * wind + .48 * hit;
        tail.rotation.z += .34 * wind - .64 * hit;
        head.rotation.y += -.36 * wind + .87 * hit;
        turn(arms[1],hit,-1.35,.35,.87);
        turn(arms[0],hit,-.27,-.25,-.71);
        tips[0].rotation.x -= .62 * hit;
      } else {
        const strike = heavy ? 1 : 0, side = heavy ? 1 : -1;
        body.rotation.y += side * ((heavy ? .88 : .37) * wind - (heavy ? .69 : .44) * hit);
        body.rotation.x += (heavy ? -.30 : -.09) * wind + (heavy ? .43 : .16) * hit;
        head.rotation.y -= .45 * body.rotation.y * Math.max(wind,hit);
        turn(arms[strike],wind,heavy ? -2.57 : .22,side*.26,side*(heavy ? .79 : .51));
        turn(arms[strike],hit,heavy ? -1.65 : -1.73,side*.36,heavy ? .10 : .26);
        turn(arms[1-strike],hit,heavy ? -.79 : -.45,-side*.22,-side*.57);
        if (pika) {
          // A rising jab meets a taller rival's lowered lead forearm.
          arms[strike].position.y += .13 * hit;
          arms[strike].position.z += .09 * hit;
          arms[strike].scale.y += .44 * hit;
          tail.rotation.z -= .45 * hit;
          tips[1].rotation.x -= .41 * hit;
        } else {
          turn(tips[strike],wind,-1.22,0,side*.22);
          turn(tips[strike],hit,heavy ? -.29 : -.08,0,-side*.17);
          jaw.rotation.x += (heavy ? .43 : .18) * hit;
        }
      }
    } else if (action === 'guard') {
      const brace = beat(t,0,.20,.77,1);
      body.position.y -= (pika ? .069 : .12) * brace;
      body.position.z -= .045 * brace;
      turn(body,brace,.26,pika ? -.36 : -.49,.055);
      turn(head,brace,.13,.24,-.04);
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1;
        turn(arms[i],brace,-1.88,-side*.58,side*.14);
        if (pika) tips[i].rotation.z += side*.65*brace;
        else {
          // Lead claw covers the belly while the other forearm guards the muzzle.
          if (i === 1) turn(arms[i],brace,-1.13,.30,.11);
          turn(tips[i],brace,i === 1 ? -.49 : -1.05,-side*.17,-side*.29);
        }
      }
    } else if (kick) {
      const chamber = beat(t,.025,.27,.60,.91);
      body.position.y -= (pika ? .035 : .065) * chamber;
      body.position.x += (pika ? .046 : .085) * chamber;
      body.rotation.x -= .26 * chamber + .18 * hit;
      body.rotation.y += .49 * chamber - .63 * hit;
      turn(arms[0],chamber,-1.18,.26,-.54);
      turn(arms[1],chamber,-.48,-.19,.96);
      // These rigs have a single solid leg/foot per side. Rotate its sole around
      // the upper attachment, then slide the attachment forward with the hip.
      const foot = feet[0], length = pika ? .245 : .46;
      const angle = .43 * chamber - 1.30 * hit;
      foot.rotation.x = angle;
      foot.position.y += length * (1 - Math.cos(angle)) + (pika ? .11 : .18) * chamber;
      foot.position.z += -length * Math.sin(angle) + (pika ? .07 : .14) * chamber + (pika ? .13 : .22) * hit;
      tail.rotation.y += .35 * hit;
    } else if (skill && pika) {
      // Both discharge cels converge in front of the facing fighter.
      const converge = .79 * beat(t,.29,.43,.67,.95);
      bolts[0].rotation.y += converge;
      bolts[1].rotation.y -= converge;
    } else if (action === 'hurt') {
      const flinch = beat(t,0,.12,.20,.62), fold = beat(t,.19,.49,.59,1);
      body.position.z -= .11 * flinch;
      body.position.y -= .09 * fold;
      body.rotation.x += -.42 * flinch + .29 * fold;
      body.rotation.z += .20 * flinch;
      head.rotation.x -= .31 * flinch;
      tail.rotation.z += .49 * flinch;
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1;
        turn(arms[i],flinch,-.34,side*.38,side*.98);
        turn(arms[i],fold,-1.12,-side*.42,side*.16);
        if (pika) tips[i].rotation.x -= .66 * flinch;
      }
      if (jaw) jaw.rotation.x += .47 * flinch;
    }
  };
}

export function createCombatPose(model, id, options={}) {
  const sample = id === 'link' || id === 'luffy' ? heroPose(model,id) : beastPose(model,id);
  const motion=model.root.getObjectByName(({link:'Link_Motion',luffy:'Luffy_Motion',pikachu:'PikaMotion',bowser:'BowserMotion'})[id]);
  const human=id==='link'||id==='luffy';
  const rear=model.root.getObjectByName(human?model.root.name+'_Left_hip':id==='pikachu'?'PikaFootR':'BowserFootR');
  const kicking=model.root.getObjectByName(human?model.root.name+'_Right_hip':id==='pikachu'?'PikaFootL':'BowserFootL');
  return function pose(action, t, lift) {
    const phase = clamp(t);
    if (action === 'jump') {
      model.pose('jump', phase);
      motion.position.y=lift??jumpHeight(id,phase*duration.jump);
    } else {
      if(isAirKick(action)){
        const heavy=action==='airHeavy';
        // Light flicks out early; heavy chambers longer, then drives the heel downward.
        const contact=heavy?.46:.28;
        const local=phase<contact?.45*phase/contact:.45+.55*(phase-contact)/(1-contact);
        sample('kick',local);
        const extension=beat(local,.27,.45,.52,.83);
        if(human){rear.rotation.x-=.58;kicking.rotation.x+=(heavy?.58:.20)*extension;}
        else {rear.position.y+=.14;kicking.rotation.x+=(heavy?.48:.14)*extension;}
        motion.rotation.x+=(heavy?.18:.06)*extension;
      } else sample(action, phase);
      if (options.native && id==='pikachu' && action==='skill') {
        const tuck=beat(phase,.30,.46,.65,.88);
        // Forepaws spread and hind paws tuck behind the belly at the apex.
        for (const [i, side] of ['L','R'].entries()) {
          const foot=i?kicking:rear, sign=i?1:-1;
          foot.position.y+=.125*tuck;
          foot.position.z-=.10*tuck;
          foot.rotation.x+=.55*tuck;
          const paw=model.root.getObjectByName('PikaPaw'+side);
          paw.rotation.x-=.38*tuck;
          paw.rotation.z+=sign*.19*tuck;
        }
        model.root.getObjectByName('PikaHead').rotation.x+=.10*tuck;
      }
      motion.position.y+=lift??0;
    }
    model.poseCap?.(action,phase);
  };
}
