import * as THREE from 'three';

export const QUALITY_PRESETS = {
  low: {
    label: 'Low',
    dpr: 1.0,
    clearcoat: false,
    transmission: false,
    anisotropy: 1,
    treeCount: 180,
    cloudSteps: 8,
    shadowSize: 1024,
    softShadows: false,
    ssrEnabled: false,
    ssrScale: 0.5,
    ssrBlur: false,
    rainCount: 800,
    sprayMax: 150,
  },
  medium: {
    label: 'Medium',
    dpr: Math.min(window.devicePixelRatio || 1, 1.5),
    clearcoat: true,
    transmission: false,
    anisotropy: 4,
    treeCount: 450,
    cloudSteps: 16,
    shadowSize: 2048,
    softShadows: true,
    ssrEnabled: true,
    ssrScale: 0.5,
    ssrBlur: false,
    rainCount: 2000,
    sprayMax: 350,
  },
  high: {
    label: 'High',
    dpr: Math.min(window.devicePixelRatio || 1, 2.0),
    clearcoat: true,
    transmission: true,
    anisotropy: 16,
    treeCount: 900,
    cloudSteps: 28,
    shadowSize: 4096,
    softShadows: true,
    ssrEnabled: true,
    ssrScale: 1.0,
    ssrBlur: true,
    rainCount: 4000,
    sprayMax: 600,
  },
};

export function createTrack(scene) {
  const controlPoints = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(90, 0, -45),
    new THREE.Vector3(165, 0, 15),
    new THREE.Vector3(145, 0, 115),
    new THREE.Vector3(55, 0, 130),
    new THREE.Vector3(-15, 0, 75),
    new THREE.Vector3(-95, 0, 110),
    new THREE.Vector3(-135, 0, 25),
    new THREE.Vector3(-75, 0, -40),
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.5);
  const roadHalfWidth = 7.5;
  const segments = 420;
  const samples = curve.getSpacedPoints(segments);

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let accumDist = 0;

  for (let i = 0; i <= segments; i++) {
    const p = samples[i % segments];
    const next = samples[(i + 1) % segments];
    if (i > 0) accumDist += p.distanceTo(samples[i - 1]);

    const tangent = new THREE.Vector3().subVectors(next, p).normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

    const leftPt = p.clone().addScaledVector(right, -roadHalfWidth);
    const rightPt = p.clone().addScaledVector(right, roadHalfWidth);

    positions.push(leftPt.x, 0.01, leftPt.z, rightPt.x, 0.01, rightPt.z);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, accumDist / 15, 1, accumDist / 15);

    if (i < segments) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setIndex(indices);

  const roadMat = new THREE.MeshLambertMaterial({ color: 0x26292e });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'roadMesh';
  scene.add(roadMesh);

  const grassGeo = new THREE.PlaneGeometry(900, 900);
  grassGeo.rotateX(-Math.PI / 2);
  const grassMat = new THREE.MeshLambertMaterial({ color: 0x274024 });
  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.position.y = 0;
  grassMesh.receiveShadow = true;
  grassMesh.name = 'grassMesh';
  scene.add(grassMesh);

  function minTrackDistSq(x, z) {
    let minD2 = Infinity;
    for (let i = 0; i < samples.length; i += 2) {
      const dx = x - samples[i].x;
      const dz = z - samples[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    return minD2;
  }

  function isOnRoad(x, z) {
    return minTrackDistSq(x, z) <= roadHalfWidth * roadHalfWidth;
  }

  function getStartTransform() {
    const p = samples[0];
    const next = samples[1];
    const heading = Math.atan2(next.x - p.x, next.z - p.z);
    return { position: p.clone(), heading };
  }

  return { curve, samples, roadMesh, grassMesh, roadHalfWidth, minTrackDistSq, isOnRoad, getStartTransform };
}

export class CarPhysics {
  constructor(startTransform) {
    this.position = startTransform.position.clone();
    this.heading = startTransform.heading;
    this.speed = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.driftFactor = 0;
  }

  update(dt, keys, isOnRoad) {
    const throttle = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
    const steerInput = (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
    const handbrake = Boolean(keys['Space']);

    const onRoad = isOnRoad(this.position.x, this.position.z);
    const maxSpeed = onRoad ? 54 : 26;
    const accel = throttle >= 0 ? 28 : 34;

    if (throttle !== 0) {
      this.speed += throttle * accel * dt;
    } else {
      this.speed *= Math.exp(-1.6 * dt);
    }

    if (handbrake) {
      this.speed *= Math.exp(-2.4 * dt);
    }

    const drag = onRoad ? 0.32 : 1.5;
    this.speed *= Math.exp(-drag * dt);
    this.speed = THREE.MathUtils.clamp(this.speed, -14, maxSpeed);

    const targetSteer = steerInput * (handbrake ? 0.62 : 0.42) * THREE.MathUtils.lerp(1.0, 0.55, Math.abs(this.speed) / 54);
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer, 1 - Math.exp(-10 * dt));

    const speedRatio = Math.min(Math.abs(this.speed) / 4.5, 1);
    const dirSign = this.speed >= 0 ? 1 : -1;
    const turnRate = this.steerAngle * 2.35 * speedRatio * dirSign * (handbrake ? 1.35 : 1.0);
    this.heading += turnRate * dt;

    this.position.x += Math.sin(this.heading) * this.speed * dt;
    this.position.z += Math.cos(this.heading) * this.speed * dt;
    this.wheelSpin += (this.speed / 0.36) * dt;
    this.driftFactor = (handbrake || !onRoad ? 1 : 0) * Math.min(Math.abs(this.speed) / 20, 1) + Math.abs(this.steerAngle) * Math.min(Math.abs(this.speed) / 35, 1);
  }
}

export function updateChaseCamera(camera, carPos, heading, speed, dt) {
  const dist = 8.4 + Math.min(Math.abs(speed) * 0.04, 2.2);
  const height = 3.2;
  const desiredPos = new THREE.Vector3(
    carPos.x - Math.sin(heading) * dist,
    carPos.y + height,
    carPos.z - Math.cos(heading) * dist
  );
  const desiredLook = new THREE.Vector3(
    carPos.x + Math.sin(heading) * 5.0,
    carPos.y + 1.15,
    carPos.z + Math.cos(heading) * 5.0
  );

  const smooth = 1 - Math.exp(-8.5 * dt);
  camera.position.lerp(desiredPos, smooth);
  camera.lookAt(desiredLook);

  const targetFov = 58 + Math.min(Math.abs(speed) * 0.25, 14);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, smooth);
    camera.updateProjectionMatrix();
  }
}
