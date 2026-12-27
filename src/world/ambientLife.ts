import * as THREE from 'three';
import { CITY_CONFIG, getBridgeHeight } from './cityData';

type VehicleKind = 'sedan' | 'taxi' | 'coupe' | 'van' | 'bus';

export interface TrafficPoint {
  x: number;
  z: number;
  isBus: boolean;
}

interface TrafficCar {
  kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  laneCoord: number;
  cruiseSpeed: number;
  currentSpeed: number;
  halfLength: number;
  bodyW: number;
  bodyH: number;
  bodyL: number;
  bodyY: number;
  cabinW: number;
  cabinH: number;
  cabinL: number;
  cabinY: number;
  hasRoofSign: boolean;
  minBound: number;
  maxBound: number;
  braking: boolean;
}

interface Sailboat {
  x: number;
  z: number;
  speed: number;
  dir: 1 | -1;
  phase: number;
  mesh: THREE.Group;
}

interface Cloud {
  x: number;
  y: number;
  z: number;
  speed: number;
  mesh: THREE.Group;
}

export class AmbientLifeSystem {
  readonly group = new THREE.Group();

  private readonly traffic: TrafficCar[] = [];
  private readonly trafficPoints: TrafficPoint[] = [];
  private readonly activeTrafficPoints: TrafficPoint[] = [];
  private activeTrafficCount = 0;
  private readonly boats: Sailboat[] = [];
  private readonly clouds: Cloud[] = [];

  // Ultra-fast InstancedMeshes for ALL traffic vehicles (~6 draw calls total!)
  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly cabinMesh: THREE.InstancedMesh;
  private readonly wheelMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly tailMesh: THREE.InstancedMesh;
  private readonly roofSignMesh: THREE.InstancedMesh;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly brakeRed = new THREE.Color(0xff4455);
  private readonly idleRed = new THREE.Color(0xb91c1c);

  constructor() {
    this.buildTrafficData();

    const count = this.traffic.length;
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 8);
    wheelGeo.rotateZ(Math.PI / 2);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.42,
    });
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.14,
      metalness: 0.85,
    });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const signMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    this.bodyMesh = new THREE.InstancedMesh(unitBox, bodyMat, count);
    this.cabinMesh = new THREE.InstancedMesh(unitBox, cabinMat, count);
    this.wheelMesh = new THREE.InstancedMesh(wheelGeo, wheelMat, count * 4);
    this.headMesh = new THREE.InstancedMesh(unitBox, headMat, count * 2);
    this.tailMesh = new THREE.InstancedMesh(unitBox, tailMat, count * 2);
    this.roofSignMesh = new THREE.InstancedMesh(unitBox, signMat, count);

    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wheelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tailMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.roofSignMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.bodyMesh.frustumCulled = false;
    this.cabinMesh.frustumCulled = false;
    this.wheelMesh.frustumCulled = false;
    this.headMesh.frustumCulled = false;
    this.tailMesh.frustumCulled = false;
    this.roofSignMesh.frustumCulled = false;

    this.bodyMesh.castShadow = true;

    const sedanPalette = [
      0x2563eb, 0xf8fafc, 0x94a3b8, 0x10b981, 0x6366f1,
      0xec4899, 0x334155, 0x0ea5e9, 0xd946ef, 0x14b8a6, 0xea580c,
    ];

    for (let i = 0; i < count; i++) {
      const c = this.traffic[i];
      const hex =
        c.kind === 'taxi'
          ? 0xfacc15
          : c.kind === 'bus'
            ? 0x0284c7
            : c.kind === 'van'
              ? 0xf1f5f9
              : sedanPalette[i % sedanPalette.length];
      this.tmpColor.setHex(hex);
      this.bodyMesh.setColorAt(i, this.tmpColor);
      this.tailMesh.setColorAt(i * 2, this.idleRed);
      this.tailMesh.setColorAt(i * 2 + 1, this.idleRed);
    }

    this.group.add(
      this.bodyMesh,
      this.cabinMesh,
      this.wheelMesh,
      this.headMesh,
      this.tailMesh,
      this.roofSignMesh
    );

    this.activeTrafficCount = count;
    this.syncActiveTrafficPoints();
    this.syncAllTrafficTransforms();

    this.spawnSailboats();
    this.spawnClouds();
  }

  setDensity(multiplier: number): void {
    const clamped = Math.max(0.15, Math.min(1, multiplier));
    const nextCount = Math.max(4, Math.min(this.traffic.length, Math.round(this.traffic.length * clamped)));
    this.activeTrafficCount = nextCount;
    this.bodyMesh.count = nextCount;
    this.cabinMesh.count = nextCount;
    this.wheelMesh.count = nextCount * 4;
    this.headMesh.count = nextCount * 2;
    this.tailMesh.count = nextCount * 2;
    this.roofSignMesh.count = nextCount;
    this.syncActiveTrafficPoints();
    this.syncAllTrafficTransforms();
    this.bodyMesh.computeBoundingSphere();
    this.cabinMesh.computeBoundingSphere();
    this.wheelMesh.computeBoundingSphere();
    this.headMesh.computeBoundingSphere();
    this.tailMesh.computeBoundingSphere();
    this.roofSignMesh.computeBoundingSphere();
  }

  getTrafficPoints(): readonly TrafficPoint[] {
    return this.activeTrafficPoints;
  }

  private syncActiveTrafficPoints(): void {
    this.activeTrafficPoints.length = 0;
    for (let i = 0; i < this.activeTrafficCount; i++) {
      this.activeTrafficPoints.push(this.trafficPoints[i]);
    }
  }

  private buildTrafficData(): void {
    const pickKind = (n: number): VehicleKind => {
      const m = n % 11;
      if (m === 0 || m === 5) return 'taxi';
      if (m === 2) return 'bus';
      if (m === 4 || m === 9) return 'van';
      if (m === 7) return 'coupe';
      return 'sedan';
    };

    const addVehicle = (
      idx: number,
      x: number,
      z: number,
      axis: 'x' | 'z',
      dir: 1 | -1,
      laneCoord: number,
      minBound: number,
      maxBound: number
    ) => {
      const kind = pickKind(idx);
      const yaw =
        axis === 'z'
          ? dir === -1
            ? 0
            : Math.PI
          : dir === 1
            ? -Math.PI / 2
            : Math.PI / 2;

      const dims =
        kind === 'bus'
          ? { bw: 2.35, bh: 2.35, bl: 8.4, by: 1.55, cw: 2.4, ch: 0.9, cl: 7.4, cy: 1.95, hl: 4.35, sign: true }
          : kind === 'van'
            ? { bw: 2.05, bh: 1.6, bl: 5.0, by: 1.15, cw: 1.92, ch: 0.65, cl: 1.8, cy: 1.48, hl: 2.6, sign: false }
            : kind === 'coupe'
              ? { bw: 1.88, bh: 0.54, bl: 4.2, by: 0.54, cw: 1.52, ch: 0.44, cl: 1.75, cy: 0.96, hl: 2.15, sign: false }
              : { bw: 1.88, bh: 0.64, bl: 4.05, by: 0.56, cw: 1.54, ch: 0.54, cl: 2.05, cy: 1.08, hl: 2.1, sign: kind === 'taxi' };

      const baseSpd = kind === 'bus' ? 11.5 : kind === 'coupe' ? 19.5 : 15 + (idx % 4) * 1.8;

      this.traffic.push({
        kind,
        x,
        y: CITY_CONFIG.GROUND_Y,
        z,
        pitch: 0,
        yaw,
        axis,
        dir,
        laneCoord,
        cruiseSpeed: baseSpd,
        currentSpeed: baseSpd,
        halfLength: dims.hl,
        bodyW: dims.bw,
        bodyH: dims.bh,
        bodyL: dims.bl,
        bodyY: dims.by,
        cabinW: dims.cw,
        cabinH: dims.ch,
        cabinL: dims.cl,
        cabinY: dims.cy,
        hasRoofSign: dims.sign,
        minBound,
        maxBound,
        braking: false,
      });
      this.trafficPoints.push({ x, z, isBus: kind === 'bus' });
    };

    const avenues = [-320, -240, -160, -80, 0, 80, 160, 240, 320];
    let idx = 0;

    // Dense North-South traffic (extra busy on Central Avenue x=0 & Bridge!)
    for (const aveX of avenues) {
      const carsPerDir = aveX === 0 ? 6 : Math.abs(aveX) <= 160 ? 3 : 2;
      for (const dir of [-1, 1] as const) {
        const minZ = aveX === 0 ? -920 : -450;
        const maxZ = 370;
        const span = maxZ - minZ;

        for (let k = 0; k < carsPerDir; k++) {
          const laneSub = k % 2 === 0 ? 3.4 : 7.4;
          const laneOffset = dir === -1 ? laneSub : -laneSub;
          const x = aveX + laneOffset;
          const z = minZ + ((k + 0.16 + ((idx * 31) % 45) / 100) / carsPerDir) * span;

          if (aveX === 0 && Math.abs(z - 18) < 34) continue;
          addVehicle(idx++, x, z, 'z', dir, x, minZ, maxZ);
        }
      }
    }

    // East-West cross avenue traffic
    const crossStreets = [-400, -320, -240, -160, -80, 0, 80, 160, 240];
    for (const stZ of crossStreets) {
      const carsPerDir = Math.abs(stZ + 80) <= 160 ? 2 : 1;
      for (const dir of [-1, 1] as const) {
        const minX = -440;
        const maxX = 440;
        const span = maxX - minX;

        for (let k = 0; k < carsPerDir; k++) {
          const laneSub = k % 2 === 0 ? 3.4 : 7.4;
          const laneOffset = dir === 1 ? laneSub : -laneSub;
          const z = stZ + laneOffset;
          const x = minX + ((k + 0.22 + ((idx * 47) % 45) / 100) / carsPerDir) * span;
          if (stZ === 0 && Math.abs(x) < 42) continue;
          addVehicle(idx++, x, z, 'x', dir, z, minX, maxX);
        }
      }
    }
  }

  private spawnSailboats(): void {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.5 });
    const sailMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 });

    const boatConfigs: Array<[number, number, 1 | -1, number]> = [
      [-280, -610, 1, 5.5],
      [210, -660, -1, 6.2],
      [-120, -760, 1, 4.8],
      [340, -790, -1, 5.2],
      [-420, -700, 1, 6.8],
      [110, -575, -1, 4.4],
      [-210, -855, 1, 5.9],
      [480, -640, -1, 5.0],
    ];

    boatConfigs.forEach(([x, z, dir, speed], i) => {
      const boat = new THREE.Group();

      const hull = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.8, 3.6), hullMat);
      hull.position.y = 0.6;
      const bow = new THREE.Mesh(new THREE.ConeGeometry(2.4, 4.2, 4), trimMat);
      bow.rotation.z = -Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(7.2, 0.7, 0);
      boat.add(hull, bow);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 13, 6), mastMat);
      mast.position.set(0.5, 7.5, 0);
      boat.add(mast);

      const sailShape = new THREE.Shape();
      sailShape.moveTo(0, 0);
      sailShape.lineTo(-6.2, 0);
      sailShape.lineTo(0, 11.5);
      sailShape.closePath();
      const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), sailMat);
      sail.position.set(0.4, 2.2, 0);
      boat.add(sail);

      boat.rotation.y = dir === 1 ? 0 : Math.PI;
      boat.position.set(x, CITY_CONFIG.WATER_Y, z);
      this.group.add(boat);

      this.boats.push({ x, z, speed, dir, phase: i * 1.3, mesh: boat });
    });
  }

  private spawnClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
      transparent: true,
      opacity: 0.88,
    });
    const puffGeo = new THREE.DodecahedronGeometry(1, 0);

    for (let i = 0; i < 30; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const rx = 18 + ((i * 7 + p * 11) % 16);
        const ry = 8 + ((i * 5 + p * 3) % 7);
        const rz = 14 + ((i * 13 + p * 5) % 12);
        m.scale.set(rx, ry, rz);
        m.position.set((p - (puffs - 1) * 0.5) * 18, (p % 2) * 3.5, ((p * 7) % 9) - 4);
        cloud.add(m);
      }

      const x = -950 + ((i * 193) % 1900);
      const y = 165 + ((i * 47) % 110);
      const z = -1150 + ((i * 257) % 1900);
      cloud.position.set(x, y, z);
      this.group.add(cloud);

      this.clouds.push({
        x,
        y,
        z,
        speed: 4.5 + (i % 5) * 1.4,
        mesh: cloud,
      });
    }
  }

  update(
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3
  ): number {
    let bumpImpact = 0;
    let tailColorDirty = false;
    const activeCount = this.activeTrafficCount;

    for (let i = 0; i < activeCount; i++) {
      const car = this.traffic[i];

      let targetSpeed = car.cruiseSpeed;
      const toPlayerX = playerPos.x - car.x;
      const toPlayerZ = playerPos.z - car.z;
      if (car.axis === 'z') {
        const ahead = toPlayerZ * car.dir;
        if (Math.abs(toPlayerX) < 3.0 && ahead > 0 && ahead < car.halfLength + 13) {
          targetSpeed = 0;
        }
      } else {
        const ahead = toPlayerX * car.dir;
        if (Math.abs(toPlayerZ) < 3.0 && ahead > 0 && ahead < car.halfLength + 13) {
          targetSpeed = 0;
        }
      }

      if (targetSpeed > 0) {
        for (let j = 0; j < activeCount; j++) {
          if (i === j) continue;
          const other = this.traffic[j];
          if (other.axis !== car.axis || other.dir !== car.dir) continue;
          if (Math.abs(other.laneCoord - car.laneCoord) > 2.2) continue;
          const gap =
            car.axis === 'z' ? (other.z - car.z) * car.dir : (other.x - car.x) * car.dir;
          const safeDist = car.halfLength + other.halfLength + 7.5;
          if (gap > 0 && gap < safeDist) {
            targetSpeed = Math.min(targetSpeed, other.currentSpeed * 0.85);
            break;
          }
        }
      }

      const isBraking = targetSpeed < car.currentSpeed - 1.5;
      if (isBraking !== car.braking) {
        car.braking = isBraking;
        const c = isBraking ? this.brakeRed : this.idleRed;
        this.tailMesh.setColorAt(i * 2, c);
        this.tailMesh.setColorAt(i * 2 + 1, c);
        tailColorDirty = true;
      }

      car.currentSpeed += (targetSpeed - car.currentSpeed) * Math.min(1, dt * (isBraking ? 6.5 : 2.5));

      if (car.axis === 'z') {
        car.z += car.dir * car.currentSpeed * dt;
        if (car.z > car.maxBound) car.z = car.minBound;
        if (car.z < car.minBound) car.z = car.maxBound;
      } else {
        car.x += car.dir * car.currentSpeed * dt;
        if (car.x > car.maxBound) car.x = car.minBound;
        if (car.x < car.minBound) car.x = car.maxBound;
      }

      this.trafficPoints[i].x = car.x;
      this.trafficPoints[i].z = car.z;

      const bridgeY = getBridgeHeight(car.x, car.z);
      car.y = bridgeY !== null ? bridgeY : CITY_CONFIG.GROUND_Y;
      if (bridgeY !== null && car.axis === 'z') {
        const aheadY = getBridgeHeight(car.x, car.z + car.dir * 2) ?? bridgeY;
        car.pitch = Math.atan2(aheadY - bridgeY, 2) * (car.dir === -1 ? 1 : -1);
      } else {
        car.pitch = 0;
      }

      // Collision with player car
      const dx = playerPos.x - car.x;
      const dz = playerPos.z - car.z;
      const dy = Math.abs(playerPos.y - (car.y + 0.8));
      const minDist = car.kind === 'bus' ? 4.4 : 3.2;
      const dist2 = dx * dx + dz * dz;
      if (dy < 2.6 && dist2 < minDist * minDist && dist2 > 0.001) {
        const dist = Math.sqrt(dist2);
        const nx = dx / dist;
        const nz = dz / dist;
        const push = minDist - dist;
        playerPos.x += nx * push;
        playerPos.z += nz * push;

        const vn = playerVel.x * nx + playerVel.z * nz;
        if (vn < 0) {
          bumpImpact = Math.max(bumpImpact, Math.min(1, Math.abs(vn) / 22));
          playerVel.x -= 1.3 * vn * nx;
          playerVel.z -= 1.3 * vn * nz;
          playerVel.multiplyScalar(0.84);
        }
      }

      this.writeTrafficTransform(i, car);
    }

    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
    this.wheelMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.instanceMatrix.needsUpdate = true;
    this.tailMesh.instanceMatrix.needsUpdate = true;
    this.roofSignMesh.instanceMatrix.needsUpdate = true;
    if (tailColorDirty && this.tailMesh.instanceColor) {
      this.tailMesh.instanceColor.needsUpdate = true;
    }

    // 2. Sailboats gliding across the Coastal Bay
    for (const b of this.boats) {
      b.x += b.dir * b.speed * dt;
      if (b.x > 760) b.x = -760;
      if (b.x < -760) b.x = 760;
      b.mesh.position.set(b.x, CITY_CONFIG.WATER_Y + Math.sin(time * 2 + b.phase) * 0.2, b.z);
      b.mesh.rotation.z = Math.sin(time * 1.5 + b.phase) * 0.04;
    }

    // 3. Sky clouds drifting gently
    for (const c of this.clouds) {
      c.x += c.speed * dt;
      if (c.x > 1050) c.x = -1050;
      c.mesh.position.x = c.x;
    }

    return bumpImpact;
  }

  private syncAllTrafficTransforms(): void {
    for (let i = 0; i < this.activeTrafficCount; i++) {
      this.writeTrafficTransform(i, this.traffic[i]);
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
    this.wheelMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.instanceMatrix.needsUpdate = true;
    this.tailMesh.instanceMatrix.needsUpdate = true;
    this.roofSignMesh.instanceMatrix.needsUpdate = true;
  }

  private writeTrafficTransform(i: number, car: TrafficCar): void {
    const d = this.dummy;
    const cosY = Math.cos(car.yaw);
    const sinY = Math.sin(car.yaw);
    const placeLocal = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => {
      const wx = car.x + lx * cosY + lz * sinY;
      const wz = car.z - lx * sinY + lz * cosY;
      d.position.set(wx, car.y + ly, wz);
      d.rotation.set(car.pitch, car.yaw, 0, 'YXZ');
      d.scale.set(sx, sy, sz);
      d.updateMatrix();
    };

    // Body
    placeLocal(0, car.bodyY, 0, car.bodyW, car.bodyH, car.bodyL);
    this.bodyMesh.setMatrixAt(i, d.matrix);

    // Cabin / Window Band
    placeLocal(0, car.cabinY, car.kind === 'van' ? -1.4 : 0.1, car.cabinW, car.cabinH, car.cabinL);
    this.cabinMesh.setMatrixAt(i, d.matrix);

    // Roof Sign (Taxi light / Bus destination LED)
    if (car.hasRoofSign) {
      if (car.kind === 'bus') {
        placeLocal(0, 2.55, -car.bodyL * 0.5 - 0.04, 1.5, 0.28, 0.12);
      } else {
        placeLocal(0, 1.44, 0.05, 0.64, 0.22, 0.28);
      }
    } else {
      d.scale.set(0, 0, 0);
      d.updateMatrix();
    }
    this.roofSignMesh.setMatrixAt(i, d.matrix);

    // 4 Wheels
    const wxOff = car.bodyW * 0.5;
    const wzOff = car.bodyL * 0.31;
    const wScale = car.kind === 'bus' ? 1.25 : 1.0;
    const wCoords: Array<[number, number]> = [
      [-wxOff, -wzOff],
      [wxOff, -wzOff],
      [-wxOff, wzOff],
      [wxOff, wzOff],
    ];
    for (let w = 0; w < 4; w++) {
      placeLocal(wCoords[w][0], 0.36 * wScale, wCoords[w][1], wScale, wScale, wScale);
      this.wheelMesh.setMatrixAt(i * 4 + w, d.matrix);
    }

    // Headlights & Taillights
    const lxOff = car.bodyW * 0.34;
    const frontZ = -car.bodyL * 0.5 - 0.04;
    const rearZ = car.bodyL * 0.5 + 0.04;
    const ly = car.kind === 'bus' ? 0.85 : 0.6;
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      placeLocal(side * lxOff, ly, frontZ, 0.34, 0.16, 0.08);
      this.headMesh.setMatrixAt(i * 2 + s, d.matrix);

      placeLocal(side * lxOff, ly + 0.04, rearZ, 0.38, 0.18, 0.08);
      this.tailMesh.setMatrixAt(i * 2 + s, d.matrix);
    }
  }
}
