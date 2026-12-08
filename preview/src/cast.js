import {buildLink, buildLuffy} from './heroes.js';
import {buildPikachu, buildBowser} from './beasts.js';

export const cast = [
  {id:'link', name:'林克', en:'Link', role:'盾反剑士', color:'#b8efe5', basic:'挥剑', skill:'盾反', tip:'看剑落下的弧线，再切到盾反，观察举盾时的重心变化。', build:buildLink},
  {id:'luffy', name:'路飞', en:'Luffy', role:'伸缩拳手', color:'#ffc0af', basic:'直拳', skill:'橡胶长拳', tip:'先打一记近身拳，再蓄势伸长手臂，比较两次出拳的距离。', build:buildLuffy},
  {id:'pikachu', name:'皮卡丘', en:'Pikachu', role:'电光速攻', color:'#ffe178', basic:'快击', skill:'十万伏特', tip:'两颊蓄电后，皮卡丘向前放出分叉闪电。拖动进度条可以定格放电瞬间。', build:buildPikachu},
  {id:'bowser', name:'酷霸王', en:'Bowser', role:'重装摔投', color:'#c2dfa8', basic:'爪击', skill:'跃起重砸', tip:'转到背面查看刺壳，再触发重砸，观察起跳前的下蹲和落地回弹。', build:buildBowser},
];
export const durations = {idle:1.8,walk:0.76,jump:0.96,attack:0.78,skill:1.32};
export const actions = Object.keys(durations);
export function label(fighter,action){return {idle:'待机',walk:'行走',jump:'跳跃',attack:fighter.basic,skill:fighter.skill}[action];}
