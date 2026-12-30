import * as THREE from 'three';
import { CITY_CONFIG, isInCityBounds } from '../world/cityData';
import {
  getCanyonRoadCenterZ,
  getCanyonRoadYaw,
  getRoadCenterX,
  getRoadSlopeX,
  sampleSurface,
} from '../world/worldData';

export type MissionMedal = 'none' | 'bronze' | 'silver' | 'gold';
export type MissionState = 'idle' | 'active' | 'completed' | 'failed';
export type MissionFailReason = 'timeout' | 'cargo_destroyed' | 'cancelled' | 'wrecked' | 'submerged';
export type CargoImpactSource = 'wall' | 'traffic' | 'prop' | 'landing';

export interface MissionDefinition {
  id: string;
  name: string;
  biome: string;
  description: string;
  startX: number;
  startZ: number;
  startYaw: number;
  endX: number;
  endZ: number;
  goldSec: number;
  silverSec: number;
  bronzeSec: number;
  payout: {
    bronze: number;
    silver: number;
    gold: number;
  };
  fragile: boolean;
  accentHex: number;
}

export interface MissionRecord {
  bestTimeSec: number | null;
  bestMedal: MissionMedal;
  completions: number;
}

export interface MissionOutcome {
  missionId: string;
  missionName: string;
  status: 'completed' | 'failed';
  elapsedSec: number;
  medal: MissionMedal;
  scoreAwarded: number;
  isNewBest: boolean;
  fragile: boolean;
  cargoIntegrity: number;
  failReason?: MissionFailReason;
}

export interface MissionTelemetry {
  state: MissionState;
  activeMission: MissionDefinition | null;
  remainingSec: number;
  elapsedSec: number;
  distanceMeters: number;
  targetMedal: 'gold' | 'silver' | 'bronze';
  targetThresholdSec: number;
  fragile: boolean;
  cargoIntegrity: number;
  cargoHitFlash: number;
  completedCount: number;
  totalCount: number;
  lastMissionId: string | null;
}

export interface MissionUpdateEvents {
  started: MissionDefinition | null;
  completed: MissionOutcome | null;
  failed: MissionOutcome | null;
}

export interface CargoDamageEvent {
  loss: number;
  remaining: number;
  failed: MissionOutcome | null;
}

export interface RoutePoint {
  x: number;
  z: number;
}

export interface MinimapMissionOverlay {
  activeTarget: { x: number; z: number; fragile: boolean; urgent: boolean } | null;
  startPads: ReadonlyArray<{ x: number; z: number; fragile: boolean; completed: boolean }>;
  routePoints?: ReadonlyArray<RoutePoint>;
}

export interface NavChevronState {
  visible: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
}

function snapToCityAvenue(val: number, min: number, max: number): number {
  const pitch = CITY_CONFIG.BLOCK_PITCH;
  const snapped = Math.round(val / pitch) * pitch;
  return Math.max(min, Math.min(max, snapped));
}

function crossesCentralParkZ(x: number, z0: number, z1: number): boolean {
  if (Math.abs(x) >= 72) return false;
  const lo = Math.min(z0, z1);
  const hi = Math.max(z0, z1);
  return lo < 232 && hi > 88;
}

function crossesCentralParkX(z: number, x0: number, x1: number): boolean {
  if (z <= 88 || z >= 232) return false;
  const lo = Math.min(x0, x1);
  const hi = Math.max(x0, x1);
  return lo < 72 && hi > -72;
}

/**
 * Computes a street-grid-aware and highway-curve-aware sequence of GPS route waypoints
 * from `(playerX, playerZ)` to `(endX, endZ)` so downtown skyscrapers never cut corners
 * through buildings and wilderness highways follow road switchbacks cleanly.
 * Writes into `out` in-place to stay zero-allocation in hot frames.
 */
export function computeMissionRoute(
  playerX: number,
  playerZ: number,
  endX: number,
  endZ: number,
  out: RoutePoint[] = []
): RoutePoint[] {
  out.length = 0;

  const pushUnique = (x: number, z: number) => {
    const prevX = out.length > 0 ? out[out.length - 1].x : playerX;
    const prevZ = out.length > 0 ? out[out.length - 1].z : playerZ;
    if (Math.hypot(x - prevX, z - prevZ) < 16) return;
    out.push({ x, z });
  };

  const inCityArea = (x: number, z: number) =>
    isInCityBounds(x, z) ||
    (x >= CITY_CONFIG.MIN_X - 24 &&
      x <= CITY_CONFIG.MAX_X + 24 &&
      z >= CITY_CONFIG.MIN_Z - 24 &&
      z <= CITY_CONFIG.MAX_Z + 24);

  const playerInCity = inCityArea(playerX, playerZ);
  const endNorthOfBay = endZ < CITY_CONFIG.BRIDGE_START_Z;
  const endInCanyon = endX < CITY_CONFIG.MIN_X - 24;
  const playerInCanyon = playerX < CITY_CONFIG.MIN_X - 24;

  // Sample intermediate waypoints along curved Alpine/South N-S highway centerline
  const appendNsHighwayCurve = (startZ: number, targetZ: number) => {
    const dz = targetZ - startZ;
    const total = Math.abs(dz);
    if (total <= 50) return;
    const dir = dz >= 0 ? 1 : -1;
    const step = 60;
    for (let dist = step; dist < total - 24; dist += step) {
      const z = startZ + dir * dist;
      pushUnique(getRoadCenterX(z), z);
    }
  };

  // Sample intermediate waypoints along curved Red-Rock Canyon E-W highway centerline
  const appendCanyonHighwayCurve = (startX: number, targetX: number) => {
    const dx = targetX - startX;
    const total = Math.abs(dx);
    if (total <= 50) return;
    const dir = dx >= 0 ? 1 : -1;
    const step = 60;
    for (let dist = step; dist < total - 24; dist += step) {
      const x = startX + dir * dist;
      pushUnique(x, getCanyonRoadCenterZ(x));
    }
  };

  // Append a clean 90-degree city-grid L-route between two city points, preserving avenue corners
  // unless already aligned on the same unobstructed avenue corridor
  const appendCityGridRoute = (fromX: number, fromZ: number, toX: number, toZ: number) => {
    const dxAbs = Math.abs(toX - fromX);
    const dzAbs = Math.abs(toZ - fromZ);
    const corridorTol = CITY_CONFIG.ROAD_WIDTH * 0.5 + 4;
    const sameNorthSouthAvenue =
      dxAbs <= corridorTol && !crossesCentralParkZ((fromX + toX) * 0.5, fromZ, toZ);
    const sameEastWestAvenue =
      dzAbs <= corridorTol && !crossesCentralParkX((fromZ + toZ) * 0.5, fromX, toX);

    if (sameNorthSouthAvenue || sameEastWestAvenue || Math.hypot(dxAbs, dzAbs) <= 28) {
      pushUnique(toX, toZ);
      return;
    }

    const snapX = snapToCityAvenue(fromX, CITY_CONFIG.MIN_X, CITY_CONFIG.MAX_X);
    const snapZ = snapToCityAvenue(fromZ, CITY_CONFIG.MIN_Z, CITY_CONFIG.MAX_Z);
    const goalX = snapToCityAvenue(toX, CITY_CONFIG.MIN_X, CITY_CONFIG.MAX_X);
    const goalZ = snapToCityAvenue(toZ, CITY_CONFIG.MIN_Z, CITY_CONFIG.MAX_Z);

    const preferNS = Math.abs(fromX - snapX) <= Math.abs(fromZ - snapZ);
    if (preferNS) {
      let cornerX = snapX;
      if (crossesCentralParkZ(cornerX, fromZ, goalZ)) {
        cornerX = toX >= fromX ? 80 : -80;
        pushUnique(cornerX, snapZ);
      }
      if (Math.abs(goalZ - fromZ) > 12) {
        pushUnique(cornerX, goalZ);
      }
    } else {
      let cornerZ = snapZ;
      if (crossesCentralParkX(cornerZ, fromX, goalX)) {
        cornerZ = toZ <= fromZ ? 80 : 240;
        pushUnique(snapX, cornerZ);
      }
      if (Math.abs(goalX - fromX) > 12) {
        pushUnique(goalX, cornerZ);
      }
    }
    pushUnique(toX, toZ);
  };

  if (playerInCanyon && endInCanyon) {
    // Both player & destination are along the winding Red-Rock Canyon highway
    appendCanyonHighwayCurve(playerX, endX);
  } else if (playerInCanyon && !endInCanyon) {
    // Route east along the Red-Rock Canyon curve into Neo Metro's z=-160 avenue
    appendCanyonHighwayCurve(playerX, CITY_CONFIG.MIN_X);
    pushUnique(CITY_CONFIG.MIN_X, -160);
    if (endNorthOfBay) {
      appendCityGridRoute(CITY_CONFIG.MIN_X, -160, 0, CITY_CONFIG.MIN_Z);
      pushUnique(0, CITY_CONFIG.BRIDGE_END_Z);
      if (endZ < CITY_CONFIG.BRIDGE_END_Z) {
        appendNsHighwayCurve(CITY_CONFIG.BRIDGE_END_Z, endZ);
      }
    } else {
      appendCityGridRoute(CITY_CONFIG.MIN_X, -160, endX, endZ);
    }
  } else if (playerInCity) {
    if (endNorthOfBay) {
      appendCityGridRoute(playerX, playerZ, 0, CITY_CONFIG.MIN_Z);
      pushUnique(0, CITY_CONFIG.BRIDGE_END_Z);
      if (endZ < CITY_CONFIG.BRIDGE_END_Z) {
        appendNsHighwayCurve(CITY_CONFIG.BRIDGE_END_Z, endZ);
      }
    } else if (endInCanyon) {
      appendCityGridRoute(playerX, playerZ, CITY_CONFIG.MIN_X, -160);
      appendCanyonHighwayCurve(CITY_CONFIG.MIN_X, endX);
    } else {
      appendCityGridRoute(playerX, playerZ, endX, endZ);
    }
  } else if (playerZ > CITY_CONFIG.BRIDGE_END_Z && endNorthOfBay && Math.abs(playerX) < 40) {
    // On Golden Bay Bridge heading north onto the curved Alpine highway
    pushUnique(0, CITY_CONFIG.BRIDGE_END_Z);
    if (endZ < CITY_CONFIG.BRIDGE_END_Z) {
      appendNsHighwayCurve(CITY_CONFIG.BRIDGE_END_Z, endZ);
    }
  } else if (playerZ <= CITY_CONFIG.BRIDGE_END_Z + 12 && endZ <= CITY_CONFIG.BRIDGE_END_Z + 12) {
    // Both player & destination are on the winding Alpine Mountain Highway
    appendNsHighwayCurve(playerZ, endZ);
  } else if (playerZ >= CITY_CONFIG.MAX_Z - 12 && endZ >= CITY_CONFIG.MAX_Z - 12) {
    // Both player & destination are on the Southern Coastal Highway
    appendNsHighwayCurve(playerZ, endZ);
  }

  // Always conclude at the exact destination point
  const last = out.length > 0 ? out[out.length - 1] : null;
  if (!last || Math.hypot(endX - last.x, endZ - last.z) > 4) {
    out.push({ x: endX, z: endZ });
  }
  return out;
}

export const MISSION_STORAGE_KEY = 'neon-apex:missions:v1';

const MEDAL_RANK: Record<MissionMedal, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
};

function getNorthboundAlpineYaw(z: number): number {
  const slopeX = getRoadSlopeX(z);
  return Math.atan2(slopeX, 1);
}

export const MISSION_CATALOG: readonly MissionDefinition[] = [
  {
    id: 'downtown-express',
    name: 'Downtown Express',
    biome: 'NEO METRO',
    description: 'High-speed avenue sprint from Midtown straight to the Northeast Harbor Towers.',
    startX: 80,
    startZ: 0,
    startYaw: 0,
    endX: 400,
    endZ: -400,
    goldSec: 21,
    silverSec: 29,
    bronzeSec: 44,
    payout: { bronze: 600, silver: 1100, gold: 1800 },
    fragile: false,
    accentHex: 0x38bdf8,
  },
  {
    id: 'harbor-sprint',
    name: 'Harbor Glassware Rush',
    biome: 'HARBOR',
    description: 'Fragile express courier through dense Neo Metro avenues to the Waterfront Pier.',
    startX: -240,
    startZ: 320,
    startYaw: 0,
    endX: 160,
    endZ: -480,
    goldSec: 36,
    silverSec: 48,
    bronzeSec: 68,
    payout: { bronze: 900, silver: 1600, gold: 2600 },
    fragile: true,
    accentHex: 0xf59e0b,
  },
  {
    id: 'golden-bay-crossing',
    name: 'Golden Bay Crossing',
    biome: 'GOLDEN BAY',
    description: 'Flat-out run across the Golden Bay Suspension Bridge into the Alpine Gateway.',
    startX: 0,
    startZ: -480,
    startYaw: 0,
    endX: getRoadCenterX(-1120),
    endZ: -1120,
    goldSec: 18,
    silverSec: 25,
    bronzeSec: 40,
    payout: { bronze: 700, silver: 1300, gold: 2100 },
    fragile: false,
    accentHex: 0x38bdf8,
  },
  {
    id: 'alpine-summit-run',
    name: 'Alpine Summit Run',
    biome: 'ALPS',
    description: 'Carve the sweeping mountain switchbacks north toward the snowy Alpine overlook.',
    startX: getRoadCenterX(-980),
    startZ: -980,
    startYaw: getNorthboundAlpineYaw(-980),
    endX: getRoadCenterX(-1680),
    endZ: -1680,
    goldSec: 22,
    silverSec: 31,
    bronzeSec: 48,
    payout: { bronze: 800, silver: 1450, gold: 2300 },
    fragile: false,
    accentHex: 0x38bdf8,
  },
  {
    id: 'canyon-dash',
    name: 'Red-Rock Canyon Dash',
    biome: 'RED-ROCK CANYON',
    description: 'Blast west out of Neo Metro along the winding Red-Rock desert canyon highway.',
    startX: -400,
    startZ: -160,
    startYaw: Math.PI / 2,
    endX: -1180,
    endZ: getCanyonRoadCenterZ(-1180),
    goldSec: 23,
    silverSec: 32,
    bronzeSec: 50,
    payout: { bronze: 850, silver: 1500, gold: 2400 },
    fragile: false,
    accentHex: 0x38bdf8,
  },
  {
    id: 'cross-biome-courier',
    name: 'Apex Fragile Courier',
    biome: 'CROSS-BIOME',
    description: 'Keep delicate prototype cargo intact from Red-Rock Canyon across Downtown and Golden Bay.',
    startX: -720,
    startZ: getCanyonRoadCenterZ(-720),
    startYaw: getCanyonRoadYaw(-720, 1),
    endX: getRoadCenterX(-980),
    endZ: -980,
    goldSec: 46,
    silverSec: 60,
    bronzeSec: 88,
    payout: { bronze: 1200, silver: 2100, gold: 3400 },
    fragile: true,
    accentHex: 0xf59e0b,
  },
];

export function evaluateMissionMedal(
  mission: MissionDefinition,
  elapsedSec: number
): MissionMedal {
  if (elapsedSec <= mission.goldSec) return 'gold';
  if (elapsedSec <= mission.silverSec) return 'silver';
  if (elapsedSec <= mission.bronzeSec) return 'bronze';
  return 'none';
}

export function calculateMissionPayout(
  mission: MissionDefinition,
  medal: MissionMedal,
  cargoIntegrity: number
): number {
  if (medal === 'none') return 0;
  const base = mission.payout[medal];
  if (!mission.fragile) return base;
  const integrityRatio = Math.max(0, Math.min(100, cargoIntegrity)) / 100;
  return Math.round(base * integrityRatio);
}

interface StartPadPlacement {
  mission: MissionDefinition;
  x: number;
  y: number;
  z: number;
}

export class MissionSystem {
  readonly group = new THREE.Group();

  private readonly startPadsGroup = new THREE.Group();
  private readonly startPadPlacements: StartPadPlacement[] = [];
  private startOuterMesh!: THREE.InstancedMesh;
  private startInnerMesh!: THREE.InstancedMesh;
  private startBeamMesh!: THREE.InstancedMesh;
  private startBeamMat!: THREE.MeshBasicMaterial;
  private readonly padDummy = new THREE.Object3D();
  private readonly padColor = new THREE.Color();

  private readonly destGroup = new THREE.Group();
  private readonly destBeamMat: THREE.MeshBasicMaterial;
  private readonly destCoreMat: THREE.MeshBasicMaterial;
  private readonly destOuterRingMat: THREE.MeshBasicMaterial;
  private readonly destInnerRingMat: THREE.MeshBasicMaterial;
  private readonly destMarker: THREE.Mesh;
  private readonly destOuterRing: THREE.Mesh;
  private readonly destInnerRing: THREE.Mesh;

  // Floating 3D directional GPS chevron rendered above the player car during active missions
  private readonly navChevronGroup = new THREE.Group();
  private readonly navChevronOuterMat: THREE.MeshBasicMaterial;
  private readonly navChevronCoreMat: THREE.MeshBasicMaterial;
  private navChevronYaw = 0;
  private navChevronInitialized = false;
  private navTargetX = 0;
  private navTargetZ = 0;
  private readonly routeScratch: RoutePoint[] = [];

  private readonly records = new Map<string, MissionRecord>();

  private state: MissionState = 'idle';
  private activeMission: MissionDefinition | null = null;
  private lastMissionId: string | null = null;
  private elapsedSec = 0;
  private remainingSec = 0;
  private cargoIntegrity = 100;
  private cargoHitFlash = 0;
  private cargoDamageCooldown = 0;
  private resultHoldTimer = 0;
  private retriggerGuardMissionId: string | null = null;
  private retriggerGuardTimer = 0;

  private readonly startTriggerRadius = 9.5;
  private readonly finishTriggerRadius = 13.5;

  private readonly activeTargetScratch = { x: 0, z: 0, fragile: false, urgent: false };
  private readonly activeOverlayScratch: MinimapMissionOverlay;
  private readonly idleStartPadsScratch: Array<{
    x: number;
    z: number;
    fragile: boolean;
    completed: boolean;
  }>;
  private readonly idleOverlayScratch: MinimapMissionOverlay;

  constructor(private readonly storageKey = MISSION_STORAGE_KEY) {
    this.activeOverlayScratch = {
      activeTarget: this.activeTargetScratch,
      startPads: [],
      routePoints: this.routeScratch,
    };
    this.idleStartPadsScratch = MISSION_CATALOG.map((m) => ({
      x: m.startX,
      z: m.startZ,
      fragile: m.fragile,
      completed: false,
    }));
    this.idleOverlayScratch = {
      activeTarget: null,
      startPads: this.idleStartPadsScratch,
    };
    this.group.add(this.startPadsGroup);
    this.loadRecords();
    this.buildStartPads();

    // Active Destination 3D Sky-Beam Beacon + Ground Rings + Floating Chevron
    this.destBeamMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const destBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.4, 4.6, 260, 20, 1, true),
      this.destBeamMat
    );
    destBeam.position.y = 130;
    this.destGroup.add(destBeam);

    this.destCoreMat = new THREE.MeshBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const destCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.4, 260, 12, 1, true),
      this.destCoreMat
    );
    destCore.position.y = 130;
    this.destGroup.add(destCore);

    this.destOuterRingMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });
    this.destOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(7.2, 9.2, 32),
      this.destOuterRingMat
    );
    this.destOuterRing.rotation.x = -Math.PI / 2;
    this.destOuterRing.position.y = 0.24;
    this.destGroup.add(this.destOuterRing);

    this.destInnerRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    this.destInnerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.2, 6),
      this.destInnerRingMat
    );
    this.destInnerRing.rotation.x = -Math.PI / 2;
    this.destInnerRing.position.y = 0.28;
    this.destGroup.add(this.destInnerRing);

    const markerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.destMarker = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 0), markerMat);
    this.destMarker.position.y = 11;
    this.destGroup.add(this.destMarker);

    this.destGroup.visible = false;
    this.group.add(this.destGroup);

    // Floating 3D Directional GPS Chevron (points along local -Z toward next route waypoint)
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1.35);
    arrowShape.lineTo(0.95, -0.75);
    arrowShape.lineTo(0, -0.22);
    arrowShape.lineTo(-0.95, -0.75);
    arrowShape.closePath();

    const outerArrowGeo = new THREE.ExtrudeGeometry(arrowShape, {
      depth: 0.24,
      bevelEnabled: false,
    });
    outerArrowGeo.center();
    outerArrowGeo.rotateX(-Math.PI / 2);

    this.navChevronOuterMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const outerArrowMesh = new THREE.Mesh(outerArrowGeo, this.navChevronOuterMat);
    outerArrowMesh.renderOrder = 4;

    const coreArrowGeo = outerArrowGeo.clone();
    coreArrowGeo.scale(0.58, 1.35, 0.58);
    this.navChevronCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const coreArrowMesh = new THREE.Mesh(coreArrowGeo, this.navChevronCoreMat);
    coreArrowMesh.renderOrder = 5;

    this.navChevronGroup.add(outerArrowMesh, coreArrowMesh);
    this.navChevronGroup.visible = false;
    this.group.add(this.navChevronGroup);
  }

  private buildStartPads(): void {
    const outerGeo = new THREE.RingGeometry(5.1, 6.6, 28);
    outerGeo.rotateX(-Math.PI / 2);
    const innerGeo = new THREE.RingGeometry(3.1, 3.8, 6);
    innerGeo.rotateX(-Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(4.4, 5.4, 5.2, 20, 1, true);
    beamGeo.translate(0, 2.6, 0);

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    this.startBeamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const count = MISSION_CATALOG.length;
    this.startOuterMesh = new THREE.InstancedMesh(outerGeo, outerMat, count);
    this.startInnerMesh = new THREE.InstancedMesh(innerGeo, innerMat, count);
    this.startBeamMesh = new THREE.InstancedMesh(beamGeo, this.startBeamMat, count);
    for (const m of [this.startOuterMesh, this.startInnerMesh, this.startBeamMesh]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      this.startPadsGroup.add(m);
    }

    for (let i = 0; i < count; i++) {
      const mission = MISSION_CATALOG[i];
      const y = sampleSurface(mission.startX, mission.startZ).height + 0.16;
      this.startPadPlacements.push({ mission, x: mission.startX, y, z: mission.startZ });

      this.padDummy.position.set(mission.startX, y, mission.startZ);
      this.padDummy.rotation.set(0, 0, 0);
      this.padDummy.scale.set(1, 1, 1);
      this.padDummy.updateMatrix();
      this.startOuterMesh.setMatrixAt(i, this.padDummy.matrix);
      this.startBeamMesh.setMatrixAt(i, this.padDummy.matrix);

      this.padDummy.position.set(mission.startX, y + 0.04, mission.startZ);
      this.padDummy.updateMatrix();
      this.startInnerMesh.setMatrixAt(i, this.padDummy.matrix);
    }
    this.startOuterMesh.instanceMatrix.needsUpdate = true;
    this.startInnerMesh.instanceMatrix.needsUpdate = true;
    this.startBeamMesh.instanceMatrix.needsUpdate = true;

    this.refreshStartPadColors();
  }

  private refreshStartPadColors(): void {
    for (let i = 0; i < this.startPadPlacements.length; i++) {
      const mission = this.startPadPlacements[i].mission;
      const rec = this.records.get(mission.id);
      const completed = !!rec && rec.bestMedal !== 'none';
      const baseColor = mission.fragile ? 0xf59e0b : 0x38bdf8;
      this.padColor.setHex(completed ? 0x22c55e : baseColor);
      this.startOuterMesh.setColorAt(i, this.padColor);
      this.startBeamMesh.setColorAt(i, this.padColor);
      this.padColor.setHex(mission.fragile ? 0xfef08a : 0xe0f2fe);
      this.startInnerMesh.setColorAt(i, this.padColor);
    }
    if (this.startOuterMesh.instanceColor) this.startOuterMesh.instanceColor.needsUpdate = true;
    if (this.startBeamMesh.instanceColor) this.startBeamMesh.instanceColor.needsUpdate = true;
    if (this.startInnerMesh.instanceColor) this.startInnerMesh.instanceColor.needsUpdate = true;
  }

  getCatalog(): readonly MissionDefinition[] {
    return MISSION_CATALOG;
  }

  getState(): MissionState {
    return this.state;
  }

  getActiveMission(): MissionDefinition | null {
    return this.activeMission;
  }

  getLastMissionId(): string | null {
    return this.lastMissionId;
  }

  getRemainingSec(): number {
    return this.state === 'active' ? this.remainingSec : 0;
  }

  getNavigationChevronState(): NavChevronState {
    return {
      visible: this.navChevronGroup.visible,
      x: this.navChevronGroup.position.x,
      y: this.navChevronGroup.position.y,
      z: this.navChevronGroup.position.z,
      yaw: this.navChevronYaw,
      targetX: this.navTargetX,
      targetZ: this.navTargetZ,
    };
  }

  getRecord(missionId: string): Readonly<MissionRecord> {
    return (
      this.records.get(missionId) ?? {
        bestTimeSec: null,
        bestMedal: 'none',
        completions: 0,
      }
    );
  }

  getProgressSummary(): { completed: number; total: number } {
    let completed = 0;
    for (const mission of MISSION_CATALOG) {
      const rec = this.records.get(mission.id);
      if (rec && rec.bestMedal !== 'none') completed++;
    }
    return { completed, total: MISSION_CATALOG.length };
  }

  startMission(missionId: string): MissionDefinition | null {
    const mission = MISSION_CATALOG.find((m) => m.id === missionId);
    if (!mission) return null;

    this.activeMission = mission;
    this.lastMissionId = mission.id;
    this.state = 'active';
    this.elapsedSec = 0;
    this.remainingSec = mission.bronzeSec;
    this.cargoIntegrity = 100;
    this.cargoHitFlash = 0;
    this.cargoDamageCooldown = 0;
    this.resultHoldTimer = 0;
    this.retriggerGuardMissionId = null;
    this.retriggerGuardTimer = 0;

    const endY = sampleSurface(mission.endX, mission.endZ).height;
    this.destGroup.position.set(mission.endX, endY, mission.endZ);
    this.destGroup.visible = true;
    this.startPadsGroup.visible = false;
    this.navChevronInitialized = false;
    this.navChevronGroup.visible = true;
    this.updateDestinationColors(false);

    return mission;
  }

  cancelMission(): MissionDefinition | null {
    if (this.state !== 'active' || !this.activeMission) return null;
    const cancelled = this.activeMission;
    this.retriggerGuardMissionId = cancelled.id;
    this.retriggerGuardTimer = 4.0;
    this.activeMission = null;
    this.state = 'idle';
    this.elapsedSec = 0;
    this.remainingSec = 0;
    this.cargoHitFlash = 0;
    this.destGroup.visible = false;
    this.navChevronGroup.visible = false;
    this.routeScratch.length = 0;
    this.startPadsGroup.visible = true;
    return cancelled;
  }

  failActiveMission(reason: MissionFailReason): MissionOutcome | null {
    if (this.state !== 'active' || !this.activeMission) return null;
    const mission = this.activeMission;
    const outcome: MissionOutcome = {
      missionId: mission.id,
      missionName: mission.name,
      status: 'failed',
      elapsedSec: this.elapsedSec,
      medal: 'none',
      scoreAwarded: 0,
      isNewBest: false,
      fragile: mission.fragile,
      cargoIntegrity: Math.round(this.cargoIntegrity),
      failReason: reason,
    };

    this.retriggerGuardMissionId = mission.id;
    this.retriggerGuardTimer = 4.0;
    this.activeMission = null;
    this.state = 'failed';
    this.resultHoldTimer = 3.0;
    this.destGroup.visible = false;
    this.navChevronGroup.visible = false;
    this.routeScratch.length = 0;
    this.startPadsGroup.visible = true;
    return outcome;
  }

  applyCargoImpact(severity: number, source: CargoImpactSource): CargoDamageEvent | null {
    if (this.state !== 'active' || !this.activeMission || !this.activeMission.fragile) {
      return null;
    }
    if (this.cargoDamageCooldown > 0) return null;

    let loss = 0;
    if (source === 'landing') {
      if (severity < 0.45) return null;
      loss = Math.round(6 + Math.min(1, severity - 0.45) * 42);
    } else if (source === 'prop') {
      loss = Math.round(4 + Math.min(1, severity) * 6);
    } else {
      if (severity < 0.1) return null;
      const mult = source === 'traffic' ? 1.15 : 1.0;
      loss = Math.round((8 + Math.min(1, severity) * 32) * mult);
    }

    if (loss <= 0) return null;

    this.cargoIntegrity = Math.max(0, this.cargoIntegrity - loss);
    this.cargoHitFlash = 1.0;
    this.cargoDamageCooldown = source === 'prop' ? 0.25 : 0.38;

    let failed: MissionOutcome | null = null;
    if (this.cargoIntegrity <= 0) {
      failed = this.failActiveMission('cargo_destroyed');
    }

    return {
      loss,
      remaining: Math.round(this.cargoIntegrity),
      failed,
    };
  }

  resetRecords(): { completed: number; total: number } {
    this.records.clear();
    this.saveRecords();
    this.refreshStartPadColors();
    return this.getProgressSummary();
  }

  update(
    dt: number,
    elapsedTotal: number,
    playerPos: THREE.Vector3
  ): MissionUpdateEvents {
    const events: MissionUpdateEvents = {
      started: null,
      completed: null,
      failed: null,
    };

    if (this.cargoHitFlash > 0) {
      this.cargoHitFlash = Math.max(0, this.cargoHitFlash - dt * 2.6);
    }
    if (this.cargoDamageCooldown > 0) {
      this.cargoDamageCooldown = Math.max(0, this.cargoDamageCooldown - dt);
    }
    if (this.retriggerGuardTimer > 0) {
      this.retriggerGuardTimer = Math.max(0, this.retriggerGuardTimer - dt);
      if (this.retriggerGuardTimer <= 0) {
        this.retriggerGuardMissionId = null;
      }
    }

    if (this.state === 'completed' || this.state === 'failed') {
      this.resultHoldTimer -= dt;
      if (this.resultHoldTimer <= 0) {
        this.state = 'idle';
      }
    }

    if (this.state === 'active' && this.activeMission) {
      this.elapsedSec += dt;
      this.remainingSec = Math.max(0, this.activeMission.bronzeSec - this.elapsedSec);

      // Animate destination sky-beam & ground rings
      const urgent = this.remainingSec <= 10;
      this.updateDestinationColors(urgent);
      const pulse = 1 + Math.sin(elapsedTotal * (urgent ? 8 : 4)) * 0.08;
      this.destOuterRing.scale.set(pulse, pulse, 1);
      this.destInnerRing.rotation.z = elapsedTotal * 1.4;
      this.destMarker.rotation.y = elapsedTotal * 2.2;
      this.destMarker.position.y = 10.5 + Math.sin(elapsedTotal * 3.2) * 1.4;
      this.destBeamMat.opacity = (urgent ? 0.28 : 0.19) + Math.sin(elapsedTotal * 5) * 0.06;

      // Update street-grid-aware GPS route polyline & floating 3D navigation chevron above car
      computeMissionRoute(
        playerPos.x,
        playerPos.z,
        this.activeMission.endX,
        this.activeMission.endZ,
        this.routeScratch
      );
      const nextWp = this.routeScratch[0] ?? {
        x: this.activeMission.endX,
        z: this.activeMission.endZ,
      };
      this.navTargetX = nextWp.x;
      this.navTargetZ = nextWp.z;

      const toX = nextWp.x - playerPos.x;
      const toZ = nextWp.z - playerPos.z;
      const desiredYaw = Math.atan2(-toX, -toZ);
      if (!this.navChevronInitialized) {
        this.navChevronYaw = desiredYaw;
        this.navChevronInitialized = true;
      } else {
        let diff = desiredYaw - this.navChevronYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.navChevronYaw += diff * Math.min(1, dt * 9.5);
      }

      const bob = Math.sin(elapsedTotal * (urgent ? 9 : 4.5)) * 0.14;
      this.navChevronGroup.visible = true;
      this.navChevronGroup.position.set(playerPos.x, playerPos.y + 2.85 + bob, playerPos.z);
      this.navChevronGroup.rotation.set(0.14, this.navChevronYaw, 0, 'YXZ');
      const chevronPulse = 1 + Math.sin(elapsedTotal * (urgent ? 10 : 4.2)) * 0.08;
      this.navChevronGroup.scale.setScalar(chevronPulse);
      const chevronHex = urgent ? 0xf97316 : this.activeMission.fragile ? 0xfacc15 : 0x38bdf8;
      this.navChevronOuterMat.color.setHex(chevronHex);
      this.navChevronOuterMat.opacity = urgent ? 0.94 : 0.86;

      // Check destination arrival first (player reaching pad right at the buzzer wins!)
      const dist = Math.hypot(
        playerPos.x - this.activeMission.endX,
        playerPos.z - this.activeMission.endZ
      );
      if (dist <= this.finishTriggerRadius) {
        events.completed = this.completeActiveMission();
        return events;
      }

      if (this.remainingSec <= 0) {
        events.failed = this.failActiveMission('timeout');
        return events;
      }
    } else {
      // Animate batched glowing start pads and check world start triggers when idle
      const pulse = 1 + Math.sin(elapsedTotal * 3.4) * 0.07;
      this.startBeamMat.opacity = 0.16 + Math.sin(elapsedTotal * 3.4) * 0.05;
      const d = this.padDummy;
      for (let i = 0; i < this.startPadPlacements.length; i++) {
        const pad = this.startPadPlacements[i];
        d.position.set(pad.x, pad.y, pad.z);
        d.rotation.set(0, 0, 0);
        d.scale.set(pulse, 1, pulse);
        d.updateMatrix();
        this.startOuterMesh.setMatrixAt(i, d.matrix);

        d.position.set(pad.x, pad.y + 0.04, pad.z);
        d.rotation.set(0, elapsedTotal * 1.1, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.startInnerMesh.setMatrixAt(i, d.matrix);
      }
      this.startOuterMesh.instanceMatrix.needsUpdate = true;
      this.startInnerMesh.instanceMatrix.needsUpdate = true;

      if (this.state === 'idle') {
        for (const mission of MISSION_CATALOG) {
          if (
            this.retriggerGuardMissionId === mission.id &&
            this.retriggerGuardTimer > 0
          ) {
            continue;
          }
          const dx = playerPos.x - mission.startX;
          const dz = playerPos.z - mission.startZ;
          if (dx * dx + dz * dz <= this.startTriggerRadius * this.startTriggerRadius) {
            events.started = this.startMission(mission.id);
            break;
          }
        }
      }
    }

    return events;
  }

  getTelemetry(playerPos: THREE.Vector3): MissionTelemetry {
    const progress = this.getProgressSummary();
    if (this.state !== 'active' || !this.activeMission) {
      return {
        state: this.state,
        activeMission: null,
        remainingSec: 0,
        elapsedSec: 0,
        distanceMeters: 0,
        targetMedal: 'gold',
        targetThresholdSec: 0,
        fragile: false,
        cargoIntegrity: 100,
        cargoHitFlash: this.cargoHitFlash,
        completedCount: progress.completed,
        totalCount: progress.total,
        lastMissionId: this.lastMissionId,
      };
    }

    const m = this.activeMission;
    const distanceMeters = Math.hypot(playerPos.x - m.endX, playerPos.z - m.endZ);
    let targetMedal: 'gold' | 'silver' | 'bronze' = 'gold';
    let targetThresholdSec = m.goldSec;
    if (this.elapsedSec > m.silverSec) {
      targetMedal = 'bronze';
      targetThresholdSec = m.bronzeSec;
    } else if (this.elapsedSec > m.goldSec) {
      targetMedal = 'silver';
      targetThresholdSec = m.silverSec;
    }

    return {
      state: this.state,
      activeMission: m,
      remainingSec: this.remainingSec,
      elapsedSec: this.elapsedSec,
      distanceMeters,
      targetMedal,
      targetThresholdSec,
      fragile: m.fragile,
      cargoIntegrity: Math.round(this.cargoIntegrity),
      cargoHitFlash: this.cargoHitFlash,
      completedCount: progress.completed,
      totalCount: progress.total,
      lastMissionId: this.lastMissionId,
    };
  }

  getMinimapOverlay(): MinimapMissionOverlay {
    if (this.state === 'active' && this.activeMission) {
      const target = this.activeTargetScratch;
      target.x = this.activeMission.endX;
      target.z = this.activeMission.endZ;
      target.fragile = this.activeMission.fragile;
      target.urgent = this.remainingSec <= 10;
      return this.activeOverlayScratch;
    }

    for (let i = 0; i < MISSION_CATALOG.length; i++) {
      const rec = this.records.get(MISSION_CATALOG[i].id);
      this.idleStartPadsScratch[i].completed = !!rec && rec.bestMedal !== 'none';
    }
    return this.idleOverlayScratch;
  }

  private completeActiveMission(): MissionOutcome {
    const mission = this.activeMission!;
    const elapsed = this.elapsedSec;
    const medal = evaluateMissionMedal(mission, elapsed);
    const finalMedal: MissionMedal = medal === 'none' ? 'bronze' : medal;
    const scoreAwarded = calculateMissionPayout(mission, finalMedal, this.cargoIntegrity);

    const prev = this.records.get(mission.id);
    const isNewBest = !prev || prev.bestTimeSec === null || elapsed < prev.bestTimeSec;
    const bestTimeSec =
      prev && prev.bestTimeSec !== null ? Math.min(prev.bestTimeSec, elapsed) : elapsed;
    const bestMedal =
      prev && MEDAL_RANK[prev.bestMedal] > MEDAL_RANK[finalMedal] ? prev.bestMedal : finalMedal;

    this.records.set(mission.id, {
      bestTimeSec,
      bestMedal,
      completions: (prev?.completions ?? 0) + 1,
    });
    this.saveRecords();
    this.refreshStartPadColors();

    const outcome: MissionOutcome = {
      missionId: mission.id,
      missionName: mission.name,
      status: 'completed',
      elapsedSec: elapsed,
      medal: finalMedal,
      scoreAwarded,
      isNewBest,
      fragile: mission.fragile,
      cargoIntegrity: Math.round(this.cargoIntegrity),
    };

    this.retriggerGuardMissionId = mission.id;
    this.retriggerGuardTimer = 4.0;
    this.activeMission = null;
    this.state = 'completed';
    this.resultHoldTimer = 3.0;
    this.destGroup.visible = false;
    this.navChevronGroup.visible = false;
    this.routeScratch.length = 0;
    this.startPadsGroup.visible = true;
    return outcome;
  }

  private updateDestinationColors(urgent: boolean): void {
    const isFragile = this.activeMission?.fragile ?? false;
    const primary = urgent ? 0xf97316 : isFragile ? 0xfacc15 : 0x22c55e;
    const core = urgent ? 0xfed7aa : isFragile ? 0xfef08a : 0x86efac;
    this.destBeamMat.color.setHex(primary);
    this.destCoreMat.color.setHex(core);
    this.destOuterRingMat.color.setHex(primary);
  }

  private loadRecords(): void {
    if (typeof window === 'undefined') return;
    try {
      const storage = window.localStorage;
      if (!storage) return;
      const raw = storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, Partial<MissionRecord>>;
      if (!parsed || typeof parsed !== 'object') return;

      for (const mission of MISSION_CATALOG) {
        const entry = parsed[mission.id];
        if (!entry || typeof entry !== 'object') continue;
        const bestTimeSec =
          typeof entry.bestTimeSec === 'number' && Number.isFinite(entry.bestTimeSec) && entry.bestTimeSec > 0
            ? entry.bestTimeSec
            : null;
        const bestMedal: MissionMedal =
          entry.bestMedal === 'gold' ||
          entry.bestMedal === 'silver' ||
          entry.bestMedal === 'bronze'
            ? entry.bestMedal
            : 'none';
        const completions =
          typeof entry.completions === 'number' && entry.completions > 0
            ? Math.floor(entry.completions)
            : 0;
        if (bestTimeSec !== null || bestMedal !== 'none' || completions > 0) {
          this.records.set(mission.id, { bestTimeSec, bestMedal, completions });
        }
      }
    } catch {
      // Ignore storage access errors (e.g. SecurityError) or malformed data
    }
  }

  private saveRecords(): void {
    if (typeof window === 'undefined') return;
    try {
      const storage = window.localStorage;
      if (!storage) return;
      const payload: Record<string, MissionRecord> = {};
      for (const [id, rec] of this.records.entries()) {
        payload[id] = rec;
      }
      storage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage access errors (e.g. SecurityError), quota, or private mode errors
    }
  }
}
