import * as THREE from 'three';
import {
  type SurfaceType,
  VISTA_COLLIDERS,
  getCanyonRoadCenterZ,
  getCanyonRoadYaw,
  getRoadCenterX,
  getRoadYaw,
  getVistaRadiusAtY,
  isOnCanyonHighwayCorridor,
  sampleSurface,
} from '../world/worldData';
import {
  CITY_CONFIG,
  LANDMARK_CYLINDER_COLLIDERS,
  getNearbyBuildingColliders,
  isInCityBounds,
} from '../world/cityData';
import type { PropCollider, PropKind } from '../world/chunkManager';
import { type VehicleId, type VehicleSpec, getVehicleSpec } from './vehicleSpecs';

export interface CarControls {
  throttle: number; // -1..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  boost: boolean;
}

export interface WeatherGripInput {
  wetness: number; // 0..1
  snowFactor: number; // 0..1
}

export interface WheelState {
  localOffset: THREE.Vector3;
  worldPos: THREE.Vector3;
  compression: number; // 0..1
  grounded: boolean;
  surface: SurfaceType;
  isFront: boolean;
}

export interface CarEvents {
  landedImpact: number;
  wallImpact: number;
  propImpact: number;
  propKind: PropKind | null;
  propDamageMultiplier: number;
  airTimeScored: number;
  driftScoreBanked: number;
  submergedTriggered: boolean;
}

export class CarPhysics {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();

  yaw = 0;
  pitch = 0;
  roll = 0;
  private yawRate = 0;

  steerAngle = 0;
  wheelSpin = 0;
  speedKmh = 0;
  forwardSpeed = 0;
  lateralSpeed = 0;
  rpm = 0.18;
  gear = '1';

  boost = 100;
  damage = 0; // 0..100 percentage
  isWrecked = false;
  isSubmerged = false;
  submergedTimer = 0;
  submergedWaterY: number = CITY_CONFIG.WATER_Y;
  private damageCooldown = 0;
  isBoosting = false;
  isBraking = false;
  isDrifting = false;
  driftIntensity = 0;
  currentDriftScore = 0;
  totalScore = 0;

  vehicleId: VehicleId = 'sports';
  spec: VehicleSpec = getVehicleSpec('sports');

  groundedCount = 4;
  airTime = 0;
  surface: SurfaceType = 'road';

  readonly wheels: WheelState[] = [
    {
      localOffset: new THREE.Vector3(-0.92, 0, -1.35),
      worldPos: new THREE.Vector3(),
      compression: 0.4,
      grounded: true,
      surface: 'road',
      isFront: true,
    },
    {
      localOffset: new THREE.Vector3(0.92, 0, -1.35),
      worldPos: new THREE.Vector3(),
      compression: 0.4,
      grounded: true,
      surface: 'road',
      isFront: true,
    },
    {
      localOffset: new THREE.Vector3(-0.92, 0, 1.35),
      worldPos: new THREE.Vector3(),
      compression: 0.4,
      grounded: true,
      surface: 'road',
      isFront: false,
    },
    {
      localOffset: new THREE.Vector3(0.92, 0, 1.35),
      worldPos: new THREE.Vector3(),
      compression: 0.4,
      grounded: true,
      surface: 'road',
      isFront: false,
    },
  ];

  private rideHeight = 0.72;
  private suspensionTravel = 0.42;
  private wheelbase = 2.7;
  private trackWidth = 1.84;
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private visualPitch = 0;
  private visualRoll = 0;

  constructor(initialVehicle: VehicleId = 'sports') {
    this.applyVehicleSpec(initialVehicle);
    // Spawn on Downtown City Circuit Start/Finish straight facing the skyscrapers & Apex Spire
    this.teleportTo(0, 18, 0);
  }

  private applyVehicleSpec(id: VehicleId): void {
    const spec = getVehicleSpec(id);
    this.vehicleId = id;
    this.spec = spec;
    this.rideHeight = spec.rideHeight;
    this.suspensionTravel = spec.suspensionTravel;
    this.wheelbase = Math.max(0.5, spec.rearAxleZ - spec.frontAxleZ);
    this.trackWidth = Math.max(0.5, spec.physicsTrackHalf * 2);

    this.wheels[0].localOffset.set(-spec.physicsTrackHalf, 0, spec.frontAxleZ);
    this.wheels[1].localOffset.set(spec.physicsTrackHalf, 0, spec.frontAxleZ);
    this.wheels[2].localOffset.set(-spec.physicsTrackHalf, 0, spec.rearAxleZ);
    this.wheels[3].localOffset.set(spec.physicsTrackHalf, 0, spec.rearAxleZ);
  }

  setVehicle(id: VehicleId): void {
    if (this.vehicleId === id) return;
    this.applyVehicleSpec(id);
    if (!this.isSubmerged && this.groundedCount > 0) {
      const sy = sampleSurface(this.position.x, this.position.z).height;
      this.position.y = sy + this.rideHeight;
      if (this.velocity.y < 0) {
        this.velocity.y = 0;
      }
    }
    this.updateWheelWorldPositions();
  }

  getRideHeight(): number {
    return this.rideHeight;
  }

  teleportTo(x: number, z: number, yaw = 0): void {
    const sy = sampleSurface(x, z).height;
    this.position.set(x, sy + this.rideHeight + 0.15, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.roll = 0;
    this.visualPitch = 0;
    this.visualRoll = 0;
    this.yawRate = 0;
    this.steerAngle = 0;
    this.airTime = 0;
    this.currentDriftScore = 0;
    this.damage = 0;
    this.isWrecked = false;
    this.isSubmerged = false;
    this.submergedTimer = 0;
    this.submergedWaterY = CITY_CONFIG.WATER_Y;
    this.damageCooldown = 0.5;
    this.boost = 100;
    this.updateQuaternion();
    this.updateWheelWorldPositions();
  }

  applyImpactDamage(intensity: number, multiplier = 1): number {
    if (this.isWrecked || this.damageCooldown > 0 || intensity < 0.08) return 0;
    const raw = Math.round((5 + intensity * 38) * multiplier);
    const added = Math.max(4, Math.min(55, raw));
    this.damage = Math.min(100, this.damage + added);
    this.damageCooldown = 0.34;
    if (this.damage >= 100) {
      this.isWrecked = true;
      this.velocity.multiplyScalar(0.25);
    }
    return added;
  }

  resetToRoad(): void {
    const x = this.position.x;
    const z = this.position.z;

    const isDry = (cx: number, cz: number): boolean => sampleSurface(cx, cz).waterSurfaceY === null;

    const nearestParkPerimeter = (): { x: number; z: number; yaw: number } => {
      const clampedX = Math.max(-80, Math.min(80, x));
      const clampedZ = Math.max(80, Math.min(240, z));
      const candidates = [
        { x: -80, z: clampedZ, yaw: 0 },
        { x: 80, z: clampedZ, yaw: Math.PI },
        { x: clampedX, z: 80, yaw: -Math.PI / 2 },
        { x: clampedX, z: 240, yaw: Math.PI / 2 },
      ];
      let best = candidates[0];
      let bestD2 = Infinity;
      for (const c of candidates) {
        const d2 = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = c;
        }
      }
      return best;
    };

    const inPark = (cx: number, cz: number): boolean => cx > -76 && cx < 76 && cz > 84 && cz < 236;

    // 1. Inside Central Park -> always recover to nearest dry perimeter boulevard
    if (inPark(x, z)) {
      const p = nearestParkPerimeter();
      this.teleportTo(p.x, p.z, p.yaw);
      return;
    }

    // 2. Inside City Bounds -> nearest dry city avenue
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
      let candX: number;
      let candZ: number;
      let candYaw: number;
      if (Math.abs(x - nearX) <= Math.abs(z - nearZ)) {
        candX = nearX;
        candZ = Math.max(CITY_CONFIG.MIN_Z, Math.min(CITY_CONFIG.MAX_Z, z));
        candYaw = 0;
      } else {
        candX = Math.max(CITY_CONFIG.MIN_X, Math.min(CITY_CONFIG.MAX_X, x));
        candZ = nearZ;
        candYaw = -Math.PI / 2;
      }
      if (inPark(candX, candZ) || !isDry(candX, candZ)) {
        const p = nearestParkPerimeter();
        this.teleportTo(p.x, p.z, p.yaw);
        return;
      }
      this.teleportTo(candX, candZ, candYaw);
      return;
    }

    // 3. Coastal Bay / Bridge corridor -> pick nearest dry road among Harbor Ave, Bridge Deck, or Alpine landing
    const bayCandidates = [
      {
        x: Math.max(CITY_CONFIG.MIN_X, Math.min(CITY_CONFIG.MAX_X, x)),
        z: CITY_CONFIG.MIN_Z,
        yaw: -Math.PI / 2,
      },
      {
        x: CITY_CONFIG.BRIDGE_X,
        z: Math.max(CITY_CONFIG.BRIDGE_END_Z + 12, Math.min(CITY_CONFIG.BRIDGE_START_Z - 12, z)),
        yaw: 0,
      },
      {
        x: getRoadCenterX(CITY_CONFIG.BRIDGE_END_Z - 24),
        z: CITY_CONFIG.BRIDGE_END_Z - 24,
        yaw: getRoadYaw(CITY_CONFIG.BRIDGE_END_Z - 24),
      },
    ];

    if (z < CITY_CONFIG.MIN_Z && z > CITY_CONFIG.BRIDGE_END_Z - 20) {
      let best = bayCandidates[0];
      let bestD2 = Infinity;
      for (const c of bayCandidates) {
        if (!isDry(c.x, c.z)) continue;
        const d2 = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = c;
        }
      }
      this.teleportTo(best.x, best.z, best.yaw);
      return;
    }

    // 4. Wilderness highways -> nearest dry highway centerline (Canyon E-W or Alpine/South N-S)
    if (isOnCanyonHighwayCorridor(x, z)) {
      const cz = getCanyonRoadCenterZ(x);
      if (isDry(x, cz)) {
        this.teleportTo(x, cz, getCanyonRoadYaw(x, -1));
        return;
      }
    }

    const rx = getRoadCenterX(z);
    if (isDry(rx, z)) {
      this.teleportTo(rx, z, getRoadYaw(z));
      return;
    }

    let fallback = bayCandidates[0];
    let bestD2 = Infinity;
    for (const c of bayCandidates) {
      if (!isDry(c.x, c.z)) continue;
      const d2 = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
      if (d2 < bestD2) {
        bestD2 = d2;
        fallback = c;
      }
    }
    this.teleportTo(fallback.x, fallback.z, fallback.yaw);
  }

  getForward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  getRight(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  update(
    dt: number,
    controls: CarControls,
    propColliders: readonly PropCollider[] = [],
    weather?: WeatherGripInput
  ): CarEvents {
    const events: CarEvents = {
      landedImpact: 0,
      wallImpact: 0,
      propImpact: 0,
      propKind: null,
      propDamageMultiplier: 1,
      airTimeScored: 0,
      driftScoreBanked: 0,
      submergedTriggered: false,
    };

    if (this.damageCooldown > 0) {
      this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    }

    // Water hazard detection (Coastal Bay sea & Central Park pond)
    const centerSample = sampleSurface(this.position.x, this.position.z);
    if (
      !this.isSubmerged &&
      centerSample.waterSurfaceY !== null &&
      centerSample.waterSurfaceY - centerSample.height > 0.35 &&
      this.position.y <= centerSample.waterSurfaceY + 0.45
    ) {
      this.isSubmerged = true;
      this.submergedTimer = 0;
      this.submergedWaterY = centerSample.waterSurfaceY;
      this.currentDriftScore = 0;
      this.isDrifting = false;
      this.driftIntensity = 0;
      this.isBoosting = false;
      this.isBraking = false;
      this.surface = 'water';
      events.submergedTriggered = true;
    }

    // Sinking animation: cut controls, apply heavy water drag, sink smoothly below water plane
    if (this.isSubmerged) {
      this.submergedTimer += dt;
      this.surface = 'water';
      this.groundedCount = 0;
      this.airTime = 0;
      this.isDrifting = false;
      this.driftIntensity = 0;
      this.currentDriftScore = 0;
      this.isBoosting = false;
      this.isBraking = false;

      const waterDrag = Math.exp(-3.6 * dt);
      this.velocity.x *= waterDrag;
      this.velocity.z *= waterDrag;
      this.yawRate *= Math.exp(-4.5 * dt);
      this.yaw += this.yawRate * dt;

      const seabedY = centerSample.height;
      const sinkFloorY = Math.max(seabedY + 0.45, this.submergedWaterY - 2.9);
      const targetSinkVy = this.position.y > sinkFloorY ? -1.65 : 0;
      this.velocity.y += (targetSinkVy - this.velocity.y) * Math.min(1, dt * 4.5);

      this.position.x += this.velocity.x * dt;
      this.position.y += this.velocity.y * dt;
      this.position.z += this.velocity.z * dt;

      if (this.position.y < sinkFloorY) {
        this.position.y = sinkFloorY;
        this.velocity.y = 0;
      }

      const submergedCol = this.resolveCollisions(propColliders);
      events.wallImpact = submergedCol.wallImpact;

      // Nose-heavy pitch & gentle roll bobbing while sinking
      const sinkRatio = Math.min(1, this.submergedTimer / 1.35);
      const targetPitch = -0.34 * sinkRatio;
      const targetRoll = Math.sin(this.submergedTimer * 3.8) * 0.13;
      this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 3.5);
      this.roll += (targetRoll - this.roll) * Math.min(1, dt * 4.5);
      this.visualPitch *= Math.exp(-5 * dt);
      this.visualRoll *= Math.exp(-5 * dt);

      this.updateQuaternion();
      this.updateWheelWorldPositions();

      this.speedKmh = Math.hypot(this.velocity.x, this.velocity.z) * 3.6;
      this.forwardSpeed = this.speedKmh / 3.6;
      this.lateralSpeed = 0;
      this.rpm += (0.12 - this.rpm) * Math.min(1, dt * 6);
      this.gear = 'N';
      return events;
    }

    // If totaled (100% damage), cut controls while the car coasts to a smoking halt before reset
    const activeControls: CarControls = this.isWrecked
      ? { throttle: 0, steer: 0, handbrake: true, boost: false }
      : controls;

    const forward = this.getForward(this.tmpForward);
    const right = this.getRight(this.tmpRight);

    // 1. Sample ground height under all 4 wheels
    let groundedCount = 0;
    const wheelGroundY = [0, 0, 0, 0];
    let avgGroundY = 0;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const wx = this.position.x + w.localOffset.x * cosY + w.localOffset.z * sinY;
      const wz = this.position.z - w.localOffset.x * sinY + w.localOffset.z * cosY;
      const sample = sampleSurface(wx, wz);
      wheelGroundY[i] = sample.height;
      avgGroundY += sample.height;
      w.surface = sample.surface;

      const wheelMountY = this.position.y - 0.15;
      const distToGround = wheelMountY - sample.height;
      const maxReach = this.rideHeight + this.suspensionTravel * 0.6;

      if (distToGround <= maxReach) {
        w.grounded = true;
        groundedCount++;
        const target = this.rideHeight;
        w.compression = Math.max(
          0,
          Math.min(1, (target - distToGround + 0.15) / this.suspensionTravel)
        );
      } else {
        w.grounded = false;
        w.compression = 0;
      }

      const wheelCenterH = this.spec.wheelRadius * 0.85;
      w.worldPos.set(
        wx,
        w.grounded
          ? sample.height + wheelCenterH
          : this.position.y - this.rideHeight + wheelCenterH,
        wz
      );
    }

    avgGroundY *= 0.25;
    const wasAirborne = this.groundedCount === 0;
    this.groundedCount = groundedCount;
    this.surface = this.wheels[2].surface;
    const h = this.spec.handling;

    // 2. Vertical suspension spring-damper or gravity
    const targetY = avgGroundY + this.rideHeight;
    const heightError = targetY - this.position.y;

    if (groundedCount > 0 && this.position.y <= targetY + 0.48) {
      if (wasAirborne && this.airTime > 0.35) {
        events.landedImpact = Math.min(1, Math.abs(this.velocity.y) / 14);
        if (this.airTime > 0.55) {
          events.airTimeScored = this.airTime;
          this.totalScore += Math.round(this.airTime * 150);
          this.boost = Math.min(100, this.boost + Math.min(30, this.airTime * 18));
        }
      }
      this.airTime = 0;

      const ay = heightError * h.springK - this.velocity.y * h.damperC;
      this.velocity.y += ay * dt;
      this.position.y += this.velocity.y * dt;

      const minY = avgGroundY + this.rideHeight - 0.26;
      if (this.position.y < minY) {
        this.position.y = minY;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
    } else {
      this.airTime += dt;
      this.velocity.y -= 26 * dt;
      this.position.y += this.velocity.y * dt;

      if (this.position.y < targetY - 0.15) {
        this.position.y = targetY - 0.15;
        if (this.velocity.y < 0) {
          events.landedImpact = Math.min(1, Math.abs(this.velocity.y) / 14);
          this.velocity.y = 0;
        }
      }
    }

    // 3. Decompose horizontal velocity
    let vForward = this.velocity.x * forward.x + this.velocity.z * forward.z;
    let vLateral = this.velocity.x * right.x + this.velocity.z * right.z;

    // 4. Boost management
    this.isBoosting = activeControls.boost && this.boost > 2 && activeControls.throttle >= 0;
    if (this.isBoosting) {
      this.boost = Math.max(0, this.boost - 26 * dt);
    } else {
      const regen = this.isDrifting ? 15 : 5.0;
      this.boost = Math.min(100, this.boost + regen * dt);
    }

    // 5. Speed-sensitive steering
    const speedAbs = Math.abs(vForward);
    const speedFactor = 1 / (1 + speedAbs * 0.02);
    const targetSteer =
      activeControls.steer * (h.steerMaxLowSpeed * speedFactor + h.steerMinHighSpeed);
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * h.steerSpeed);

    // 6. Traction, acceleration, braking, and drift (with weather wet/snow grip modifiers)
    const onOffroad =
      this.surface === 'grass' || this.surface === 'sand' || this.surface === 'rock';
    const inWater = this.surface === 'water';
    const wetness = Math.max(0, Math.min(1, weather?.wetness ?? 0));
    const snowFactor = Math.max(0, Math.min(1, weather?.snowFactor ?? 0));

    const weatherGripMult = inWater ? 1.0 : Math.max(0.56, 1 - wetness * 0.28 - snowFactor * 0.36);
    const weatherBrakeMult = inWater ? 1.0 : Math.max(0.54, 1 - wetness * 0.32 - snowFactor * 0.42);
    const weatherAccelMult = inWater ? 1.0 : Math.max(0.76, 1 - wetness * 0.12 - snowFactor * 0.2);
    const weatherSlipBoost = inWater ? 0 : Math.min(1, wetness * 0.55 + snowFactor * 0.85);
    const gripScale = (inWater ? 0.45 : onOffroad ? 0.74 : 1.0) * weatherGripMult;

    this.isBraking =
      (activeControls.throttle < -0.1 && vForward > 2) ||
      (activeControls.throttle > 0.1 && vForward < -2) ||
      activeControls.handbrake;

    if (groundedCount > 0) {
      const frontAvgY = (wheelGroundY[0] + wheelGroundY[1]) * 0.5;
      const rearAvgY = (wheelGroundY[2] + wheelGroundY[3]) * 0.5;
      const slopeSin = Math.max(-0.55, Math.min(0.55, (frontAvgY - rearAvgY) / this.wheelbase));
      vForward -= slopeSin * 18 * dt;

      // Subtle engine performance loss above 75% damage
      const healthFactor = this.damage > 75 ? 0.88 : 1.0;
      const maxSpeed =
        (this.isBoosting
          ? h.boostMaxSpeed
          : inWater
            ? h.waterMaxSpeed
            : onOffroad
              ? h.offroadMaxSpeed
              : h.maxSpeed) * healthFactor;
      const accel = (this.isBoosting ? h.boostAccel : h.accel) * healthFactor * weatherAccelMult;

      if (activeControls.throttle > 0.05) {
        if (vForward < -1) {
          vForward += (h.brakeDecel + 2) * weatherBrakeMult * dt;
        } else {
          const powerCurve = Math.max(0.2, 1 - Math.max(0, vForward) / (maxSpeed * 1.15));
          vForward += activeControls.throttle * accel * powerCurve * dt;
        }
      } else if (activeControls.throttle < -0.05) {
        if (vForward > 1) {
          vForward -= h.brakeDecel * weatherBrakeMult * dt;
        } else {
          vForward += activeControls.throttle * h.reverseAccel * weatherAccelMult * dt;
          if (vForward < -h.reverseMaxSpeed) vForward = -h.reverseMaxSpeed;
        }
      } else {
        vForward *= Math.exp(-0.85 * dt);
      }

      if (activeControls.handbrake) {
        vForward *= Math.exp(-1.55 * weatherBrakeMult * dt);
      }

      const drag = inWater ? 0.08 : onOffroad ? 0.01 : 0.005;
      vForward -= vForward * Math.abs(vForward) * drag * dt;

      const dirSign = vForward >= -0.2 ? 1 : -1;
      const steerEffectiveness = Math.min(1, speedAbs / 5.2);
      const driftYawBoost = activeControls.handbrake ? h.driftYawBoost : 1.0;
      const targetYawRate =
        this.steerAngle * h.yawRateScale * steerEffectiveness * dirSign * driftYawBoost;
      // Keep yaw response progressive on wet/snowy roads to prevent highway spin-outs
      const yawResponse = 10 * (0.72 + 0.28 * weatherGripMult);
      this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, dt * yawResponse);
      this.yaw += this.yawRate * dt;

      const lateralGrip = (activeControls.handbrake ? h.handbrakeGrip : h.lateralGrip) * gripScale;
      if (activeControls.handbrake && Math.abs(activeControls.steer) > 0.1 && speedAbs > 10) {
        vLateral += -activeControls.steer * (9.5 + weatherSlipBoost * 2.4) * dt;
      } else if (
        weatherSlipBoost > 0.05 &&
        Math.abs(activeControls.steer) > 0.15 &&
        speedAbs > 14
      ) {
        // Livelier rear-end slip on wet/snowy curves while remaining stable at highway speeds
        const speedNorm = Math.min(1, (speedAbs - 12) / 22);
        vLateral += -activeControls.steer * 2.8 * weatherSlipBoost * speedNorm * dt;
      }
      vLateral *= Math.exp(-lateralGrip * dt);

      const newFwd = this.getForward(this.tmpForward);
      const newRight = this.getRight(this.tmpRight);
      this.velocity.x = newFwd.x * vForward + newRight.x * vLateral;
      this.velocity.z = newFwd.z * vForward + newRight.z * vLateral;

      const rampSlope = (frontAvgY - rearAvgY) / this.wheelbase;
      if (rampSlope > 0.14 && vForward > 12) {
        const launchVy = rampSlope * vForward * 0.92;
        if (launchVy > this.velocity.y) {
          this.velocity.y = launchVy;
        }
      }
    } else {
      this.yaw += activeControls.steer * 0.65 * dt;
      this.yawRate *= Math.exp(-2 * dt);
    }

    // 7. Integrate horizontal position & resolve solid building, bridge guardrail & prop collisions
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    const col = this.resolveCollisions(propColliders);
    events.wallImpact = col.wallImpact;
    events.propImpact = col.propImpact;
    events.propKind = col.propKind;
    events.propDamageMultiplier = col.propDamageMultiplier;

    // 8. Chassis pitch & roll from terrain + dynamic weight transfer
    const frontY = (wheelGroundY[0] + wheelGroundY[1]) * 0.5;
    const rearY = (wheelGroundY[2] + wheelGroundY[3]) * 0.5;
    const leftY = (wheelGroundY[0] + wheelGroundY[2]) * 0.5;
    const rightY = (wheelGroundY[1] + wheelGroundY[3]) * 0.5;

    const targetTerrainPitch =
      groundedCount > 0
        ? Math.atan2(frontY - rearY, this.wheelbase)
        : Math.max(-0.45, Math.min(0.45, this.velocity.y * 0.028));
    const targetTerrainRoll = groundedCount > 0 ? Math.atan2(leftY - rightY, this.trackWidth) : 0;

    const accelPitch =
      (this.isBoosting ? h.boostPitchScale : activeControls.throttle * h.accelPitchScale) -
      (this.isBraking ? h.brakePitchScale : 0);
    const turnRoll = -this.steerAngle * Math.min(1, speedAbs / 24) * h.bodyRollScale;

    this.pitch += (targetTerrainPitch - this.pitch) * Math.min(1, dt * 10);
    this.roll += (targetTerrainRoll - this.roll) * Math.min(1, dt * 10);
    this.visualPitch += (accelPitch - this.visualPitch) * Math.min(1, dt * 8);
    this.visualRoll += (turnRoll - this.visualRoll) * Math.min(1, dt * 8);

    this.updateQuaternion();
    this.updateWheelWorldPositions();

    // 9. Telemetry, gears, RPM, and drift scoring
    const finalFwd = this.getForward(this.tmpForward);
    const finalRight = this.getRight(this.tmpRight);
    this.forwardSpeed = this.velocity.x * finalFwd.x + this.velocity.z * finalFwd.z;
    this.lateralSpeed = this.velocity.x * finalRight.x + this.velocity.z * finalRight.z;
    this.speedKmh = Math.hypot(this.velocity.x, this.velocity.z) * 3.6;
    this.wheelSpin += (this.forwardSpeed / (this.spec.wheelRadius * 0.9)) * dt;

    const slip = Math.abs(this.lateralSpeed);
    const driftThreshold = 4.2 - weatherSlipBoost * 0.75;
    this.isDrifting = groundedCount >= 2 && slip > driftThreshold && this.speedKmh > 32 && !inWater;
    this.driftIntensity = this.isDrifting ? Math.min(1, (slip - (driftThreshold - 0.7)) / 11) : 0;

    if (this.isDrifting) {
      this.currentDriftScore += slip * dt * 18;
    } else if (this.currentDriftScore > 0) {
      if (this.currentDriftScore >= 25) {
        const banked = Math.round(this.currentDriftScore);
        this.totalScore += banked;
        events.driftScoreBanked = banked;
      }
      this.currentDriftScore = 0;
    }

    this.updateGearAndRpm();

    return events;
  }

  private resolveCollisions(propColliders: readonly PropCollider[]): {
    wallImpact: number;
    propImpact: number;
    propKind: PropKind | null;
    propDamageMultiplier: number;
  } {
    const carRadius = this.spec.collisionRadius;
    const circleOffsets = this.spec.collisionCircleOffsets;
    const heightHalf = this.spec.heightHalf;
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    let maxWallImpact = 0;
    let maxPropImpact = 0;
    let hitPropKind: PropKind | null = null;
    let hitPropMult = 1;

    // 1. Skyscraper & Landmark AABB collisions (orientation-aware multi-circle footprint)
    const colliders = getNearbyBuildingColliders(this.position.x, this.position.z);
    for (const box of colliders) {
      if (this.position.y > box.maxY) continue;

      for (let c = 0; c < circleOffsets.length; c++) {
        const oz = circleOffsets[c];
        const cx = this.position.x + oz * sinY;
        const cz = this.position.z + oz * cosY;

        const closestX = Math.max(box.minX, Math.min(cx, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(cz, box.maxZ));
        const dx = cx - closestX;
        const dz = cz - closestZ;
        const dist2 = dx * dx + dz * dz;

        if (dist2 < carRadius * carRadius) {
          let nx = 0;
          let nz = 0;
          let overlap = 0;

          if (dist2 > 0.0001) {
            const dist = Math.sqrt(dist2);
            nx = dx / dist;
            nz = dz / dist;
            overlap = carRadius - dist;
          } else {
            // Fallback if collision circle center penetrated inside box: push out nearest edge
            const penLeft = Math.abs(cx - box.minX);
            const penRight = Math.abs(box.maxX - cx);
            const penTop = Math.abs(cz - box.minZ);
            const penBot = Math.abs(box.maxZ - cz);
            const minPen = Math.min(penLeft, penRight, penTop, penBot);
            if (minPen === penLeft) {
              nx = -1;
              overlap = penLeft + carRadius;
            } else if (minPen === penRight) {
              nx = 1;
              overlap = penRight + carRadius;
            } else if (minPen === penTop) {
              nz = -1;
              overlap = penTop + carRadius;
            } else {
              nz = 1;
              overlap = penBot + carRadius;
            }
          }

          this.position.x += nx * overlap;
          this.position.z += nz * overlap;

          // Bounce / slide velocity along wall
          const vn = this.velocity.x * nx + this.velocity.z * nz;
          if (vn < 0) {
            const impact = Math.min(1, Math.abs(vn) / 24);
            if (impact > maxWallImpact) maxWallImpact = impact;

            const restitution = 0.25;
            this.velocity.x -= (1 + restitution) * vn * nx;
            this.velocity.z -= (1 + restitution) * vn * nz;
            // Tangential wall scrape friction
            this.velocity.x *= 0.86;
            this.velocity.z *= 0.86;
          }
        }
      }
    }

    // 1b. Cylindrical Urban & Harbor Landmark Colliders (Central Park Fountain, Coastal Lighthouse)
    for (let i = 0; i < LANDMARK_CYLINDER_COLLIDERS.length; i++) {
      const cyl = LANDMARK_CYLINDER_COLLIDERS[i];
      if (this.position.y - 0.5 > cyl.maxY || this.position.y + heightHalf < cyl.baseY) continue;

      const minDist = carRadius + cyl.radius;
      const minDist2 = minDist * minDist;

      for (let c = 0; c < circleOffsets.length; c++) {
        const oz = circleOffsets[c];
        const cx = this.position.x + oz * sinY;
        const cz = this.position.z + oz * cosY;
        const dx = cx - cyl.x;
        const dz = cz - cyl.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 >= minDist2) continue;

        let nx: number;
        let nz: number;
        let overlap: number;
        if (dist2 > 0.0001) {
          const dist = Math.sqrt(dist2);
          nx = dx / dist;
          nz = dz / dist;
          overlap = minDist - dist;
        } else {
          nx = 1;
          nz = 0;
          overlap = minDist;
        }

        this.position.x += nx * overlap;
        this.position.z += nz * overlap;

        const vn = this.velocity.x * nx + this.velocity.z * nz;
        if (vn < 0) {
          const impact = Math.min(1, Math.abs(vn) / 24);
          if (impact > maxWallImpact) maxWallImpact = impact;

          const restitution = 0.28;
          this.velocity.x -= (1 + restitution) * vn * nx;
          this.velocity.z -= (1 + restitution) * vn * nz;
          this.velocity.x *= 0.85;
          this.velocity.z *= 0.85;
        }
      }
    }

    // 1c. Solid Alpine Mountain Peak & Red-Rock Canyon Mesa Colliders
    for (let i = 0; i < VISTA_COLLIDERS.length; i++) {
      const vista = VISTA_COLLIDERS[i];
      if (this.position.y - 0.5 > vista.topY || this.position.y + heightHalf < vista.baseY)
        continue;

      const effRadius = getVistaRadiusAtY(vista, this.position.y);
      if (effRadius <= 0.1) continue;

      const minDist = carRadius + effRadius;
      const minDist2 = minDist * minDist;

      for (let c = 0; c < circleOffsets.length; c++) {
        const oz = circleOffsets[c];
        const cx = this.position.x + oz * sinY;
        const cz = this.position.z + oz * cosY;
        const dx = cx - vista.x;
        const dz = cz - vista.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 >= minDist2) continue;

        let nx: number;
        let nz: number;
        let overlap: number;
        if (dist2 > 0.0001) {
          const dist = Math.sqrt(dist2);
          nx = dx / dist;
          nz = dz / dist;
          overlap = minDist - dist;
        } else {
          nx = 1;
          nz = 0;
          overlap = minDist;
        }

        this.position.x += nx * overlap;
        this.position.z += nz * overlap;

        const vn = this.velocity.x * nx + this.velocity.z * nz;
        if (vn < 0) {
          const impact = Math.min(1, Math.abs(vn) / 22);
          const dmgMult = 1.35;
          const restitution = 0.3;
          this.velocity.x -= (1 + restitution) * vn * nx;
          this.velocity.z -= (1 + restitution) * vn * nz;
          this.velocity.x *= 0.82;
          this.velocity.z *= 0.82;

          if (impact * dmgMult > maxPropImpact * hitPropMult || hitPropKind === null) {
            maxPropImpact = impact;
            hitPropKind = 'rock';
            hitPropMult = dmgMult;
          }
        }
      }
    }

    // 2. Solid rural & park prop collisions (trees, boulders/rocks, cacti, sidewalk planters)
    for (let i = 0; i < propColliders.length; i++) {
      const prop = propColliders[i];
      if (this.position.y - 0.5 > prop.topY || this.position.y + heightHalf < prop.baseY) continue;

      const minDist = carRadius + prop.radius;
      const minDist2 = minDist * minDist;

      for (let c = 0; c < circleOffsets.length; c++) {
        const oz = circleOffsets[c];
        const cx = this.position.x + oz * sinY;
        const cz = this.position.z + oz * cosY;
        const dx = cx - prop.x;
        const dz = cz - prop.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 >= minDist2) continue;

        let nx: number;
        let nz: number;
        let overlap: number;
        if (dist2 > 0.0001) {
          const dist = Math.sqrt(dist2);
          nx = dx / dist;
          nz = dz / dist;
          overlap = minDist - dist;
        } else {
          nx = 1;
          nz = 0;
          overlap = minDist;
        }

        this.position.x += nx * overlap;
        this.position.z += nz * overlap;

        const vn = this.velocity.x * nx + this.velocity.z * nz;
        if (vn < 0) {
          const impact = Math.min(1, Math.abs(vn) / 22);
          const restitution = prop.kind === 'rock' ? 0.32 : prop.kind === 'tree' ? 0.22 : 0.14;
          const tangentialDrag = prop.kind === 'rock' ? 0.84 : prop.kind === 'tree' ? 0.8 : 0.9;
          const dmgMult = prop.kind === 'rock' ? 1.25 : prop.kind === 'tree' ? 1.0 : 0.55;

          this.velocity.x -= (1 + restitution) * vn * nx;
          this.velocity.z -= (1 + restitution) * vn * nz;
          this.velocity.x *= tangentialDrag;
          this.velocity.z *= tangentialDrag;

          if (impact * dmgMult > maxPropImpact * hitPropMult || hitPropKind === null) {
            maxPropImpact = impact;
            hitPropKind = prop.kind;
            hitPropMult = dmgMult;
          }
        }
      }
    }

    // 3. Golden Bay Suspension Bridge & continuous south/north approach safety guardrails
    if (
      this.position.z <= CITY_CONFIG.BRIDGE_START_Z + 9 &&
      this.position.z >= CITY_CONFIG.BRIDGE_END_Z - 12 &&
      Math.abs(this.position.x - CITY_CONFIG.BRIDGE_X) < CITY_CONFIG.BRIDGE_HALF_WIDTH + 3.2 &&
      this.position.y > CITY_CONFIG.WATER_Y + 3
    ) {
      const limit = CITY_CONFIG.BRIDGE_HALF_WIDTH - Math.max(1.5, carRadius * 0.9);
      for (let c = 0; c < circleOffsets.length; c++) {
        const cx = this.position.x + circleOffsets[c] * sinY;
        if (cx > limit) {
          this.position.x -= cx - limit;
          if (this.velocity.x > 0) {
            maxWallImpact = Math.max(maxWallImpact, Math.min(1, this.velocity.x / 20));
            this.velocity.x = -this.velocity.x * 0.3;
          }
        } else if (cx < -limit) {
          this.position.x += -limit - cx;
          if (this.velocity.x < 0) {
            maxWallImpact = Math.max(maxWallImpact, Math.min(1, -this.velocity.x / 20));
            this.velocity.x = -this.velocity.x * 0.3;
          }
        }
      }
    }

    return {
      wallImpact: maxWallImpact,
      propImpact: maxPropImpact,
      propKind: hitPropKind,
      propDamageMultiplier: hitPropMult,
    };
  }

  private updateGearAndRpm(): void {
    if (this.forwardSpeed < -0.6) {
      this.gear = 'R';
      this.rpm = Math.min(1, 0.25 + (Math.abs(this.forwardSpeed) / 16) * 0.7);
      return;
    }

    const kmh = this.speedKmh;
    const gearThresholds = [0, 40, 82, 126, 174, 255];
    let g = 1;
    for (let i = 1; i < gearThresholds.length; i++) {
      if (kmh >= gearThresholds[i]) {
        g = Math.min(5, i + 1);
      }
    }
    this.gear = String(g);
    const low = gearThresholds[g - 1];
    const high = gearThresholds[g];
    const ratio = Math.max(0, Math.min(1, (kmh - low) / (high - low)));
    this.rpm = Math.min(1, 0.2 + ratio * 0.78 + (this.isBoosting ? 0.12 : 0));
  }

  private updateQuaternion(): void {
    this.tmpEuler.set(this.pitch + this.visualPitch, this.yaw, this.roll + this.visualRoll, 'YXZ');
    this.quaternion.setFromEuler(this.tmpEuler);
  }

  private updateWheelWorldPositions(): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    for (const w of this.wheels) {
      const wx = this.position.x + w.localOffset.x * cosY + w.localOffset.z * sinY;
      const wz = this.position.z - w.localOffset.x * sinY + w.localOffset.z * cosY;
      w.worldPos.x = wx;
      w.worldPos.z = wz;
    }
  }
}
