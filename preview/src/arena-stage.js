import * as THREE from 'three';

import {randomStream, pixelSurface, sunsetCanvas} from './arena-scenery.js';

function textureFrom(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}

function stonework() {
  const { canvas, rect, polygon } = pixelSurface(640, 480);
  const random = randomStream(7781);
  const stones = ['#747c83', '#6c7781', '#7b8081', '#6f7880', '#767b81', '#737980'];
  rect('#494752', 0, 0, 640, 480);
  for (let row = 0; row < 10; row++) {
    for (let col = -1; col < 8; col++) {
      const x = col * 80 + (row % 2) * 40, y = row * 48;
      rect(stones[Math.floor(random() * stones.length)], x + 1, y + 1, 78, 46);
      rect('#a39a91', x + 2, y + 1, 75, 1);
      rect('#958c89', x + 1, y + 2, 1, 43);
      rect('#625e64', x + 2, y + 46, 76, 1);
      for (let i = 0; i < 21; i++) {
        rect(i % 3 ? '#827e7d' : '#726e72', x + 4 + random() * 64, y + 3 + random() * 39, 1 + random() * 8, 1);
      }
      if (random() < 0.24) {
        const cx = x + 8 + random() * 54;
        polygon('#686469', [[cx, y + 47], [cx + 5, y + 41], [cx + 3, y + 39], [cx + 11, y + 33],
          [cx + 5, y + 39], [cx + 7, y + 41], [cx + 2, y + 47]]);
      }
    }
  }
  for (const y of [12, 454]) {
    rect('#544f53', 0, y, 640, 9);
    rect('#ad916e', 0, y + 1, 640, 2);
    rect('#927d68', 0, y + 6, 640, 1);
    for (let x = 0; x < 640; x += 32) {
      rect('#b49a7c', x, y + 3, 12, 3);
      rect('#766663', x + 2, y + 3, 8, 2);
    }
  }
  const map = textureFrom(canvas);
  map.anisotropy = 4;
  return map;
}

export function buildStage(scene) {
  scene.background = textureFrom(sunsetCanvas());
  const stage = new THREE.Group();
  stage.name = 'Sunset rooftop';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 10),
    new THREE.MeshStandardMaterial({ map: stonework(), roughness: 0.94 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 1.8;
  floor.receiveShadow = true;
  stage.add(floor);

  function ledge(w, h, d, y, z, color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
    mesh.position.set(0, y, z);
    mesh.receiveShadow = true;
    stage.add(mesh);
  }
  ledge(14.04, 0.08, 10.04, -0.048, 1.8, 0x877d78);
  ledge(14, 0.44, 10, -0.30, 1.8, 0x534e58);
  ledge(14.04, 0.035, 10.04, -0.16, 1.8, 0x9f826d);
  ledge(14.10, 0.09, 10.1, -0.47, 1.8, 0x675e63);
  ledge(14, 0.2, 0.22, 0.1, -3.16, 0x635a65);
  ledge(14.06, 0.045, 0.30, 0.21, -3.16, 0xa18b7f);

  const sky = new THREE.HemisphereLight(0xfff0e0, 0xb9b5cf, 1.4);
  const key = new THREE.DirectionalLight(0xffe2bc, 2.0);
  key.position.set(4.2, 6.5, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 5, bottom: -5, near: 0.1, far: 20 });
  key.shadow.normalBias = 0.012;
  key.shadow.bias = -0.0002;
  const rim = new THREE.DirectionalLight(0xffbb88, 1.05);
  rim.position.set(3.5, 3, -4);
  const fill = new THREE.DirectionalLight(0xc7d7ff, 0.65);
  fill.position.set(-4, 2.5, 3);
  scene.add(stage, sky, key, rim, fill);
}
