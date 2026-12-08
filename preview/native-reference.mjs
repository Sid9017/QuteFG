// Generate comparison images from the actual Three.js preview at a matched native pose.
// Run with CHROME=/path/to/chrome node native-reference.mjs OUTPUT_DIR SCRATCH_DIR [CAPTURE.pose.json].
// Generated images are test artifacts, not textures used by the native renderer.
import {build} from 'esbuild';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const here=fileURLToPath(new URL('.',import.meta.url));
const [outputArg,scratchArg,poseArg]=process.argv.slice(2);
if(!outputArg||!scratchArg)throw new Error('Pass an output directory and a session scratch directory.');
const out=resolve(outputArg); await mkdir(out,{recursive:true});
await mkdir(resolve(scratchArg),{recursive:true}); const scratch=await mkdtemp(join(resolve(scratchArg),'capture-'));
const snapshot=poseArg?JSON.parse(await readFile(resolve(poseArg),'utf8')):{fighters:[
  {id:'link',x:-2,y:0,dir:1,action:'idle',phase:0},
  {id:'pikachu',x:2,y:0,dir:-1,action:'idle',phase:0}],shock:0};
if(snapshot.fighters?.length!==2 || !snapshot.fighters.every(f=>['link','pikachu'].includes(f.id)&&[f.x,f.y,f.dir,f.phase].every(Number.isFinite)))throw Error('Invalid pose snapshot');
// The web prototype draws a Bowser-specific X-ray; it has no Link X-ray oracle.
if(snapshot.shock>0)throw Error('Choose an unshocked pose to compare against the original preview.');
const js=(await build({stdin:{resolveDir:here,contents:`
import * as THREE from 'three';
import {buildStage} from './src/arena-stage.js';
import {createArenaCamera,positionArenaCamera} from './src/arena-camera.js';
import {createCombatPose} from './src/arena-poses.js';
import {buildLink} from './src/heroes.js';
import {buildPikachu} from './src/beasts.js';
const snapshot=${JSON.stringify(snapshot)};
const scene=new THREE.Scene();buildStage(scene);
const camera=createArenaCamera(16/9);positionArenaCamera(camera,...snapshot.fighters.map(f=>f.x));
const r=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFShadowMap;
r.setPixelRatio(1);r.setSize(640,360,false);
const target=document.createElement('canvas');target.width=640;target.height=480;
const ctx=target.getContext('2d');ctx.fillStyle='#121220';ctx.fillRect(0,0,640,480);
function emit(name){r.render(scene,camera);ctx.drawImage(r.domElement,0,60);const node=document.createElement('output');node.id=name;node.textContent=target.toDataURL('image/png');document.body.append(node);}
emit('stage');
for(const {id,x,y,dir,action,phase} of snapshot.fighters){
  const model=(id==='link'?buildLink:buildPikachu)(),group=new THREE.Group();group.add(model.root);scene.add(group);
  model.root.traverse(o=>{if(o.isMesh)o.castShadow=!o.userData.effectCel;});
  group.position.set(x,y,0);group.scale.setScalar(.85);group.rotation.y=1.30*dir;createCombatPose(model,id)(action,phase,0);
}
emit('reference');`},bundle:true,minify:true,write:false,format:'iife'})).outputFiles[0].text;
const page=join(scratch,'reference.html');await writeFile(page,`<!doctype html><meta charset=utf-8><body><script>${js.replace(/<\/script/gi,'<\\/script')}</script>`);
const chrome=process.env.CHROME??(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'chromium');
const res=spawnSync(chrome,['--headless','--no-first-run','--disable-background-networking','--disable-component-update','--use-angle=swiftshader','--enable-unsafe-swiftshader',`--user-data-dir=${join(scratch,'profile')}`,'--dump-dom',pathToFileURL(page).href],{encoding:'utf8',maxBuffer:12e6,timeout:80000});
if(res.error||res.status!==0)throw Error(res.error??res.stderr);
for(const name of ['stage','reference']){const png=res.stdout.match(new RegExp(`<output id="${name}">data:image/png;base64,([^<]+)</output>`));if(!png)throw Error(`Browser did not render ${name}: ${res.stderr.slice(-500)}`);await writeFile(join(out,name+'.png'),Buffer.from(png[1],'base64'));}
console.log(`Wrote matched pose and background to ${out}`);
