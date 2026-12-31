import * as THREE from 'three';
import { CITY_CONFIG, getBridgeHeight } from './cityData';
import {
  getCanyonRoadCenterZ,
  getCanyonRoadSlopeZ,
  getCanyonRoadYaw,
  getRoadCenterX,
  getRoadSlopeX,
  sampleSurface,
} from './worldData';
import { TRAFFIC_LIGHT_CONFIG, getIntersectionSignal } from './trafficLights';

type VehicleKind = 'sedan' | 'taxi' | 'coupe' | 'van' | 'bus';
export type TrafficRoute = 'city' | 'alpine_bridge' | 'south_highway' | 'canyon_highway';

export interface TrafficPoint {
  x: number;
  z: number;
  isBus: boolean;
}

export interface TrafficUpdateResult {
  bumpImpact: number;
  hornTriggered: boolean;
  hornIsHeavy: boolean;
  hornIntensity: number;
  nearMissCount: number;
}

export interface TrafficCarDebug {
  route: TrafficRoute;
  kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  currentSpeed: number;
  braking: boolean;
}

interface TrafficCar {
  route: TrafficRoute;
  kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  laneCoord: number;
  laneOffset: number;
  progress: number;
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
  hornCooldown: number;
  nearMissCooldown: number;
  nearMissArmed: boolean;
}

interface Sailboat {
  x: number;
  z: number;
  speed: number;
  dir: 1 | -1;
  phase: number;
}

interface CloudPuff {
  ox: number;
  oy: number;
  oz: number;
  rx: number;
  ry: number;
  rz: number;
}

interface Cloud {
  x: number;
  y: number;
  z: number;
  speed: number;
  puffs: CloudPuff[];
}

export class AmbientLifeSystem {
  readonly group = new THREE.Group();

  private readonly traffic: TrafficCar[] = [];
  private readonly trafficPoints: TrafficPoint[] = [];
  private readonly activeTrafficPoints: TrafficPoint[] = [];
  private activeTrafficCount = 0;
  private globalHornCooldown = 0;
  private globalNearMissCooldown = 0;

  private readonly boats: Sailboat[] = [];
  private readonly clouds: Cloud[] = [];

  // Batched InstancedMeshes for all sailboats (4 draw calls vs 32) & all cloud puffs (1 draw call vs ~120)
  private boatHullMesh!: THREE.InstancedMesh;
  private boatBowMesh!: THREE.InstancedMesh;
  private boatMastMesh!: THREE.InstancedMesh;
  private boatSailMesh!: THREE.InstancedMesh;
  private cloudMesh!: THREE.InstancedMesh;
  private readonly boatParentMat = new THREE.Matrix4();
  private readonly boatTmpMat = new THREE.Matrix4();
  private readonly boatHullLocalMat = new THREE.Matrix4().makeTranslation(0, 0.6, 0);
  private readonly boatBowLocalMat = new THREE.Matrix4();
  private readonly boatMastLocalMat = new THREE.Matrix4().makeTranslation(0.5, 7.5, 0);
  private readonly boatSailLocalMat = new THREE.Matrix4().makeTranslation(0.4, 2.2, 0);

  // Ultra-fast InstancedMeshes for ALL city + highway traffic vehicles (~6 draw calls total!)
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
      0x2563eb, 0xf8fafc, 0x94a3b8, 0x10b981, 0x6366f1, 0xec4899, 0x334155, 0x0ea5e9, 0xd946ef,
      0x14b8a6, 0xea580c,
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
    const nextCount = Math.max(
      4,
      Math.min(this.traffic.length, Math.round(this.traffic.length * clamped))
    );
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

  getActiveTrafficSnapshot(): TrafficCarDebug[] {
    const out: TrafficCarDebug[] = [];
    for (let i = 0; i < this.activeTrafficCount; i++) {
      const c = this.traffic[i];
      out.push({
        route: c.route,
        kind: c.kind,
        x: c.x,
        y: c.y,
        z: c.z,
        yaw: c.yaw,
        axis: c.axis,
        dir: c.dir,
        currentSpeed: c.currentSpeed,
        braking: c.braking,
      });
    }
    return out;
  }

  private syncActiveTrafficPoints(): void {
    this.activeTrafficPoints.length = 0;
    for (let i = 0; i < this.activeTrafficCount; i++) {
      this.activeTrafficPoints.push(this.trafficPoints[i]);
    }
  }

  private createVehicleRecord(
    idx: number,
    route: TrafficRoute,
    axis: 'x' | 'z',
    dir: 1 | -1,
    x: number,
    z: number,
    laneCoord: number,
    laneOffset: number,
    progress: number,
    minBound: number,
    maxBound: number
  ): TrafficCar {
    const m = idx % 11;
    const kind: VehicleKind =
      m === 0 || m === 5
        ? route === 'city'
          ? 'taxi'
          : 'coupe'
        : m === 2
          ? 'bus'
          : m === 4 || m === 9
            ? 'van'
            : m === 7
              ? 'coupe'
              : 'sedan';

    const dims =
      kind === 'bus'
        ? {
            bw: 2.35,
            bh: 2.35,
            bl: 8.4,
            by: 1.55,
            cw: 2.4,
            ch: 0.9,
            cl: 7.4,
            cy: 1.95,
            hl: 4.35,
            sign: true,
          }
        : kind === 'van'
          ? {
              bw: 2.05,
              bh: 1.6,
              bl: 5.0,
              by: 1.15,
              cw: 1.92,
              ch: 0.65,
              cl: 1.8,
              cy: 1.48,
              hl: 2.6,
              sign: false,
            }
          : kind === 'coupe'
            ? {
                bw: 1.88,
                bh: 0.54,
                bl: 4.2,
                by: 0.54,
                cw: 1.52,
                ch: 0.44,
                cl: 1.75,
                cy: 0.96,
                hl: 2.15,
                sign: false,
              }
            : {
                bw: 1.88,
                bh: 0.64,
                bl: 4.05,
                by: 0.56,
                cw: 1.54,
                ch: 0.54,
                cl: 2.05,
                cy: 1.08,
                hl: 2.1,
                sign: kind === 'taxi',
              };

    const highwayBoost = route === 'city' ? 0 : 6.5;
    const baseSpd =
      (kind === 'bus' ? 11.5 : kind === 'coupe' ? 19.5 : 15 + (idx % 4) * 1.8) + highwayBoost;

    const car: TrafficCar = {
      route,
      kind,
      x,
      y: CITY_CONFIG.GROUND_Y,
      z,
      pitch: 0,
      yaw: 0,
      axis,
      dir,
      laneCoord,
      laneOffset,
      progress,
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
      hornCooldown: 0,
      nearMissCooldown: 0,
      nearMissArmed: false,
    };

    this.syncVehiclePose(car);
    return car;
  }

  private buildTrafficData(): void {
    const cityCars: TrafficCar[] = [];
    const alpineCars: TrafficCar[] = [];
    const canyonCars: TrafficCar[] = [];
    const southCars: TrafficCar[] = [];
    let idx = 0;

    // 1. Neo Metro City Grid Traffic (North-South avenues)
    const avenues = [-320, -240, -160, -80, 0, 80, 160, 240, 320];
    for (const aveX of avenues) {
      const carsPerDir = aveX === 0 ? 4 : Math.abs(aveX) <= 160 ? 3 : 2;
      for (const dir of [-1, 1] as const) {
        const minZ = -450;
        const maxZ = 370;
        const span = maxZ - minZ;

        for (let k = 0; k < carsPerDir; k++) {
          const laneSub = k % 2 === 0 ? 3.4 : 7.4;
          const laneOffset = dir === -1 ? laneSub : -laneSub;
          const x = aveX + laneOffset;
          const z = minZ + ((k + 0.16 + ((idx * 31) % 45) / 100) / carsPerDir) * span;

          if (aveX === 0 && Math.abs(z - 18) < 34) continue;
          cityCars.push(
            this.createVehicleRecord(idx++, 'city', 'z', dir, x, z, x, laneOffset, z, minZ, maxZ)
          );
        }
      }
    }

    // 2. Neo Metro City Grid Traffic (East-West cross avenues)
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
          cityCars.push(
            this.createVehicleRecord(idx++, 'city', 'x', dir, x, z, z, laneOffset, x, minX, maxX)
          );
        }
      }
    }

    // 3. Golden Bay Suspension Bridge & Alpine Mountain Highway two-way traffic
    {
      const minZ = -1520;
      const maxZ = -470;
      const span = maxZ - minZ;
      for (const dir of [-1, 1] as const) {
        const countPerDir = 7;
        const laneOffset = dir === -1 ? 3.5 : -3.5;
        for (let k = 0; k < countPerDir; k++) {
          const z = minZ + ((k + 0.14) / countPerDir) * span;
          // Keep Bridge (2) & Alps (3) fast-travel landing pads clear at startup
          if ((z > -530 && z < -468) || Math.abs(z - -965) < 28) continue;
          alpineCars.push(
            this.createVehicleRecord(
              idx++,
              'alpine_bridge',
              'z',
              dir,
              0,
              z,
              laneOffset,
              laneOffset,
              z,
              minZ,
              maxZ
            )
          );
        }
      }
    }

    // 4. Red-Rock Canyon Highway two-way traffic (west of Neo Metro along z ~ -160)
    {
      const minX = -1240;
      const maxX = -495;
      const span = maxX - minX;
      for (const dir of [-1, 1] as const) {
        const countPerDir = 5;
        const laneOffset = dir === 1 ? 3.5 : -3.5;
        for (let k = 0; k < countPerDir; k++) {
          const x = minX + ((k + 0.18) / countPerDir) * span;
          if (Math.abs(x - -560) < 34) continue;
          canyonCars.push(
            this.createVehicleRecord(
              idx++,
              'canyon_highway',
              'x',
              dir,
              x,
              -160,
              laneOffset,
              laneOffset,
              x,
              minX,
              maxX
            )
          );
        }
      }
    }

    // 5. Southern Coastal Highway two-way traffic
    {
      const minZ = 415;
      const maxZ = 1040;
      const span = maxZ - minZ;
      for (const dir of [-1, 1] as const) {
        const countPerDir = 3;
        const laneOffset = dir === -1 ? 3.5 : -3.5;
        for (let k = 0; k < countPerDir; k++) {
          const z = minZ + ((k + 0.2) / countPerDir) * span;
          southCars.push(
            this.createVehicleRecord(
              idx++,
              'south_highway',
              'z',
              dir,
              0,
              z,
              laneOffset,
              laneOffset,
              z,
              minZ,
              maxZ
            )
          );
        }
      }
    }

    // Round-robin highway cars across all outer biomes so every density preset keeps traffic everywhere
    const highwayCars: TrafficCar[] = [];
    const maxH = Math.max(alpineCars.length, canyonCars.length, southCars.length);
    for (let i = 0; i < maxH; i++) {
      if (i < alpineCars.length) highwayCars.push(alpineCars[i]);
      if (i < canyonCars.length) highwayCars.push(canyonCars[i]);
      if (i < southCars.length) highwayCars.push(southCars[i]);
    }

    // Interleave highway and city traffic so Low/Normal density presets retain traffic in ALL biomes
    let ci = 0;
    let hi = 0;
    while (ci < cityCars.length || hi < highwayCars.length) {
      for (let s = 0; s < 2 && ci < cityCars.length; s++) {
        const c = cityCars[ci++];
        this.traffic.push(c);
        this.trafficPoints.push({ x: c.x, z: c.z, isBus: c.kind === 'bus' });
      }
      if (hi < highwayCars.length) {
        const h = highwayCars[hi++];
        this.traffic.push(h);
        this.trafficPoints.push({ x: h.x, z: h.z, isBus: h.kind === 'bus' });
      }
    }
  }

  private syncVehiclePose(car: TrafficCar): void {
    if (car.route === 'city') {
      car.yaw =
        car.axis === 'z'
          ? car.dir === -1
            ? 0
            : Math.PI
          : car.dir === 1
            ? -Math.PI / 2
            : Math.PI / 2;
      const bridgeY = getBridgeHeight(car.x, car.z);
      car.y = bridgeY !== null ? bridgeY : CITY_CONFIG.GROUND_Y;
      car.pitch = 0;
      return;
    }

    if (car.route === 'alpine_bridge' || car.route === 'south_highway') {
      const z = car.progress;
      const centerX = getRoadCenterX(z);
      const slopeX = getRoadSlopeX(z);
      const invLen = 1 / Math.hypot(1, slopeX);
      // Northbound (-Z) unit tangent is (-slopeX, -1) * invLen; right-hand normal is (1, -slopeX) * invLen
      const normX = invLen;
      const normZ = -slopeX * invLen;
      car.x = centerX + normX * car.laneOffset;
      car.z = z + normZ * car.laneOffset;
      const fwdX = car.dir * slopeX * invLen;
      const fwdZ = car.dir * invLen;
      car.yaw = Math.atan2(-fwdX, -fwdZ);

      const curY = sampleSurface(car.x, car.z).height;
      const aheadY = sampleSurface(car.x + fwdX * 3.0, car.z + fwdZ * 3.0).height;
      car.y = curY;
      car.pitch = Math.max(-0.35, Math.min(0.35, Math.atan2(aheadY - curY, 3.0)));
      return;
    }

    // Canyon Highway (East-West winding road)
    const x = car.progress;
    const centerZ = getCanyonRoadCenterZ(x);
    const slopeZ = getCanyonRoadSlopeZ(x);
    const invLen = 1 / Math.hypot(1, slopeZ);
    // Right-hand normal for +X travel points toward +Z
    const normX = -slopeZ * invLen;
    const normZ = invLen;
    car.x = x + normX * car.laneOffset;
    car.z = centerZ + normZ * car.laneOffset;
    car.yaw = getCanyonRoadYaw(x, car.dir);

    const curY = sampleSurface(car.x, car.z).height;
    const fwdX = -Math.sin(car.yaw);
    const fwdZ = -Math.cos(car.yaw);
    const aheadY = sampleSurface(car.x + fwdX * 3.0, car.z + fwdZ * 3.0).height;
    car.y = curY;
    car.pitch = Math.max(-0.35, Math.min(0.35, Math.atan2(aheadY - curY, 3.0)));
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
      this.boats.push({ x, z, speed, dir, phase: i * 1.3 });
    });

    const bowDummy = new THREE.Object3D();
    bowDummy.position.set(7.2, 0.7, 0);
    bowDummy.rotation.set(0, Math.PI / 4, -Math.PI / 2);
    bowDummy.updateMatrix();
    this.boatBowLocalMat.copy(bowDummy.matrix);

    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.lineTo(-6.2, 0);
    sailShape.lineTo(0, 11.5);
    sailShape.closePath();

    const n = this.boats.length;
    this.boatHullMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(10.5, 1.8, 3.6), hullMat, n);
    this.boatBowMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 4.2, 4), trimMat, n);
    this.boatMastMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.14, 0.18, 13, 6),
      mastMat,
      n
    );
    this.boatSailMesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(sailShape), sailMat, n);

    for (const m of [this.boatHullMesh, this.boatBowMesh, this.boatMastMesh, this.boatSailMesh]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      this.group.add(m);
    }

    this.syncSailboats(0);
  }

  private syncSailboats(time: number): void {
    const d = this.dummy;
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      d.position.set(b.x, CITY_CONFIG.WATER_Y + Math.sin(time * 2 + b.phase) * 0.2, b.z);
      d.rotation.set(0, b.dir === 1 ? 0 : Math.PI, Math.sin(time * 1.5 + b.phase) * 0.04);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.boatParentMat.copy(d.matrix);

      this.boatTmpMat.multiplyMatrices(this.boatParentMat, this.boatHullLocalMat);
      this.boatHullMesh.setMatrixAt(i, this.boatTmpMat);

      this.boatTmpMat.multiplyMatrices(this.boatParentMat, this.boatBowLocalMat);
      this.boatBowMesh.setMatrixAt(i, this.boatTmpMat);

      this.boatTmpMat.multiplyMatrices(this.boatParentMat, this.boatMastLocalMat);
      this.boatMastMesh.setMatrixAt(i, this.boatTmpMat);

      this.boatTmpMat.multiplyMatrices(this.boatParentMat, this.boatSailLocalMat);
      this.boatSailMesh.setMatrixAt(i, this.boatTmpMat);
    }
    this.boatHullMesh.instanceMatrix.needsUpdate = true;
    this.boatBowMesh.instanceMatrix.needsUpdate = true;
    this.boatMastMesh.instanceMatrix.needsUpdate = true;
    this.boatSailMesh.instanceMatrix.needsUpdate = true;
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

    let totalPuffs = 0;
    for (let i = 0; i < 30; i++) {
      const puffCount = 3 + (i % 3);
      const puffs: CloudPuff[] = [];
      for (let p = 0; p < puffCount; p++) {
        puffs.push({
          ox: (p - (puffCount - 1) * 0.5) * 18,
          oy: (p % 2) * 3.5,
          oz: ((p * 7) % 9) - 4,
          rx: 18 + ((i * 7 + p * 11) % 16),
          ry: 8 + ((i * 5 + p * 3) % 7),
          rz: 14 + ((i * 13 + p * 5) % 12),
        });
      }
      totalPuffs += puffCount;
      this.clouds.push({
        x: -950 + ((i * 193) % 1900),
        y: 165 + ((i * 47) % 110),
        z: -1150 + ((i * 257) % 1900),
        speed: 4.5 + (i % 5) * 1.4,
        puffs,
      });
    }

    this.cloudMesh = new THREE.InstancedMesh(puffGeo, cloudMat, totalPuffs);
    this.cloudMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cloudMesh.frustumCulled = false;
    this.group.add(this.cloudMesh);
    this.syncClouds();
  }

  private syncClouds(): void {
    const d = this.dummy;
    d.rotation.set(0, 0, 0);
    let idx = 0;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const puffs = c.puffs;
      for (let p = 0; p < puffs.length; p++) {
        const pf = puffs[p];
        d.position.set(c.x + pf.ox, c.y + pf.oy, c.z + pf.oz);
        d.scale.set(pf.rx, pf.ry, pf.rz);
        d.updateMatrix();
        this.cloudMesh.setMatrixAt(idx++, d.matrix);
      }
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  update(
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3
  ): TrafficUpdateResult {
    let bumpImpact = 0;
    let hornTriggered = false;
    let hornIsHeavy = false;
    let hornIntensity = 0;
    let nearMissCount = 0;
    let tailColorDirty = false;

    this.globalHornCooldown = Math.max(0, this.globalHornCooldown - dt);
    this.globalNearMissCooldown = Math.max(0, this.globalNearMissCooldown - dt);
    const playerSpeed = Math.hypot(playerVel.x, playerVel.z);
    const nearMissMinSpeed = 110 / 3.6; // > 110 km/h
    const activeCount = this.activeTrafficCount;
    const pitch = CITY_CONFIG.BLOCK_PITCH;
    const stopOffset = TRAFFIC_LIGHT_CONFIG.STOP_LINE_OFFSET;

    for (let i = 0; i < activeCount; i++) {
      const car = this.traffic[i];
      if (car.hornCooldown > 0) {
        car.hornCooldown = Math.max(0, car.hornCooldown - dt);
      }
      if (car.nearMissCooldown > 0) {
        car.nearMissCooldown = Math.max(0, car.nearMissCooldown - dt);
      }

      let targetSpeed = car.cruiseSpeed;

      // 1. Traffic light red/yellow stopping before crosswalks (city grid only)
      if (car.route === 'city') {
        const pos = car.axis === 'z' ? car.z : car.x;
        const front = pos + car.dir * car.halfLength;
        const nextInter =
          car.dir === 1
            ? Math.ceil((front + stopOffset - 0.5) / pitch) * pitch
            : Math.floor((front - stopOffset + 0.5) / pitch) * pitch;

        const inGrid =
          car.axis === 'z'
            ? nextInter >= CITY_CONFIG.MIN_Z && nextInter <= CITY_CONFIG.MAX_Z
            : nextInter >= CITY_CONFIG.MIN_X && nextInter <= CITY_CONFIG.MAX_X;

        if (inGrid) {
          const distToStop = (nextInter - car.dir * stopOffset - front) * car.dir;
          // Cars already past the stop line (distToStop < -0.6) clear the intersection normally
          if (distToStop >= -0.6 && distToStop < 32) {
            const ix =
              car.axis === 'z' ? Math.round(car.laneCoord / pitch) : Math.round(nextInter / pitch);
            const iz =
              car.axis === 'z' ? Math.round(nextInter / pitch) : Math.round(car.laneCoord / pitch);
            const sig = getIntersectionSignal(ix, iz, car.axis, time);
            if (sig === 'red' || (sig === 'yellow' && distToStop > 4.8)) {
              const stopSpeed = distToStop <= 1.1 ? 0 : Math.max(0, (distToStop - 0.9) * 0.92);
              targetSpeed = Math.min(targetSpeed, stopSpeed);
            }
          }
        }
      }

      // 2. Player obstacle avoidance + horn triggers (cut-off & high-speed near-miss)
      const dx = playerPos.x - car.x;
      const dz = playerPos.z - car.z;
      const dy = Math.abs(playerPos.y - (car.y + 0.8));
      const fwdX = -Math.sin(car.yaw);
      const fwdZ = -Math.cos(car.yaw);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);
      const ahead = dx * fwdX + dz * fwdZ;
      const lateral = Math.abs(dx * rightX + dz * rightZ);
      const dist2 = dx * dx + dz * dz;
      const minDist = car.kind === 'bus' ? 4.4 : 3.2;

      if (dy < 3.2 && lateral < 3.2 && ahead > 0 && ahead < car.halfLength + 14) {
        targetSpeed = 0;
        if (car.currentSpeed > 3.0 && car.hornCooldown <= 0 && this.globalHornCooldown <= 0) {
          hornTriggered = true;
          hornIsHeavy = car.kind === 'bus' || car.kind === 'van';
          hornIntensity = Math.min(1, 0.72 + car.currentSpeed / 30);
          car.hornCooldown = 4.5;
          this.globalHornCooldown = 0.75;
        }
      } else if (
        dy < 3.2 &&
        playerSpeed > 19 &&
        dist2 >= minDist * minDist &&
        dist2 < (car.kind === 'bus' ? 7.0 * 7.0 : 5.8 * 5.8) &&
        car.hornCooldown <= 0 &&
        this.globalHornCooldown <= 0
      ) {
        hornTriggered = true;
        hornIsHeavy = car.kind === 'bus' || car.kind === 'van';
        hornIntensity = Math.min(1, 0.55 + playerSpeed / 55);
        car.hornCooldown = 4.5;
        this.globalHornCooldown = 0.75;
      }

      // 3. Same-lane vehicle spacing & clean queueing behind stopped cars
      if (targetSpeed > 0) {
        for (let j = 0; j < activeCount; j++) {
          if (i === j) continue;
          const other = this.traffic[j];
          if (other.route !== car.route || other.axis !== car.axis || other.dir !== car.dir)
            continue;
          if (Math.abs(other.laneCoord - car.laneCoord) > 2.2) continue;

          const gap =
            car.route === 'city'
              ? car.axis === 'z'
                ? (other.z - car.z) * car.dir
                : (other.x - car.x) * car.dir
              : (other.progress - car.progress) * car.dir;

          const minGap = car.halfLength + other.halfLength + 4.5;
          if (gap > 0 && gap < minGap + 12) {
            if (gap <= minGap) {
              targetSpeed = 0;
              break;
            }
            const blend = (gap - minGap) / 12;
            const followSpeed = Math.min(
              car.cruiseSpeed,
              other.currentSpeed * (0.45 + 0.55 * blend) + blend * 2.5
            );
            targetSpeed = Math.min(targetSpeed, followSpeed);
          }
        }
      }

      // 4. Smooth acceleration/braking & dynamic brake-light color
      const isBraking =
        targetSpeed < car.currentSpeed - 1.2 || (targetSpeed < 0.2 && car.currentSpeed < 0.5);
      if (isBraking !== car.braking) {
        car.braking = isBraking;
        const c = isBraking ? this.brakeRed : this.idleRed;
        this.tailMesh.setColorAt(i * 2, c);
        this.tailMesh.setColorAt(i * 2 + 1, c);
        tailColorDirty = true;
      }

      const accelRate = targetSpeed < car.currentSpeed ? 7.5 : 2.8;
      car.currentSpeed += (targetSpeed - car.currentSpeed) * Math.min(1, dt * accelRate);
      if (targetSpeed === 0 && car.currentSpeed < 0.15) {
        car.currentSpeed = 0;
      }

      // 5. Advance along city avenue or curved highway spline
      if (car.route === 'city') {
        if (car.axis === 'z') {
          car.z += car.dir * car.currentSpeed * dt;
          if (car.z > car.maxBound) car.z = car.minBound;
          if (car.z < car.minBound) car.z = car.maxBound;
          car.progress = car.z;
        } else {
          car.x += car.dir * car.currentSpeed * dt;
          if (car.x > car.maxBound) car.x = car.minBound;
          if (car.x < car.minBound) car.x = car.maxBound;
          car.progress = car.x;
        }
      } else {
        car.progress += car.dir * car.currentSpeed * dt;
        if (car.progress > car.maxBound) car.progress = car.minBound;
        if (car.progress < car.minBound) car.progress = car.maxBound;
      }

      this.syncVehiclePose(car);

      this.trafficPoints[i].x = car.x;
      this.trafficPoints[i].z = car.z;

      // 6. Solid collision with player car (works identically for city & highway traffic)
      const cdx = playerPos.x - car.x;
      const cdz = playerPos.z - car.z;
      const cdy = Math.abs(playerPos.y - (car.y + 0.8));
      const cdist2 = cdx * cdx + cdz * cdz;
      let collidedThisCar = false;
      if (cdy < 2.6 && cdist2 < minDist * minDist && cdist2 > 0.001) {
        collidedThisCar = true;
        car.nearMissArmed = false;
        car.nearMissCooldown = 4.5;
        const dist = Math.sqrt(cdist2);
        const nx = cdx / dist;
        const nz = cdz / dist;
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

      // 6b. High-speed Near-Miss reward detection (>110 km/h close pass confirmed on separation without collision)
      const nearMissRadius = car.kind === 'bus' ? 6.5 : 5.4;
      if (!collidedThisCar) {
        const inPassAnnulus =
          cdy < 2.8 &&
          playerSpeed > nearMissMinSpeed &&
          cdist2 >= minDist * minDist &&
          cdist2 < nearMissRadius * nearMissRadius;

        if (inPassAnnulus && car.nearMissCooldown <= 0) {
          car.nearMissArmed = true;
        }

        if (car.nearMissArmed) {
          const maxHoldR = nearMissRadius + 6.0;
          if (
            cdy >= 3.2 ||
            playerSpeed <= nearMissMinSpeed * 0.75 ||
            cdist2 > maxHoldR * maxHoldR
          ) {
            car.nearMissArmed = false;
          } else {
            const carVx = -Math.sin(car.yaw) * car.currentSpeed;
            const carVz = -Math.cos(car.yaw) * car.currentSpeed;
            const relVx = playerVel.x - carVx;
            const relVz = playerVel.z - carVz;
            // radialDot >= 0 means player has reached closest approach / is separating cleanly
            const radialDot = cdx * relVx + cdz * relVz;
            if (radialDot >= 0 && this.globalNearMissCooldown <= 0) {
              nearMissCount += 1;
              car.nearMissArmed = false;
              // Longer per-vehicle cooldown when passing stopped traffic to prevent farming
              car.nearMissCooldown = car.currentSpeed < 2.0 ? 6.0 : 4.0;
              this.globalNearMissCooldown = 0.65;
            }
          }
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

    // Sailboats gliding across the Coastal Bay (batched InstancedMeshes)
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      b.x += b.dir * b.speed * dt;
      if (b.x > 760) b.x = -760;
      if (b.x < -760) b.x = 760;
    }
    this.syncSailboats(time);

    // Sky clouds drifting gently (single batched InstancedMesh)
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.x += c.speed * dt;
      if (c.x > 1050) c.x = -1050;
    }
    this.syncClouds();

    return {
      bumpImpact,
      hornTriggered,
      hornIsHeavy,
      hornIntensity,
      nearMissCount,
    };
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
