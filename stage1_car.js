import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

function wrapWheelPivot(wheelObj) {
  const pivot = new THREE.Group();
  pivot.position.copy(wheelObj.position);
  wheelObj.parent.add(pivot);
  wheelObj.position.set(0, 0, 0);
  pivot.add(wheelObj);
  return pivot;
}

function buildProceduralFallbackCar() {
  const root = new THREE.Group();

  const paintMat = new THREE.MeshLambertMaterial({ color: 0xdc2626 });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x111827, transparent: true, opacity: 0.55 });
  const tyreMat = new THREE.MeshLambertMaterial({ color: 0x18181b });
  const rimMat = new THREE.MeshLambertMaterial({ color: 0xd4d4d8 });
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  // Chassis
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.56, 4.45), paintMat);
  body.position.y = 0.55;
  body.name = 'chassis';
  root.add(body);

  // Cabin + Glass
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.46, 2.05), glassMat);
  cabin.position.set(0, 1.02, -0.15);
  cabin.name = 'glass';
  root.add(cabin);

  // Rear Wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.08, 0.34), paintMat);
  wing.position.set(0, 1.05, -2.02);
  root.add(wing);

  // Headlights & Taillights
  for (const sx of [-0.72, 0.72]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), lightMat);
    hl.position.set(sx, 0.58, 2.23);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.08), tailMat);
    tl.position.set(sx, 0.62, -2.23);
    root.add(hl, tl);
  }

  const wheelDefs = [
    ['wheel_fl', 0.96, 0.36, 1.38],
    ['wheel_fr', -0.96, 0.36, 1.38],
    ['wheel_rl', 0.98, 0.36, -1.36],
    ['wheel_rr', -0.98, 0.36, -1.36],
  ];

  const wheels = {};
  const steerPivots = {};
  const tyreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 24);
  tyreGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.29, 12);
  rimGeo.rotateZ(Math.PI / 2);

  for (const [name, x, y, z] of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);

    const wheelGroup = new THREE.Group();
    wheelGroup.name = name;
    const tyre = new THREE.Mesh(tyreGeo, tyreMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    wheelGroup.add(tyre, rim);
    pivot.add(wheelGroup);
    root.add(pivot);

    wheels[name] = wheelGroup;
    if (name === 'wheel_fl' || name === 'wheel_fr') steerPivots[name] = pivot;
  }

  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });

  return {
    root,
    wheels,
    steerPivots,
    materials: { paint: paintMat, glass: glassMat, tyre: tyreMat, rim: rimMat },
    isGLB: false,
  };
}

export async function loadCarModel(glbUrl = './assets/car.glb') {
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  loader.setDRACOLoader(draco);

  try {
    const gltf = await loader.loadAsync(glbUrl);
    const root = gltf.scene;
    const wheels = {};
    const steerPivots = {};
    let paint = null, glass = null, tyre = null, rim = null;

    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.name.includes('chassis') && !paint) paint = obj.material;
        if (obj.name.includes('glass') && !glass) glass = obj.material;
      }
      if (['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].includes(obj.name)) {
        wheels[obj.name] = obj;
      }
    });

    for (const front of ['wheel_fl', 'wheel_fr']) {
      if (wheels[front]) steerPivots[front] = wrapWheelPivot(wheels[front]);
    }

    return { root, wheels, steerPivots, materials: { paint, glass, tyre, rim }, isGLB: true };
  } catch {
    return buildProceduralFallbackCar();
  }
}
