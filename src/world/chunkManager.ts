import * as THREE from 'three';
import { createRng, hash2D } from './noise';
import {
  WORLD_CONFIG,
  GateInfo,
  RampInfo,
  getBiomeValue,
  getChunkGate,
  getChunkRamp,
  getRoadCenterX,
  getRoadSignedDistance,
  getTerrainHeight,
  isOnCanyonHighwayCorridor,
} from './worldData';
import {
  BuildingBox,
  CITY_CONFIG,
  getBlockBuildings,
  isCentralParkBlock,
  isInCityBounds,
  sampleCityGrid,
} from './cityData';
import { FacadeMaterialSet, createBuildingFacadeMaterials } from './windowTexture';
import { createBillboardMaterials, createHelipadMaterial } from './billboardTextures';
import { SignalColor, getPhaseSignals } from './trafficLights';

export type PropKind = 'tree' | 'rock' | 'cactus';

export interface PropCollider {
  x: number;
  z: number;
  baseY: number;
  topY: number;
  radius: number;
  kind: PropKind;
}

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  gate: GateInfo | null;
  gateRing?: THREE.Mesh;
  propColliders: PropCollider[];
}

export class ChunkManager {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<string, LoadedChunk>();
  private readonly collectedGates = new Set<string>();

  // Shared materials & geometries
  private readonly terrainMat: THREE.MeshStandardMaterial;
  private readonly facadeSet: FacadeMaterialSet;
  private readonly billboardMats: THREE.MeshStandardMaterial[];
  private readonly helipadMat: THREE.MeshStandardMaterial;
  private readonly billboardGeo: THREE.PlaneGeometry;
  private readonly helipadGeo: THREE.PlaneGeometry;

  private readonly unitBoxGeo: THREE.BoxGeometry;
  private readonly crownMat: THREE.MeshStandardMaterial;
  private readonly hvacMat: THREE.MeshStandardMaterial;
  private readonly spireGeo: THREE.CylinderGeometry;
  private readonly spireMat: THREE.MeshStandardMaterial;
  private readonly beaconGeo: THREE.SphereGeometry;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly neonTrimMat: THREE.MeshBasicMaterial;

  // Urban street furniture
  private readonly lampPoleGeo: THREE.CylinderGeometry;
  private readonly lampPoleMat: THREE.MeshStandardMaterial;
  private readonly lampBulbGeo: THREE.BoxGeometry;
  private readonly lampBulbMat: THREE.MeshStandardMaterial;
  private readonly trafficArmGeo: THREE.BoxGeometry;
  private readonly trafficBoxGeo: THREE.BoxGeometry;
  private readonly trafficLensGeo: THREE.BoxGeometry;
  private readonly signalLensMats: Record<
    0 | 1,
    {
      ns: Record<SignalColor, THREE.MeshBasicMaterial>;
      ew: Record<SignalColor, THREE.MeshBasicMaterial>;
    }
  >;
  private readonly planterGeo: THREE.BoxGeometry;
  private readonly planterMat: THREE.MeshStandardMaterial;
  private readonly bushGeo: THREE.DodecahedronGeometry;
  private readonly bushMat: THREE.MeshStandardMaterial;
  private readonly roadStripeGeo: THREE.PlaneGeometry;
  private readonly yellowStripeMat: THREE.MeshStandardMaterial;
  private readonly whiteStripeMat: THREE.MeshStandardMaterial;

  // Multi-tier trees, cacti & natural props
  private readonly trunkGeo: THREE.CylinderGeometry;
  private readonly trunkMat: THREE.MeshStandardMaterial;
  private readonly foliageLowerGeo: THREE.ConeGeometry;
  private readonly foliageUpperGeo: THREE.ConeGeometry;
  private readonly foliageMat: THREE.MeshStandardMaterial;
  private readonly cactusTrunkGeo: THREE.CylinderGeometry;
  private readonly cactusArmGeo: THREE.CylinderGeometry;
  private readonly cactusMat: THREE.MeshStandardMaterial;
  private readonly rockGeo: THREE.DodecahedronGeometry;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly postGeo: THREE.BoxGeometry;
  private readonly postMat: THREE.MeshStandardMaterial;
  private readonly rampMat: THREE.MeshStandardMaterial;
  private readonly gateMatActive: THREE.MeshStandardMaterial;
  private readonly gateMatCollected: THREE.MeshStandardMaterial;

  private viewRadius: number = WORLD_CONFIG.VIEW_RADIUS;
  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private readonly nearbyPropBuffer: PropCollider[] = [];

  constructor() {
    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });

    this.facadeSet = createBuildingFacadeMaterials();
    this.billboardMats = createBillboardMaterials();
    this.helipadMat = createHelipadMaterial();

    this.billboardGeo = new THREE.PlaneGeometry(16, 8);
    this.helipadGeo = new THREE.PlaneGeometry(14, 14);
    this.helipadGeo.rotateX(-Math.PI / 2);

    this.unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.unitBoxGeo.translate(0, 0.5, 0);

    this.crownMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.5,
      metalness: 0.55,
    });

    this.hvacMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.72,
      metalness: 0.3,
    });

    this.spireGeo = new THREE.CylinderGeometry(0.14, 0.55, 1, 6);
    this.spireGeo.translate(0, 0.5, 0);
    this.spireMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.8,
    });

    this.beaconGeo = new THREE.SphereGeometry(0.75, 6, 6);
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    this.neonTrimMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    // Streetlamps & traffic lights
    this.lampPoleGeo = new THREE.CylinderGeometry(0.1, 0.14, 6.4, 6);
    this.lampPoleGeo.translate(0, 3.2, 0);
    this.lampPoleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.45,
      metalness: 0.75,
    });

    this.lampBulbGeo = new THREE.BoxGeometry(0.75, 0.22, 0.35);
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff7d6,
      emissive: 0xffd27d,
      emissiveIntensity: 0.8,
      roughness: 0.2,
    });

    this.trafficArmGeo = new THREE.BoxGeometry(5.6, 0.2, 0.2);
    this.trafficBoxGeo = new THREE.BoxGeometry(0.58, 1.55, 0.44);
    this.trafficLensGeo = new THREE.BoxGeometry(0.28, 0.28, 0.5);
    const makeTriplet = () => ({
      red: new THREE.MeshBasicMaterial({ color: 0x3b1111 }),
      yellow: new THREE.MeshBasicMaterial({ color: 0x3a2e0d }),
      green: new THREE.MeshBasicMaterial({ color: 0x0e2f1c }),
    });
    this.signalLensMats = {
      0: { ns: makeTriplet(), ew: makeTriplet() },
      1: { ns: makeTriplet(), ew: makeTriplet() },
    };

    this.planterGeo = new THREE.BoxGeometry(2.1, 0.55, 2.1);
    this.planterGeo.translate(0, 0.275, 0);
    this.planterMat = new THREE.MeshStandardMaterial({
      color: 0x7c8594,
      roughness: 0.9,
    });

    this.bushGeo = new THREE.DodecahedronGeometry(1.15, 0);
    this.bushGeo.translate(0, 2.4, 0);
    this.bushMat = new THREE.MeshStandardMaterial({
      color: 0x347c4b,
      roughness: 0.86,
      flatShading: true,
    });

    // Crisp painted road lane markings (replaces blurry vertex-colored stripes)
    this.roadStripeGeo = new THREE.PlaneGeometry(1, 1);
    this.roadStripeGeo.rotateX(-Math.PI / 2);
    this.yellowStripeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.6,
    });
    this.whiteStripeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.6,
    });

    // Multi-tier pine trees (supports per-instance color tinting!)
    this.trunkGeo = new THREE.CylinderGeometry(0.24, 0.4, 2.4, 6);
    this.trunkGeo.translate(0, 1.2, 0);
    this.trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c3d28,
      roughness: 0.95,
      flatShading: true,
    });

    this.foliageLowerGeo = new THREE.ConeGeometry(2.35, 4.4, 7);
    this.foliageLowerGeo.translate(0, 4.0, 0);

    this.foliageUpperGeo = new THREE.ConeGeometry(1.65, 3.8, 7);
    this.foliageUpperGeo.translate(0, 6.4, 0);

    this.foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      flatShading: true,
    });

    // Red-rock desert Saguaro cacti
    this.cactusTrunkGeo = new THREE.CylinderGeometry(0.32, 0.38, 4.2, 7);
    this.cactusTrunkGeo.translate(0, 2.1, 0);
    this.cactusArmGeo = new THREE.CylinderGeometry(0.22, 0.24, 1.8, 6);
    this.cactusMat = new THREE.MeshStandardMaterial({
      color: 0x3f7a44,
      roughness: 0.88,
      flatShading: true,
    });

    this.rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0x8b6c5c,
      roughness: 0.92,
      flatShading: true,
    });

    this.postGeo = new THREE.BoxGeometry(0.18, 1.1, 0.18);
    this.postGeo.translate(0, 0.55, 0);
    this.postMat = new THREE.MeshStandardMaterial({
      color: 0xf4f6f8,
      emissive: 0xffaa33,
      emissiveIntensity: 0.35,
      roughness: 0.5,
    });

    this.rampMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.55,
      metalness: 0.15,
      flatShading: true,
      side: THREE.DoubleSide,
    });

    this.gateMatActive = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 1.6,
      roughness: 0.25,
      metalness: 0.45,
    });

    this.gateMatCollected = new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: 0x15803d,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.5,
      roughness: 0.4,
      metalness: 0.3,
    });
  }

  initAround(x: number, z: number): void {
    const cx = Math.floor(x / WORLD_CONFIG.CHUNK_SIZE);
    const cz = Math.floor(z / WORLD_CONFIG.CHUNK_SIZE);
    this.lastCenterCx = cx;
    this.lastCenterCz = cz;

    const initR = Math.min(3, this.viewRadius);
    for (let dz = -initR; dz <= initR; dz++) {
      for (let dx = -initR; dx <= initR; dx++) {
        this.loadChunk(cx + dx, cz + dz);
      }
    }
  }

  setViewRadius(radius: number, playerX?: number, playerZ?: number): void {
    const nextRadius = Math.max(1, Math.min(5, Math.round(radius)));
    if (this.viewRadius === nextRadius) return;
    this.viewRadius = nextRadius;

    if (playerX === undefined || playerZ === undefined) return;

    const cx = Math.floor(playerX / WORLD_CONFIG.CHUNK_SIZE);
    const cz = Math.floor(playerZ / WORLD_CONFIG.CHUNK_SIZE);
    this.lastCenterCx = cx;
    this.lastCenterCz = cz;

    // Immediately unload chunks beyond the new radius (fast shrink);
    // expanding radius streams new chunks smoothly in update() to avoid frame stalls.
    for (const [key, chunk] of this.chunks) {
      if (Math.abs(chunk.cx - cx) > nextRadius || Math.abs(chunk.cz - cz) > nextRadius) {
        this.disposeChunk(chunk);
        this.chunks.delete(key);
      }
    }
  }

  update(playerX: number, playerZ: number, time: number, nightFactor: number): void {
    const cx = Math.floor(playerX / WORLD_CONFIG.CHUNK_SIZE);
    const cz = Math.floor(playerZ / WORLD_CONFIG.CHUNK_SIZE);
    const r = this.viewRadius;

    if (cx !== this.lastCenterCx || cz !== this.lastCenterCz) {
      this.lastCenterCx = cx;
      this.lastCenterCz = cz;

      for (const [key, chunk] of this.chunks) {
        if (Math.abs(chunk.cx - cx) > r + 1 || Math.abs(chunk.cz - cz) > r + 1) {
          this.disposeChunk(chunk);
          this.chunks.delete(key);
        }
      }
    }

    const missing: Array<{ cx: number; cz: number; dist2: number }> = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const ncx = cx + dx;
        const ncz = cz + dz;
        const key = `${ncx},${ncz}`;
        if (!this.chunks.has(key)) {
          missing.push({ cx: ncx, cz: ncz, dist2: dx * dx + dz * dz });
        }
      }
    }

    if (missing.length > 0) {
      missing.sort((a, b) => a.dist2 - b.dist2);
      const limit = Math.min(3, missing.length);
      for (let i = 0; i < limit; i++) {
        this.loadChunk(missing[i].cx, missing[i].cz);
      }
    }

    // Dynamic city glow at night
    this.facadeSet.updateNightGlow(nightFactor);
    this.lampBulbMat.emissiveIntensity = 0.55 + nightFactor * 3.2;
    const bbGlow = 0.65 + nightFactor * 1.15;
    for (const bm of this.billboardMats) {
      bm.emissiveIntensity = bbGlow;
    }

    // Synchronize 3-lens intersection traffic lights (Green -> Yellow -> Red) across both parity groups
    const syncTriplet = (
      mats: Record<SignalColor, THREE.MeshBasicMaterial>,
      active: SignalColor
    ) => {
      mats.red.color.setHex(active === 'red' ? 0xff2e38 : 0x331214);
      mats.yellow.color.setHex(active === 'yellow' ? 0xfacc15 : 0x33290c);
      mats.green.color.setHex(active === 'green' ? 0x22c55e : 0x0f2b1a);
    };
    for (const parity of [0, 1] as const) {
      const sig = getPhaseSignals(time, parity);
      syncTriplet(this.signalLensMats[parity].ns, sig.ns);
      syncTriplet(this.signalLensMats[parity].ew, sig.ew);
    }

    this.gateMatActive.emissiveIntensity = 1.15 + Math.sin(time * 4) * 0.35;
    this.beaconMat.color.setHex(Math.sin(time * 3.4) > 0.2 ? 0xff2a2a : 0x550808);
  }

  getNearbyPropColliders(x: number, z: number): readonly PropCollider[] {
    const out = this.nearbyPropBuffer;
    out.length = 0;
    const cx = Math.floor(x / WORLD_CONFIG.CHUNK_SIZE);
    const cz = Math.floor(z / WORLD_CONFIG.CHUNK_SIZE);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const chunk = this.chunks.get(`${cx + dx},${cz + dz}`);
        if (!chunk || chunk.propColliders.length === 0) continue;
        for (let i = 0; i < chunk.propColliders.length; i++) {
          out.push(chunk.propColliders[i]);
        }
      }
    }
    return out;
  }

  checkGatePickup(playerX: number, playerY: number, playerZ: number): GateInfo | null {
    for (const chunk of this.chunks.values()) {
      const gate = chunk.gate;
      if (!gate || this.collectedGates.has(gate.id)) continue;

      const dx = playerX - gate.x;
      const dy = playerY - (gate.y + 3.2);
      const dz = playerZ - gate.z;
      if (dx * dx + dy * dy + dz * dz < gate.radius * gate.radius) {
        this.collectedGates.add(gate.id);
        if (chunk.gateRing) {
          chunk.gateRing.material = this.gateMatCollected;
        }
        return gate;
      }
    }
    return null;
  }

  private loadChunk(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    if (this.chunks.has(key)) return;

    const group = new THREE.Group();
    const size = WORLD_CONFIG.CHUNK_SIZE;
    const segs = WORLD_CONFIG.CHUNK_SEGMENTS;
    const originX = cx * size;
    const originZ = cz * size;
    const centerX = originX + size * 0.5;
    const centerZ = originZ + size * 0.5;
    const chunkInCity = isInCityBounds(centerX, centerZ);

    // 1. Terrain mesh with detailed road markings, crosswalks, sidewalks, & natural biomes
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const color = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i) + size * 0.5;
      const lz = pos.getZ(i) + size * 0.5;
      const wx = originX + lx;
      const wz = originZ + lz;
      const wy = getTerrainHeight(wx, wz);

      pos.setXYZ(i, wx, wy, wz);

      if (wy < CITY_CONFIG.WATER_Y - 0.15) {
        color.setHex(0x285674);
      } else if (isInCityBounds(wx, wz)) {
        if (wx > -66 && wx < 66 && wz > 94 && wz < 226) {
          const pondDist = Math.hypot((wx - 0) * 0.9, (wz - 160) * 1.15);
          if (pondDist < 22) {
            color.setHex(0x3b82a6);
          } else if (Math.abs(pondDist - 27) < 2.6 || (Math.abs(wx) < 3.2 && pondDist >= 24)) {
            // Stone pedestrian park promenade around the reflecting pond
            color.setHex(0xcbd5e1);
          } else {
            color.setHex(0x3f8f4e);
            color.offsetHSL(0, 0, (wy - 4) * 0.03);
          }
        } else {
          const grid = sampleCityGrid(wx, wz);
          if (grid.isRoad) {
            if (grid.isIntersection) {
              color.setHex(0x232933);
            } else {
              const grain = (hash2D(Math.floor(wx), Math.floor(wz), 19) - 0.5) * 0.025;
              color.setRGB(0.17 + grain, 0.19 + grain, 0.23 + grain);
            }
          } else if (grid.isSidewalk) {
            // Subtle sidewalk curb tile contrast
            const tile = (Math.floor(wx * 0.5) + Math.floor(wz * 0.5)) % 2 === 0 ? 0.02 : -0.02;
            color.setRGB(0.58 + tile, 0.63 + tile, 0.7 + tile);
          } else {
            color.setHex(0x64748b);
          }
        }
      } else {
        const roadDist = Math.abs(getRoadSignedDistance(wx, wz));
        const biome = getBiomeValue(wx, wz);
        if (roadDist <= WORLD_CONFIG.ROAD_HALF_WIDTH) {
          const dashCoord = isOnCanyonHighwayCorridor(wx, wz) ? wx : wz;
          const dash = Math.sin(dashCoord * 0.42) > 0.15;
          if (roadDist < 0.5 && dash) {
            color.setHex(0xfacc15);
          } else if (roadDist > WORLD_CONFIG.ROAD_HALF_WIDTH - 0.7) {
            color.setHex(0xdbe4ee);
          } else {
            color.setHex(0x2b313a);
          }
        } else if (roadDist <= WORLD_CONFIG.ROAD_HALF_WIDTH + WORLD_CONFIG.SHOULDER_WIDTH) {
          color.setHex(0x9ca38f);
        } else if (wy > 42) {
          color.setHex(0xf1f5f9);
        } else if (wy > 26 && biome >= -0.25) {
          color.setHex(0x6b7280);
        } else if (biome < -0.25) {
          const band = Math.sin(wy * 0.45) * 0.045;
          color.setRGB(0.76 + band, 0.39 + band * 0.5, 0.24);
        } else if (wy < 1.2) {
          color.setHex(0xd8c394);
        } else if (biome > 0.35) {
          color.setHex(0x2f6346);
        } else {
          color.setHex(0x4c8c4a);
          color.offsetHSL(0, 0, (wy - 5) * 0.003);
        }
      }

      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMesh = new THREE.Mesh(geo, this.terrainMat);
    terrainMesh.receiveShadow = true;
    group.add(terrainMesh);

    const dummy = new THREE.Object3D();
    const propColliders: PropCollider[] = [];

    if (chunkInCity) {
      this.populateCityChunk(group, cx, cz, originX, originZ, size, dummy, propColliders);
    } else {
      this.populateWildernessChunk(group, cx, cz, originX, originZ, size, dummy, propColliders);
    }

    const ramp = getChunkRamp(cx, cz);
    if (ramp) {
      group.add(this.buildRampMesh(ramp));
    }

    const gate = getChunkGate(cx, cz);
    let gateRing: THREE.Mesh | undefined;
    if (gate) {
      const ringGeo = new THREE.TorusGeometry(6.0, 0.38, 10, 28, Math.PI);
      const isCollected = this.collectedGates.has(gate.id);
      gateRing = new THREE.Mesh(ringGeo, isCollected ? this.gateMatCollected : this.gateMatActive);
      gateRing.position.set(gate.x, gate.y + 0.2, gate.z);
      gateRing.rotation.y = gate.yaw;
      group.add(gateRing);
    }

    this.group.add(group);
    this.chunks.set(key, { key, cx, cz, group, gate, gateRing, propColliders });
  }

  private populateCityChunk(
    group: THREE.Group,
    cx: number,
    cz: number,
    originX: number,
    originZ: number,
    size: number,
    dummy: THREE.Object3D,
    propColliders: PropCollider[]
  ): void {
    const buildings = getBlockBuildings(cx, cz);

    if (buildings.length > 0) {
      const byStyle = new Map<BuildingBox['style'], BuildingBox[]>();
      const crownMatrices: THREE.Matrix4[] = [];
      const hvacMatrices: THREE.Matrix4[] = [];
      const spireMatrices: THREE.Matrix4[] = [];
      const beaconMatrices: THREE.Matrix4[] = [];
      const neonMatrices: Array<{ mat: THREE.Matrix4; color: number }> = [];

      for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
        const b = buildings[bIdx];
        const list = byStyle.get(b.style) ?? [];
        list.push(b);
        byStyle.set(b.style, list);

        if (b.hasCrown) {
          dummy.position.set(b.x, b.baseY + b.height, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.width * 0.68, Math.min(14, b.height * 0.14), b.depth * 0.68);
          dummy.updateMatrix();
          crownMatrices.push(dummy.matrix.clone());
        } else {
          // Rooftop HVAC mechanical units on flat-topped towers
          for (const [ox, oz] of [[-0.22, -0.18], [0.2, 0.22]]) {
            dummy.position.set(b.x + b.width * ox, b.baseY + b.height, b.z + b.depth * oz);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(Math.min(5, b.width * 0.24), 2.2, Math.min(4.2, b.depth * 0.22));
            dummy.updateMatrix();
            hvacMatrices.push(dummy.matrix.clone());
          }
          // Rooftop painted H Helipad on wide tall towers
          if (b.width > 18 && b.depth > 18 && b.height > 55 && hash2D(cx + bIdx, cz, 9411) > 0.55) {
            const pad = new THREE.Mesh(this.helipadGeo, this.helipadMat);
            pad.position.set(b.x, b.baseY + b.height + 0.12, b.z);
            group.add(pad);
          }
        }

        const topY = b.baseY + b.height + (b.hasCrown ? Math.min(14, b.height * 0.14) : 0);
        if (b.hasSpire) {
          const spireH = 14 + (b.height % 16);
          dummy.position.set(b.x, topY, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, spireH, 1);
          dummy.updateMatrix();
          spireMatrices.push(dummy.matrix.clone());

          dummy.position.set(b.x, topY + spireH + 0.4, b.z);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          beaconMatrices.push(dummy.matrix.clone());
        }

        if (b.style === 'neon' || b.height > 70) {
          dummy.position.set(b.x, b.baseY + b.height - 1.6, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.width + 0.35, 1.15, b.depth + 0.35);
          dummy.updateMatrix();
          neonMatrices.push({ mat: dummy.matrix.clone(), color: b.accentColor });
        }

        // Glowing Neon Billboards mounted onto prominent downtown towers facing the avenues
        if (bIdx === 0 && b.height > 32 && b.width > 17 && hash2D(cx, cz, 9521) > 0.42) {
          const bbMat = this.billboardMats[Math.abs(cx * 3 + cz * 7) % this.billboardMats.length];
          const bbY = b.baseY + Math.min(26, b.height * 0.42);
          const faceWest = b.x > 0;
          const bb = new THREE.Mesh(this.billboardGeo, bbMat);
          if (Math.abs(cx) <= 1) {
            // Face the main central avenue (X=0)
            bb.position.set(faceWest ? b.minX - 0.35 : b.maxX + 0.35, bbY, b.z);
            bb.rotation.y = faceWest ? -Math.PI / 2 : Math.PI / 2;
          } else {
            // Face south (+Z) toward oncoming traffic
            bb.position.set(b.x, bbY, b.maxZ + 0.35);
          }
          group.add(bb);
        }
      }

      for (const [style, list] of byStyle) {
        const mesh = new THREE.InstancedMesh(
          this.unitBoxGeo,
          this.facadeSet.materials[style],
          list.length
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          dummy.position.set(b.x, b.baseY, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.width, b.height, b.depth);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        group.add(mesh);
      }

      if (crownMatrices.length > 0) {
        const crowns = new THREE.InstancedMesh(this.unitBoxGeo, this.crownMat, crownMatrices.length);
        crowns.castShadow = true;
        for (let i = 0; i < crownMatrices.length; i++) crowns.setMatrixAt(i, crownMatrices[i]);
        group.add(crowns);
      }

      if (hvacMatrices.length > 0) {
        const hvacs = new THREE.InstancedMesh(this.unitBoxGeo, this.hvacMat, hvacMatrices.length);
        for (let i = 0; i < hvacMatrices.length; i++) hvacs.setMatrixAt(i, hvacMatrices[i]);
        group.add(hvacs);
      }

      if (spireMatrices.length > 0) {
        const spires = new THREE.InstancedMesh(this.spireGeo, this.spireMat, spireMatrices.length);
        for (let i = 0; i < spireMatrices.length; i++) spires.setMatrixAt(i, spireMatrices[i]);
        group.add(spires);
      }

      if (beaconMatrices.length > 0) {
        const beacons = new THREE.InstancedMesh(this.beaconGeo, this.beaconMat, beaconMatrices.length);
        for (let i = 0; i < beaconMatrices.length; i++) beacons.setMatrixAt(i, beaconMatrices[i]);
        group.add(beacons);
      }

      if (neonMatrices.length > 0) {
        const neons = new THREE.InstancedMesh(this.unitBoxGeo, this.neonTrimMat, neonMatrices.length);
        const c = new THREE.Color();
        for (let i = 0; i < neonMatrices.length; i++) {
          neons.setMatrixAt(i, neonMatrices[i].mat);
          c.setHex(neonMatrices[i].color);
          neons.setColorAt(i, c);
        }
        group.add(neons);
      }
    }

    // Streetlamps + Crisp Painted Road Markings + Boulevard Planter Trees
    const halfRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
    const roadY = CITY_CONFIG.GROUND_Y + 0.035;

    // Crisp double-yellow centerlines + dashed white lane dividers + zebra crosswalk bars along block's N and W avenues
    const yellowMats: THREE.Matrix4[] = [];
    const whiteMats: THREE.Matrix4[] = [];
    const segLen = size - CITY_CONFIG.ROAD_WIDTH - 4; // Road stretch between intersections

    // West avenue (running N-S at x = originX)
    for (const off of [-0.24, 0.24]) {
      dummy.position.set(originX + off, roadY, originZ + size * 0.5);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.16, 1, segLen);
      dummy.updateMatrix();
      yellowMats.push(dummy.matrix.clone());
    }
    for (const laneOff of [-halfRoad * 0.5, halfRoad * 0.5]) {
      for (let d = 18; d <= size - 18; d += 11) {
        dummy.position.set(originX + laneOff, roadY, originZ + d);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.16, 1, 4.2);
        dummy.updateMatrix();
        whiteMats.push(dummy.matrix.clone());
      }
    }

    // North avenue (running E-W at z = originZ)
    for (const off of [-0.24, 0.24]) {
      dummy.position.set(originX + size * 0.5, roadY, originZ + off);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(segLen, 1, 0.16);
      dummy.updateMatrix();
      yellowMats.push(dummy.matrix.clone());
    }
    for (const laneOff of [-halfRoad * 0.5, halfRoad * 0.5]) {
      for (let d = 18; d <= size - 18; d += 11) {
        dummy.position.set(originX + d, roadY, originZ + laneOff);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(4.2, 1, 0.16);
        dummy.updateMatrix();
        whiteMats.push(dummy.matrix.clone());
      }
    }

    // Crisp zebra crosswalk bars at the intersection (originX, originZ)
    for (let bar = -8; bar <= 8; bar += 2.2) {
      dummy.position.set(originX + bar, roadY, originZ + halfRoad + 1.4);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.75, 1, 2.8);
      dummy.updateMatrix();
      whiteMats.push(dummy.matrix.clone());

      dummy.position.set(originX + halfRoad + 1.4, roadY, originZ + bar);
      dummy.scale.set(2.8, 1, 0.75);
      dummy.updateMatrix();
      whiteMats.push(dummy.matrix.clone());
    }

    const yMesh = new THREE.InstancedMesh(this.roadStripeGeo, this.yellowStripeMat, yellowMats.length);
    for (let i = 0; i < yellowMats.length; i++) yMesh.setMatrixAt(i, yellowMats[i]);
    const wMesh = new THREE.InstancedMesh(this.roadStripeGeo, this.whiteStripeMat, whiteMats.length);
    for (let i = 0; i < whiteMats.length; i++) wMesh.setMatrixAt(i, whiteMats[i]);
    group.add(yMesh, wMesh);

    const lampOffset = halfRoad + 1.5;
    const ly = CITY_CONFIG.GROUND_Y + 0.16;

    const lampCoords: Array<[number, number, number]> = [
      [originX + lampOffset, originZ + 22, 0],
      [originX + lampOffset, originZ + size - 22, 0],
      [originX + size - lampOffset, originZ + 22, Math.PI],
      [originX + size - lampOffset, originZ + size - 22, Math.PI],
      [originX + 26, originZ + lampOffset, Math.PI / 2],
      [originX + size - 26, originZ + size - lampOffset, -Math.PI / 2],
    ];

    const poles = new THREE.InstancedMesh(this.lampPoleGeo, this.lampPoleMat, lampCoords.length);
    const bulbs = new THREE.InstancedMesh(this.lampBulbGeo, this.lampBulbMat, lampCoords.length);
    for (let i = 0; i < lampCoords.length; i++) {
      const [lx, lz, rotY] = lampCoords[i];
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lx - Math.cos(rotY) * 0.55, ly + 6.3, lz + Math.sin(rotY) * 0.55);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    group.add(poles, bulbs);

    // Sidewalk concrete tree planters with manicured urban trees
    const planterOffset = halfRoad + 2.5;
    const planterSpots: Array<[number, number]> = [
      [originX + planterOffset, originZ + 40],
      [originX + size - planterOffset, originZ + 40],
      [originX + 40, originZ + planterOffset],
      [originX + 40, originZ + size - planterOffset],
    ];
    const planters = new THREE.InstancedMesh(this.planterGeo, this.planterMat, planterSpots.length);
    const pTrunks = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, planterSpots.length);
    const pBushes = new THREE.InstancedMesh(this.bushGeo, this.bushMat, planterSpots.length);
    pBushes.castShadow = true;
    for (let i = 0; i < planterSpots.length; i++) {
      const [px, pz] = planterSpots[i];
      dummy.position.set(px, ly, pz);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      planters.setMatrixAt(i, dummy.matrix);
      pBushes.setMatrixAt(i, dummy.matrix);

      dummy.scale.set(0.55, 0.72, 0.55);
      dummy.updateMatrix();
      pTrunks.setMatrixAt(i, dummy.matrix);
    }
    group.add(planters, pTrunks, pBushes);

    // Dual-axis Cantilevered 3-Lens Intersection Traffic Signals at the NW corner of the block
    const parity = (((cx + cz) & 1) as 0 | 1);
    const tlX = originX + halfRoad + 1.4;
    const tlZ = originZ + halfRoad + 1.4;
    const tlPole = new THREE.Mesh(this.lampPoleGeo, this.lampPoleMat);
    tlPole.position.set(tlX, ly, tlZ);
    tlPole.scale.y = 1.06;

    // North-South signal arm overhanging the N-S avenue (visible to Z-axis traffic)
    const nsArm = new THREE.Mesh(this.trafficArmGeo, this.lampPoleMat);
    nsArm.position.set(tlX - 2.8, ly + 6.45, tlZ);
    const nsBox = new THREE.Mesh(this.trafficBoxGeo, this.crownMat);
    nsBox.position.set(tlX - 4.4, ly + 5.75, tlZ);
    const nsMats = this.signalLensMats[parity].ns;
    const nsRed = new THREE.Mesh(this.trafficLensGeo, nsMats.red);
    nsRed.position.set(tlX - 4.4, ly + 6.18, tlZ);
    const nsYellow = new THREE.Mesh(this.trafficLensGeo, nsMats.yellow);
    nsYellow.position.set(tlX - 4.4, ly + 5.75, tlZ);
    const nsGreen = new THREE.Mesh(this.trafficLensGeo, nsMats.green);
    nsGreen.position.set(tlX - 4.4, ly + 5.32, tlZ);

    // East-West signal arm overhanging the E-W avenue (visible to X-axis traffic)
    const ewArm = new THREE.Mesh(this.trafficArmGeo, this.lampPoleMat);
    ewArm.position.set(tlX, ly + 6.45, tlZ - 2.8);
    ewArm.rotation.y = Math.PI / 2;
    const ewBox = new THREE.Mesh(this.trafficBoxGeo, this.crownMat);
    ewBox.position.set(tlX, ly + 5.75, tlZ - 4.4);
    ewBox.rotation.y = Math.PI / 2;
    const ewMats = this.signalLensMats[parity].ew;
    const ewRed = new THREE.Mesh(this.trafficLensGeo, ewMats.red);
    ewRed.position.set(tlX, ly + 6.18, tlZ - 4.4);
    ewRed.rotation.y = Math.PI / 2;
    const ewYellow = new THREE.Mesh(this.trafficLensGeo, ewMats.yellow);
    ewYellow.position.set(tlX, ly + 5.75, tlZ - 4.4);
    ewYellow.rotation.y = Math.PI / 2;
    const ewGreen = new THREE.Mesh(this.trafficLensGeo, ewMats.green);
    ewGreen.position.set(tlX, ly + 5.32, tlZ - 4.4);
    ewGreen.rotation.y = Math.PI / 2;

    group.add(
      tlPole,
      nsArm,
      nsBox,
      nsRed,
      nsYellow,
      nsGreen,
      ewArm,
      ewBox,
      ewRed,
      ewYellow,
      ewGreen
    );

    // Central Park lush multi-tier pine & autumn-gold groves
    if (isCentralParkBlock(cx, cz)) {
      const rng = createRng((cx * 928371) ^ (cz * 182736) ^ 0x12345);
      const treeMats: THREE.Matrix4[] = [];
      const treeColors: number[] = [];
      const parkPalette = [0x2d6a4f, 0x3b8c52, 0x40916c, 0x74a644, 0xd97706];

      for (let i = 0; i < 28; i++) {
        const tx = originX + 16 + rng() * (size - 32);
        const tz = originZ + 16 + rng() * (size - 32);
        if (Math.hypot(tx, tz - 160) < 30) continue;
        if (Math.abs(tx) < 13) continue;
        const ty = getTerrainHeight(tx, tz);
        const sc = 0.78 + rng() * 0.75;
        const yStretch = 0.9 + rng() * 0.4;
        dummy.position.set(tx, ty - 0.15, tz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * yStretch, sc);
        dummy.updateMatrix();
        treeMats.push(dummy.matrix.clone());
        treeColors.push(parkPalette[Math.floor(rng() * parkPalette.length)]);
        propColliders.push({
          x: tx,
          z: tz,
          baseY: ty - 0.15,
          topY: ty + 8.3 * sc * yStretch,
          radius: 0.45 * sc,
          kind: 'tree',
        });
      }
      this.addMultiTierTrees(group, treeMats, treeColors);
    }
  }

  private populateWildernessChunk(
    group: THREE.Group,
    cx: number,
    cz: number,
    originX: number,
    originZ: number,
    size: number,
    dummy: THREE.Object3D,
    propColliders: PropCollider[]
  ): void {
    const seed = Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 0x5f3759df;
    const rng = createRng(seed);
    const ramp = getChunkRamp(cx, cz);

    const treeMatrices: THREE.Matrix4[] = [];
    const treeColors: number[] = [];
    const cactusMatrices: THREE.Matrix4[] = [];
    const rockMatrices: THREE.Matrix4[] = [];

    const forestPalette = [0x245940, 0x2d6a4f, 0x3a7d56, 0x4b8f4c, 0x6b8f3c];
    const alpinePalette = [0x1e4d3b, 0x265c47, 0x326b55, 0x4b7d65];

    for (let i = 0; i < 30; i++) {
      const wx = originX + rng() * size;
      const wz = originZ + rng() * size;
      if (isInCityBounds(wx, wz)) continue;

      const wy = getTerrainHeight(wx, wz);
      if (wy < CITY_CONFIG.WATER_Y + 1.2) continue;

      const roadDist = Math.abs(getRoadSignedDistance(wx, wz));
      if (roadDist < WORLD_CONFIG.ROAD_HALF_WIDTH + WORLD_CONFIG.SHOULDER_WIDTH + 5) continue;

      if (ramp) {
        const rdx = wx - ramp.x;
        const rdz = wz - ramp.z;
        if (rdx * rdx + rdz * rdz < 18 * 18) continue;
      }

      const biome = getBiomeValue(wx, wz);
      if (wy < 32 && biome > -0.2 && rng() < 0.72) {
        const scale = 0.8 + rng() * 0.95;
        const yStretch = 0.9 + rng() * 0.4;
        dummy.position.set(wx, wy - 0.15, wz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.set(scale, scale * yStretch, scale);
        dummy.updateMatrix();
        treeMatrices.push(dummy.matrix.clone());
        const pal = wz < -920 ? alpinePalette : forestPalette;
        treeColors.push(pal[Math.floor(rng() * pal.length)]);
        propColliders.push({
          x: wx,
          z: wz,
          baseY: wy - 0.15,
          topY: wy + 8.3 * scale * yStretch,
          radius: 0.45 * scale,
          kind: 'tree',
        });
      } else if (biome <= -0.25 && wy < 24 && rng() < 0.52) {
        // Red-rock canyon Saguaro cacti
        const scale = 0.8 + rng() * 0.7;
        dummy.position.set(wx, wy - 0.1, wz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        cactusMatrices.push(dummy.matrix.clone());
        propColliders.push({
          x: wx,
          z: wz,
          baseY: wy - 0.1,
          topY: wy + 4.3 * scale,
          radius: 0.48 * scale,
          kind: 'cactus',
        });
      } else if (rng() < 0.5) {
        const scale = 0.7 + rng() * 2.0;
        dummy.position.set(wx, wy + scale * 0.2, wz);
        dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        dummy.scale.set(scale * 1.25, scale * 0.85, scale);
        dummy.updateMatrix();
        rockMatrices.push(dummy.matrix.clone());
        propColliders.push({
          x: wx,
          z: wz,
          baseY: wy - scale * 1.0,
          topY: wy + scale * 1.45,
          radius: 1.45 * scale,
          kind: 'rock',
        });
      }
    }

    this.addMultiTierTrees(group, treeMatrices, treeColors);

    if (cactusMatrices.length > 0) {
      const trunks = new THREE.InstancedMesh(this.cactusTrunkGeo, this.cactusMat, cactusMatrices.length);
      const arms = new THREE.InstancedMesh(this.cactusArmGeo, this.cactusMat, cactusMatrices.length);
      trunks.castShadow = true;
      const armOffset = new THREE.Matrix4().makeTranslation(0.65, 2.3, 0);
      const armRot = new THREE.Matrix4().makeRotationZ(-0.45);
      const armLocal = armOffset.multiply(armRot);
      const combined = new THREE.Matrix4();
      for (let i = 0; i < cactusMatrices.length; i++) {
        trunks.setMatrixAt(i, cactusMatrices[i]);
        combined.multiplyMatrices(cactusMatrices[i], armLocal);
        arms.setMatrixAt(i, combined);
      }
      group.add(trunks, arms);
    }

    if (rockMatrices.length > 0) {
      const rocks = new THREE.InstancedMesh(this.rockGeo, this.rockMat, rockMatrices.length);
      rocks.castShadow = true;
      rocks.receiveShadow = true;
      for (let i = 0; i < rockMatrices.length; i++) rocks.setMatrixAt(i, rockMatrices[i]);
      group.add(rocks);
    }

    const postMatrices: THREE.Matrix4[] = [];
    for (let lz = 8; lz < size; lz += 22) {
      const wz = originZ + lz;
      if (wz > -945 && wz < 410) continue;
      const roadX = getRoadCenterX(wz);
      const offset = WORLD_CONFIG.ROAD_HALF_WIDTH + 1.4;
      for (const side of [-1, 1]) {
        const px = roadX + side * offset;
        if (px >= originX && px < originX + size) {
          const py = getTerrainHeight(px, wz);
          dummy.position.set(px, py - 0.05, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          postMatrices.push(dummy.matrix.clone());
        }
      }
    }

    if (postMatrices.length > 0) {
      const posts = new THREE.InstancedMesh(this.postGeo, this.postMat, postMatrices.length);
      for (let i = 0; i < postMatrices.length; i++) posts.setMatrixAt(i, postMatrices[i]);
      group.add(posts);
    }
  }

  private addMultiTierTrees(
    group: THREE.Group,
    matrices: THREE.Matrix4[],
    colors: number[]
  ): void {
    if (matrices.length === 0) return;

    const trunks = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, matrices.length);
    const lower = new THREE.InstancedMesh(this.foliageLowerGeo, this.foliageMat, matrices.length);
    const upper = new THREE.InstancedMesh(this.foliageUpperGeo, this.foliageMat, matrices.length);
    trunks.castShadow = true;
    lower.castShadow = true;
    upper.castShadow = true;
    lower.receiveShadow = true;

    const c = new THREE.Color();
    for (let i = 0; i < matrices.length; i++) {
      trunks.setMatrixAt(i, matrices[i]);
      lower.setMatrixAt(i, matrices[i]);
      upper.setMatrixAt(i, matrices[i]);
      c.setHex(colors[i]);
      lower.setColorAt(i, c);
      c.offsetHSL(0, 0.03, 0.04);
      upper.setColorAt(i, c);
    }
    group.add(trunks, lower, upper);
  }

  private buildRampMesh(ramp: RampInfo): THREE.Mesh {
    const segsL = 10;
    const halfW = ramp.width * 0.5;
    const halfL = ramp.length * 0.5;

    const vertices: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segsL; i++) {
      const t = i / segsL;
      const z = halfL - t * ramp.length;
      const y = Math.pow(t, 1.25) * ramp.height;
      vertices.push(-halfW, y, z);
      vertices.push(halfW, y, z);
      vertices.push(-halfW, -6.0, z);
      vertices.push(halfW, -6.0, z);
    }

    for (let i = 0; i < segsL; i++) {
      const base = i * 4;
      const next = (i + 1) * 4;
      indices.push(base, base + 1, next);
      indices.push(base + 1, next + 1, next);
      indices.push(base + 2, base, next + 2);
      indices.push(base, next, next + 2);
      indices.push(base + 1, base + 3, next + 1);
      indices.push(base + 3, next + 3, next + 1);
    }

    const end = segsL * 4;
    indices.push(end, end + 2, end + 1);
    indices.push(end + 1, end + 2, end + 3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.rampMat);
    mesh.position.set(ramp.x, ramp.baseY, ramp.z);
    mesh.rotation.y = ramp.yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private disposeChunk(chunk: LoadedChunk): void {
    this.group.remove(chunk.group);
    chunk.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (
          obj.geometry !== this.unitBoxGeo &&
          obj.geometry !== this.spireGeo &&
          obj.geometry !== this.beaconGeo &&
          obj.geometry !== this.lampPoleGeo &&
          obj.geometry !== this.lampBulbGeo &&
          obj.geometry !== this.trafficArmGeo &&
          obj.geometry !== this.trafficBoxGeo &&
          obj.geometry !== this.planterGeo &&
          obj.geometry !== this.bushGeo &&
          obj.geometry !== this.trunkGeo &&
          obj.geometry !== this.foliageLowerGeo &&
          obj.geometry !== this.foliageUpperGeo &&
          obj.geometry !== this.cactusTrunkGeo &&
          obj.geometry !== this.cactusArmGeo &&
          obj.geometry !== this.rockGeo &&
          obj.geometry !== this.postGeo &&
          obj.geometry !== this.billboardGeo &&
          obj.geometry !== this.helipadGeo &&
          obj.geometry !== this.roadStripeGeo
        ) {
          obj.geometry.dispose();
        }
      }
    });
  }
}
