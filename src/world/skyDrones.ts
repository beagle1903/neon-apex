import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBillboardMaterials } from './billboardTextures';

interface SkyDrone {
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  speed: number;
  phase: number;
  bobAmp: number;
  ledColor: number;
  rotorAngle: number;
}

interface Bird {
  cx: number;
  cz: number;
  radius: number;
  y: number;
  speed: number;
  phase: number;
}

const ARM_ANGLES = [
  Math.PI / 4,
  (3 * Math.PI) / 4,
  (5 * Math.PI) / 4,
  (7 * Math.PI) / 4,
] as const;

export class SkyLifeSystem {
  readonly group = new THREE.Group();

  private readonly drones: SkyDrone[] = [];
  private readonly blimp: THREE.Group;
  private readonly birds: Bird[] = [];
  private blimpAngle = 0.4;

  // Batched InstancedMeshes for all 18 drones (6 draw calls total vs 144) & 16 birds (1 draw call vs 32)
  private readonly droneFuselageMesh: THREE.InstancedMesh;
  private readonly dronePodMesh: THREE.InstancedMesh;
  private readonly droneArmMesh: THREE.InstancedMesh;
  private readonly droneRotorMesh: THREE.InstancedMesh;
  private readonly droneLedMesh: THREE.InstancedMesh;
  private readonly droneConeMesh: THREE.InstancedMesh;
  private readonly droneConeMat: THREE.MeshBasicMaterial;
  private readonly birdWingMesh: THREE.InstancedMesh;

  // Pre-computed local sub-part offsets & reusable scratch transforms (zero per-frame allocs)
  private readonly podLocalMat = new THREE.Matrix4().makeTranslation(0, -0.62, 0);
  private readonly ledLocalMat = new THREE.Matrix4()
    .makeTranslation(0, 0.08, 0)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  private readonly coneLocalMat = new THREE.Matrix4().makeTranslation(0, -0.8, 0);
  private readonly armLocalMats: THREE.Matrix4[] = [];
  private readonly rotorBaseMats: THREE.Matrix4[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly subDummy = new THREE.Object3D();
  private readonly parentMat = new THREE.Matrix4();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly rotZMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();

  constructor() {
    const patrols: Array<[number, number, number, number, number, number]> = [
      // [centerX, centerZ, radiusX, radiusZ, altitudeY, speed]
      [0, -45, 22, 48, 20, 0.55], // Right above the Start/Finish avenue
      [0, -145, 32, 58, 26, -0.46], // Low boulevard camera drone
      [40, -200, 62, 62, 60, 0.32], // High patrol orbiting Apex Spire
      [-80, -80, 55, 45, 28, 0.48],
      [80, -80, 55, 45, 31, -0.45],
      [0, -320, 42, 70, 26, 0.5], // Main boulevard drone
      [160, -360, 65, 50, 36, -0.38],
      [-160, -240, 60, 60, 32, 0.44],
      [240, -120, 50, 75, 40, 0.36],
      [-240, 40, 55, 65, 30, -0.46],
      [0, 160, 52, 52, 24, 0.48], // Sweeping over Central Park fountain
      [120, 160, 48, 55, 35, -0.4],
      [-120, 160, 48, 55, 38, 0.38],
      [0, -560, 35, 85, 38, 0.42], // Patrolling Golden Bay Suspension Bridge
      [0, -760, 35, 90, 46, -0.36],
      [190, -496, 55, 55, 56, 0.34], // Orbiting the Harbor Ferris Wheel
      [320, -240, 45, 85, 44, 0.38],
      [-320, -120, 45, 85, 42, -0.4],
    ];

    const ledColors = [0x38bdf8, 0x22c55e, 0xf43f5e, 0xfacc15, 0xa855f7];

    for (let idx = 0; idx < patrols.length; idx++) {
      const [cx, cz, rx, rz, y, speed] = patrols[idx];
      this.drones.push({
        centerX: cx,
        centerZ: cz,
        radiusX: rx,
        radiusZ: rz,
        baseY: y,
        speed,
        phase: idx * 0.9,
        bobAmp: 1.8 + (idx % 3) * 0.8,
        ledColor: ledColors[idx % ledColors.length],
        rotorAngle: idx * 0.7,
      });
    }

    for (const a of ARM_ANGLES) {
      this.subDummy.position.set(Math.cos(a) * 1.1, 0.12, -Math.sin(a) * 1.1);
      this.subDummy.rotation.set(0, a, 0);
      this.subDummy.scale.set(1, 1, 1);
      this.subDummy.updateMatrix();
      this.armLocalMats.push(this.subDummy.matrix.clone());

      this.subDummy.position.set(Math.cos(a) * 2.05, 0.3, -Math.sin(a) * 2.05);
      this.subDummy.rotation.set(-Math.PI / 2, 0, 0);
      this.subDummy.updateMatrix();
      this.rotorBaseMats.push(this.subDummy.matrix.clone());
    }

    const droneCount = this.drones.length;
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.7,
    });
    const podMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.25,
    });
    const armMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.4,
      metalness: 0.8,
    });
    const rotorMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.droneConeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const coneGeo = new THREE.ConeGeometry(4.2, 16, 12, 1, true);
    coneGeo.translate(0, -8, 0);

    this.droneFuselageMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1.1, 1.35, 0.7, 6),
      bodyMat,
      droneCount
    );
    this.dronePodMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.1, 0.65, 1.1),
      podMat,
      droneCount
    );
    this.droneArmMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.1, 0.16, 0.22),
      armMat,
      droneCount * 4
    );
    this.droneRotorMesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.95, 10),
      rotorMat,
      droneCount * 4
    );
    this.droneLedMesh = new THREE.InstancedMesh(
      new THREE.TorusGeometry(1.25, 0.14, 6, 16),
      ledMat,
      droneCount
    );
    this.droneConeMesh = new THREE.InstancedMesh(coneGeo, this.droneConeMat, droneCount);

    for (const m of [
      this.droneFuselageMesh,
      this.dronePodMesh,
      this.droneArmMesh,
      this.droneRotorMesh,
      this.droneLedMesh,
      this.droneConeMesh,
    ]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      this.group.add(m);
    }

    for (let i = 0; i < droneCount; i++) {
      this.tmpColor.setHex(i % 2 === 0 ? 0xf59e0b : 0x1e293b);
      this.dronePodMesh.setColorAt(i, this.tmpColor);

      this.tmpColor.setHex(this.drones[i].ledColor);
      this.droneLedMesh.setColorAt(i, this.tmpColor);
      this.droneConeMesh.setColorAt(i, this.tmpColor);
    }
    if (this.dronePodMesh.instanceColor) this.dronePodMesh.instanceColor.needsUpdate = true;
    if (this.droneLedMesh.instanceColor) this.droneLedMesh.instanceColor.needsUpdate = true;
    if (this.droneConeMesh.instanceColor) this.droneConeMesh.instanceColor.needsUpdate = true;

    this.blimp = this.buildSkylineBlimp();

    // Circling flocks over Central Park and the Coastal Bay (1 InstancedMesh of 32 flapping wings)
    for (let i = 0; i < 16; i++) {
      const overBay = i >= 8;
      this.birds.push({
        cx: overBay ? (i % 2 === 0 ? -90 : 120) : 0,
        cz: overBay ? -640 : 160,
        radius: 28 + (i % 5) * 12,
        y: (overBay ? 34 : 26) + (i % 4) * 5,
        speed: 0.45 + (i % 4) * 0.08,
        phase: i * 1.1,
      });
    }

    const wingGeo = new THREE.PlaneGeometry(1.2, 0.42);
    wingGeo.translate(0.6, 0, 0);
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      side: THREE.DoubleSide,
    });
    this.birdWingMesh = new THREE.InstancedMesh(wingGeo, wingMat, this.birds.length * 2);
    this.birdWingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.birdWingMesh.frustumCulled = false;
    this.group.add(this.birdWingMesh);

    this.update(0, 0, 0);
  }

  private buildSkylineBlimp(): THREE.Group {
    const blimp = new THREE.Group();

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.25,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.4,
    });
    const gondolaMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.6,
    });

    const hull = new THREE.Mesh(new THREE.SphereGeometry(14, 20, 14), hullMat);
    hull.scale.set(1, 0.92, 2.75);
    blimp.add(hull);

    const vFinGeo = new THREE.BoxGeometry(0.9, 20, 12);
    vFinGeo.translate(0, 0, 31);
    const hFinGeo = new THREE.BoxGeometry(20, 0.9, 12);
    hFinGeo.translate(0, 0, 31);
    const mergedFins = mergeGeometries([vFinGeo, hFinGeo], false) ?? vFinGeo;
    hFinGeo.dispose();
    if (mergedFins !== vFinGeo) vFinGeo.dispose();
    blimp.add(new THREE.Mesh(mergedFins, finMat));

    const gondola = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4.2, 13), gondolaMat);
    gondola.position.set(0, -14.2, -2);
    blimp.add(gondola);

    const bbMat = createBillboardMaterials()[0];
    const signL = new THREE.PlaneGeometry(34, 11);
    signL.rotateY(-Math.PI / 2);
    signL.translate(-14.3, 0, 0);
    const signR = new THREE.PlaneGeometry(34, 11);
    signR.rotateY(Math.PI / 2);
    signR.translate(14.3, 0, 0);
    const mergedSigns = mergeGeometries([signL, signR], false) ?? signL;
    signR.dispose();
    if (mergedSigns !== signL) signL.dispose();
    blimp.add(new THREE.Mesh(mergedSigns, bbMat));

    const noseLight = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    noseLight.position.set(0, 0, -39);
    const tailLight = new THREE.Mesh(
      new THREE.SphereGeometry(1.4, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e })
    );
    tailLight.position.set(0, 10.5, 34);
    blimp.add(noseLight, tailLight);

    this.group.add(blimp);
    return blimp;
  }

  getDroneConeState(): { opacity: number; visible: boolean } {
    return {
      opacity: this.droneConeMat.opacity,
      visible: this.droneConeMesh.visible,
    };
  }

  update(dt: number, time: number, nightFactor: number): void {
    // 1. Update batched patrolling sky drones (fade scanner cones out completely in daylight)
    const coneVis = Math.max(0, Math.min(1, (nightFactor - 0.2) / 0.8));
    this.droneConeMat.opacity = coneVis * 0.24;
    this.droneConeMesh.visible = coneVis > 0.01;

    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      const angle = time * d.speed + d.phase;
      const nextAngle = angle + 0.05 * Math.sign(d.speed);

      const x = d.centerX + Math.cos(angle) * d.radiusX;
      const z = d.centerZ + Math.sin(angle) * d.radiusZ;
      const y = d.baseY + Math.sin(time * 1.6 + d.phase) * d.bobAmp;

      const nx = d.centerX + Math.cos(nextAngle) * d.radiusX;
      const nz = d.centerZ + Math.sin(nextAngle) * d.radiusZ;

      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0.14, Math.atan2(nx - x, nz - z), 0, 'YXZ');
      this.dummy.scale.setScalar(1.35);
      this.dummy.updateMatrix();
      this.parentMat.copy(this.dummy.matrix);

      this.droneFuselageMesh.setMatrixAt(i, this.parentMat);

      this.tmpMat.multiplyMatrices(this.parentMat, this.podLocalMat);
      this.dronePodMesh.setMatrixAt(i, this.tmpMat);

      this.tmpMat.multiplyMatrices(this.parentMat, this.ledLocalMat);
      this.droneLedMesh.setMatrixAt(i, this.tmpMat);

      this.tmpMat.multiplyMatrices(this.parentMat, this.coneLocalMat);
      this.droneConeMesh.setMatrixAt(i, this.tmpMat);

      d.rotorAngle += dt * 28;
      this.rotZMat.makeRotationZ(d.rotorAngle);

      const baseSubIdx = i * 4;
      for (let a = 0; a < 4; a++) {
        this.tmpMat.multiplyMatrices(this.parentMat, this.armLocalMats[a]);
        this.droneArmMesh.setMatrixAt(baseSubIdx + a, this.tmpMat);

        this.tmpMat.multiplyMatrices(this.rotorBaseMats[a], this.rotZMat);
        this.tmpMat.premultiply(this.parentMat);
        this.droneRotorMesh.setMatrixAt(baseSubIdx + a, this.tmpMat);
      }

      const blink = Math.sin(time * 5 + i) > -0.35;
      this.tmpColor.setHex(blink ? d.ledColor : 0x1e293b);
      this.droneLedMesh.setColorAt(i, this.tmpColor);
    }

    this.droneFuselageMesh.instanceMatrix.needsUpdate = true;
    this.dronePodMesh.instanceMatrix.needsUpdate = true;
    this.droneArmMesh.instanceMatrix.needsUpdate = true;
    this.droneRotorMesh.instanceMatrix.needsUpdate = true;
    this.droneLedMesh.instanceMatrix.needsUpdate = true;
    this.droneConeMesh.instanceMatrix.needsUpdate = true;
    if (this.droneLedMesh.instanceColor) {
      this.droneLedMesh.instanceColor.needsUpdate = true;
    }

    // 2. Cruise the glowing Skyline Blimp majestically above Downtown
    this.blimpAngle += dt * 0.055;
    const bx = Math.cos(this.blimpAngle) * 260;
    const bz = -180 + Math.sin(this.blimpAngle) * 220;
    const by = 112 + Math.sin(time * 0.45) * 4;
    this.blimp.position.set(bx, by, bz);
    const tx = -Math.sin(this.blimpAngle) * 260;
    const tz = Math.cos(this.blimpAngle) * 220;
    this.blimp.rotation.y = Math.atan2(-tx, -tz);

    // 3. Flapping circling birds over Central Park & Coastal Bay (1 batched InstancedMesh)
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      const a = time * b.speed + b.phase;
      const x = b.cx + Math.cos(a) * b.radius;
      const z = b.cz + Math.sin(a) * b.radius;
      const y = b.y + Math.sin(time * 2 + b.phase) * 1.2;
      const flap = Math.sin(time * 9 + b.phase) * 0.48;

      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, -a, 0, 'YXZ');
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.parentMat.copy(this.dummy.matrix);

      // Left wing
      this.subDummy.position.set(0, 0, 0);
      this.subDummy.rotation.set(-Math.PI / 2, Math.PI, -flap);
      this.subDummy.scale.set(1, 1, 1);
      this.subDummy.updateMatrix();
      this.tmpMat.multiplyMatrices(this.parentMat, this.subDummy.matrix);
      this.birdWingMesh.setMatrixAt(i * 2, this.tmpMat);

      // Right wing
      this.subDummy.rotation.set(-Math.PI / 2, 0, flap);
      this.subDummy.updateMatrix();
      this.tmpMat.multiplyMatrices(this.parentMat, this.subDummy.matrix);
      this.birdWingMesh.setMatrixAt(i * 2 + 1, this.tmpMat);
    }
    this.birdWingMesh.instanceMatrix.needsUpdate = true;
  }
}
