import * as THREE from 'three';
import { CITY_CONFIG } from './cityData';

interface Pedestrian {
  x: number;
  z: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  minBound: number;
  maxBound: number;
  speed: number;
  phase: number;
  heightScale: number;
  dodgeOffset: number;
}

export class PedestrianSystem {
  readonly group = new THREE.Group();

  private readonly peds: Pedestrian[] = [];
  private activeCount = 0;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly torsoMesh: THREE.InstancedMesh;
  private readonly legLMesh: THREE.InstancedMesh;
  private readonly legRMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    // Spawn ~170 pedestrians strolling along downtown sidewalks and Central Park walkways
    const halfRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
    const sidewalkDist = halfRoad + 2.6; // Middle of the concrete sidewalk
    const avenues = [-320, -240, -160, -80, 0, 80, 160, 240, 320];
    const crossStreets = [-400, -320, -240, -160, -80, 0, 80, 160, 240];

    let idx = 0;

    // Pedestrians strolling N-S sidewalks (densest around central downtown & Apex Plaza)
    for (const aveX of avenues) {
      const perSide = Math.abs(aveX) <= 160 ? 6 : 3;
      for (const side of [-1, 1] as const) {
        for (let k = 0; k < perSide; k++) {
          const dir: 1 | -1 = (idx + k) % 2 === 0 ? 1 : -1;
          const minZ = -450;
          const maxZ = 370;
          const frac = ((idx * 97 + k * 149) % 1000) / 1000;
          const z = minZ + frac * (maxZ - minZ);
          this.peds.push({
            x: aveX + side * (sidewalkDist + ((idx % 3) - 1) * 0.55),
            z,
            axis: 'z',
            dir,
            minBound: minZ,
            maxBound: maxZ,
            speed: 1.45 + (idx % 5) * 0.22,
            phase: (idx * 1.37) % (Math.PI * 2),
            heightScale: 0.92 + (idx % 4) * 0.06,
            dodgeOffset: 0,
          });
          idx++;
        }
      }
    }

    // Pedestrians strolling E-W sidewalks
    for (const stZ of crossStreets) {
      const perSide = Math.abs(stZ + 80) <= 200 ? 4 : 2;
      for (const side of [-1, 1] as const) {
        for (let k = 0; k < perSide; k++) {
          const dir: 1 | -1 = (idx + k) % 2 === 0 ? 1 : -1;
          const minX = -440;
          const maxX = 440;
          const frac = ((idx * 131 + k * 181) % 1000) / 1000;
          const x = minX + frac * (maxX - minX);
          this.peds.push({
            x,
            z: stZ + side * (sidewalkDist + ((idx % 3) - 1) * 0.5),
            axis: 'x',
            dir,
            minBound: minX,
            maxBound: maxX,
            speed: 1.4 + (idx % 4) * 0.24,
            phase: (idx * 1.91) % (Math.PI * 2),
            heightScale: 0.9 + (idx % 5) * 0.05,
            dodgeOffset: 0,
          });
          idx++;
        }
      }
    }

    const count = this.peds.length;

    const headGeo = new THREE.SphereGeometry(0.18, 7, 6);
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.68, 0.24);
    const legGeo = new THREE.BoxGeometry(0.14, 0.72, 0.16);
    legGeo.translate(0, -0.34, 0); // Pivot at hip for clean walking swing!

    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
    const torsoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });

    this.headMesh = new THREE.InstancedMesh(headGeo, headMat, count);
    this.torsoMesh = new THREE.InstancedMesh(torsoGeo, torsoMat, count);
    this.legLMesh = new THREE.InstancedMesh(legGeo, legMat, count);
    this.legRMesh = new THREE.InstancedMesh(legGeo, legMat, count);

    this.headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.torsoMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.legLMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.legRMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.headMesh.frustumCulled = false;
    this.torsoMesh.frustumCulled = false;
    this.legLMesh.frustumCulled = false;
    this.legRMesh.frustumCulled = false;

    this.torsoMesh.castShadow = true;

    const skinPalette = [0xf5d0b5, 0xe8b496, 0xc68b59, 0x8d5524, 0xf1c27d];
    const jacketPalette = [
      0xe11d48, 0x2563eb, 0xf59e0b, 0x059669, 0x7c3aed,
      0xf8fafc, 0x334155, 0x0ea5e9, 0xea580c, 0xec4899,
    ];
    const pantsPalette = [0x1e293b, 0x334155, 0x1e3a5f, 0x475569, 0x3f3f46];

    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      col.setHex(skinPalette[i % skinPalette.length]);
      this.headMesh.setColorAt(i, col);

      col.setHex(jacketPalette[(i * 3) % jacketPalette.length]);
      this.torsoMesh.setColorAt(i, col);

      col.setHex(pantsPalette[(i * 7) % pantsPalette.length]);
      this.legLMesh.setColorAt(i, col);
      this.legRMesh.setColorAt(i, col);
    }

    this.group.add(this.headMesh, this.torsoMesh, this.legLMesh, this.legRMesh);
    this.activeCount = count;
    this.syncAllPedTransforms(0);
  }

  setDensity(multiplier: number): void {
    const clamped = Math.max(0.15, Math.min(1, multiplier));
    const nextCount = Math.max(8, Math.min(this.peds.length, Math.round(this.peds.length * clamped)));
    this.activeCount = nextCount;
    this.headMesh.count = nextCount;
    this.torsoMesh.count = nextCount;
    this.legLMesh.count = nextCount;
    this.legRMesh.count = nextCount;
    this.syncAllPedTransforms(0);
    this.headMesh.computeBoundingSphere();
    this.torsoMesh.computeBoundingSphere();
    this.legLMesh.computeBoundingSphere();
    this.legRMesh.computeBoundingSphere();
  }

  update(dt: number, time: number, playerPos: THREE.Vector3): void {
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.peds[i];

      // Walk forward along sidewalk
      if (p.axis === 'z') {
        p.z += p.dir * p.speed * dt;
        if (p.z > p.maxBound) p.dir = -1;
        if (p.z < p.minBound) p.dir = 1;
      } else {
        p.x += p.dir * p.speed * dt;
        if (p.x > p.maxBound) p.dir = -1;
        if (p.x < p.minBound) p.dir = 1;
      }

      // Reactive sidestep if player car gets close to the sidewalk!
      const dx = p.x - playerPos.x;
      const dz = p.z - playerPos.z;
      const dist2 = dx * dx + dz * dz;
      let targetDodge = 0;
      if (dist2 < 10 * 10) {
        const pushSign = p.axis === 'z' ? (dx >= 0 ? 1 : -1) : (dz >= 0 ? 1 : -1);
        targetDodge = pushSign * 2.2;
      }
      p.dodgeOffset += (targetDodge - p.dodgeOffset) * Math.min(1, dt * 8);
    }

    this.syncAllPedTransforms(time);
  }

  private syncAllPedTransforms(time: number): void {
    const baseY = CITY_CONFIG.GROUND_Y + 0.16;
    const d = this.dummy;

    for (let i = 0; i < this.activeCount; i++) {
      const p = this.peds[i];
      const wx = p.axis === 'z' ? p.x + p.dodgeOffset : p.x;
      const wz = p.axis === 'x' ? p.z + p.dodgeOffset : p.z;
      const yaw =
        p.axis === 'z'
          ? p.dir === 1
            ? 0
            : Math.PI
          : p.dir === 1
            ? Math.PI / 2
            : -Math.PI / 2;

      const stride = Math.sin(time * p.speed * 4.2 + p.phase);
      const bob = Math.abs(stride) * 0.05;
      const s = p.heightScale;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      // Head
      d.position.set(wx, baseY + (1.62 + bob) * s, wz);
      d.rotation.set(0, yaw, 0);
      d.scale.setScalar(s);
      d.updateMatrix();
      this.headMesh.setMatrixAt(i, d.matrix);

      // Torso
      d.position.set(wx, baseY + (1.1 + bob) * s, wz);
      d.rotation.set(0, yaw, stride * 0.04);
      d.scale.setScalar(s);
      d.updateMatrix();
      this.torsoMesh.setMatrixAt(i, d.matrix);

      // Left & Right Swinging Legs
      const hipY = baseY + 0.75 * s;
      const hipOff = 0.11 * s;

      d.position.set(wx - cos * hipOff, hipY, wz + sin * hipOff);
      d.rotation.set(stride * 0.52, yaw, 0);
      d.scale.setScalar(s);
      d.updateMatrix();
      this.legLMesh.setMatrixAt(i, d.matrix);

      d.position.set(wx + cos * hipOff, hipY, wz - sin * hipOff);
      d.rotation.set(-stride * 0.52, yaw, 0);
      d.scale.setScalar(s);
      d.updateMatrix();
      this.legRMesh.setMatrixAt(i, d.matrix);
    }

    this.headMesh.instanceMatrix.needsUpdate = true;
    this.torsoMesh.instanceMatrix.needsUpdate = true;
    this.legLMesh.instanceMatrix.needsUpdate = true;
    this.legRMesh.instanceMatrix.needsUpdate = true;
  }
}
