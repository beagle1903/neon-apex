import * as THREE from 'three';
import {
  type BoxCollider,
  CITY_CONFIG,
  getNearbyBuildingColliders,
  isInCityBounds,
  sampleCityGrid,
} from './cityData';
import {
  getCanyonRoadCenterZ,
  getRoadCenterX,
  isOnCanyonHighwayCorridor,
  sampleSurface,
} from './worldData';
import { getIntersectionSignal, TRAFFIC_LIGHT_CONFIG } from './trafficLights';
import type { DestructiblePropKind } from './destructibles';

export type PolicePursuitState = 'idle' | 'pursuit' | 'cooldown' | 'busted' | 'escaped';

export type PoliceInfractionSource = 'traffic' | 'prop' | 'billboard' | 'red_light' | 'police_ram';

export interface PoliceRadarUnit {
  x: number;
  z: number;
  yaw: number;
  flashPhase: number;
}

export interface MinimapPoliceOverlay {
  active: boolean;
  state: PolicePursuitState;
  searchCenterX: number;
  searchCenterZ: number;
  escapeRadius: number;
  units: readonly PoliceRadarUnit[];
}

export interface PoliceTelemetry {
  enabled: boolean;
  state: PolicePursuitState;
  heatLevel: number; // 0..5
  heatProgress: number; // 0..1 within current heat tier (1 at level 5)
  activeUnits: number;
  bustedProgress: number; // 0..1
  cooldownProgress: number; // 0..1
  nearestDistance: number; // meters, Infinity when no active units
  escapeRadius: number;
  sirenIntensity: number; // 0..1
  sirenUrgency: number; // 0..1 (0 = wail, 1 = yelp)
  lastOutcomeBonus: number;
  lastOutcomePenalty: number;
  lastOutcomeHeat: number;
}

export interface PoliceUpdateResult {
  policeImpact: number;
  heatEscalatedTo: number | null;
  redLightViolation: boolean;
  stateChangedTo: PolicePursuitState | null;
  bustedEvent: { heatLevel: number; scorePenalty: number } | null;
  escapedEvent: { heatLevel: number; scoreBonus: number } | null;
}

export interface PoliceCruiserDebug {
  id: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  stuckTimer: number;
  reverseTimer: number;
}

export const POLICE_CONFIG = {
  MAX_HEAT: 5,
  MAX_CRUISERS: 4,
  HEAT_THRESHOLDS: [0, 100, 260, 480, 760] as readonly number[],
  MAX_HEAT_POINTS: 960,
  HEAT_DECAY_DELAY_SEC: 4.0,
  HEAT_DECAY_RATE_PER_SEC: 6.0,
  BUSTED_DURATION_SEC: 4.0,
  BUSTED_DECAY_RATE: 0.75,
  BUSTED_MAX_SPEED_KMH: 10,
  BUSTED_RANGE: 9.5,
  SPOT_RANGE: 68,
  REDEPLOY_DIST: 340,
  RED_LIGHT_MIN_SPEED_KMH: 62,
  RESULT_BANNER_SEC: 3.0,
  ESCAPE_BONUS_PER_HEAT: 600,
  BUSTED_PENALTY_PER_HEAT: 350,
  SIREN_MAX_DIST: 185,
  SIREN_FULL_DIST: 18,
} as const;

export function computeHeatLevel(heatPoints: number): number {
  if (heatPoints <= 0) return 0;
  const thresholds = POLICE_CONFIG.HEAT_THRESHOLDS;
  for (let level = POLICE_CONFIG.MAX_HEAT; level >= 1; level--) {
    if (heatPoints >= thresholds[level - 1]) {
      return level;
    }
  }
  return 1;
}

export function computeHeatTierProgress(heatPoints: number): number {
  const level = computeHeatLevel(heatPoints);
  if (level <= 0) return 0;
  if (level >= POLICE_CONFIG.MAX_HEAT) return 1;
  const thresholds = POLICE_CONFIG.HEAT_THRESHOLDS;
  const tierBase = thresholds[level - 1];
  const tierNext = thresholds[level];
  return Math.max(0, Math.min(1, (heatPoints - tierBase) / Math.max(1, tierNext - tierBase)));
}

export function getTargetCruiserCount(heatLevel: number): number {
  const clamped = Math.max(0, Math.min(POLICE_CONFIG.MAX_HEAT, Math.floor(heatLevel)));
  const table = [0, 1, 2, 2, 3, 4];
  return table[clamped] ?? 0;
}

export function getEscapeRadiusForHeat(heatLevel: number): number {
  const clamped = Math.max(1, Math.min(POLICE_CONFIG.MAX_HEAT, Math.floor(heatLevel)));
  return 115 + (clamped - 1) * 16;
}

export function getCooldownDurationForHeat(heatLevel: number): number {
  const clamped = Math.max(1, Math.min(POLICE_CONFIG.MAX_HEAT, Math.floor(heatLevel)));
  return 4.5 + (clamped - 1) * 0.9;
}

export function getCruiserMaxSpeedForHeat(heatLevel: number): number {
  const clamped = Math.max(1, Math.min(POLICE_CONFIG.MAX_HEAT, Math.floor(heatLevel)));
  return 27 + (clamped - 1) * 3.5; // 27..41 m/s (~97..148 km/h)
}

interface CruiserVisuals {
  root: THREE.Group;
  redLensMat: THREE.MeshStandardMaterial;
  blueLensMat: THREE.MeshStandardMaterial;
  flashLight: THREE.PointLight;
  wheels: THREE.Mesh[];
}

interface PoliceCruiser {
  id: number;
  role: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  pitch: number;
  speed: number;
  wheelSpin: number;
  flashPhase: number;
  stuckTimer: number;
  reverseTimer: number;
  reverseSteerDir: number;
  ramCooldown: number;
  visuals: CruiserVisuals;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function pointInsideColliders(
  x: number,
  z: number,
  colliders: readonly BoxCollider[],
  pad: number
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (x >= c.minX - pad && x <= c.maxX + pad && z >= c.minZ - pad && z <= c.maxZ + pad) {
      return true;
    }
  }
  return false;
}

function snapToNearestRoad(x: number, z: number): { x: number; z: number } {
  // Golden Bay Bridge corridor
  if (z <= CITY_CONFIG.BRIDGE_START_Z + 10 && z >= CITY_CONFIG.BRIDGE_END_Z - 10) {
    return { x: CITY_CONFIG.BRIDGE_X, z };
  }

  // City grid avenues
  if (isInCityBounds(x, z)) {
    const pitch = CITY_CONFIG.BLOCK_PITCH;
    const nearX = Math.max(
      CITY_CONFIG.MIN_X,
      Math.min(CITY_CONFIG.MAX_X, Math.round(x / pitch) * pitch)
    );
    const nearZ = Math.max(
      CITY_CONFIG.MIN_Z,
      Math.min(CITY_CONFIG.MAX_Z, Math.round(z / pitch) * pitch)
    );
    // Avoid Central Park interior pond
    if (Math.abs(x - nearX) <= Math.abs(z - nearZ)) {
      const clampedZ = Math.max(CITY_CONFIG.MIN_Z, Math.min(CITY_CONFIG.MAX_Z, z));
      if (nearX === 0 && clampedZ > 86 && clampedZ < 234) {
        return { x: x >= 0 ? 80 : -80, z: clampedZ };
      }
      return { x: nearX, z: clampedZ };
    }
    const clampedX = Math.max(CITY_CONFIG.MIN_X, Math.min(CITY_CONFIG.MAX_X, x));
    if (nearZ === 160 && clampedX > -74 && clampedX < 74) {
      return { x: clampedX, z: z >= 160 ? 240 : 80 };
    }
    return { x: clampedX, z: nearZ };
  }

  // Red-Rock Canyon western highway
  if (isOnCanyonHighwayCorridor(x, z)) {
    return { x, z: getCanyonRoadCenterZ(x) };
  }

  // Alpine North or Southern Coastal highway
  return { x: getRoadCenterX(z), z };
}

export class PoliceSystem {
  readonly group = new THREE.Group();

  private enabled = true;
  private state: PolicePursuitState = 'idle';
  private heatPoints = 0;
  private heatLevel = 0;

  private searchCenterX = 0;
  private searchCenterZ = 0;
  private escapeRadius = getEscapeRadiusForHeat(1);

  private bustedProgress = 0;
  private cooldownProgress = 0;
  private resultBannerTimer = 0;
  private lastOutcomeBonus = 0;
  private lastOutcomePenalty = 0;
  private lastOutcomeHeat = 0;

  private nearestDistance = Infinity;
  private sirenIntensity = 0;
  private sirenUrgency = 0;

  private trafficCooldown = 0;
  private propCooldown = 0;
  private redLightCooldown = 0;
  private timeSinceInfraction = 0;

  private hasPrevPlayerPos = false;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;

  private readonly cruisers: PoliceCruiser[] = [];
  private readonly radarUnits: PoliceRadarUnit[] = [];
  private readonly redColor = new THREE.Color(0xff1e2d);
  private readonly blueColor = new THREE.Color(0x2563eb);

  // Shared geometries & static materials across all 4 pooled interceptors
  private readonly sharedBlackMat: THREE.MeshStandardMaterial;
  private readonly sharedWhiteMat: THREE.MeshStandardMaterial;
  private readonly sharedGlassMat: THREE.MeshStandardMaterial;
  private readonly sharedChromeMat: THREE.MeshStandardMaterial;
  private readonly sharedPushBarMat: THREE.MeshStandardMaterial;
  private readonly sharedStripeMat: THREE.MeshStandardMaterial;
  private readonly sharedBadgeMat: THREE.MeshStandardMaterial;
  private readonly sharedWheelMat: THREE.MeshStandardMaterial;
  private readonly sharedHeadlightMat: THREE.MeshStandardMaterial;
  private readonly sharedTaillightMat: THREE.MeshStandardMaterial;

  constructor() {
    this.sharedBlackMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.24,
      metalness: 0.55,
    });
    this.sharedWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.25,
      metalness: 0.22,
    });
    this.sharedGlassMat = new THREE.MeshStandardMaterial({
      color: 0x09111f,
      roughness: 0.1,
      metalness: 0.88,
    });
    this.sharedChromeMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.88,
    });
    this.sharedPushBarMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.78,
    });
    this.sharedStripeMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.3,
      metalness: 0.4,
    });
    this.sharedBadgeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.3,
      metalness: 0.65,
    });
    this.sharedWheelMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.88,
      metalness: 0.1,
    });
    this.sharedHeadlightMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.8,
      roughness: 0.15,
    });
    this.sharedTaillightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    for (let i = 0; i < POLICE_CONFIG.MAX_CRUISERS; i++) {
      const visuals = this.createInterceptorMesh();
      visuals.root.visible = false;
      this.group.add(visuals.root);
      this.cruisers.push({
        id: i,
        role: i,
        active: false,
        x: 0,
        y: CITY_CONFIG.GROUND_Y,
        z: 0,
        vx: 0,
        vz: 0,
        yaw: 0,
        pitch: 0,
        speed: 0,
        wheelSpin: 0,
        flashPhase: i * 0.42,
        stuckTimer: 0,
        reverseTimer: 0,
        reverseSteerDir: i % 2 === 0 ? 1 : -1,
        ramCooldown: 0,
        visuals,
      });
    }
  }

  private createInterceptorMesh(): CruiserVisuals {
    const root = new THREE.Group();

    // Front & rear black interceptor chassis clips (forward is -Z)
    const frontClip = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.58, 1.52), this.sharedBlackMat);
    frontClip.position.set(0, 0.56, -1.48);
    frontClip.castShadow = true;

    const rearClip = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.62, 1.38), this.sharedBlackMat);
    rearClip.position.set(0, 0.58, 1.56);
    rearClip.castShadow = true;

    // Classic white center door section
    const centerDoors = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.6, 1.68), this.sharedWhiteMat);
    centerDoors.position.set(0, 0.57, 0.08);
    centerDoors.castShadow = true;

    // Side cyan police stripes + gold star door shield badges
    const stripeGeo = new THREE.BoxGeometry(2.0, 0.08, 1.66);
    const sideStripe = new THREE.Mesh(stripeGeo, this.sharedStripeMat);
    sideStripe.position.set(0, 0.54, 0.08);

    const badgeGeo = new THREE.BoxGeometry(2.02, 0.22, 0.24);
    const doorBadge = new THREE.Mesh(badgeGeo, this.sharedBadgeMat);
    doorBadge.position.set(0, 0.68, -0.05);

    // Tinted greenhouse cabin + white roof panel
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.52, 2.02), this.sharedGlassMat);
    cabin.position.set(0, 1.09, 0.12);
    cabin.castShadow = true;

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.09, 1.72), this.sharedWhiteMat);
    roof.position.set(0, 1.37, 0.14);

    // Front heavy push bumper / ram bar
    const pushBarGroup = new THREE.Group();
    const uprightGeo = new THREE.BoxGeometry(0.1, 0.54, 0.14);
    const leftUpright = new THREE.Mesh(uprightGeo, this.sharedPushBarMat);
    leftUpright.position.set(-0.46, 0.56, -2.3);
    const rightUpright = new THREE.Mesh(uprightGeo, this.sharedPushBarMat);
    rightUpright.position.set(0.46, 0.56, -2.3);
    const crossGeo = new THREE.BoxGeometry(1.12, 0.08, 0.1);
    const topCross = new THREE.Mesh(crossGeo, this.sharedPushBarMat);
    topCross.position.set(0, 0.72, -2.34);
    const lowCross = new THREE.Mesh(crossGeo, this.sharedPushBarMat);
    lowCross.position.set(0, 0.44, -2.34);
    pushBarGroup.add(leftUpright, rightUpright, topCross, lowCross);

    // Subtle pursuit rear lip spoiler
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.08, 0.24), this.sharedBlackMat);
    spoiler.position.set(0, 0.96, 2.14);

    // Roof lightbar mounting rack + alternating red/blue emissive lenses
    const lightbarBase = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.08, 0.26),
      this.sharedPushBarMat
    );
    lightbarBase.position.set(0, 1.44, 0.02);

    const redLensMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff1e2d,
      emissiveIntensity: 0.4,
      roughness: 0.15,
    });
    const blueLensMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x2563eb,
      emissiveIntensity: 0.4,
      roughness: 0.15,
    });

    const lensGeo = new THREE.BoxGeometry(0.44, 0.14, 0.22);
    const redLens = new THREE.Mesh(lensGeo, redLensMat);
    redLens.position.set(-0.34, 1.53, 0.02);

    const centerPod = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.13, 0.22), this.sharedWhiteMat);
    centerPod.position.set(0, 1.53, 0.02);

    const blueLens = new THREE.Mesh(lensGeo, blueLensMat);
    blueLens.position.set(0.34, 1.53, 0.02);

    // Dynamic roof flashing light (casts red/blue glow onto asphalt and nearby towers)
    const flashLight = new THREE.PointLight(0xff1e2d, 0, 32, 1.7);
    flashLight.position.set(0, 2.05, 0.02);

    // Headlights & Taillights
    const headGeo = new THREE.BoxGeometry(0.42, 0.15, 0.08);
    const headL = new THREE.Mesh(headGeo, this.sharedHeadlightMat);
    headL.position.set(-0.68, 0.62, -2.25);
    const headR = new THREE.Mesh(headGeo, this.sharedHeadlightMat);
    headR.position.set(0.68, 0.62, -2.25);

    const tailGeo = new THREE.BoxGeometry(0.46, 0.16, 0.08);
    const tailL = new THREE.Mesh(tailGeo, this.sharedTaillightMat);
    tailL.position.set(-0.66, 0.66, 2.26);
    const tailR = new THREE.Mesh(tailGeo, this.sharedTaillightMat);
    tailR.position.set(0.66, 0.66, 2.26);

    // 4 interceptor wheels with metallic hubcaps
    const wheelGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.28, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.3, 8);
    hubGeo.rotateZ(Math.PI / 2);

    const wheels: THREE.Mesh[] = [];
    const wheelOffsets: Array<[number, number]> = [
      [-0.96, -1.36],
      [0.96, -1.36],
      [-0.96, 1.38],
      [0.96, 1.38],
    ];
    for (const [wx, wz] of wheelOffsets) {
      const wheel = new THREE.Mesh(wheelGeo, this.sharedWheelMat);
      wheel.position.set(wx, 0.37, wz);
      const hub = new THREE.Mesh(hubGeo, this.sharedChromeMat);
      wheel.add(hub);
      root.add(wheel);
      wheels.push(wheel);
    }

    root.add(
      frontClip,
      rearClip,
      centerDoors,
      sideStripe,
      doorBadge,
      cabin,
      roof,
      pushBarGroup,
      spoiler,
      lightbarBase,
      redLens,
      centerPod,
      blueLens,
      flashLight,
      headL,
      headR,
      tailL,
      tailR
    );

    return { root, redLensMat, blueLensMat, flashLight, wheels };
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.clearPursuit();
    }
  }

  clearPursuit(): void {
    this.state = 'idle';
    this.heatPoints = 0;
    this.heatLevel = 0;
    this.bustedProgress = 0;
    this.cooldownProgress = 0;
    this.resultBannerTimer = 0;
    this.timeSinceInfraction = 0;
    this.nearestDistance = Infinity;
    this.sirenIntensity = 0;
    this.sirenUrgency = 0;
    this.radarUnits.length = 0;
    for (const c of this.cruisers) {
      this.deactivateCruiser(c);
    }
  }

  private deactivateCruiser(c: PoliceCruiser): void {
    c.active = false;
    c.speed = 0;
    c.vx = 0;
    c.vz = 0;
    c.stuckTimer = 0;
    c.reverseTimer = 0;
    c.visuals.root.visible = false;
    c.visuals.flashLight.intensity = 0;
  }

  getHeatLevel(): number {
    return this.heatLevel;
  }

  getState(): PolicePursuitState {
    return this.state;
  }

  setLastOutcomePenalty(penalty: number): void {
    this.lastOutcomePenalty = Math.max(0, Math.round(penalty));
  }

  getTelemetry(): PoliceTelemetry {
    let activeUnits = 0;
    for (const c of this.cruisers) {
      if (c.active) activeUnits++;
    }
    return {
      enabled: this.enabled,
      state: this.state,
      heatLevel: this.heatLevel,
      heatProgress: computeHeatTierProgress(this.heatPoints),
      activeUnits,
      bustedProgress: this.bustedProgress,
      cooldownProgress: this.cooldownProgress,
      nearestDistance: this.nearestDistance,
      escapeRadius: this.escapeRadius,
      sirenIntensity: this.sirenIntensity,
      sirenUrgency: this.sirenUrgency,
      lastOutcomeBonus: this.lastOutcomeBonus,
      lastOutcomePenalty: this.lastOutcomePenalty,
      lastOutcomeHeat: this.lastOutcomeHeat,
    };
  }

  getMinimapOverlay(): MinimapPoliceOverlay {
    const active = this.enabled && (this.state === 'pursuit' || this.state === 'cooldown');
    return {
      active,
      state: this.state,
      searchCenterX: this.searchCenterX,
      searchCenterZ: this.searchCenterZ,
      escapeRadius: this.escapeRadius,
      units: this.radarUnits,
    };
  }

  getCruisersDebug(): PoliceCruiserDebug[] {
    return this.cruisers.map((c) => ({
      id: c.id,
      active: c.active,
      x: c.x,
      y: c.y,
      z: c.z,
      yaw: c.yaw,
      speed: c.speed,
      stuckTimer: c.stuckTimer,
      reverseTimer: c.reverseTimer,
    }));
  }

  /**
   * Escalates Heat from an infraction. Returns the new Heat level if level increased, else null.
   */
  addHeat(
    points: number,
    playerX: number,
    playerZ: number,
    playerYaw = 0,
    _source: PoliceInfractionSource = 'traffic'
  ): number | null {
    if (!this.enabled || points <= 0) return null;

    const prevLevel = this.heatLevel;
    this.heatPoints = Math.min(POLICE_CONFIG.MAX_HEAT_POINTS, this.heatPoints + points);
    this.heatLevel = computeHeatLevel(this.heatPoints);
    this.escapeRadius = getEscapeRadiusForHeat(Math.max(1, this.heatLevel));
    this.timeSinceInfraction = 0;

    // Any new infraction restarts/maintains active pursuit and updates sighting center
    if (this.heatLevel > 0) {
      this.state = 'pursuit';
      this.cooldownProgress = 0;
      this.resultBannerTimer = 0;
      this.searchCenterX = playerX;
      this.searchCenterZ = playerZ;
      this.ensureCruiserCount(playerX, playerZ, playerYaw);
    }

    return this.heatLevel > prevLevel ? this.heatLevel : null;
  }

  reportTrafficCrash(
    impact: number,
    playerSpeedKmh: number,
    playerX: number,
    playerZ: number,
    playerYaw: number
  ): number | null {
    if (!this.enabled || this.trafficCooldown > 0) return null;
    if (impact < 0.22 && playerSpeedKmh < 48) return null;
    this.trafficCooldown = 1.8;
    const pts = Math.round(24 + Math.min(1, impact) * 26 + Math.min(12, playerSpeedKmh * 0.06));
    return this.addHeat(pts, playerX, playerZ, playerYaw, 'traffic');
  }

  reportPropSmash(
    kind: DestructiblePropKind,
    impactSpeed: number,
    playerSpeedKmh: number,
    playerX: number,
    playerZ: number,
    playerYaw: number
  ): number | null {
    if (!this.enabled || this.propCooldown > 0) return null;
    const minSpeed = kind === 'cone' ? 95 : 54;
    if (playerSpeedKmh < minSpeed && impactSpeed < 16) return null;
    this.propCooldown = 1.1;
    const base = kind === 'hydrant' ? 22 : kind === 'bollard' ? 18 : kind === 'bench' ? 15 : 8;
    return this.addHeat(base, playerX, playerZ, playerYaw, 'prop');
  }

  reportBillboardSmash(
    playerSpeedKmh: number,
    playerX: number,
    playerZ: number,
    playerYaw: number
  ): number | null {
    if (!this.enabled || playerSpeedKmh < 45) return null;
    return this.addHeat(20, playerX, playerZ, playerYaw, 'billboard');
  }

  private ensureCruiserCount(playerX: number, playerZ: number, playerYaw: number): void {
    const desired = getTargetCruiserCount(this.heatLevel);
    let activeCount = 0;
    for (const c of this.cruisers) {
      if (c.active) activeCount++;
    }

    // Activate needed units
    for (let i = 0; i < this.cruisers.length && activeCount < desired; i++) {
      const c = this.cruisers[i];
      if (!c.active) {
        this.spawnCruiserNear(c, playerX, playerZ, playerYaw);
        activeCount++;
      }
    }

    // Deactivate excess units (if heat dropped)
    for (let i = this.cruisers.length - 1; i >= 0 && activeCount > desired; i--) {
      const c = this.cruisers[i];
      if (c.active) {
        this.deactivateCruiser(c);
        activeCount--;
      }
    }
  }

  private spawnCruiserNear(
    c: PoliceCruiser,
    playerX: number,
    playerZ: number,
    playerYaw: number
  ): void {
    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);

    // Candidate offsets: mix of ahead-flanking and rear-pursuit angles around 78..105m away
    const angles = [
      { fwd: 92, side: 30 * (c.id % 2 === 0 ? 1 : -1) },
      { fwd: -80, side: 20 * (c.id % 2 === 0 ? -1 : 1) },
      { fwd: 42, side: 82 * (c.id % 2 === 0 ? 1 : -1) },
      { fwd: -96, side: 0 },
    ];

    let spawnX = playerX - fwdX * 78;
    let spawnZ = playerZ - fwdZ * 78;
    let foundClean = false;

    for (let a = 0; a < angles.length; a++) {
      const pick = angles[(c.id + a) % angles.length];
      const rawX = playerX + fwdX * pick.fwd + rightX * pick.side;
      const rawZ = playerZ + fwdZ * pick.fwd + rightZ * pick.side;
      const roadPt = snapToNearestRoad(rawX, rawZ);
      const dist = Math.hypot(roadPt.x - playerX, roadPt.z - playerZ);
      const surf = sampleSurface(roadPt.x, roadPt.z);
      const colliders = getNearbyBuildingColliders(roadPt.x, roadPt.z);

      if (
        dist >= 48 &&
        surf.waterSurfaceY === null &&
        !pointInsideColliders(roadPt.x, roadPt.z, colliders, 2.2)
      ) {
        // Avoid stacking right on another active cruiser
        let clearOfOthers = true;
        for (const other of this.cruisers) {
          if (other !== c && other.active) {
            if (Math.hypot(other.x - roadPt.x, other.z - roadPt.z) < 12) {
              clearOfOthers = false;
              break;
            }
          }
        }
        if (clearOfOthers) {
          spawnX = roadPt.x;
          spawnZ = roadPt.z;
          foundClean = true;
          break;
        }
      }
    }

    if (!foundClean) {
      const fallback = snapToNearestRoad(playerX - fwdX * 68, playerZ - fwdZ * 68);
      spawnX = fallback.x;
      spawnZ = fallback.z;
    }

    const surf = sampleSurface(spawnX, spawnZ);
    const toPlayerX = playerX - spawnX;
    const toPlayerZ = playerZ - spawnZ;

    c.active = true;
    c.x = spawnX;
    c.y = surf.height;
    c.z = spawnZ;
    c.yaw = Math.atan2(-toPlayerX, -toPlayerZ);
    c.pitch = 0;
    c.speed = 18;
    c.vx = -Math.sin(c.yaw) * c.speed;
    c.vz = -Math.cos(c.yaw) * c.speed;
    c.stuckTimer = 0;
    c.reverseTimer = 0;
    c.ramCooldown = 0;
    c.visuals.root.visible = true;
    c.visuals.root.position.set(c.x, c.y, c.z);
    c.visuals.root.rotation.set(0, c.yaw, 0, 'YXZ');
  }

  private checkRedLightViolation(
    elapsedSec: number,
    playerX: number,
    playerZ: number,
    playerVel: THREE.Vector3,
    playerSpeedKmh: number
  ): boolean {
    if (!this.hasPrevPlayerPos || this.redLightCooldown > 0) return false;
    if (playerSpeedKmh < POLICE_CONFIG.RED_LIGHT_MIN_SPEED_KMH) return false;
    if (!isInCityBounds(playerX, playerZ)) return false;

    const pitch = CITY_CONFIG.BLOCK_PITCH;
    const ix = Math.round(playerX / pitch);
    const iz = Math.round(playerZ / pitch);
    const cx = ix * pitch;
    const cz = iz * pitch;

    const absVx = Math.abs(playerVel.x);
    const absVz = Math.abs(playerVel.z);
    const axis: 'x' | 'z' = absVz >= absVx ? 'z' : 'x';

    const perpDist = axis === 'z' ? Math.abs(playerX - cx) : Math.abs(playerZ - cz);
    if (perpDist > CITY_CONFIG.ROAD_WIDTH * 0.5 + 1.5) return false;

    const curAlong = axis === 'z' ? playerZ - cz : playerX - cx;
    const prevAlong = axis === 'z' ? this.prevPlayerZ - cz : this.prevPlayerX - cx;
    const stopLine = TRAFFIC_LIGHT_CONFIG.STOP_LINE_OFFSET; // ~15.5m from intersection center

    // Detect crossing from outside the stop line toward the intersection core
    const crossedInward =
      (prevAlong > stopLine && curAlong <= stopLine) ||
      (prevAlong < -stopLine && curAlong >= -stopLine);

    if (!crossedInward) return false;

    const signal = getIntersectionSignal(ix, iz, axis, elapsedSec);
    if (signal === 'red') {
      this.redLightCooldown = 5.0;
      return true;
    }
    return false;
  }

  update(
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    playerYaw: number,
    playerSpeedKmh: number,
    nightFactor: number,
    playerCanBeBusted = true
  ): PoliceUpdateResult {
    const result: PoliceUpdateResult = {
      policeImpact: 0,
      heatEscalatedTo: null,
      redLightViolation: false,
      stateChangedTo: null,
      bustedEvent: null,
      escapedEvent: null,
    };

    const clampedDt = Math.min(0.05, Math.max(0, dt));
    this.trafficCooldown = Math.max(0, this.trafficCooldown - clampedDt);
    this.propCooldown = Math.max(0, this.propCooldown - clampedDt);
    this.redLightCooldown = Math.max(0, this.redLightCooldown - clampedDt);
    this.timeSinceInfraction += clampedDt;

    // Gentle within-tier heat decay after a clean driving stretch so occasional bumps don't snowball to 5 stars
    if (
      this.heatLevel > 0 &&
      this.heatLevel < POLICE_CONFIG.MAX_HEAT &&
      this.timeSinceInfraction >= POLICE_CONFIG.HEAT_DECAY_DELAY_SEC
    ) {
      const tierFloor = Math.max(1, POLICE_CONFIG.HEAT_THRESHOLDS[this.heatLevel - 1]);
      this.heatPoints = Math.max(
        tierFloor,
        this.heatPoints - POLICE_CONFIG.HEAT_DECAY_RATE_PER_SEC * clampedDt
      );
    }

    if (!this.enabled) {
      this.prevPlayerX = playerPos.x;
      this.prevPlayerZ = playerPos.z;
      this.hasPrevPlayerPos = true;
      return result;
    }

    // Check high-speed red-light running inside city (when patrol cameras/cruisers can spot you, not while evading out of range)
    if (
      this.state !== 'cooldown' &&
      this.checkRedLightViolation(elapsedSec, playerPos.x, playerPos.z, playerVel, playerSpeedKmh)
    ) {
      result.redLightViolation = true;
      const escalated = this.addHeat(30, playerPos.x, playerPos.z, playerYaw, 'red_light');
      if (escalated !== null) {
        result.heatEscalatedTo = escalated;
      }
    }

    this.prevPlayerX = playerPos.x;
    this.prevPlayerZ = playerPos.z;
    this.hasPrevPlayerPos = true;

    // Handle post-busted / post-escaped result banner hold
    if (this.state === 'busted' || this.state === 'escaped') {
      this.resultBannerTimer -= clampedDt;
      this.sirenIntensity = 0;
      this.sirenUrgency = 0;
      this.nearestDistance = Infinity;
      this.radarUnits.length = 0;
      if (this.resultBannerTimer <= 0) {
        this.state = 'idle';
        result.stateChangedTo = 'idle';
      }
      return result;
    }

    if (this.state === 'idle' || this.heatLevel <= 0) {
      this.sirenIntensity = 0;
      this.sirenUrgency = 0;
      this.nearestDistance = Infinity;
      this.radarUnits.length = 0;
      return result;
    }

    const prevState = this.state;
    this.ensureCruiserCount(playerPos.x, playerPos.z, playerYaw);

    // Update all active cruisers
    let nearestDist = Infinity;
    this.radarUnits.length = 0;

    for (let i = 0; i < this.cruisers.length; i++) {
      const c = this.cruisers[i];
      if (!c.active) continue;

      if (c.ramCooldown > 0) {
        c.ramCooldown = Math.max(0, c.ramCooldown - clampedDt);
      }

      const distToPlayer = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
      const distPlayerFromSearch = Math.hypot(
        playerPos.x - this.searchCenterX,
        playerPos.z - this.searchCenterZ
      );

      // In active pursuit while player is still inside the search zone, redeploy stranded cruisers nearby
      if (
        this.state === 'pursuit' &&
        distPlayerFromSearch <= this.escapeRadius &&
        distToPlayer > POLICE_CONFIG.REDEPLOY_DIST
      ) {
        this.spawnCruiserNear(c, playerPos.x, playerPos.z, playerYaw);
      }

      const bump = this.updateCruiser(
        c,
        clampedDt,
        elapsedSec,
        playerPos,
        playerVel,
        playerYaw,
        nightFactor
      );
      if (bump > result.policeImpact) {
        result.policeImpact = bump;
      }
      if (bump > 0.36 && playerSpeedKmh >= 55 && c.ramCooldown <= 0) {
        c.ramCooldown = 3.5;
        const escalated = this.addHeat(22, playerPos.x, playerPos.z, playerYaw, 'police_ram');
        if (escalated !== null) {
          result.heatEscalatedTo = escalated;
        }
      }

      const postDist = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
      if (postDist < nearestDist) {
        nearestDist = postDist;
      }

      this.radarUnits.push({
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        flashPhase: c.flashPhase,
      });
    }

    this.nearestDistance = nearestDist;

    // Update siren distance attenuation & wail/yelp urgency
    if (nearestDist < POLICE_CONFIG.SIREN_MAX_DIST) {
      const t =
        1 -
        Math.max(0, nearestDist - POLICE_CONFIG.SIREN_FULL_DIST) /
          (POLICE_CONFIG.SIREN_MAX_DIST - POLICE_CONFIG.SIREN_FULL_DIST);
      // Quadratic smooth falloff feels natural in 3D space
      this.sirenIntensity = Math.max(0, Math.min(1, t * t));
      const closeFactor = nearestDist < 48 ? 1 : Math.max(0, 1 - (nearestDist - 48) / 60);
      const heatFactor = (this.heatLevel - 1) / (POLICE_CONFIG.MAX_HEAT - 1);
      this.sirenUrgency = Math.max(0, Math.min(1, Math.max(closeFactor, heatFactor * 0.85)));
    } else {
      this.sirenIntensity = 0;
      this.sirenUrgency = 0;
    }

    // Spotting & Search Radius logic
    const spotted = nearestDist <= POLICE_CONFIG.SPOT_RANGE;
    if (spotted) {
      this.searchCenterX = playerPos.x;
      this.searchCenterZ = playerPos.z;
      if (this.state !== 'pursuit') {
        this.state = 'pursuit';
        this.cooldownProgress = 0;
      }
    }

    const distFromSearchCenter = Math.hypot(
      playerPos.x - this.searchCenterX,
      playerPos.z - this.searchCenterZ
    );

    if (this.state === 'pursuit') {
      // Break outside the minimap escape ring (and out of cruiser spot range) -> enter COOLDOWN
      if (!spotted && distFromSearchCenter > this.escapeRadius) {
        this.state = 'cooldown';
        this.cooldownProgress = 0;
        this.bustedProgress = Math.max(0, this.bustedProgress - clampedDt);
      } else {
        // BUSTED meter when pinned at low speed near a cruiser
        const isPinned =
          playerCanBeBusted &&
          nearestDist <= POLICE_CONFIG.BUSTED_RANGE &&
          playerSpeedKmh < POLICE_CONFIG.BUSTED_MAX_SPEED_KMH;
        if (isPinned) {
          this.bustedProgress = Math.min(
            1,
            this.bustedProgress + clampedDt / POLICE_CONFIG.BUSTED_DURATION_SEC
          );
          if (this.bustedProgress >= 1) {
            const penalty = this.heatLevel * POLICE_CONFIG.BUSTED_PENALTY_PER_HEAT;
            const bustedHeat = this.heatLevel;
            this.lastOutcomePenalty = penalty;
            this.lastOutcomeBonus = 0;
            this.lastOutcomeHeat = bustedHeat;

            this.heatPoints = 0;
            this.heatLevel = 0;
            this.bustedProgress = 0;
            this.cooldownProgress = 0;
            this.sirenIntensity = 0;
            this.sirenUrgency = 0;
            this.nearestDistance = Infinity;
            this.radarUnits.length = 0;
            for (const c of this.cruisers) {
              this.deactivateCruiser(c);
            }

            this.state = 'busted';
            this.resultBannerTimer = POLICE_CONFIG.RESULT_BANNER_SEC;
            result.bustedEvent = { heatLevel: bustedHeat, scorePenalty: penalty };
            result.stateChangedTo = 'busted';
            return result;
          }
        } else {
          this.bustedProgress = Math.max(
            0,
            this.bustedProgress - clampedDt * POLICE_CONFIG.BUSTED_DECAY_RATE
          );
        }
      }
    } else if (this.state === 'cooldown') {
      this.bustedProgress = Math.max(
        0,
        this.bustedProgress - clampedDt * POLICE_CONFIG.BUSTED_DECAY_RATE
      );

      // Re-entering the search zone close to a cruiser snaps back to pursuit
      if (spotted) {
        this.state = 'pursuit';
        this.cooldownProgress = 0;
      } else {
        const cooldownDuration = getCooldownDurationForHeat(Math.max(1, this.heatLevel));
        this.cooldownProgress = Math.min(1, this.cooldownProgress + clampedDt / cooldownDuration);
        if (this.cooldownProgress >= 1) {
          const bonus = this.heatLevel * POLICE_CONFIG.ESCAPE_BONUS_PER_HEAT;
          const escapedHeat = this.heatLevel;
          this.lastOutcomeBonus = bonus;
          this.lastOutcomePenalty = 0;
          this.lastOutcomeHeat = escapedHeat;

          this.heatPoints = 0;
          this.heatLevel = 0;
          this.bustedProgress = 0;
          this.cooldownProgress = 0;
          this.sirenIntensity = 0;
          this.sirenUrgency = 0;
          this.nearestDistance = Infinity;
          this.radarUnits.length = 0;
          for (const c of this.cruisers) {
            this.deactivateCruiser(c);
          }

          this.state = 'escaped';
          this.resultBannerTimer = POLICE_CONFIG.RESULT_BANNER_SEC;
          result.escapedEvent = { heatLevel: escapedHeat, scoreBonus: bonus };
          result.stateChangedTo = 'escaped';
          return result;
        }
      }
    }

    if (this.state !== prevState) {
      result.stateChangedTo = this.state;
    }

    return result;
  }

  private updateCruiser(
    c: PoliceCruiser,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    playerYaw: number,
    nightFactor: number
  ): number {
    const prevX = c.x;
    const prevZ = c.z;
    const colliders = getNearbyBuildingColliders(c.x, c.z);

    // 1. Choose pursuit / flanking / search waypoint
    const maxSpeed = getCruiserMaxSpeedForHeat(Math.max(1, this.heatLevel));
    let targetX = this.searchCenterX;
    let targetZ = this.searchCenterZ;
    let desiredSpeed = maxSpeed;

    if (this.state === 'pursuit') {
      const dist = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
      const leadSec = Math.min(1.05, dist / 46);
      const pFwdX = -Math.sin(playerYaw);
      const pFwdZ = -Math.cos(playerYaw);
      const pRightX = Math.cos(playerYaw);
      const pRightZ = -Math.sin(playerYaw);

      if (c.role === 0) {
        // Direct high-speed lead interceptor
        targetX = playerPos.x + playerVel.x * leadSec * 0.65;
        targetZ = playerPos.z + playerVel.z * leadSec * 0.65;
      } else if (c.role === 1) {
        // Left flank / PIT maneuver when close
        if (dist < 34) {
          targetX = playerPos.x - pRightX * 2.6 - pFwdX * 0.5;
          targetZ = playerPos.z - pRightZ * 2.6 - pFwdZ * 0.5;
        } else {
          targetX = playerPos.x + playerVel.x * leadSec * 0.5 - pRightX * 8;
          targetZ = playerPos.z + playerVel.z * leadSec * 0.5 - pRightZ * 8;
        }
      } else if (c.role === 2) {
        // Right flank / box-in front quarter
        if (dist < 34) {
          targetX = playerPos.x + pRightX * 2.6 + pFwdX * 1.6;
          targetZ = playerPos.z + pRightZ * 2.6 + pFwdZ * 1.6;
        } else {
          targetX = playerPos.x + playerVel.x * leadSec * 0.8 + pRightX * 8;
          targetZ = playerPos.z + playerVel.z * leadSec * 0.8 + pRightZ * 8;
        }
      } else {
        // Long-lead cutoff interceptor
        targetX = playerPos.x + playerVel.x * leadSec * 1.15;
        targetZ = playerPos.z + playerVel.z * leadSec * 1.15;
      }

      // If straight line to target inside city crosses a building, guide along avenue grid
      if (isInCityBounds(c.x, c.z) && dist > 22) {
        const midX = c.x + (targetX - c.x) * Math.min(0.5, 22 / dist);
        const midZ = c.z + (targetZ - c.z) * Math.min(0.5, 22 / dist);
        if (pointInsideColliders(midX, midZ, colliders, 2.0)) {
          const grid = sampleCityGrid(c.x, c.z);
          const pitch = CITY_CONFIG.BLOCK_PITCH;
          const nearAveX = Math.round(c.x / pitch) * pitch;
          const nearAveZ = Math.round(c.z / pitch) * pitch;
          if (grid.distToNearestRoadX <= grid.distToNearestRoadZ) {
            // Ride N/S avenue toward target Z
            targetX = nearAveX;
            targetZ = c.z + Math.sign(playerPos.z - c.z || -1) * 48;
          } else {
            // Ride E/W street toward target X
            targetX = c.x + Math.sign(playerPos.x - c.x || 1) * 48;
            targetZ = nearAveZ;
          }
        }
      }

      // Slow gently when pinning a nearly stopped player so we don't overshoot past them
      const playerSpeed = Math.hypot(playerVel.x, playerVel.z);
      if (dist < 14 && playerSpeed < 5) {
        desiredSpeed = Math.max(8, dist * 1.1);
      }
    } else {
      // Cooldown search patrol around last known sighting
      const angle = elapsedSec * 0.55 + c.role * 1.57;
      targetX = this.searchCenterX + Math.cos(angle) * 32;
      targetZ = this.searchCenterZ + Math.sin(angle) * 32;
      desiredSpeed = maxSpeed * 0.58;
    }

    // Keep bridge chases squarely on the Golden Bay Bridge roadway
    if (c.z < CITY_CONFIG.BRIDGE_START_Z + 12 && c.z > CITY_CONFIG.BRIDGE_END_Z - 12) {
      targetX = Math.max(-7.5, Math.min(7.5, targetX));
    }

    // 2. Compute desired steering with obstacle avoidance whiskers or reverse recovery
    if (c.reverseTimer > 0) {
      c.reverseTimer = Math.max(0, c.reverseTimer - dt);
      c.yaw = normalizeAngle(c.yaw + c.reverseSteerDir * 2.2 * dt);
      const targetRev = -9.5;
      c.speed += (targetRev - c.speed) * Math.min(1, dt * 6.5);
    } else {
      const desiredYaw = Math.atan2(-(targetX - c.x), -(targetZ - c.z));
      let steerDelta = normalizeAngle(desiredYaw - c.yaw);

      // Proactive 3-whisker building & water avoidance
      const isProbeBlocked = (yawOffset: number, distProbe: number): boolean => {
        const pyaw = c.yaw + yawOffset;
        const px = c.x - Math.sin(pyaw) * distProbe;
        const pz = c.z - Math.cos(pyaw) * distProbe;
        if (pointInsideColliders(px, pz, colliders, 1.8)) return true;
        if (sampleSurface(px, pz).waterSurfaceY !== null) return true;
        return false;
      };

      const centerBlocked = isProbeBlocked(0, 12) || isProbeBlocked(0, 6.5);
      const leftBlocked = isProbeBlocked(0.55, 11);
      const rightBlocked = isProbeBlocked(-0.55, 11);

      if (centerBlocked) {
        if (!leftBlocked && rightBlocked) {
          steerDelta = 1.15;
        } else if (leftBlocked && !rightBlocked) {
          steerDelta = -1.15;
        } else {
          steerDelta = steerDelta >= 0 ? 1.25 : -1.25;
        }
        desiredSpeed = Math.min(desiredSpeed, 16);
      } else if (leftBlocked && !rightBlocked) {
        steerDelta = Math.min(steerDelta, -0.45);
      } else if (rightBlocked && !leftBlocked) {
        steerDelta = Math.max(steerDelta, 0.45);
      }

      // Soft cruiser-to-cruiser separation so units fan out cleanly
      for (let j = 0; j < this.cruisers.length; j++) {
        const other = this.cruisers[j];
        if (other === c || !other.active) continue;
        const sdx = c.x - other.x;
        const sdz = c.z - other.z;
        const sd2 = sdx * sdx + sdz * sdz;
        if (sd2 < 6.5 * 6.5 && sd2 > 0.01) {
          const rightX = Math.cos(c.yaw);
          const rightZ = -Math.sin(c.yaw);
          const sideDot = sdx * rightX + sdz * rightZ;
          steerDelta += sideDot >= 0 ? -0.35 : 0.35;
        }
      }

      const maxTurnRate = 2.35; // rad/s arcade pursuit turn rate that rewards sharp cornering
      const turnStep = Math.max(
        -maxTurnRate * dt,
        Math.min(maxTurnRate * dt, steerDelta * 3.4 * dt)
      );
      c.yaw = normalizeAngle(c.yaw + turnStep);

      // Slow into sharp turns to avoid wide understeer into walls
      const turnFactor = Math.max(0.42, 1 - Math.abs(steerDelta) * 0.42);
      const effectiveTargetSpeed = desiredSpeed * turnFactor;
      const accelRate = effectiveTargetSpeed > c.speed ? 2.1 : 4.8;
      c.speed += (effectiveTargetSpeed - c.speed) * Math.min(1, dt * accelRate);
    }

    // 3. Integrate motion
    const fwdX = -Math.sin(c.yaw);
    const fwdZ = -Math.cos(c.yaw);
    c.vx = fwdX * c.speed;
    c.vz = fwdZ * c.speed;
    c.x += c.vx * dt;
    c.z += c.vz * dt;

    // 4. Solid building AABB collision pushout
    const cruiserRadius = 1.55;
    let hitBuilding = false;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (
        c.x > b.minX - cruiserRadius &&
        c.x < b.maxX + cruiserRadius &&
        c.z > b.minZ - cruiserRadius &&
        c.z < b.maxZ + cruiserRadius
      ) {
        hitBuilding = true;
        const penL = Math.abs(c.x - (b.minX - cruiserRadius));
        const penR = Math.abs(b.maxX + cruiserRadius - c.x);
        const penT = Math.abs(c.z - (b.minZ - cruiserRadius));
        const penB = Math.abs(b.maxZ + cruiserRadius - c.z);
        const minPen = Math.min(penL, penR, penT, penB);

        if (minPen === penL) c.x = b.minX - cruiserRadius;
        else if (minPen === penR) c.x = b.maxX + cruiserRadius;
        else if (minPen === penT) c.z = b.minZ - cruiserRadius;
        else c.z = b.maxZ + cruiserRadius;

        c.speed *= 0.45;
      }
    }

    // Hard cruiser-to-cruiser separation
    for (let j = 0; j < this.cruisers.length; j++) {
      const other = this.cruisers[j];
      if (other === c || !other.active) continue;
      const sdx = c.x - other.x;
      const sdz = c.z - other.z;
      const sd2 = sdx * sdx + sdz * sdz;
      const minSep = 3.4;
      if (sd2 < minSep * minSep && sd2 > 0.0001) {
        const sd = Math.sqrt(sd2);
        const push = (minSep - sd) * 0.5;
        c.x += (sdx / sd) * push;
        c.z += (sdz / sd) * push;
      }
    }

    // 5. Stuck detection & road-following recovery
    const movedDist = Math.hypot(c.x - prevX, c.z - prevZ);
    const actualSpeed = dt > 0.0001 ? movedDist / dt : c.speed;
    if (c.reverseTimer <= 0 && (hitBuilding || (desiredSpeed > 10 && actualSpeed < 2.2))) {
      c.stuckTimer += dt;
      if (c.stuckTimer > 0.8 && c.stuckTimer < 2.2) {
        c.reverseTimer = 0.65;
        c.reverseSteerDir = -c.reverseSteerDir;
      } else if (c.stuckTimer >= 2.2) {
        const roadPt = snapToNearestRoad(c.x, c.z);
        c.x = roadPt.x;
        c.z = roadPt.z;
        c.yaw = Math.atan2(-(playerPos.x - c.x), -(playerPos.z - c.z));
        c.speed = 14;
        c.stuckTimer = 0;
        c.reverseTimer = 0;
      }
    } else if (actualSpeed > 5.0) {
      c.stuckTimer = Math.max(0, c.stuckTimer - dt * 1.5);
    }

    // 6. Surface sampling & water guard
    let surf = sampleSurface(c.x, c.z);
    if (surf.waterSurfaceY !== null) {
      const dryRoad = snapToNearestRoad(c.x, c.z);
      c.x = dryRoad.x;
      c.z = dryRoad.z;
      surf = sampleSurface(c.x, c.z);
    }
    c.y = surf.height;

    const aheadY = sampleSurface(c.x + fwdX * 3.0, c.z + fwdZ * 3.0).height;
    c.pitch = Math.max(-0.35, Math.min(0.35, Math.atan2(aheadY - c.y, 3.0)));

    // 7. Player collision & PIT / ram impact
    let policeImpact = 0;
    const cdx = playerPos.x - c.x;
    const cdz = playerPos.z - c.z;
    const cdy = Math.abs(playerPos.y - (c.y + 0.8));
    const cdist2 = cdx * cdx + cdz * cdz;
    const minDist = 3.25;
    if (cdy < 2.6 && cdist2 < minDist * minDist && cdist2 > 0.0001) {
      const dist = Math.sqrt(cdist2);
      const nx = cdx / dist;
      const nz = cdz / dist;
      const push = minDist - dist;
      playerPos.x += nx * push * 0.55;
      playerPos.z += nz * push * 0.55;
      c.x -= nx * push * 0.45;
      c.z -= nz * push * 0.45;

      const relVx = playerVel.x - c.vx;
      const relVz = playerVel.z - c.vz;
      const relVn = relVx * nx + relVz * nz;
      if (relVn < 0) {
        policeImpact = Math.min(1, Math.abs(relVn) / 22);
        playerVel.x -= 0.55 * relVn * nx;
        playerVel.z -= 0.55 * relVn * nz;
        playerVel.multiplyScalar(0.95);
        c.speed *= 0.58;
      }
    }

    // 8. Sync visuals: transform, wheel spin & flashing red/blue roof lightbar
    c.wheelSpin += (c.speed / 0.37) * dt;
    for (let w = 0; w < c.visuals.wheels.length; w++) {
      c.visuals.wheels[w].rotation.x = -c.wheelSpin;
    }

    c.visuals.root.position.set(c.x, c.y, c.z);
    c.visuals.root.rotation.set(c.pitch, c.yaw, 0, 'YXZ');

    // Strobe pattern: crisp alternating double-flash red / double-flash blue
    const strobeTick = (((elapsedSec * 7.2 + c.flashPhase) % 2) + 2) % 2;
    const isRedPhase = strobeTick < 1;
    const subPulse = strobeTick % 1 < 0.38 || (strobeTick % 1 > 0.52 && strobeTick % 1 < 0.88);
    const activeEmissive = (2.6 + nightFactor * 3.0) * (subPulse ? 1 : 0.2);
    const idleEmissive = 0.25;

    c.visuals.redLensMat.emissiveIntensity = isRedPhase ? activeEmissive : idleEmissive;
    c.visuals.blueLensMat.emissiveIntensity = isRedPhase ? idleEmissive : activeEmissive;

    const distToPlayer = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
    if (distToPlayer < 145 && subPulse) {
      c.visuals.flashLight.color.copy(isRedPhase ? this.redColor : this.blueColor);
      const distFade = Math.max(0, 1 - distToPlayer / 145);
      c.visuals.flashLight.intensity = (2.2 + nightFactor * 5.2) * distFade;
    } else {
      c.visuals.flashLight.intensity = 0;
    }

    return policeImpact;
  }
}
