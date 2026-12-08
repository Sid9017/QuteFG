import {cast} from './cast.js';
import {createCombatPose} from './arena-poses.js';
import {bindRegions} from './arena-regions.js';

// Sample in model space so cached frame data remains valid after movement or pushback.
// Only the two participating rigs are built on demand. Tick and renderer use the same poses.
export function createRegionSampler() {
  const rigs = new Map();
  return (fighter, action, phase) => {
    if (!rigs.has(fighter.id)) {
      const model = cast.find(entry => entry.id === fighter.id).build();
      rigs.set(fighter.id, {model, pose:createCombatPose(model, fighter.id),
        read:bindRegions(model,fighter.id), frames:new Map()});
    }
    const rig = rigs.get(fighter.id);
    const key = `${action}/${phase}/${fighter.dir}`;
    if (!rig.frames.has(key)) {
      rig.pose(action,phase);
      rig.model.root.updateMatrixWorld(true);
      rig.frames.set(key,rig.read(action,phase,fighter.dir));
    }
    return rig.frames.get(key);
  };
}
