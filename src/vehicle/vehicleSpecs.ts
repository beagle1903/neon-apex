export type VehicleId = 'sports' | 'suv' | 'truck' | 'bus';

export const VEHICLE_IDS: readonly VehicleId[] = ['sports', 'suv', 'truck', 'bus'];

export interface VehicleHandlingSpec {
  maxSpeed: number;
  boostMaxSpeed: number;
  offroadMaxSpeed: number;
  waterMaxSpeed: number;
  accel: number;
  boostAccel: number;
  brakeDecel: number;
  reverseAccel: number;
  reverseMaxSpeed: number;
  lateralGrip: number;
  handbrakeGrip: number;
  yawRateScale: number;
  driftYawBoost: number;
  steerMaxLowSpeed: number;
  steerMinHighSpeed: number;
  steerSpeed: number;
  springK: number;
  damperC: number;
  bodyRollScale: number;
  accelPitchScale: number;
  boostPitchScale: number;
  brakePitchScale: number;
}

export interface VehicleCameraSpec {
  chaseDist: number;
  chaseHeight: number;
  chaseLookAhead: number;
  chaseLookY: number;
  farDist: number;
  farHeight: number;
  hoodForward: number;
  hoodHeight: number;
  hoodLookY: number;
  showcaseRadius: number;
  showcaseHeight: number;
  showcaseLookY: number;
  occlusionAnchorY: number;
}

export interface VehicleVfxSpec {
  hoodSmokeForward: number;
  hoodSmokeY: number;
  exhaustBack: number;
  exhaustY: number;
  sparkY: number;
}

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  shortLabel: string;
  description: string;
  rideHeight: number;
  suspensionTravel: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelTrackHalf: number;
  physicsTrackHalf: number;
  frontAxleZ: number;
  rearAxleZ: number;
  wheelBaseY: number;
  wheelTravelY: number;
  collisionRadius: number;
  /** Longitudinal local-Z offsets (negative = front, positive = rear) of collision circles of radius `collisionRadius`. */
  collisionCircleOffsets: readonly number[];
  heightHalf: number;
  handling: VehicleHandlingSpec;
  camera: VehicleCameraSpec;
  vfx: VehicleVfxSpec;
}

export const VEHICLE_SPECS: Readonly<Record<VehicleId, VehicleSpec>> = Object.freeze({
  sports: {
    id: 'sports',
    name: 'Apex GT3',
    shortLabel: 'GT3',
    description: 'Low-slung widebody twin-turbo GT3 coupe',
    rideHeight: 0.72,
    suspensionTravel: 0.42,
    wheelRadius: 0.4,
    wheelWidth: 0.34,
    wheelTrackHalf: 0.99,
    physicsTrackHalf: 0.92,
    frontAxleZ: -1.35,
    rearAxleZ: 1.35,
    wheelBaseY: -0.44,
    wheelTravelY: 0.28,
    collisionRadius: 1.65,
    collisionCircleOffsets: [0],
    heightHalf: 1.3,
    handling: {
      maxSpeed: 50,
      boostMaxSpeed: 68,
      offroadMaxSpeed: 38,
      waterMaxSpeed: 14,
      accel: 29,
      boostAccel: 48,
      brakeDecel: 44,
      reverseAccel: 17,
      reverseMaxSpeed: 17,
      lateralGrip: 8.5,
      handbrakeGrip: 1.65,
      yawRateScale: 4.35,
      driftYawBoost: 1.55,
      steerMaxLowSpeed: 0.5,
      steerMinHighSpeed: 0.17,
      steerSpeed: 11.5,
      springK: 52,
      damperC: 11.5,
      bodyRollScale: 0.14,
      accelPitchScale: 0.032,
      boostPitchScale: 0.065,
      brakePitchScale: 0.045,
    },
    camera: {
      chaseDist: 8.2,
      chaseHeight: 3.35,
      chaseLookAhead: 6.5,
      chaseLookY: 1.05,
      farDist: 12.5,
      farHeight: 5.2,
      hoodForward: 0.35,
      hoodHeight: 1.25,
      hoodLookY: 0.85,
      showcaseRadius: 5.4,
      showcaseHeight: 1.55,
      showcaseLookY: 0.35,
      occlusionAnchorY: 1.35,
    },
    vfx: {
      hoodSmokeForward: 1.15,
      hoodSmokeY: 0.72,
      exhaustBack: 2.2,
      exhaustY: -0.05,
      sparkY: 0.15,
    },
  },
  suv: {
    id: 'suv',
    name: 'Curved SUV',
    shortLabel: 'SUV',
    description: 'Sculpted aero crossover SUV with all-terrain poise',
    rideHeight: 0.88,
    suspensionTravel: 0.5,
    wheelRadius: 0.48,
    wheelWidth: 0.35,
    wheelTrackHalf: 1.05,
    physicsTrackHalf: 0.98,
    frontAxleZ: -1.52,
    rearAxleZ: 1.52,
    wheelBaseY: -0.58,
    wheelTravelY: 0.3,
    collisionRadius: 1.25,
    collisionCircleOffsets: [-1.1, 1.1],
    heightHalf: 1.55,
    handling: {
      maxSpeed: 46,
      boostMaxSpeed: 62,
      offroadMaxSpeed: 42,
      waterMaxSpeed: 16,
      accel: 26,
      boostAccel: 43,
      brakeDecel: 40,
      reverseAccel: 16,
      reverseMaxSpeed: 16,
      lateralGrip: 7.9,
      handbrakeGrip: 1.75,
      yawRateScale: 3.95,
      driftYawBoost: 1.45,
      steerMaxLowSpeed: 0.48,
      steerMinHighSpeed: 0.16,
      steerSpeed: 10.5,
      springK: 46,
      damperC: 10.5,
      bodyRollScale: 0.18,
      accelPitchScale: 0.038,
      boostPitchScale: 0.072,
      brakePitchScale: 0.052,
    },
    camera: {
      chaseDist: 9.4,
      chaseHeight: 4.15,
      chaseLookAhead: 6.8,
      chaseLookY: 1.38,
      farDist: 13.8,
      farHeight: 6.0,
      hoodForward: 0.48,
      hoodHeight: 1.58,
      hoodLookY: 1.15,
      showcaseRadius: 6.2,
      showcaseHeight: 1.9,
      showcaseLookY: 0.58,
      occlusionAnchorY: 1.7,
    },
    vfx: {
      hoodSmokeForward: 1.45,
      hoodSmokeY: 0.95,
      exhaustBack: 2.48,
      exhaustY: -0.08,
      sparkY: 0.24,
    },
  },
  truck: {
    id: 'truck',
    name: 'Heavy Truck',
    shortLabel: 'TRUCK',
    description: 'High-clearance crew-cab utility truck with cargo bed',
    rideHeight: 1.06,
    suspensionTravel: 0.58,
    wheelRadius: 0.56,
    wheelWidth: 0.4,
    wheelTrackHalf: 1.15,
    physicsTrackHalf: 1.08,
    frontAxleZ: -1.78,
    rearAxleZ: 1.78,
    wheelBaseY: -0.68,
    wheelTravelY: 0.34,
    collisionRadius: 1.32,
    collisionCircleOffsets: [-1.5, 0, 1.55],
    heightHalf: 1.9,
    handling: {
      maxSpeed: 42,
      boostMaxSpeed: 57,
      offroadMaxSpeed: 40,
      waterMaxSpeed: 17,
      accel: 24,
      boostAccel: 40,
      brakeDecel: 36,
      reverseAccel: 15,
      reverseMaxSpeed: 15,
      lateralGrip: 7.2,
      handbrakeGrip: 1.8,
      yawRateScale: 3.55,
      driftYawBoost: 1.4,
      steerMaxLowSpeed: 0.46,
      steerMinHighSpeed: 0.15,
      steerSpeed: 9.6,
      springK: 42,
      damperC: 9.8,
      bodyRollScale: 0.21,
      accelPitchScale: 0.044,
      boostPitchScale: 0.08,
      brakePitchScale: 0.06,
    },
    camera: {
      chaseDist: 11.0,
      chaseHeight: 4.95,
      chaseLookAhead: 7.6,
      chaseLookY: 1.72,
      farDist: 15.8,
      farHeight: 7.0,
      hoodForward: 0.6,
      hoodHeight: 1.92,
      hoodLookY: 1.5,
      showcaseRadius: 7.2,
      showcaseHeight: 2.25,
      showcaseLookY: 0.78,
      occlusionAnchorY: 2.0,
    },
    vfx: {
      hoodSmokeForward: 1.85,
      hoodSmokeY: 1.08,
      exhaustBack: 2.98,
      exhaustY: -0.14,
      sparkY: 0.35,
    },
  },
  bus: {
    id: 'bus',
    name: 'Metro Bus',
    shortLabel: 'BUS',
    description: 'Long-wheelbase city transit liner with panoramic windows',
    rideHeight: 0.92,
    suspensionTravel: 0.4,
    wheelRadius: 0.54,
    wheelWidth: 0.36,
    wheelTrackHalf: 1.24,
    physicsTrackHalf: 1.16,
    frontAxleZ: -2.85,
    rearAxleZ: 2.65,
    wheelBaseY: -0.56,
    wheelTravelY: 0.24,
    collisionRadius: 1.4,
    collisionCircleOffsets: [-3.25, -1.65, 0, 1.65, 3.3],
    heightHalf: 2.55,
    handling: {
      maxSpeed: 36,
      boostMaxSpeed: 50,
      offroadMaxSpeed: 26,
      waterMaxSpeed: 12,
      accel: 19,
      boostAccel: 34,
      brakeDecel: 30,
      reverseAccel: 13,
      reverseMaxSpeed: 13,
      lateralGrip: 6.4,
      handbrakeGrip: 1.85,
      yawRateScale: 2.85,
      driftYawBoost: 1.35,
      steerMaxLowSpeed: 0.44,
      steerMinHighSpeed: 0.14,
      steerSpeed: 8.4,
      springK: 44,
      damperC: 11.0,
      bodyRollScale: 0.2,
      accelPitchScale: 0.036,
      boostPitchScale: 0.065,
      brakePitchScale: 0.055,
    },
    camera: {
      chaseDist: 14.6,
      chaseHeight: 6.6,
      chaseLookAhead: 9.8,
      chaseLookY: 2.15,
      farDist: 19.8,
      farHeight: 8.8,
      hoodForward: 3.9,
      hoodHeight: 1.85,
      hoodLookY: 1.6,
      showcaseRadius: 9.8,
      showcaseHeight: 3.0,
      showcaseLookY: 1.18,
      occlusionAnchorY: 2.5,
    },
    vfx: {
      hoodSmokeForward: -3.7,
      hoodSmokeY: 1.25,
      exhaustBack: 4.8,
      exhaustY: -0.18,
      sparkY: 0.48,
    },
  },
});

export function isVehicleId(value: unknown): value is VehicleId {
  return typeof value === 'string' && (VEHICLE_IDS as readonly string[]).includes(value);
}

export function getVehicleSpec(id: VehicleId): VehicleSpec {
  return VEHICLE_SPECS[id];
}

export function getNextVehicleId(current: VehicleId): VehicleId {
  const idx = VEHICLE_IDS.indexOf(current);
  return VEHICLE_IDS[(idx + 1) % VEHICLE_IDS.length];
}
