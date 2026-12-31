import * as THREE from 'three';
import { fbm2D, hash2D, noise2D, smoothstep } from './noise';
import {
  CITY_CONFIG,
  getBridgeHeight,
  getHarborPierHeight,
  isInCityBounds,
  isOnCityPerimeterRoad,
  sampleCityGrid,
} from './cityData';

export const WORLD_CONFIG = {
  CHUNK_SIZE: 80, // Aligns cleanly with CITY_CONFIG.BLOCK_PITCH (80m)!
  CHUNK_SEGMENTS: 32,
  VIEW_RADIUS: 4, // 9x9 chunks -> ~720m visible radius!
  ROAD_HALF_WIDTH: 7.5,
  SHOULDER_WIDTH: 3.0,
} as const;

export type SurfaceType =
  'road' | 'sidewalk' | 'bridge' | 'shoulder' | 'grass' | 'sand' | 'rock' | 'ramp' | 'water';

export interface RampInfo {
  x: number;
  z: number;
  yaw: number;
  width: number;
  length: number;
  height: number;
  baseY: number;
}

export interface GateInfo {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
}

export interface VistaCollider {
  id: string;
  kind: 'mountain' | 'mesa';
  x: number;
  z: number;
  baseRadius: number;
  topRadius: number;
  baseY: number;
  topY: number;
  height: number;
  meshCenterY: number;
}

/**
 * Shared single-source-of-truth definitions for Alpine mountain peaks and
 * Red-Rock Canyon mesas. Consumed by both LandmarksSystem visuals and
 * CarPhysics collision resolution, placed clear of all active highway lanes.
 */
export const VISTA_COLLIDERS: readonly VistaCollider[] = [
  // Alpine Mountain Peaks (ConeGeometry(1, 1, 7) centered at y = h * 0.42)
  {
    id: 'alpine-peak-west',
    kind: 'mountain',
    x: -420,
    z: -1250,
    baseRadius: 260,
    topRadius: 0,
    baseY: -0.08 * 210,
    topY: 0.92 * 210,
    height: 210,
    meshCenterY: 210 * 0.42,
  },
  {
    id: 'alpine-peak-summit',
    kind: 'mountain',
    x: -360,
    z: -1580,
    baseRadius: 240,
    topRadius: 0,
    baseY: -0.08 * 260,
    topY: 0.92 * 260,
    height: 260,
    meshCenterY: 260 * 0.42,
  },
  {
    id: 'alpine-peak-east',
    kind: 'mountain',
    x: 210,
    z: -1280,
    baseRadius: 250,
    topRadius: 0,
    baseY: -0.08 * 235,
    topY: 0.92 * 235,
    height: 235,
    meshCenterY: 235 * 0.42,
  },
  {
    id: 'alpine-peak-far-east',
    kind: 'mountain',
    x: 540,
    z: -1200,
    baseRadius: 290,
    topRadius: 0,
    baseY: -0.08 * 200,
    topY: 0.92 * 200,
    height: 200,
    meshCenterY: 200 * 0.42,
  },
  {
    id: 'alpine-peak-far-west',
    kind: 'mountain',
    x: -760,
    z: -1100,
    baseRadius: 240,
    topRadius: 0,
    baseY: -0.08 * 185,
    topY: 0.92 * 185,
    height: 185,
    meshCenterY: 185 * 0.42,
  },
  // Red-Rock Canyon Mesas (CylinderGeometry(0.62, 1, 1, 7) centered at y = h * 0.44)
  {
    id: 'canyon-mesa-north',
    kind: 'mesa',
    x: -820,
    z: -290,
    baseRadius: 115,
    topRadius: 115 * 0.62,
    baseY: -0.06 * 115,
    topY: 0.94 * 115,
    height: 115,
    meshCenterY: 115 * 0.44,
  },
  {
    id: 'canyon-mesa-south',
    kind: 'mesa',
    x: -920,
    z: 180,
    baseRadius: 145,
    topRadius: 145 * 0.62,
    baseY: -0.06 * 130,
    topY: 0.94 * 130,
    height: 130,
    meshCenterY: 130 * 0.44,
  },
  {
    id: 'canyon-mesa-far-south',
    kind: 'mesa',
    x: -760,
    z: 460,
    baseRadius: 120,
    topRadius: 120 * 0.62,
    baseY: -0.06 * 95,
    topY: 0.94 * 95,
    height: 95,
    meshCenterY: 95 * 0.44,
  },
];

/**
 * Returns the solid horizontal collision radius of a tapered Alpine peak cone
 * or Red-Rock Canyon mesa frustum at world height `y` (matching the 7-sided
 * faceted mesh silhouette tightly with `cos(pi/7) ~ 0.90` apothem fit).
 */
export function getVistaRadiusAtY(collider: VistaCollider, y: number): number {
  const t = Math.max(0, Math.min(1, (y - collider.baseY) / collider.height));
  const rawRadius = collider.baseRadius + (collider.topRadius - collider.baseRadius) * t;
  return rawRadius * 0.92;
}

export interface SurfaceSample {
  height: number;
  surface: SurfaceType;
  roadSignedDist: number;
  waterSurfaceY: number | null;
}

export const POND_WATER_Y = CITY_CONFIG.GROUND_Y - 0.65;

export function getCentralParkPondDist(x: number, z: number): number {
  return Math.hypot((x - 0) * 0.9, (z - 160) * 1.15);
}

// Smooth winding highway centerline x(z) that connects straight into x=0 at the city gates & bridge
export function getRoadCenterX(z: number): number {
  if (z >= CITY_CONFIG.BRIDGE_END_Z && z <= CITY_CONFIG.MAX_Z) {
    return 0;
  }
  const offset = z > CITY_CONFIG.MAX_Z ? z - CITY_CONFIG.MAX_Z : z - CITY_CONFIG.BRIDGE_END_Z;
  const rampIn = smoothstep(0, 180, Math.abs(offset));
  const raw = Math.sin(offset * 0.0045) * 115 + Math.sin(offset * 0.011) * 38;
  return raw * rampIn;
}

export function getRoadSlopeX(z: number): number {
  const eps = 1.0;
  return (getRoadCenterX(z + eps) - getRoadCenterX(z - eps)) / (2 * eps);
}

export function getRoadYaw(z: number): number {
  const dxdz = getRoadSlopeX(z);
  return Math.atan2(-dxdz, 1);
}

// Scenic Red-Rock Canyon highway extending west from Neo Metro's z=-160 avenue
export function getCanyonRoadCenterZ(x: number): number {
  if (x >= CITY_CONFIG.MIN_X) {
    return -160;
  }
  const offset = CITY_CONFIG.MIN_X - x;
  const rampIn = smoothstep(0, 140, offset);
  const wave = Math.sin(offset * 0.0055) * 78 + Math.sin(offset * 0.013) * 24;
  return -160 + wave * rampIn;
}

export function getCanyonRoadSlopeZ(x: number): number {
  const eps = 1.0;
  return (getCanyonRoadCenterZ(x + eps) - getCanyonRoadCenterZ(x - eps)) / (2 * eps);
}

export function getCanyonRoadYaw(x: number, dir: 1 | -1): number {
  const dzdx = getCanyonRoadSlopeZ(x);
  // Forward vector in CarMesh/TrafficCar convention is (-sin(yaw), -cos(yaw))
  const fx = dir;
  const fz = dir * dzdx;
  return Math.atan2(-fx, -fz);
}

export function isOnCanyonHighwayCorridor(x: number, z: number): boolean {
  return x < CITY_CONFIG.MIN_X && z > -460 && z < 340;
}

export function getCanyonRoadSignedDistance(x: number, z: number): number {
  const cz = getCanyonRoadCenterZ(x);
  const dzdx = getCanyonRoadSlopeZ(x);
  const invLen = 1 / Math.hypot(1, dzdx);
  return (z - cz) * invLen;
}

export function getRoadSignedDistance(x: number, z: number): number {
  const cx = getRoadCenterX(z);
  const dxdz = getRoadSlopeX(z);
  const invLen = 1 / Math.hypot(1, dxdz);
  const nsDist = (x - cx) * invLen;

  if (isOnCanyonHighwayCorridor(x, z)) {
    const canyonDist = getCanyonRoadSignedDistance(x, z);
    if (Math.abs(canyonDist) < Math.abs(nsDist)) {
      return canyonDist;
    }
  }
  return nsDist;
}

export function getBiomeValue(x: number, z: number): number {
  // North of the bay (z < -900): Alpine highlands
  if (z < -920) return 0.75 + fbm2D(x * 0.002, z * 0.002, 2, 9001) * 0.35;
  // West of city: Red-rock desert canyons
  if (x < -480) return -0.65 + fbm2D(x * 0.002, z * 0.002, 2, 9001) * 0.3;
  // East/South: Rolling emerald coastal meadows
  return fbm2D(x * 0.0014, z * 0.0014, 3, 9001);
}

function getCityBlendMask(x: number, z: number): number {
  // 1 across the city plateau + outer perimeter avenue lanes (11m half-road + 3m flat apron), smoothly drops to 0 outside
  const perimeterMargin = CITY_CONFIG.ROAD_WIDTH * 0.5 + 3;
  const dx = Math.max(
    0,
    Math.max(CITY_CONFIG.MIN_X - perimeterMargin - x, x - (CITY_CONFIG.MAX_X + perimeterMargin))
  );
  const dz = Math.max(
    0,
    Math.max(CITY_CONFIG.MIN_Z - perimeterMargin - z, z - (CITY_CONFIG.MAX_Z + perimeterMargin))
  );
  const dist = Math.hypot(dx, dz);
  return 1 - smoothstep(0, 85, dist);
}

function getBayDepthMask(x: number, z: number): number {
  // Carves the scenic coastal bay strait between z = -515 and z = -925
  const inNorth = smoothstep(-505, -555, -z); // Actually use -z? Wait: let's write directly with z!
  void inNorth;
  const fromSouth = 1 - smoothstep(-545, -500, z); // 1 when z < -545, 0 when z > -500
  const fromNorth = smoothstep(-945, -890, z); // 1 when z > -890, 0 when z < -945
  const lateral = 1 - smoothstep(750, 1250, Math.abs(x));
  return fromSouth * fromNorth * lateral;
}

function getRoadBaseHeight(z: number): number {
  if (z >= CITY_CONFIG.BRIDGE_END_Z - 40 && z <= CITY_CONFIG.MAX_Z + 40) {
    return CITY_CONFIG.GROUND_Y;
  }
  const rx = getRoadCenterX(z);
  const distFromFlat = z > CITY_CONFIG.MAX_Z ? z - CITY_CONFIG.MAX_Z : CITY_CONFIG.BRIDGE_END_Z - z;
  const blend = smoothstep(20, 180, distFromFlat);
  const rolling = Math.max(
    CITY_CONFIG.WATER_Y + 2.5,
    fbm2D(rx * 0.0024, z * 0.0024, 3, 4242) * 20 + 6
  );
  return CITY_CONFIG.GROUND_Y * (1 - blend) + rolling * blend;
}

function getCanyonRoadBaseHeight(x: number): number {
  if (x >= CITY_CONFIG.MIN_X - 20) {
    return CITY_CONFIG.GROUND_Y;
  }
  const cz = getCanyonRoadCenterZ(x);
  const distFromFlat = CITY_CONFIG.MIN_X - x;
  const blend = smoothstep(20, 160, distFromFlat);
  const rolling = Math.max(
    CITY_CONFIG.WATER_Y + 2.5,
    fbm2D(x * 0.0024, cz * 0.0024, 3, 4242) * 16 + 7
  );
  return CITY_CONFIG.GROUND_Y * (1 - blend) + rolling * blend;
}

export function getTerrainHeight(x: number, z: number): number {
  const cityMask = getCityBlendMask(x, z);
  const bayMask = getBayDepthMask(x, z);

  // Inside the main city plateau
  if (cityMask > 0.995 && bayMask < 0.01) {
    // Central Park gentle rolling lawns & reflecting pond
    if (x > -66 && x < 66 && z > 94 && z < 226) {
      const pondDist = getCentralParkPondDist(x, z);
      if (pondDist < 26) {
        const dip = (1 - smoothstep(14, 26, pondDist)) * 3.6;
        return CITY_CONFIG.GROUND_Y - dip;
      }
      const parkHill = Math.sin(x * 0.06) * Math.cos(z * 0.05) * 1.2;
      const parkEdge =
        smoothstep(-66, -50, x) *
        (1 - smoothstep(50, 66, x)) *
        smoothstep(94, 110, z) *
        (1 - smoothstep(210, 226, z));
      return CITY_CONFIG.GROUND_Y + Math.max(0, parkHill) * parkEdge;
    }

    if (isInCityBounds(x, z)) {
      const grid = sampleCityGrid(x, z);
      if (grid.isSidewalk) {
        return CITY_CONFIG.GROUND_Y + 0.16;
      }
    }
    return CITY_CONFIG.GROUND_Y;
  }

  // Wilderness terrain (Alpine peaks to the North, Red-Rock mesas to the West, Emerald hills South/East)
  const roadDist = Math.abs(getRoadSignedDistance(x, z));
  const useCanyonRoad =
    isOnCanyonHighwayCorridor(x, z) &&
    Math.abs(getCanyonRoadSignedDistance(x, z)) <= roadDist + 0.01;
  const roadY = useCanyonRoad ? getCanyonRoadBaseHeight(x) : getRoadBaseHeight(z);
  const biome = getBiomeValue(x, z);

  const hillAmp = z < -920 ? 52 : x < -480 ? 38 : 26;
  const rawHills = fbm2D(x * 0.0036, z * 0.0036, 4, 1337) * hillAmp + 6;

  // Dramatic mountain ridges & canyon mesas away from the highway
  const ridgeMask = smoothstep(32, 135, roadDist);
  const ridgeNoise = 1 - Math.abs(noise2D(x * 0.0048, z * 0.0048, 7777));
  const alpineBoost = z < -920 ? 78 : 42;
  let mountains = ridgeNoise * ridgeNoise * alpineBoost * ridgeMask;

  // Terraced canyon mesas on the west side
  if (biome < -0.35 && mountains > 10) {
    mountains = Math.floor(mountains / 9) * 9 + (mountains % 9) * 0.35;
  }

  const offroadY = rawHills + mountains;

  const roadBlend = smoothstep(
    WORLD_CONFIG.ROAD_HALF_WIDTH + 2,
    WORLD_CONFIG.ROAD_HALF_WIDTH + 28,
    roadDist
  );
  let h = roadY * (1 - roadBlend) + offroadY * roadBlend;

  // Blend smoothly with flat city plateau
  h = h * (1 - cityMask) + CITY_CONFIG.GROUND_Y * cityMask;

  // Carve coastal bay basin below sea level
  if (bayMask > 0.001) {
    const seabed = -14;
    h = h * (1 - bayMask) + seabed * bayMask;
  }

  return h;
}

export function getChunkRamp(cx: number, cz: number): RampInfo | null {
  const size = WORLD_CONFIG.CHUNK_SIZE;
  const centerX = (cx + 0.5) * size;
  const centerZ = (cz + 0.5) * size;

  // Keep spawn area, bay water, and Apex Plaza clear of random ramps
  if (Math.hypot(centerX, centerZ) < 120) return null;
  if (centerZ < -470 && centerZ > -950) return null;

  // Urban stunt ramps placed cleanly along wide side boulevards inside the city
  if (isInCityBounds(centerX, centerZ)) {
    // Only spawn a few iconic downtown stunt ramps centered on selected avenues
    const cityRoll = hash2D(cx, cz, 5601);
    if (cityRoll > 0.16) return null;
    if (cx === 0 || cx === 4 || cx === -4) return null; // Keep main circuit racing line unobstructed
    const rx = cx * size; // On an avenue centerline
    const rz = (cz + 0.5) * size;
    if (!isInCityBounds(rx, rz)) return null;
    return {
      x: rx,
      z: rz,
      yaw: hash2D(cx, cz, 5602) > 0.5 ? 0 : Math.PI,
      width: 6.5,
      length: 14,
      height: 3.1,
      baseY: CITY_CONFIG.GROUND_Y - 0.15,
    };
  }

  // Wilderness off-road stunt ramps
  const chance = hash2D(cx, cz, 5511);
  if (chance > 0.34) return null;

  const rx = (cx + 0.22 + hash2D(cx, cz, 5512) * 0.56) * size;
  const rz = (cz + 0.22 + hash2D(cx, cz, 5513) * 0.56) * size;
  const roadDist = Math.abs(getRoadSignedDistance(rx, rz));
  if (roadDist < WORLD_CONFIG.ROAD_HALF_WIDTH + 6) return null;
  if (
    rx >= CITY_CONFIG.MIN_X - 24 &&
    rx <= CITY_CONFIG.MAX_X + 24 &&
    rz >= CITY_CONFIG.MIN_Z - 24 &&
    rz <= CITY_CONFIG.MAX_Z + 24
  ) {
    return null;
  }

  const baseY = getTerrainHeight(rx, rz) - 0.4;
  if (baseY < CITY_CONFIG.WATER_Y + 1) return null;

  return {
    x: rx,
    z: rz,
    yaw: hash2D(cx, cz, 5514) * Math.PI * 2,
    width: 7 + hash2D(cx, cz, 5515) * 4,
    length: 15 + hash2D(cx, cz, 5516) * 7,
    height: 3.4 + hash2D(cx, cz, 5517) * 2.6,
    baseY,
  };
}

export function getChunkGate(cx: number, cz: number): GateInfo | null {
  // Highway boost gates outside the city & north of the bridge
  const size = WORLD_CONFIG.CHUNK_SIZE;
  const z = (cz + 0.5) * size;
  if (z > -980 && z < 440) return null;
  if (Math.abs(cz) % 2 !== 0) return null;

  const roadX = getRoadCenterX(z);
  const roadChunkX = Math.floor(roadX / size);
  if (cx !== roadChunkX) return null;

  const y = getTerrainHeight(roadX, z);
  const yaw = getRoadYaw(z);

  return {
    id: `gate_${cx}_${cz}`,
    x: roadX,
    y,
    z,
    yaw,
    radius: 8.5,
  };
}

function sampleRampHeight(x: number, z: number, ramp: RampInfo): number | null {
  const dx = x - ramp.x;
  const dz = z - ramp.z;
  const cos = Math.cos(-ramp.yaw);
  const sin = Math.sin(-ramp.yaw);
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;

  const halfW = ramp.width * 0.5;
  const halfL = ramp.length * 0.5;

  if (Math.abs(localX) > halfW || Math.abs(localZ) > halfL) {
    return null;
  }

  const t = (halfL - localZ) / ramp.length;
  const curve = Math.max(0, Math.min(1, t)) ** 1.25;
  return ramp.baseY + curve * ramp.height;
}

export function sampleSurface(x: number, z: number): SurfaceSample {
  const terrainY = getTerrainHeight(x, z);
  const roadSignedDist = getRoadSignedDistance(x, z);

  // 1. Check Golden Bay Suspension Bridge deck first
  const bridgeH = getBridgeHeight(x, z);
  if (bridgeH !== null && bridgeH > terrainY - 0.5) {
    return {
      height: bridgeH,
      surface: 'bridge',
      roadSignedDist: x - CITY_CONFIG.BRIDGE_X,
      waterSurfaceY: null,
    };
  }

  // 1b. Check Harbor Wooden Pier deck so players can drive cleanly to the Coastal Lighthouse
  const pierH = getHarborPierHeight(x, z);
  if (pierH !== null && pierH > terrainY - 0.15) {
    return { height: pierH, surface: 'bridge', roadSignedDist, waterSurfaceY: null };
  }

  // 2. Check stunt ramps in current & neighboring chunks
  const size = WORLD_CONFIG.CHUNK_SIZE;
  const cx = Math.floor(x / size);
  const cz = Math.floor(z / size);

  let bestH = terrainY;
  let onRamp = false;

  for (let oz = -1; oz <= 1; oz++) {
    for (let ox = -1; ox <= 1; ox++) {
      const ramp = getChunkRamp(cx + ox, cz + oz);
      if (!ramp) continue;
      const rh = sampleRampHeight(x, z, ramp);
      if (rh !== null && rh > bestH) {
        bestH = rh;
        onRamp = true;
      }
    }
  }

  if (onRamp) {
    return { height: bestH, surface: 'ramp', roadSignedDist, waterSurfaceY: null };
  }

  // 3. Coastal Bay sea water detection (return true seabed depth + water surface elevation)
  if (bestH < CITY_CONFIG.WATER_Y) {
    return { height: bestH, surface: 'water', roadSignedDist, waterSurfaceY: CITY_CONFIG.WATER_Y };
  }

  // 4. Inside City Bounds
  if (isInCityBounds(x, z)) {
    // Central Park pond & lawns
    if (x > -66 && x < 66 && z > 94 && z < 226) {
      const pondDist = getCentralParkPondDist(x, z);
      if (pondDist < 21.5 && bestH < POND_WATER_Y - 0.05) {
        return { height: bestH, surface: 'water', roadSignedDist, waterSurfaceY: POND_WATER_Y };
      }
      return { height: bestH, surface: 'grass', roadSignedDist, waterSurfaceY: null };
    }
    const grid = sampleCityGrid(x, z);
    if (grid.isRoad) {
      return { height: bestH, surface: 'road', roadSignedDist: 0, waterSurfaceY: null };
    }
    return { height: bestH, surface: 'sidewalk', roadSignedDist: 10, waterSurfaceY: null };
  }

  // 4b. Outer half-lanes of the 4 city perimeter avenues
  if (isOnCityPerimeterRoad(x, z)) {
    return { height: bestH, surface: 'road', roadSignedDist: 0, waterSurfaceY: null };
  }

  // 5. Wilderness surface classification
  const roadDist = Math.abs(roadSignedDist);
  let surface: SurfaceType = 'grass';
  if (roadDist <= WORLD_CONFIG.ROAD_HALF_WIDTH) {
    surface = 'road';
  } else if (roadDist <= WORLD_CONFIG.ROAD_HALF_WIDTH + WORLD_CONFIG.SHOULDER_WIDTH) {
    surface = 'shoulder';
  } else {
    const biome = getBiomeValue(x, z);
    if (terrainY > 28) {
      surface = 'rock';
    } else if (biome < -0.25) {
      surface = 'sand';
    } else {
      surface = 'grass';
    }
  }

  return { height: bestH, surface, roadSignedDist, waterSurfaceY: null };
}

export function getSurfaceNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.6;
  const hL = sampleSurface(x - eps, z).height;
  const hR = sampleSurface(x + eps, z).height;
  const hD = sampleSurface(x, z - eps).height;
  const hU = sampleSurface(x, z + eps).height;
  out.set(hL - hR, 2 * eps, hD - hU).normalize();
  return out;
}
