import * as THREE from 'three';

const baseYaw = 0.48;
const basePitch = 0.28;

function positionCamera(camera, target, yaw, pitch) {
  const radius = 10;
  camera.position.set(
    radius * Math.sin(yaw) * Math.cos(pitch),
    radius * Math.sin(pitch),
    radius * Math.cos(yaw) * Math.cos(pitch),
  ).add(target);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}

export function makeRoom(canvas) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const sky = new THREE.HemisphereLight(0xf6f6fc, 0xaeaeb8, 1.5);
  const sun = new THREE.DirectionalLight(0xfff5e0, 2.35);
  const fill = new THREE.DirectionalLight(0xc3d0ed, 0.55);
  const rim = new THREE.DirectionalLight(0xe0e6f5, 0.86);
  function lightStage(yaw, pitch) {
    // Camera-relative studio arrangement from models-viewer/src/gpu.rs, light_dirs().
    const back = new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    function aim(light, toward, side, up) {
      light.position.copy(back).multiplyScalar(toward).addScaledVector(right, side);
      light.position.y += up;
      light.position.normalize().multiplyScalar(9);
    }
    aim(sun, 0.55, -0.6, 0.85);
    aim(fill, 0.8, 0.75, 0.2);
    aim(rim, -0.9, 0.35, 0.55);
  }
  lightStage(baseYaw, basePitch);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -6, right: 6, top: 5, bottom: -5, near: 0.1, far: 22});
  sun.shadow.normalBias = 0.012;
  sun.shadow.bias = -0.00025;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.ShadowMaterial({color: 0x030308, opacity: 0.68, depthWrite: false}),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.008;
  floor.receiveShadow = true;
  const actor = new THREE.Group();
  const lineup = new THREE.Group();
  scene.add(sky, sun, fill, rim, floor, actor, lineup);

  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 60);
  const target = new THREE.Vector3(0, 1.25, 0);
  let yaw = baseYaw, pitch = basePitch, zoom = 1, width = 1, height = 1;
  function view() {
    const aspect = width / height;
    const half = Math.max(1.85, 2.15 / aspect) / zoom;
    Object.assign(camera, {left: -half*aspect, right: half*aspect, top: half, bottom: -half});
    positionCamera(camera, target, yaw, pitch);
    lightStage(yaw, pitch);
  }
  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    view();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  let pointer;
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    pointer = [event.clientX, event.clientY];
  });
  canvas.addEventListener('pointermove', event => {
    if (!pointer) return;
    yaw -= (event.clientX - pointer[0]) * 0.012;
    pitch = THREE.MathUtils.clamp(pitch + (event.clientY - pointer[1]) * 0.007, 0.03, 0.85);
    pointer = [event.clientX, event.clientY];
    view();
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = undefined; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom*Math.exp(-event.deltaY*0.0014), 0.45, 1.8);
    view();
  }, {passive: false});
  function reset() {
    yaw = baseYaw; pitch = basePitch; zoom = 1;
    actor.position.set(0, 0, 0);
    actor.rotation.y = 0;
    view();
  }
  function portrait(root) {
    root.traverse(node => { if(node.isMesh) node.castShadow = !node.userData.effectCel; });
    actor.add(root);
    const box = new THREE.Box3().setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const half = Math.max(size.y / 1.37, size.x / 1.85, size.z / 1.85);
    const aspect = 1.38;
    renderer.setSize(400, Math.round(400 / aspect), false);
    const cam = new THREE.OrthographicCamera(-half*aspect, half*aspect, half, -half, 0.01, 60);
    positionCamera(cam, center, baseYaw, basePitch);
    renderer.render(scene, cam);
    const image = canvas.toDataURL('image/png');
    actor.remove(root);
    resize();
    return image;
  }
  function showLineup(models) {
    lineup.clear();
    const narrow = width / height < 1.4;
    models.forEach((model, i) => {
      model.pose('idle', 0);
      const slot = new THREE.Group();
      slot.position.set(narrow ? (i%2-0.5)*2.8 : (i-1.5)*2.55, 0, narrow ? (i<2?1.6:-2.1) : 0);
      slot.rotation.y = -baseYaw;
      slot.add(model.root);
      lineup.add(slot);
    });
    yaw = 0; pitch = narrow ? 0.52 : basePitch;
    const aspect = width / height;
    zoom = Math.max(1.85, 2.15 / aspect) / Math.max(narrow ? 3.1 : 1.9, (narrow ? 3.1 : 5.6) / aspect);
    view();
  }
  return {actor, portrait, reset, showLineup, hideLineup: () => lineup.clear(), draw: () => renderer.render(scene, camera)};
}
