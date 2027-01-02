import * as THREE from 'three';
import { createRng, hash2D, smoothstep } from './noise';
import {
  WORLD_CONFIG,
  type GateInfo,
  type RampInfo,
  getBiomeValue,
  getCanyonRoadCenterZ,
  getCanyonRoadSlopeZ,
  getChunkGate,
  getChunkRamp,
  getRoadCenterX,
  getRoadSignedDistance,
  getRoadSlopeX,
  getTerrainHeight,
} from './worldData';
import {
  type BuildingBox,
  CITY_CONFIG,
  getBlockBuildings,
  isCentralParkBlock,
  isInCityBounds,
  isOnCityPerimeterRoad,
  sampleCityGrid,
} from './cityData';
import { type FacadeMaterialSet, createBuildingFacadeMaterials } from './windowTexture';
import { createBillboardMaterials, createHelipadMaterial } from './billboardTextures';
import { type SignalColor, getPhaseSignals } from './trafficLights';
import { applyRoadWeatherResponse, getRoadTextureSet } from './roadTextures';

export type PropKind = 'tree' | 'rock' | 'cactus';

export interface PropCollider {
  x: number;
  z: number;
  baseY: number;
  topY: number;
  radius: number;
  kind: PropKind;
}

interface SignalLensInstance {
  matrix: THREE.Matrix4;
  parity: 0 | 1;
  axis: 'ns' | 'ew';
  color: SignalColor;
}

interface CityChunkBatchData {
  buildingsByStyle: Map<BuildingBox['style'], THREE.Matrix4[]>;
  crowns: THREE.Matrix4[];
  hvacs: THREE.Matrix4[];
  spires: THREE.Matrix4[];
  beacons: THREE.Matrix4[];
  neons: Array<{ mat: THREE.Matrix4; color: number }>;
  helipads: THREE.Matrix4[];
  billboardsByMat: Map<number, THREE.Matrix4[]>;
  cityRoadStraights: THREE.Matrix4[];
  cityIntersections: THREE.Matrix4[];
  curbs: THREE.Matrix4[];
  yellowStripes: THREE.Matrix4[];
  whiteStripes: THREE.Matrix4[];
  lampPoles: THREE.Matrix4[];
  lampBulbs: THREE.Matrix4[];
  planters: THREE.Matrix4[];
  planterTrunks: THREE.Matrix4[];
  planterBushes: THREE.Matrix4[];
  signalPoles: THREE.Matrix4[];
  signalArms: THREE.Matrix4[];
  signalBoxes: THREE.Matrix4[];
  signalLenses: SignalLensInstance[];
  parkTreeMats: THREE.Matrix4[];
  parkTreeColors: number[];
}

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  gate: GateInfo | null;
  gateRing?: THREE.Mesh;
  propColliders: PropCollider[];
  cityBatch: CityChunkBatchData | null;
}

interface MissingChunkSlot {
  cx: number;
  cz: number;
  dist2: number;
}

const BUILDING_STYLES: readonly BuildingBox['style'][] = [
  'glass',
  'dark_glass',
  'concrete',
  'neon',
  'artdeco',
];

const SIGNAL_HEX_LIT: Record<SignalColor, number> = {
  red: 0xff2e38,
  yellow: 0xfacc15,
  green: 0x22c55e,
};

const SIGNAL_HEX_DIM: Record<SignalColor, number> = {
  red: 0x331214,
  yellow: 0x33290c,
  green: 0x0f2b1a,
};

export class ChunkManager {
  readonly group = new THREE.Group();
  private readonly cityBatchGroup = new THREE.Group();
  private readonly chunks = new Map<string, LoadedChunk>();
  private readonly collectedGates = new Set<string>();

  // Explicit registry of all shared chunk geometries so disposeChunk() never disposes them
  readonly sharedGeometries: ReadonlySet<THREE.BufferGeometry>;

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
  private readonly trafficLensMat: THREE.MeshBasicMaterial;
  private readonly planterGeo: THREE.BoxGeometry;
  private readonly planterMat: THREE.MeshStandardMaterial;
  private readonly bushGeo: THREE.DodecahedronGeometry;
  private readonly bushMat: THREE.MeshStandardMaterial;
  private readonly roadStripeGeo: THREE.PlaneGeometry;
  private readonly cityRoadStraightGeo: THREE.PlaneGeometry;
  private readonly cityRoadIntersectionGeo: THREE.PlaneGeometry;
  private readonly cityRoadMat: THREE.MeshStandardMaterial;
  private readonly cityIntersectionMat: THREE.MeshStandardMaterial;
  private readonly highwayRoadMat: THREE.MeshStandardMaterial;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly yellowStripeMat: THREE.MeshStandardMaterial;
  private readonly whiteStripeMat: THREE.MeshStandardMaterial;
  private readonly baseWhiteColor = new THREE.Color(0xffffff);
  private readonly baseCurbColor = new THREE.Color(0x8e98a6);
  private readonly baseWhiteStripeColor = new THREE.Color(0xe2e8f0);
  private readonly baseYellowStripeColor = new THREE.Color(0xfacc15);
  private lastWeatherWetness = -1;
  private lastWeatherSnow = -1;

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
  private readonly gateRingGeo: THREE.TorusGeometry;
  private readonly gateMatActive: THREE.MeshStandardMaterial;
  private readonly gateMatCollected: THREE.MeshStandardMaterial;

  // Global batched InstancedMeshes for city chunks (rebuilt only when city chunks load/unload)
  private readonly cityBatchMeshes: THREE.InstancedMesh[] = [];
  private signalLensMesh: THREE.InstancedMesh | null = null;
  private readonly activeSignalLenses: SignalLensInstance[] = [];
  private cityBatchDirty = false;

  // Cached signal phase state to avoid touching GPU instance colors unnecessarily
  private lastNs0: SignalColor | null = null;
  private lastEw0: SignalColor | null = null;
  private lastNs1: SignalColor | null = null;
  private lastEw1: SignalColor | null = null;
  private readonly tmpColor = new THREE.Color();

  private viewRadius: number = WORLD_CONFIG.VIEW_RADIUS;
  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private gridComplete = false;
  private readonly nearbyPropBuffer: PropCollider[] = [];
  private readonly missingPool: MissingChunkSlot[] = [];
  private readonly missingQueue: MissingChunkSlot[] = [];

  constructor() {
    this.group.add(this.cityBatchGroup);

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
    this.trafficLensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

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

    // High-resolution procedural textured city avenues, intersections, curbs & wilderness highways
    const roadTex = getRoadTextureSet();
    const straightLen = CITY_CONFIG.BLOCK_PITCH - CITY_CONFIG.ROAD_WIDTH;
    this.cityRoadStraightGeo = new THREE.PlaneGeometry(CITY_CONFIG.ROAD_WIDTH, straightLen);
    this.cityRoadStraightGeo.rotateX(-Math.PI / 2);

    this.cityRoadIntersectionGeo = new THREE.PlaneGeometry(
      CITY_CONFIG.ROAD_WIDTH,
      CITY_CONFIG.ROAD_WIDTH
    );
    this.cityRoadIntersectionGeo.rotateX(-Math.PI / 2);

    this.cityRoadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(roadTex
        ? {
            map: roadTex.cityAvenue.map,
            bumpMap: roadTex.cityAvenue.bumpMap,
            roughnessMap: roadTex.cityAvenue.roughnessMap,
          }
        : { color: 0x262d37 }),
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.cityIntersectionMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(roadTex
        ? {
            map: roadTex.cityIntersection.map,
            bumpMap: roadTex.cityIntersection.bumpMap,
            roughnessMap: roadTex.cityIntersection.roughnessMap,
          }
        : { color: 0x242b35 }),
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.highwayRoadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(roadTex
        ? {
            map: roadTex.highway.map,
            bumpMap: roadTex.highway.bumpMap,
            roughnessMap: roadTex.highway.roughnessMap,
          }
        : { color: 0x29303a }),
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0x8e98a6,
      roughness: 0.88,
      metalness: 0.05,
    });

    // Crisp painted crosswalks & stop bars
    this.roadStripeGeo = new THREE.PlaneGeometry(1, 1);
    this.roadStripeGeo.rotateX(-Math.PI / 2);
    this.yellowStripeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.whiteStripeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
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

    // Boost gate arch straddles the full 15m highway asphalt onto the shoulders (±8.4m)
    // and extends 0.18 rad (~1.5m) below road level on both sides so legs seat cleanly on slopes
    this.gateRingGeo = new THREE.TorusGeometry(8.4, 0.42, 10, 32, Math.PI + 0.36);
    this.gateRingGeo.rotateZ(-0.18);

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

    // Register every shared BufferGeometry in one canonical Set so disposeChunk() never disposes any shared geometry
    this.sharedGeometries = new Set<THREE.BufferGeometry>([
      this.billboardGeo,
      this.helipadGeo,
      this.unitBoxGeo,
      this.spireGeo,
      this.beaconGeo,
      this.lampPoleGeo,
      this.lampBulbGeo,
      this.trafficArmGeo,
      this.trafficBoxGeo,
      this.trafficLensGeo,
      this.planterGeo,
      this.bushGeo,
      this.roadStripeGeo,
      this.cityRoadStraightGeo,
      this.cityRoadIntersectionGeo,
      this.trunkGeo,
      this.foliageLowerGeo,
      this.foliageUpperGeo,
      this.cactusTrunkGeo,
      this.cactusArmGeo,
      this.rockGeo,
      this.postGeo,
      this.gateRingGeo,
    ]);

    // Pre-allocate up to 11x11 missing chunk slots (max viewRadius = 5) for zero-alloc streaming updates
    for (let i = 0; i < 121; i++) {
      this.missingPool.push({ cx: 0, cz: 0, dist2: 0 });
    }
  }

  getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  initAround(x: number, z: number): void {
    const cx = Math.floor(x / WORLD_CONFIG.CHUNK_SIZE);
    const cz = Math.floor(z / WORLD_CONFIG.CHUNK_SIZE);
    this.lastCenterCx = cx;
    this.lastCenterCz = cz;
    this.gridComplete = false;

    // Unload stale chunks from previous biomes (e.g., on fast-travel 1-4 or mission launch)
    for (const [key, chunk] of this.chunks) {
      if (Math.abs(chunk.cx - cx) > this.viewRadius || Math.abs(chunk.cz - cz) > this.viewRadius) {
        this.disposeChunk(chunk);
        this.chunks.delete(key);
      }
    }

    const initR = Math.min(3, this.viewRadius);
    for (let dz = -initR; dz <= initR; dz++) {
      for (let dx = -initR; dx <= initR; dx++) {
        this.loadChunk(cx + dx, cz + dz);
      }
    }

    if (this.cityBatchDirty) {
      this.rebuildCityBatches();
    }
  }

  setViewRadius(radius: number, playerX?: number, playerZ?: number): void {
    const nextRadius = Math.max(1, Math.min(5, Math.round(radius)));
    if (this.viewRadius === nextRadius) return;
    this.viewRadius = nextRadius;
    this.gridComplete = false;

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

    if (this.cityBatchDirty) {
      this.rebuildCityBatches();
    }
  }

  getWeatherMaterialState(): {
    cityRoadRoughness: number;
    cityRoadMetalness: number;
    cityRoadEnvMapIntensity: number;
    highwayRoughness: number;
    terrainRoughness: number;
  } {
    return {
      cityRoadRoughness: this.cityRoadMat.roughness,
      cityRoadMetalness: this.cityRoadMat.metalness,
      cityRoadEnvMapIntensity: this.cityRoadMat.envMapIntensity,
      highwayRoughness: this.highwayRoadMat.roughness,
      terrainRoughness: this.terrainMat.roughness,
    };
  }

  update(
    playerX: number,
    playerZ: number,
    time: number,
    nightFactor: number,
    wetness = 0,
    snowFactor = 0
  ): void {
    const cx = Math.floor(playerX / WORLD_CONFIG.CHUNK_SIZE);
    const cz = Math.floor(playerZ / WORLD_CONFIG.CHUNK_SIZE);
    const r = this.viewRadius;

    if (cx !== this.lastCenterCx || cz !== this.lastCenterCz) {
      this.lastCenterCx = cx;
      this.lastCenterCz = cz;
      this.gridComplete = false;

      for (const [key, chunk] of this.chunks) {
        if (Math.abs(chunk.cx - cx) > r + 1 || Math.abs(chunk.cz - cz) > r + 1) {
          this.disposeChunk(chunk);
          this.chunks.delete(key);
        }
      }
    }

    if (!this.gridComplete) {
      this.missingQueue.length = 0;
      let poolIdx = 0;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const ncx = cx + dx;
          const ncz = cz + dz;
          const key = `${ncx},${ncz}`;
          if (!this.chunks.has(key) && poolIdx < this.missingPool.length) {
            const slot = this.missingPool[poolIdx++];
            slot.cx = ncx;
            slot.cz = ncz;
            slot.dist2 = dx * dx + dz * dz;
            this.missingQueue.push(slot);
          }
        }
      }

      if (this.missingQueue.length > 0) {
        this.missingQueue.sort(compareMissingChunkSlots);
        const limit = Math.min(3, this.missingQueue.length);
        for (let i = 0; i < limit; i++) {
          const slot = this.missingQueue[i];
          this.loadChunk(slot.cx, slot.cz);
        }
        if (this.missingQueue.length <= limit) {
          this.gridComplete = true;
        }
      } else {
        this.gridComplete = true;
      }
    }

    if (this.cityBatchDirty) {
      this.rebuildCityBatches();
    }

    // Dynamic city glow at night
    this.facadeSet.updateNightGlow(nightFactor);
    this.lampBulbMat.emissiveIntensity = 0.55 + nightFactor * 3.2;
    const bbGlow = 0.65 + nightFactor * 1.15;
    for (let i = 0; i < this.billboardMats.length; i++) {
      this.billboardMats[i].emissiveIntensity = bbGlow;
    }

    // Synchronize batched 3-lens intersection traffic lights (Green -> Yellow -> Red) across both parity groups
    this.syncTrafficSignalColors(time, false);

    this.gateMatActive.emissiveIntensity = 1.15 + Math.sin(time * 4) * 0.35;
    this.beaconMat.color.setHex(Math.sin(time * 3.4) > 0.2 ? 0xff2a2a : 0x550808);

    this.applyWeatherMaterials(wetness, snowFactor);
  }

  private applyWeatherMaterials(wetness: number, snowFactor: number): void {
    if (
      Math.abs(wetness - this.lastWeatherWetness) < 0.004 &&
      Math.abs(snowFactor - this.lastWeatherSnow) < 0.004
    ) {
      return;
    }
    this.lastWeatherWetness = wetness;
    this.lastWeatherSnow = snowFactor;

    const w = Math.max(0, Math.min(1, wetness));
    const s = Math.max(0, Math.min(1, snowFactor));
    const effWet = w * (1 - s * 0.85);

    applyRoadWeatherResponse(this.cityRoadMat, w, s, this.baseWhiteColor, this.tmpColor);
    applyRoadWeatherResponse(this.cityIntersectionMat, w, s, this.baseWhiteColor, this.tmpColor);
    applyRoadWeatherResponse(this.highwayRoadMat, w, s, this.baseWhiteColor, this.tmpColor);

    // Terrain wet darkening / specular sheen & Alpine snow frost
    this.tmpColor.copy(this.baseWhiteColor);
    if (effWet > 0.001) {
      this.tmpColor.multiplyScalar(1 - effWet * 0.16);
    }
    if (s > 0.001) {
      this.tmpColor.r += (0.92 - this.tmpColor.r) * s * 0.32;
      this.tmpColor.g += (0.96 - this.tmpColor.g) * s * 0.32;
      this.tmpColor.b += (1.0 - this.tmpColor.b) * s * 0.32;
    }
    this.terrainMat.color.copy(this.tmpColor);
    const terrainWetRough = 0.9 - effWet * 0.42;
    this.terrainMat.roughness = terrainWetRough + (0.82 - terrainWetRough) * s * 0.85;
    this.terrainMat.metalness = 0.04 + effWet * 0.09;
    this.terrainMat.envMapIntensity = 0.5 + effWet * 0.7 + s * 0.15;

    // Curbs & painted crosswalk markings darken subtly when wet and frost in snow
    this.curbMat.color.copy(this.baseCurbColor).multiplyScalar(1 - effWet * 0.24);
    if (s > 0.001) {
      this.curbMat.color.lerp(this.baseWhiteColor, s * 0.45);
    }
    this.curbMat.roughness = 0.88 - effWet * 0.45 + s * 0.1;

    this.whiteStripeMat.color.copy(this.baseWhiteStripeColor).multiplyScalar(1 - effWet * 0.14);
    this.whiteStripeMat.roughness = Math.max(0.18, 0.6 - effWet * 0.38 + s * 0.18);
    this.yellowStripeMat.color.copy(this.baseYellowStripeColor).multiplyScalar(1 - effWet * 0.14);
    this.yellowStripeMat.roughness = Math.max(0.18, 0.6 - effWet * 0.38 + s * 0.18);
  }

  private syncTrafficSignalColors(time: number, force: boolean): void {
    const lensMesh = this.signalLensMesh;
    if (!lensMesh || this.activeSignalLenses.length === 0) return;

    const sig0 = getPhaseSignals(time, 0);
    const sig1 = getPhaseSignals(time, 1);

    if (
      !force &&
      sig0.ns === this.lastNs0 &&
      sig0.ew === this.lastEw0 &&
      sig1.ns === this.lastNs1 &&
      sig1.ew === this.lastEw1
    ) {
      return;
    }

    this.lastNs0 = sig0.ns;
    this.lastEw0 = sig0.ew;
    this.lastNs1 = sig1.ns;
    this.lastEw1 = sig1.ew;

    const color = this.tmpColor;
    for (let i = 0; i < this.activeSignalLenses.length; i++) {
      const lens = this.activeSignalLenses[i];
      const activeColor =
        lens.parity === 0
          ? lens.axis === 'ns'
            ? sig0.ns
            : sig0.ew
          : lens.axis === 'ns'
            ? sig1.ns
            : sig1.ew;
      const hex =
        lens.color === activeColor ? SIGNAL_HEX_LIT[lens.color] : SIGNAL_HEX_DIM[lens.color];
      color.setHex(hex);
      lensMesh.setColorAt(i, color);
    }

    if (lensMesh.instanceColor) {
      lensMesh.instanceColor.needsUpdate = true;
    }
  }

  private rebuildCityBatches(): void {
    this.cityBatchDirty = false;

    // Dispose old global city batch InstancedMeshes (never disposing shared geometries/materials!)
    for (let i = 0; i < this.cityBatchMeshes.length; i++) {
      const m = this.cityBatchMeshes[i];
      this.cityBatchGroup.remove(m);
      m.dispose();
    }
    this.cityBatchMeshes.length = 0;
    this.signalLensMesh = null;
    this.activeSignalLenses.length = 0;

    // Aggregate per-chunk city batch arrays across all currently loaded city chunks
    const buildingsByStyle = new Map<BuildingBox['style'], THREE.Matrix4[]>();
    for (const st of BUILDING_STYLES) {
      buildingsByStyle.set(st, []);
    }
    const crowns: THREE.Matrix4[] = [];
    const hvacs: THREE.Matrix4[] = [];
    const spires: THREE.Matrix4[] = [];
    const beacons: THREE.Matrix4[] = [];
    const neons: Array<{ mat: THREE.Matrix4; color: number }> = [];
    const helipads: THREE.Matrix4[] = [];
    const billboardsByMat: THREE.Matrix4[][] = this.billboardMats.map(() => []);
    const cityRoadStraights: THREE.Matrix4[] = [];
    const cityIntersections: THREE.Matrix4[] = [];
    const curbs: THREE.Matrix4[] = [];
    const yellowStripes: THREE.Matrix4[] = [];
    const whiteStripes: THREE.Matrix4[] = [];
    const lampPoles: THREE.Matrix4[] = [];
    const lampBulbs: THREE.Matrix4[] = [];
    const planters: THREE.Matrix4[] = [];
    const planterTrunks: THREE.Matrix4[] = [];
    const planterBushes: THREE.Matrix4[] = [];
    const signalPoles: THREE.Matrix4[] = [];
    const signalArms: THREE.Matrix4[] = [];
    const signalBoxes: THREE.Matrix4[] = [];
    const parkTreeMats: THREE.Matrix4[] = [];
    const parkTreeColors: number[] = [];

    for (const chunk of this.chunks.values()) {
      const b = chunk.cityBatch;
      if (!b) continue;

      for (const [style, list] of b.buildingsByStyle) {
        const dst = buildingsByStyle.get(style)!;
        for (let i = 0; i < list.length; i++) dst.push(list[i]);
      }
      for (let i = 0; i < b.crowns.length; i++) crowns.push(b.crowns[i]);
      for (let i = 0; i < b.hvacs.length; i++) hvacs.push(b.hvacs[i]);
      for (let i = 0; i < b.spires.length; i++) spires.push(b.spires[i]);
      for (let i = 0; i < b.beacons.length; i++) beacons.push(b.beacons[i]);
      for (let i = 0; i < b.neons.length; i++) neons.push(b.neons[i]);
      for (let i = 0; i < b.helipads.length; i++) helipads.push(b.helipads[i]);
      for (const [matIdx, list] of b.billboardsByMat) {
        const dst = billboardsByMat[matIdx];
        if (!dst) continue;
        for (let i = 0; i < list.length; i++) dst.push(list[i]);
      }
      for (let i = 0; i < b.cityRoadStraights.length; i++) {
        cityRoadStraights.push(b.cityRoadStraights[i]);
      }
      for (let i = 0; i < b.cityIntersections.length; i++) {
        cityIntersections.push(b.cityIntersections[i]);
      }
      for (let i = 0; i < b.curbs.length; i++) curbs.push(b.curbs[i]);
      for (let i = 0; i < b.yellowStripes.length; i++) yellowStripes.push(b.yellowStripes[i]);
      for (let i = 0; i < b.whiteStripes.length; i++) whiteStripes.push(b.whiteStripes[i]);
      for (let i = 0; i < b.lampPoles.length; i++) lampPoles.push(b.lampPoles[i]);
      for (let i = 0; i < b.lampBulbs.length; i++) lampBulbs.push(b.lampBulbs[i]);
      for (let i = 0; i < b.planters.length; i++) planters.push(b.planters[i]);
      for (let i = 0; i < b.planterTrunks.length; i++) planterTrunks.push(b.planterTrunks[i]);
      for (let i = 0; i < b.planterBushes.length; i++) planterBushes.push(b.planterBushes[i]);
      for (let i = 0; i < b.signalPoles.length; i++) signalPoles.push(b.signalPoles[i]);
      for (let i = 0; i < b.signalArms.length; i++) signalArms.push(b.signalArms[i]);
      for (let i = 0; i < b.signalBoxes.length; i++) signalBoxes.push(b.signalBoxes[i]);
      for (let i = 0; i < b.signalLenses.length; i++) {
        this.activeSignalLenses.push(b.signalLenses[i]);
      }
      for (let i = 0; i < b.parkTreeMats.length; i++) {
        parkTreeMats.push(b.parkTreeMats[i]);
        parkTreeColors.push(b.parkTreeColors[i]);
      }
    }

    const addBatch = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      mats: readonly THREE.Matrix4[],
      castShadow = false,
      receiveShadow = false
    ): THREE.InstancedMesh | null => {
      if (mats.length === 0) return null;
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.frustumCulled = false;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      for (let i = 0; i < mats.length; i++) {
        mesh.setMatrixAt(i, mats[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.cityBatchGroup.add(mesh);
      this.cityBatchMeshes.push(mesh);
      return mesh;
    };

    for (const style of BUILDING_STYLES) {
      const list = buildingsByStyle.get(style)!;
      addBatch(this.unitBoxGeo, this.facadeSet.materials[style], list, true, true);
    }

    addBatch(this.unitBoxGeo, this.crownMat, crowns);
    addBatch(this.unitBoxGeo, this.hvacMat, hvacs);
    addBatch(this.spireGeo, this.spireMat, spires);
    addBatch(this.beaconGeo, this.beaconMat, beacons);

    if (neons.length > 0) {
      const mesh = new THREE.InstancedMesh(this.unitBoxGeo, this.neonTrimMat, neons.length);
      mesh.frustumCulled = false;
      for (let i = 0; i < neons.length; i++) {
        mesh.setMatrixAt(i, neons[i].mat);
        this.tmpColor.setHex(neons[i].color);
        mesh.setColorAt(i, this.tmpColor);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.cityBatchGroup.add(mesh);
      this.cityBatchMeshes.push(mesh);
    }

    addBatch(this.helipadGeo, this.helipadMat, helipads);
    for (let i = 0; i < billboardsByMat.length; i++) {
      addBatch(this.billboardGeo, this.billboardMats[i], billboardsByMat[i]);
    }

    addBatch(this.cityRoadStraightGeo, this.cityRoadMat, cityRoadStraights, false, true);
    addBatch(
      this.cityRoadIntersectionGeo,
      this.cityIntersectionMat,
      cityIntersections,
      false,
      true
    );
    addBatch(this.unitBoxGeo, this.curbMat, curbs, false, true);
    addBatch(this.roadStripeGeo, this.yellowStripeMat, yellowStripes, false, true);
    addBatch(this.roadStripeGeo, this.whiteStripeMat, whiteStripes, false, true);
    addBatch(this.lampPoleGeo, this.lampPoleMat, lampPoles);
    addBatch(this.lampBulbGeo, this.lampBulbMat, lampBulbs);
    addBatch(this.planterGeo, this.planterMat, planters);
    addBatch(this.trunkGeo, this.trunkMat, planterTrunks);
    addBatch(this.bushGeo, this.bushMat, planterBushes);

    // Batched Traffic Signals (4 draw calls total across the entire loaded city!)
    addBatch(this.lampPoleGeo, this.lampPoleMat, signalPoles);
    addBatch(this.trafficArmGeo, this.lampPoleMat, signalArms);
    addBatch(this.trafficBoxGeo, this.crownMat, signalBoxes);

    if (this.activeSignalLenses.length > 0) {
      const lensMesh = new THREE.InstancedMesh(
        this.trafficLensGeo,
        this.trafficLensMat,
        this.activeSignalLenses.length
      );
      lensMesh.frustumCulled = false;
      for (let i = 0; i < this.activeSignalLenses.length; i++) {
        lensMesh.setMatrixAt(i, this.activeSignalLenses[i].matrix);
      }
      lensMesh.instanceMatrix.needsUpdate = true;
      this.cityBatchGroup.add(lensMesh);
      this.cityBatchMeshes.push(lensMesh);
      this.signalLensMesh = lensMesh;
      // Force initial lens colors on rebuild
      this.lastNs0 = null;
      this.syncTrafficSignalColors(0, true);
    }

    if (parkTreeMats.length > 0) {
      const trunks = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, parkTreeMats.length);
      const lower = new THREE.InstancedMesh(
        this.foliageLowerGeo,
        this.foliageMat,
        parkTreeMats.length
      );
      const upper = new THREE.InstancedMesh(
        this.foliageUpperGeo,
        this.foliageMat,
        parkTreeMats.length
      );
      trunks.frustumCulled = false;
      lower.frustumCulled = false;
      upper.frustumCulled = false;
      lower.castShadow = true;
      lower.receiveShadow = true;

      for (let i = 0; i < parkTreeMats.length; i++) {
        trunks.setMatrixAt(i, parkTreeMats[i]);
        lower.setMatrixAt(i, parkTreeMats[i]);
        upper.setMatrixAt(i, parkTreeMats[i]);
        this.tmpColor.setHex(parkTreeColors[i]);
        lower.setColorAt(i, this.tmpColor);
        this.tmpColor.offsetHSL(0, 0.03, 0.04);
        upper.setColorAt(i, this.tmpColor);
      }
      trunks.instanceMatrix.needsUpdate = true;
      lower.instanceMatrix.needsUpdate = true;
      upper.instanceMatrix.needsUpdate = true;
      if (lower.instanceColor) lower.instanceColor.needsUpdate = true;
      if (upper.instanceColor) upper.instanceColor.needsUpdate = true;
      this.cityBatchGroup.add(trunks, lower, upper);
      this.cityBatchMeshes.push(trunks, lower, upper);
    }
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
      } else if (isOnCityPerimeterRoad(wx, wz)) {
        color.setHex(0x232933);
      } else {
        const roadDist = Math.abs(getRoadSignedDistance(wx, wz));
        const biome = getBiomeValue(wx, wz);
        if (roadDist <= WORLD_CONFIG.ROAD_HALF_WIDTH) {
          color.setHex(0x262c35);
        } else if (roadDist <= WORLD_CONFIG.ROAD_HALF_WIDTH + WORLD_CONFIG.SHOULDER_WIDTH) {
          color.setHex(0x888d7c);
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
    let cityBatch: CityChunkBatchData | null = null;

    if (chunkInCity) {
      cityBatch = this.populateCityChunk(cx, cz, originX, originZ, size, dummy, propColliders);
      this.cityBatchDirty = true;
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
      const isCollected = this.collectedGates.has(gate.id);
      gateRing = new THREE.Mesh(
        this.gateRingGeo,
        isCollected ? this.gateMatCollected : this.gateMatActive
      );
      gateRing.position.set(gate.x, gate.y + 0.1, gate.z);
      gateRing.rotation.y = gate.yaw;
      group.add(gateRing);
    }

    this.group.add(group);
    this.chunks.set(key, { key, cx, cz, group, gate, gateRing, propColliders, cityBatch });
  }

  private populateCityChunk(
    cx: number,
    cz: number,
    originX: number,
    originZ: number,
    size: number,
    dummy: THREE.Object3D,
    propColliders: PropCollider[]
  ): CityChunkBatchData {
    const batch: CityChunkBatchData = {
      buildingsByStyle: new Map<BuildingBox['style'], THREE.Matrix4[]>(),
      crowns: [],
      hvacs: [],
      spires: [],
      beacons: [],
      neons: [],
      helipads: [],
      billboardsByMat: new Map<number, THREE.Matrix4[]>(),
      cityRoadStraights: [],
      cityIntersections: [],
      curbs: [],
      yellowStripes: [],
      whiteStripes: [],
      lampPoles: [],
      lampBulbs: [],
      planters: [],
      planterTrunks: [],
      planterBushes: [],
      signalPoles: [],
      signalArms: [],
      signalBoxes: [],
      signalLenses: [],
      parkTreeMats: [],
      parkTreeColors: [],
    };

    const buildings = getBlockBuildings(cx, cz);

    if (buildings.length > 0) {
      for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
        const b = buildings[bIdx];
        let styleList = batch.buildingsByStyle.get(b.style);
        if (!styleList) {
          styleList = [];
          batch.buildingsByStyle.set(b.style, styleList);
        }

        dummy.position.set(b.x, b.baseY, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.width, b.height, b.depth);
        dummy.updateMatrix();
        styleList.push(dummy.matrix.clone());

        if (b.hasCrown) {
          dummy.position.set(b.x, b.baseY + b.height, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.width * 0.68, Math.min(14, b.height * 0.14), b.depth * 0.68);
          dummy.updateMatrix();
          batch.crowns.push(dummy.matrix.clone());
        } else {
          // Rooftop HVAC mechanical units on flat-topped towers
          for (const [ox, oz] of [
            [-0.22, -0.18],
            [0.2, 0.22],
          ]) {
            dummy.position.set(b.x + b.width * ox, b.baseY + b.height, b.z + b.depth * oz);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(Math.min(5, b.width * 0.24), 2.2, Math.min(4.2, b.depth * 0.22));
            dummy.updateMatrix();
            batch.hvacs.push(dummy.matrix.clone());
          }
          // Rooftop painted H Helipad on wide tall towers
          if (b.width > 18 && b.depth > 18 && b.height > 55 && hash2D(cx + bIdx, cz, 9411) > 0.55) {
            dummy.position.set(b.x, b.baseY + b.height + 0.12, b.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            batch.helipads.push(dummy.matrix.clone());
          }
        }

        const topY = b.baseY + b.height + (b.hasCrown ? Math.min(14, b.height * 0.14) : 0);
        if (b.hasSpire) {
          const spireH = 14 + (b.height % 16);
          dummy.position.set(b.x, topY, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, spireH, 1);
          dummy.updateMatrix();
          batch.spires.push(dummy.matrix.clone());

          dummy.position.set(b.x, topY + spireH + 0.4, b.z);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          batch.beacons.push(dummy.matrix.clone());
        }

        if (b.style === 'neon' || b.height > 70) {
          dummy.position.set(b.x, b.baseY + b.height - 1.6, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.width + 0.35, 1.15, b.depth + 0.35);
          dummy.updateMatrix();
          batch.neons.push({ mat: dummy.matrix.clone(), color: b.accentColor });
        }

        // Glowing Neon Billboards mounted onto prominent downtown towers facing the avenues
        if (bIdx === 0 && b.height > 32 && b.width > 17 && hash2D(cx, cz, 9521) > 0.42) {
          const matIdx = Math.abs(cx * 3 + cz * 7) % this.billboardMats.length;
          const bbY = b.baseY + Math.min(26, b.height * 0.42);
          const faceWest = b.x > 0;
          dummy.scale.set(1, 1, 1);
          if (Math.abs(cx) <= 1) {
            dummy.position.set(faceWest ? b.minX - 0.35 : b.maxX + 0.35, bbY, b.z);
            dummy.rotation.set(0, faceWest ? -Math.PI / 2 : Math.PI / 2, 0);
          } else {
            dummy.position.set(b.x, bbY, b.maxZ + 0.35);
            dummy.rotation.set(0, 0, 0);
          }
          dummy.updateMatrix();
          let bbList = batch.billboardsByMat.get(matIdx);
          if (!bbList) {
            bbList = [];
            batch.billboardsByMat.set(matIdx, bbList);
          }
          bbList.push(dummy.matrix.clone());
        }
      }
    }

    // High-resolution Textured City Avenues, Intersections, Curbs & 4-Way Crosswalks/Stop Bars
    const halfRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
    const roadSurfaceY = CITY_CONFIG.GROUND_Y + 0.028;
    const markingY = CITY_CONFIG.GROUND_Y + 0.044;
    const straightLen = size - CITY_CONFIG.ROAD_WIDTH;
    const isInsideParkInterior = (x: number, z: number) => x > -66 && x < 66 && z > 94 && z < 226;

    const addIntersectionDetail = (ix: number, iz: number) => {
      if (isInsideParkInterior(ix, iz)) return;

      dummy.position.set(ix, roadSurfaceY, iz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      batch.cityIntersections.push(dummy.matrix.clone());

      // 4-way zebra crosswalks & solid white approach stop bars (skipping sides entering Central Park or leaving city)
      const cwDist = halfRoad + 1.55;
      const stopDist = halfRoad + 3.65;

      // South (+Z) and North (-Z) crosswalks & stop bars
      for (const dirZ of [-1, 1]) {
        const czCheck = iz + dirZ * (halfRoad + 10);
        if (
          isInsideParkInterior(ix, czCheck) ||
          czCheck < CITY_CONFIG.MIN_Z - 4 ||
          czCheck > CITY_CONFIG.MAX_Z + 4
        ) {
          continue;
        }
        for (let bar = -8; bar <= 8; bar += 2.0) {
          dummy.position.set(ix + bar, markingY, iz + dirZ * cwDist);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.72, 1, 2.5);
          dummy.updateMatrix();
          batch.whiteStripes.push(dummy.matrix.clone());
        }
        // Incoming right-hand traffic stop bar
        dummy.position.set(ix + dirZ * halfRoad * 0.48, markingY, iz + dirZ * stopDist);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(halfRoad - 1.4, 1, 0.55);
        dummy.updateMatrix();
        batch.whiteStripes.push(dummy.matrix.clone());
      }

      // East (+X) and West (-X) crosswalks & stop bars
      for (const dirX of [-1, 1]) {
        const cxCheck = ix + dirX * (halfRoad + 10);
        if (
          isInsideParkInterior(cxCheck, iz) ||
          cxCheck < CITY_CONFIG.MIN_X - 4 ||
          cxCheck > CITY_CONFIG.MAX_X + 4
        ) {
          continue;
        }
        for (let bar = -8; bar <= 8; bar += 2.0) {
          dummy.position.set(ix + dirX * cwDist, markingY, iz + bar);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(2.5, 1, 0.72);
          dummy.updateMatrix();
          batch.whiteStripes.push(dummy.matrix.clone());
        }
        // Incoming right-hand traffic stop bar
        dummy.position.set(ix + dirX * stopDist, markingY, iz - dirX * halfRoad * 0.48);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.55, 1, halfRoad - 1.4);
        dummy.updateMatrix();
        batch.whiteStripes.push(dummy.matrix.clone());
      }
    };

    const addNsAvenue = (ax: number, midZ: number) => {
      if (isInsideParkInterior(ax, midZ)) return;
      dummy.position.set(ax, roadSurfaceY, midZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      batch.cityRoadStraights.push(dummy.matrix.clone());
    };

    const addEwAvenue = (midX: number, az: number) => {
      if (isInsideParkInterior(midX, az)) return;
      dummy.position.set(midX, roadSurfaceY, az);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      batch.cityRoadStraights.push(dummy.matrix.clone());
    };

    addIntersectionDetail(originX, originZ);
    addNsAvenue(originX, originZ + size * 0.5);
    addEwAvenue(originX + size * 0.5, originZ);

    // Complete perimeter avenues & intersections on the East (x=480) and South (z=400) edges of the city
    const isEastEdge = originX + size === CITY_CONFIG.MAX_X;
    const isSouthEdge = originZ + size === CITY_CONFIG.MAX_Z;
    if (isEastEdge) {
      addIntersectionDetail(originX + size, originZ);
      addNsAvenue(originX + size, originZ + size * 0.5);
    }
    if (isSouthEdge) {
      addIntersectionDetail(originX, originZ + size);
      addEwAvenue(originX + size * 0.5, originZ + size);
    }
    if (isEastEdge && isSouthEdge) {
      addIntersectionDetail(originX + size, originZ + size);
    }

    // Crisp 3D concrete curbs framing the block's sidewalks (excluding Central Park interior lawn)
    const curbH = 0.2;
    const curbW = 0.42;
    const curbY = CITY_CONFIG.GROUND_Y;
    const curbSides: Array<[number, number, number, number]> = [
      [originX + halfRoad + curbW * 0.5, originZ + size * 0.5, curbW, straightLen],
      [originX + size - halfRoad - curbW * 0.5, originZ + size * 0.5, curbW, straightLen],
      [originX + size * 0.5, originZ + halfRoad + curbW * 0.5, straightLen, curbW],
      [originX + size * 0.5, originZ + size - halfRoad - curbW * 0.5, straightLen, curbW],
    ];
    for (const [qx, qz, qw, qd] of curbSides) {
      if (isInsideParkInterior(qx, qz)) continue;
      dummy.position.set(qx, curbY, qz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(qw, curbH, qd);
      dummy.updateMatrix();
      batch.curbs.push(dummy.matrix.clone());
    }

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

    for (let i = 0; i < lampCoords.length; i++) {
      const [lx, lz, rotY] = lampCoords[i];
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      batch.lampPoles.push(dummy.matrix.clone());

      dummy.position.set(lx - Math.cos(rotY) * 0.55, ly + 6.3, lz + Math.sin(rotY) * 0.55);
      dummy.updateMatrix();
      batch.lampBulbs.push(dummy.matrix.clone());
    }

    // Sidewalk concrete tree planters with manicured urban trees
    const planterOffset = halfRoad + 2.5;
    const planterSpots: Array<[number, number]> = [
      [originX + planterOffset, originZ + 40],
      [originX + size - planterOffset, originZ + 40],
      [originX + 40, originZ + planterOffset],
      [originX + 40, originZ + size - planterOffset],
    ];
    for (let i = 0; i < planterSpots.length; i++) {
      const [px, pz] = planterSpots[i];
      dummy.position.set(px, ly, pz);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const baseMat = dummy.matrix.clone();
      batch.planters.push(baseMat);
      batch.planterBushes.push(baseMat);

      dummy.scale.set(0.55, 0.72, 0.55);
      dummy.updateMatrix();
      batch.planterTrunks.push(dummy.matrix.clone());

      propColliders.push({
        x: px,
        z: pz,
        baseY: ly,
        topY: ly + 3.6,
        radius: 1.15,
        kind: 'tree',
      });
    }

    // Dual-axis Cantilevered 3-Lens Intersection Traffic Signals at the NW corner of the block
    const parity = ((cx + cz) & 1) as 0 | 1;
    const tlX = originX + halfRoad + 1.4;
    const tlZ = originZ + halfRoad + 1.4;

    dummy.position.set(tlX, ly, tlZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1.06, 1);
    dummy.updateMatrix();
    batch.signalPoles.push(dummy.matrix.clone());

    // North-South signal arm overhanging the N-S avenue (visible to Z-axis traffic)
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(tlX - 2.8, ly + 6.45, tlZ);
    dummy.updateMatrix();
    batch.signalArms.push(dummy.matrix.clone());

    dummy.position.set(tlX - 4.4, ly + 5.75, tlZ);
    dummy.updateMatrix();
    batch.signalBoxes.push(dummy.matrix.clone());

    const lensOffsets: Array<[SignalColor, number]> = [
      ['red', 6.18],
      ['yellow', 5.75],
      ['green', 5.32],
    ];
    for (const [col, yOff] of lensOffsets) {
      dummy.position.set(tlX - 4.4, ly + yOff, tlZ);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      batch.signalLenses.push({
        matrix: dummy.matrix.clone(),
        parity,
        axis: 'ns',
        color: col,
      });
    }

    // East-West signal arm overhanging the E-W avenue (visible to X-axis traffic)
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.position.set(tlX, ly + 6.45, tlZ - 2.8);
    dummy.updateMatrix();
    batch.signalArms.push(dummy.matrix.clone());

    dummy.position.set(tlX, ly + 5.75, tlZ - 4.4);
    dummy.updateMatrix();
    batch.signalBoxes.push(dummy.matrix.clone());

    for (const [col, yOff] of lensOffsets) {
      dummy.position.set(tlX, ly + yOff, tlZ - 4.4);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      batch.signalLenses.push({
        matrix: dummy.matrix.clone(),
        parity,
        axis: 'ew',
        color: col,
      });
    }

    // Central Park lush multi-tier pine & autumn-gold groves (batched into cityBatch)
    if (isCentralParkBlock(cx, cz)) {
      const rng = createRng((cx * 928371) ^ (cz * 182736) ^ 0x12345);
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
        batch.parkTreeMats.push(dummy.matrix.clone());
        batch.parkTreeColors.push(parkPalette[Math.floor(rng() * parkPalette.length)]);
        propColliders.push({
          x: tx,
          z: tz,
          baseY: ty - 0.15,
          topY: ty + 8.3 * sc * yStretch,
          radius: 0.45 * sc,
          kind: 'tree',
        });
      }
    }

    return batch;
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
      if (
        wx >= CITY_CONFIG.MIN_X - 18 &&
        wx <= CITY_CONFIG.MAX_X + 18 &&
        wz >= CITY_CONFIG.MIN_Z - 18 &&
        wz <= CITY_CONFIG.MAX_Z + 18
      ) {
        continue;
      }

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
      const trunks = new THREE.InstancedMesh(
        this.cactusTrunkGeo,
        this.cactusMat,
        cactusMatrices.length
      );
      const arms = new THREE.InstancedMesh(
        this.cactusArmGeo,
        this.cactusMat,
        cactusMatrices.length
      );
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
      rocks.castShadow = false;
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

    // Smooth, high-resolution textured wilderness highway ribbons (Alpine, Canyon, Coastal & Bridge Approach)
    this.addWildernessHighwayRibbons(group, cx, cz, originX, originZ, size);
  }

  private addWildernessHighwayRibbons(
    group: THREE.Group,
    cx: number,
    cz: number,
    originX: number,
    originZ: number,
    size: number
  ): void {
    // 1. North-South highway intervals within this chunk (excluding Golden Bay Bridge & City interior)
    const nsIntervals: Array<{ zStart: number; zEnd: number; isBridgeApproach: boolean }> = [];
    const chunkZ0 = originZ;
    const chunkZ1 = originZ + size;

    const halfCityRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
    const northGatewayZ = CITY_CONFIG.MIN_Z - halfCityRoad; // -491 (outer edge of z=-480 intersection)
    const southGatewayZ = CITY_CONFIG.MAX_Z + halfCityRoad; // 411 (outer edge of z=400 intersection)
    const westGatewayX = CITY_CONFIG.MIN_X - halfCityRoad; // -491 (outer edge of x=-480 intersection)

    if (chunkZ0 < CITY_CONFIG.BRIDGE_END_Z) {
      nsIntervals.push({
        zStart: chunkZ0,
        zEnd: Math.min(chunkZ1, CITY_CONFIG.BRIDGE_END_Z),
        isBridgeApproach: false,
      });
    }
    if (chunkZ1 > CITY_CONFIG.BRIDGE_START_Z && chunkZ0 < northGatewayZ) {
      const s = Math.max(chunkZ0, CITY_CONFIG.BRIDGE_START_Z);
      const e = Math.min(chunkZ1, northGatewayZ);
      if (e - s > 0.5) {
        nsIntervals.push({ zStart: s, zEnd: e, isBridgeApproach: true });
      }
    }
    if (chunkZ1 > southGatewayZ) {
      nsIntervals.push({
        zStart: Math.max(chunkZ0, southGatewayZ),
        zEnd: chunkZ1,
        isBridgeApproach: false,
      });
    }

    for (const seg of nsIntervals) {
      const zMid = (seg.zStart + seg.zEnd) * 0.5;
      const ownerCx = Math.floor(getRoadCenterX(zMid) / size);
      if (ownerCx !== cx) continue;

      if (seg.isBridgeApproach) {
        // Seamless 4-lane avenue approach linking city waterfront (z=-491) directly into Golden Bay Bridge (z=-500)
        const approachMesh = this.buildBridgeApproachRibbon(seg.zStart, seg.zEnd);
        group.add(approachMesh);
      } else {
        const mesh = this.buildNsHighwayRibbon(seg.zStart, seg.zEnd);
        group.add(mesh);
      }
    }

    // 2. East-West Red-Rock Canyon highway (x <= westGatewayX)
    const chunkX0 = originX;
    const chunkX1 = originX + size;
    if (chunkX0 < westGatewayX) {
      const xStart = chunkX0;
      const xEnd = Math.min(chunkX1, westGatewayX);
      if (xEnd - xStart > 0.5) {
        const xMid = (xStart + xEnd) * 0.5;
        const ownerCz = Math.floor(getCanyonRoadCenterZ(xMid) / size);
        if (ownerCz === cz) {
          group.add(this.buildCanyonHighwayRibbon(xStart, xEnd));
        }
      }
    }
  }

  private buildBridgeApproachRibbon(zStart: number, zEnd: number): THREE.Mesh {
    // zStart = -500 (bridge start, halfW = 11.5), zEnd = -480 (city edge, halfW = 11.0)
    const steps = 8;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const y = CITY_CONFIG.GROUND_Y + 0.028;

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const z = zStart + (zEnd - zStart) * frac;
      const halfW =
        CITY_CONFIG.BRIDGE_HALF_WIDTH * (1 - frac) + CITY_CONFIG.ROAD_WIDTH * 0.5 * frac;
      const v = (z - zStart) / 19.33;

      positions.push(-halfW, y, z, halfW, y, z);
      uvs.push(0, v, 1, v);

      if (i < steps) {
        const row = i * 2;
        const next = (i + 1) * 2;
        indices.push(row, next, row + 1);
        indices.push(row + 1, next, next + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.cityRoadMat);
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildNsHighwayRibbon(zStart: number, zEnd: number): THREE.Mesh {
    const steps = Math.max(4, Math.ceil((zEnd - zStart) / 4));
    const cols = 5;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= steps; i++) {
      const z = zStart + ((zEnd - zStart) * i) / steps;
      const cx = getRoadCenterX(z);
      const dxdz = getRoadSlopeX(z);
      const invLen = 1 / Math.hypot(1, dxdz);
      // Right (+X) perpendicular to forward (dxdz, 1) so F x R = +Y
      const rx = invLen;
      const rz = -dxdz * invLen;

      // Smoothly flare road width where highway meets Golden Bay Bridge (-940) or South City Gate (400)
      const southGatewayZ = CITY_CONFIG.MAX_Z + CITY_CONFIG.ROAD_WIDTH * 0.5;
      let halfW: number = WORLD_CONFIG.ROAD_HALF_WIDTH;
      if (z <= CITY_CONFIG.BRIDGE_END_Z && z > CITY_CONFIG.BRIDGE_END_Z - 36) {
        const blend = 1 - smoothstep(0, 36, CITY_CONFIG.BRIDGE_END_Z - z);
        halfW =
          WORLD_CONFIG.ROAD_HALF_WIDTH +
          (CITY_CONFIG.BRIDGE_HALF_WIDTH - WORLD_CONFIG.ROAD_HALF_WIDTH) * blend;
      } else if (z >= southGatewayZ && z < southGatewayZ + 36) {
        const blend = 1 - smoothstep(0, 36, z - southGatewayZ);
        halfW =
          WORLD_CONFIG.ROAD_HALF_WIDTH +
          (CITY_CONFIG.ROAD_WIDTH * 0.5 - WORLD_CONFIG.ROAD_HALF_WIDTH) * blend;
      }

      const shoulderOuter = halfW + 1.8;
      const offsets = [-shoulderOuter, -halfW, 0, halfW, shoulderOuter];
      const uCoords = [0, 0.1, 0.5, 0.9, 1];
      const yOffsets = [-0.07, 0.06, 0.1, 0.06, -0.07];
      const v = (z - CITY_CONFIG.BRIDGE_END_Z) / 16;

      for (let c = 0; c < cols; c++) {
        const px = cx + rx * offsets[c];
        const pz = z + rz * offsets[c];
        const py = getTerrainHeight(px, pz) + yOffsets[c];
        positions.push(px, py, pz);
        uvs.push(uCoords[c], v);
      }

      if (i < steps) {
        const row = i * cols;
        const next = (i + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          indices.push(row + c, next + c, row + c + 1);
          indices.push(row + c + 1, next + c, next + c + 1);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.highwayRoadMat);
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildCanyonHighwayRibbon(xStart: number, xEnd: number): THREE.Mesh {
    const steps = Math.max(4, Math.ceil((xEnd - xStart) / 4));
    const cols = 5;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= steps; i++) {
      const x = xStart + ((xEnd - xStart) * i) / steps;
      const cz = getCanyonRoadCenterZ(x);
      const dzdx = getCanyonRoadSlopeZ(x);
      const invLen = 1 / Math.hypot(1, dzdx);
      // Perpendicular R = (dzdx, -1)/len so F=(1, dzdx) x R = +Y
      const rx = dzdx * invLen;
      const rz = -invLen;

      // Smoothly flare into city west avenue width at x = -491
      const westGatewayX = CITY_CONFIG.MIN_X - CITY_CONFIG.ROAD_WIDTH * 0.5;
      let halfW: number = WORLD_CONFIG.ROAD_HALF_WIDTH;
      if (x <= westGatewayX && x > westGatewayX - 36) {
        const blend = 1 - smoothstep(0, 36, westGatewayX - x);
        halfW =
          WORLD_CONFIG.ROAD_HALF_WIDTH +
          (CITY_CONFIG.ROAD_WIDTH * 0.5 - WORLD_CONFIG.ROAD_HALF_WIDTH) * blend;
      }

      const shoulderOuter = halfW + 1.8;
      const offsets = [-shoulderOuter, -halfW, 0, halfW, shoulderOuter];
      const uCoords = [0, 0.1, 0.5, 0.9, 1];
      const yOffsets = [-0.07, 0.06, 0.1, 0.06, -0.07];
      const v = (CITY_CONFIG.MIN_X - x) / 16;

      for (let c = 0; c < cols; c++) {
        const px = x + rx * offsets[c];
        const pz = cz + rz * offsets[c];
        const py = getTerrainHeight(px, pz) + yOffsets[c];
        positions.push(px, py, pz);
        uvs.push(uCoords[c], v);
      }

      if (i < steps) {
        const row = i * cols;
        const next = (i + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          indices.push(row + c, next + c, row + c + 1);
          indices.push(row + c + 1, next + c, next + c + 1);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.highwayRoadMat);
    mesh.receiveShadow = true;
    return mesh;
  }

  private addMultiTierTrees(group: THREE.Group, matrices: THREE.Matrix4[], colors: number[]): void {
    if (matrices.length === 0) return;

    const trunks = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, matrices.length);
    const lower = new THREE.InstancedMesh(this.foliageLowerGeo, this.foliageMat, matrices.length);
    const upper = new THREE.InstancedMesh(this.foliageUpperGeo, this.foliageMat, matrices.length);
    // Cast shadows from main lower foliage canopy only to keep shadow passes fast
    lower.castShadow = true;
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
      const y = t ** 1.25 * ramp.height;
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
    if (chunk.cityBatch !== null) {
      this.cityBatchDirty = true;
    }
    chunk.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        obj.dispose();
      }
      if (obj instanceof THREE.Mesh && !this.sharedGeometries.has(obj.geometry)) {
        obj.geometry.dispose();
      }
    });
  }
}

function compareMissingChunkSlots(a: MissingChunkSlot, b: MissingChunkSlot): number {
  return a.dist2 - b.dist2;
}
