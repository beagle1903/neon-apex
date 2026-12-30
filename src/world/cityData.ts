import { hash2D } from './noise';

export const CITY_CONFIG = {
  // City occupies x in [-480, 480], z in [-480, 400]
  MIN_X: -480,
  MAX_X: 480,
  MIN_Z: -480,
  MAX_Z: 400,
  BLOCK_PITCH: 80, // Distance between avenue centers
  ROAD_WIDTH: 22, // Wide 4-lane boulevards
  SIDEWALK_WIDTH: 4.5,
  GROUND_Y: 4.0,
  // Coastal bay strait north of the city
  BAY_START_Z: -520,
  BAY_END_Z: -920,
  WATER_Y: -2.0,
  // Golden Bay Suspension Bridge spanning z = -500..-940 at x = 0
  BRIDGE_X: 0,
  BRIDGE_HALF_WIDTH: 11.5,
  BRIDGE_START_Z: -500,
  BRIDGE_END_Z: -940,
  BRIDGE_PEAK_Y: 22.0,
} as const;

export interface BuildingBox {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  baseY: number;
  style: 'glass' | 'dark_glass' | 'concrete' | 'neon' | 'artdeco';
  accentColor: number;
  hasSpire: boolean;
  hasCrown: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface CircuitCheckpoint {
  index: number;
  x: number;
  z: number;
  yaw: number;
  label?: string;
}

// Grand Downtown City Circuit loop (~3.0 km fast street course through skyscrapers, Central Park & Waterfront)
export const CITY_CIRCUIT_CHECKPOINTS: CircuitCheckpoint[] = [
  { index: 0, x: 0, z: 0, yaw: 0, label: 'START / FINISH' },
  { index: 1, x: 0, z: -120, yaw: 0, label: 'APEX PLAZA' },
  { index: 2, x: 0, z: -280, yaw: 0 },
  { index: 3, x: 0, z: -400, yaw: -Math.PI / 2, label: 'HARBOR TURN' },
  { index: 4, x: 160, z: -400, yaw: -Math.PI / 2 },
  { index: 5, x: 320, z: -400, yaw: Math.PI, label: 'EAST TOWERS' },
  { index: 6, x: 320, z: -160, yaw: Math.PI },
  { index: 7, x: 320, z: 160, yaw: Math.PI },
  { index: 8, x: 320, z: 240, yaw: Math.PI / 2, label: 'SOUTH BOULEVARD' },
  { index: 9, x: 160, z: 240, yaw: Math.PI / 2 },
  { index: 10, x: -160, z: 240, yaw: Math.PI / 2, label: 'EMERALD PARKWAY' },
  { index: 11, x: -320, z: 240, yaw: 0 },
  { index: 12, x: -320, z: 0, yaw: 0, label: 'WEST MIDTOWN' },
  { index: 13, x: -320, z: -240, yaw: -Math.PI / 2 },
  { index: 14, x: -160, z: -240, yaw: Math.PI },
  { index: 15, x: -160, z: 80, yaw: -Math.PI / 2, label: 'FINAL CHICANE' },
  { index: 16, x: 0, z: 80, yaw: 0 },
];

// Landmark zones reserved inside the city (no procedural skyscrapers spawned inside)
export function isCentralParkBlock(bx: number, bz: number): boolean {
  // Blocks spanning x in [-80..80], z in [80..240]
  return bx >= -1 && bx <= 0 && bz >= 1 && bz <= 2;
}

export function isApexPlazaBlock(bx: number, bz: number): boolean {
  // Block right beside the main north avenue: x in [0..80], z in [-240..-160]
  return bx === 0 && bz === -3;
}

export function isInCityBounds(x: number, z: number): boolean {
  return (
    x >= CITY_CONFIG.MIN_X &&
    x <= CITY_CONFIG.MAX_X &&
    z >= CITY_CONFIG.MIN_Z &&
    z <= CITY_CONFIG.MAX_Z
  );
}

/**
 * True on the full roadway footprint of the 4 city perimeter avenues
 * (including the outer half-width extending `ROAD_WIDTH / 2` outside MIN/MAX bounds).
 */
export function isOnCityPerimeterRoad(x: number, z: number): boolean {
  const halfRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
  if (
    x < CITY_CONFIG.MIN_X - halfRoad ||
    x > CITY_CONFIG.MAX_X + halfRoad ||
    z < CITY_CONFIG.MIN_Z - halfRoad ||
    z > CITY_CONFIG.MAX_Z + halfRoad
  ) {
    return false;
  }
  return (
    Math.abs(x - CITY_CONFIG.MIN_X) <= halfRoad ||
    Math.abs(x - CITY_CONFIG.MAX_X) <= halfRoad ||
    Math.abs(z - CITY_CONFIG.MIN_Z) <= halfRoad ||
    Math.abs(z - CITY_CONFIG.MAX_Z) <= halfRoad
  );
}

export function isInBayWater(x: number, z: number): boolean {
  return z < CITY_CONFIG.BAY_START_Z && z > CITY_CONFIG.BAY_END_Z && Math.abs(x) < 1200;
}

export function getBridgeHeight(x: number, z: number): number | null {
  if (
    Math.abs(x - CITY_CONFIG.BRIDGE_X) > CITY_CONFIG.BRIDGE_HALF_WIDTH ||
    z > CITY_CONFIG.BRIDGE_START_Z ||
    z < CITY_CONFIG.BRIDGE_END_Z
  ) {
    return null;
  }
  const len = CITY_CONFIG.BRIDGE_START_Z - CITY_CONFIG.BRIDGE_END_Z; // 440
  const t = (CITY_CONFIG.BRIDGE_START_Z - z) / len; // 0..1
  // C^infinity cosine-bell arch with zero slope (dY/dZ = 0) at both ends (z=-500, z=-940) and crest (z=-720)
  const arch = 0.5 * (1 - Math.cos(t * Math.PI * 2));
  return CITY_CONFIG.GROUND_Y + arch * (CITY_CONFIG.BRIDGE_PEAK_Y - CITY_CONFIG.GROUND_Y);
}

export const HARBOR_PIER_BOUNDS = {
  minX: -163,
  maxX: -147,
  minZ: -586,
  maxZ: -494,
  deckY: CITY_CONFIG.WATER_Y + 3.8,
} as const;

export function getHarborPierHeight(x: number, z: number): number | null {
  if (
    x < HARBOR_PIER_BOUNDS.minX ||
    x > HARBOR_PIER_BOUNDS.maxX ||
    z < HARBOR_PIER_BOUNDS.minZ ||
    z > HARBOR_PIER_BOUNDS.maxZ
  ) {
    return null;
  }
  return HARBOR_PIER_BOUNDS.deckY;
}

export interface CityRoadSample {
  isRoad: boolean;
  isSidewalk: boolean;
  isIntersection: boolean;
  distToNearestRoadX: number;
  distToNearestRoadZ: number;
}

export function sampleCityGrid(x: number, z: number): CityRoadSample {
  const pitch = CITY_CONFIG.BLOCK_PITCH;
  const halfRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
  const sidewalkOuter = halfRoad + CITY_CONFIG.SIDEWALK_WIDTH;

  const nearestX = Math.round(x / pitch) * pitch;
  const nearestZ = Math.round(z / pitch) * pitch;
  const distX = Math.abs(x - nearestX);
  const distZ = Math.abs(z - nearestZ);

  const onRoadX = distX <= halfRoad;
  const onRoadZ = distZ <= halfRoad;
  const isRoad = onRoadX || onRoadZ;
  const isIntersection = onRoadX && onRoadZ;
  const isSidewalk = !isRoad && (distX <= sidewalkOuter || distZ <= sidewalkOuter);

  return {
    isRoad,
    isSidewalk,
    isIntersection,
    distToNearestRoadX: distX,
    distToNearestRoadZ: distZ,
  };
}

// Cache block buildings for fast O(1) collision & chunk building
const blockBuildingCache = new Map<string, BuildingBox[]>();

const NEON_ACCENTS = [0x38bdf8, 0xf43f5e, 0xa855f7, 0xf59e0b, 0x2dd4bf, 0xfacc15];
const BUILDING_STYLES: BuildingBox['style'][] = [
  'glass',
  'dark_glass',
  'concrete',
  'neon',
  'artdeco',
];

export function getBlockBuildings(bx: number, bz: number): BuildingBox[] {
  const key = `${bx},${bz}`;
  const cached = blockBuildingCache.get(key);
  if (cached) return cached;

  const pitch = CITY_CONFIG.BLOCK_PITCH;
  const blockCenterX = (bx + 0.5) * pitch;
  const blockCenterZ = (bz + 0.5) * pitch;

  // Outside city bounds or inside landmark parks -> no procedural skyscrapers
  if (
    blockCenterX < CITY_CONFIG.MIN_X + 20 ||
    blockCenterX > CITY_CONFIG.MAX_X - 20 ||
    blockCenterZ < CITY_CONFIG.MIN_Z + 20 ||
    blockCenterZ > CITY_CONFIG.MAX_Z - 20 ||
    isCentralParkBlock(bx, bz) ||
    isApexPlazaBlock(bx, bz)
  ) {
    blockBuildingCache.set(key, []);
    return [];
  }

  // Distance from downtown core determines skyscraper height profile
  const distFromCore = Math.hypot(blockCenterX, blockCenterZ + 120);
  const coreFactor = Math.max(0.18, 1 - distFromCore / 540);

  // Buildable inner footprint inside sidewalks (80 - 22 - 9 = 49m wide)
  const buildable = pitch - CITY_CONFIG.ROAD_WIDTH - CITY_CONFIG.SIDEWALK_WIDTH * 2 - 2; // 47m
  const halfB = buildable * 0.5;

  const buildings: BuildingBox[] = [];
  const layoutRoll = hash2D(bx, bz, 8101);

  const addTower = (
    subIdx: number,
    ox: number,
    oz: number,
    w: number,
    d: number,
    heightScale = 1
  ) => {
    const hSeed = hash2D(bx * 7 + subIdx, bz * 11 + subIdx, 8203);
    const sSeed = hash2D(bx * 13 + subIdx, bz * 5 + subIdx, 8209);
    const aSeed = hash2D(bx * 3 + subIdx, bz * 17 + subIdx, 8219);

    const minH = 18 + coreFactor * 36;
    const maxH = 42 + coreFactor * 145;
    const height = (minH + Math.pow(hSeed, 1.35) * (maxH - minH)) * heightScale;

    const style = BUILDING_STYLES[Math.floor(sSeed * BUILDING_STYLES.length)];
    const accentColor = NEON_ACCENTS[Math.floor(aSeed * NEON_ACCENTS.length)];
    const cx = blockCenterX + ox;
    const cz = blockCenterZ + oz;

    const baseY = CITY_CONFIG.GROUND_Y + 0.25;
    buildings.push({
      id: `b_${bx}_${bz}_${subIdx}`,
      x: cx,
      z: cz,
      width: w,
      depth: d,
      height,
      baseY,
      style,
      accentColor,
      hasSpire: height > 95 && hSeed > 0.55,
      hasCrown: height > 65 && sSeed > 0.38,
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      maxY: baseY + height,
    });
  };

  if (layoutRoll < 0.28 && coreFactor > 0.45) {
    // Single monumental supertall tower taking most of the block
    const w = buildable * (0.72 + hash2D(bx, bz, 8301) * 0.2);
    const d = buildable * (0.72 + hash2D(bx, bz, 8302) * 0.2);
    addTower(0, 0, 0, w, d, 1.25);
  } else if (layoutRoll < 0.62) {
    // Two sleek twin/paired towers with a plaza gap
    const splitX = hash2D(bx, bz, 8305) > 0.5;
    if (splitX) {
      const w = halfB - 3.5;
      const d = buildable * 0.88;
      addTower(0, -halfB * 0.52, 0, w, d, 1.05);
      addTower(1, halfB * 0.52, 0, w, d, 0.92);
    } else {
      const w = buildable * 0.88;
      const d = halfB - 3.5;
      addTower(0, 0, -halfB * 0.52, w, d, 1.05);
      addTower(1, 0, halfB * 0.52, w, d, 0.92);
    }
  } else {
    // 4 quadrant towers (classic dense downtown block)
    const qSize = halfB - 3.2;
    const offsets: Array<[number, number]> = [
      [-halfB * 0.52, -halfB * 0.52],
      [halfB * 0.52, -halfB * 0.52],
      [-halfB * 0.52, halfB * 0.52],
      [halfB * 0.52, halfB * 0.52],
    ];
    offsets.forEach(([ox, oz], idx) => {
      const jitter = 0.82 + hash2D(bx * 5 + idx, bz * 9 + idx, 8317) * 0.18;
      addTower(idx, ox, oz, qSize * jitter, qSize * jitter, 0.9);
    });
  }

  blockBuildingCache.set(key, buildings);
  return buildings;
}

// Static colliders for major landmarks (Apex Spire podium, bridge towers, Ferris wheel base, gantries, start/finish arch)
export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface CylinderCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  baseY: number;
  maxY: number;
}

export const LANDMARK_COLLIDERS: BoxCollider[] = [
  // Apex Spire podium in block (0, -3) -> center (40, -200)
  { minX: 22, maxX: 58, minZ: -218, maxZ: -182, maxY: 250 },
  // Golden Bay Suspension Bridge North & South pylon legs (flanking roadway at x = +/-13.5)
  { minX: -16.5, maxX: -11.8, minZ: -626, maxZ: -614, maxY: 110 },
  { minX: 11.8, maxX: 16.5, minZ: -626, maxZ: -614, maxY: 110 },
  { minX: -16.5, maxX: -11.8, minZ: -826, maxZ: -814, maxY: 110 },
  { minX: 11.8, maxX: 16.5, minZ: -826, maxZ: -814, maxY: 110 },
  // Waterfront Ferris Wheel base at x = 190, z = -496
  { minX: 176, maxX: 204, minZ: -506, maxZ: -486, maxY: 80 },
  // Highway Gantry steel legs at z = -478 and z = 392 (x = +/-12.2, outside 22m roadway)
  { minX: -12.85, maxX: -11.55, minZ: -478.65, maxZ: -477.35, maxY: CITY_CONFIG.GROUND_Y + 10.6 },
  { minX: 11.55, maxX: 12.85, minZ: -478.65, maxZ: -477.35, maxY: CITY_CONFIG.GROUND_Y + 10.6 },
  { minX: -12.85, maxX: -11.55, minZ: 391.35, maxZ: 392.65, maxY: CITY_CONFIG.GROUND_Y + 10.6 },
  { minX: 11.55, maxX: 12.85, minZ: 391.35, maxZ: 392.65, maxY: CITY_CONFIG.GROUND_Y + 10.6 },
  // City Circuit Start/Finish Arch pillars at (x = +/-11.4, z = 0)
  { minX: -12.1, maxX: -10.7, minZ: -0.7, maxZ: 0.7, maxY: CITY_CONFIG.GROUND_Y + 11.5 },
  { minX: 10.7, maxX: 12.1, minZ: -0.7, maxZ: 0.7, maxY: CITY_CONFIG.GROUND_Y + 11.5 },
];

export const LANDMARK_CYLINDER_COLLIDERS: readonly CylinderCollider[] = [
  // Central Park Stone Fountain at (0, 160), outer stone rim radius ~7.25m
  {
    id: 'central-park-fountain',
    x: 0,
    z: 160,
    radius: 7.25,
    baseY: CITY_CONFIG.GROUND_Y - 1.5,
    maxY: CITY_CONFIG.GROUND_Y + 9,
  },
  // Harbor Coastal Lighthouse at the tip of the wooden pier (-155, -580)
  {
    id: 'harbor-lighthouse',
    x: -155,
    z: -580,
    radius: 4.35,
    baseY: CITY_CONFIG.WATER_Y,
    maxY: CITY_CONFIG.WATER_Y + 36,
  },
];

const nearbyColliderBuffer: BoxCollider[] = [];

export function getNearbyBuildingColliders(x: number, z: number): readonly BoxCollider[] {
  nearbyColliderBuffer.length = 0;

  if (
    x >= CITY_CONFIG.MIN_X - 80 &&
    x <= CITY_CONFIG.MAX_X + 80 &&
    z >= CITY_CONFIG.MIN_Z - 80 &&
    z <= CITY_CONFIG.MAX_Z + 80
  ) {
    const pitch = CITY_CONFIG.BLOCK_PITCH;
    const bx = Math.floor(x / pitch);
    const bz = Math.floor(z / pitch);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = getBlockBuildings(bx + dx, bz + dz);
        for (let i = 0; i < list.length; i++) {
          nearbyColliderBuffer.push(list[i]);
        }
      }
    }
  }

  for (let i = 0; i < LANDMARK_COLLIDERS.length; i++) {
    const lc = LANDMARK_COLLIDERS[i];
    if (x > lc.minX - 20 && x < lc.maxX + 20 && z > lc.minZ - 20 && z < lc.maxZ + 20) {
      nearbyColliderBuffer.push(lc);
    }
  }

  return nearbyColliderBuffer;
}
