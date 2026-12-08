import { mkdir, writeFile } from 'node:fs/promises';
import { AnimationClip, VectorKeyframeTrack, QuaternionKeyframeTrack, AnimationMixer, Box3, Vector3 } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { actions, cast, durations } from './src/cast.js';

// The exporter uses the browser FileReader interface to assemble the GLB buffer.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};
const out = new URL('./dist/models/', import.meta.url);
await mkdir(out, {recursive:true});
for (const fighter of cast) {
  const {root,pose} = fighter.build();
  const nodes = [];
  root.traverse(node => {
    node.name = `${fighter.id}_${nodes.length}_${node.name.replace(/[^a-zA-Z0-9_]/g,'_')}`;
    nodes.push(node);
  });
  const clips = actions.map(action => {
    const duration = durations[action];
    const intervals = Math.ceil(duration * 30);
    const times = Array.from({length:intervals+1}, (_,i) => i*duration/intervals);
    const samples = nodes.map(()=>({position:[],quaternion:[],scale:[]}));
    for(let frame=0;frame<=intervals;frame++) {
      pose(action, frame/intervals);
      nodes.forEach((node,i)=>{
        for(const prop of Object.keys(samples[i])) samples[i][prop].push(...node[prop].toArray());
      });
    }
    const tracks = [];
    pose('idle',0);
    nodes.forEach((node,i)=>{
      for(const [prop,values] of Object.entries(samples[i])) {
        if(!values.every(Number.isFinite)) throw new Error(`${node.name}.${prop} has a non-finite ${action} key`);
        const stride = prop==='quaternion'?4:3;
        const rest = node[prop].toArray();
        if (!values.some((value,k)=> Math.abs(value-rest[k%stride])>1e-6)) continue;
        const Track = prop==='quaternion'?QuaternionKeyframeTrack:VectorKeyframeTrack;
        tracks.push(new Track(`${node.name}.${prop}`,times,values).optimize());
      }
    });
    if(!tracks.length) throw new Error(`Empty animation ${fighter.id}/${action}`);
    return new AnimationClip(action,duration,tracks);
  });
  pose('idle',0);
  const bytes=await new GLTFExporter().parseAsync(root,{binary:true,animations:clips,trs:true});
  const loaded=await new GLTFLoader().parseAsync(bytes,'');
  if(loaded.animations.length!==actions.length) throw new Error(`Incomplete GLB for ${fighter.id}`);
  const mixer=new AnimationMixer(loaded.scene);
  for(const clip of loaded.animations){
    const animation=mixer.clipAction(clip).play();
    const intervals=Math.ceil(durations[clip.name]*30);
    for(const fraction of [.2,.45,.7,.9]){
      const phase=Math.round(intervals*fraction)/intervals;
      mixer.setTime(durations[clip.name]*phase);
      pose(clip.name,phase);
      if(!animation.isRunning()||!clip.validate()) throw new Error(`Playback failed for ${fighter.id}/${clip.name}`);
      for(const node of nodes){
        const imported=loaded.scene.getObjectByName(node.name);
        if(!imported || !(node.position.distanceTo(imported.position)<.001 && node.scale.distanceTo(imported.scale)<.001 && node.quaternion.angleTo(imported.quaternion)<.002)) throw new Error(`Pose mismatch for ${node.name} in ${clip.name}`);
      }
    }
    animation.stop();
  }
  await writeFile(new URL(fighter.id+'.glb',out),new Uint8Array(bytes));
  const size=new Box3().setFromObject(root).getSize(new Vector3());
  console.log(`${fighter.id}: ${Math.round(bytes.byteLength/1024)} KiB, ${clips.length} clips, height ${size.y.toFixed(2)}`);
}
