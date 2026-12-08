import {PerspectiveCamera} from 'three';
import {deckHalfWidth} from './arena-layout.js';

export function createArenaCamera(aspect=16/9){
  const camera=new PerspectiveCamera(29.5,aspect,.15,110);
  camera.position.set(0,3.12,11.65);
  camera.lookAt(0,1.46,0);
  camera.updateMatrixWorld();
  return camera;
}

// Pure truck (not pan/orbit). Orientation, lens, Y and Z never change.
export function positionArenaCamera(camera,leftX,rightX){
  const distance=Math.hypot(3.12-1.46,11.65);
  const viewHalfWidth=distance*Math.tan(camera.fov*Math.PI/360)*camera.aspect/camera.zoom;
  const travel=Math.max(0,deckHalfWidth-viewHalfWidth);
  camera.position.x=Math.max(-travel,Math.min(travel,(leftX+rightX)*.5));
  camera.updateMatrixWorld();
}
