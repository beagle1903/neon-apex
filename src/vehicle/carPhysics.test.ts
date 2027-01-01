import { describe, expect, it } from 'vitest';
import { CarPhysics } from './carPhysics';
import { VEHICLE_SPECS } from './vehicleSpecs';
import { CITY_CONFIG, LANDMARK_CYLINDER_COLLIDERS } from '../world/cityData';
import {
  POND_WATER_Y,
  VISTA_COLLIDERS,
  WORLD_CONFIG,
  getCanyonRoadCenterZ,
  getRoadCenterX,
  getVistaRadiusAtY,
  sampleSurface,
} from '../world/worldData';
import type { PropCollider } from '../world/chunkManager';

const IDLE_CONTROLS = { throttle: 0, steer: 0, handbrake: false, boost: false };

describe('CarPhysics — Water Hazard (#1)', () => {
  it('triggers submersion, cancels drift combo, and sinks in the Coastal Bay sea', () => {
    const car = new CarPhysics();
    car.position.set(200, CITY_CONFIG.WATER_Y + 0.1, -700);
    car.velocity.set(0, 0, -18);
    car.currentDriftScore = 420;

    const first = car.update(0.05, { throttle: 1, steer: 0.5, handbrake: false, boost: true });
    expect(first.submergedTriggered).toBe(true);
    expect(car.isSubmerged).toBe(true);
    expect(car.currentDriftScore).toBe(0);
    expect(car.isBoosting).toBe(false);

    const startY = car.position.y;
    for (let i = 0; i < 30; i++) {
      car.update(0.05, { throttle: 1, steer: 0, handbrake: false, boost: true });
    }
    expect(car.position.y).toBeLessThan(startY - 1.2);
    expect(car.position.y).toBeLessThan(CITY_CONFIG.WATER_Y);
  });

  it('triggers submersion in the Central Park reflecting pond', () => {
    const car = new CarPhysics();
    car.position.set(0, POND_WATER_Y + 0.1, 160);
    car.velocity.set(0, 0, 10);

    const ev = car.update(0.05, IDLE_CONTROLS);
    expect(ev.submergedTriggered).toBe(true);
    expect(car.isSubmerged).toBe(true);
    expect(car.submergedWaterY).toBe(POND_WATER_Y);
  });

  it('always recovers onto a dry road from pond, sea, city, and wilderness', () => {
    const car = new CarPhysics();
    const spots: Array<[number, number]> = [
      [0, 160], // Central Park pond center
      [15, 165], // Central Park pond edge
      [220, -680], // Coastal Bay east
      [-260, -540], // Coastal Bay near harbor
      [120, -890], // Coastal Bay near north shore
      [-580, -180], // Red-Rock Canyon off-road
    ];

    for (const [x, z] of spots) {
      car.position.set(x, 0, z);
      car.isSubmerged = true;
      car.resetToRoad();
      const landed = sampleSurface(car.position.x, car.position.z);
      expect(car.isSubmerged).toBe(false);
      expect(landed.waterSurfaceY).toBeNull();
    }
  });
});

describe('CarPhysics — Solid Prop Collisions (#2)', () => {
  it('resolves solid collisions and reports material-weighted damage multipliers', () => {
    const cases: Array<{ kind: PropCollider['kind']; expectedMult: number }> = [
      { kind: 'rock', expectedMult: 1.25 },
      { kind: 'tree', expectedMult: 1.0 },
      { kind: 'cactus', expectedMult: 0.55 },
    ];

    for (const { kind, expectedMult } of cases) {
      const car = new CarPhysics();
      car.teleportTo(0, 18, 0);
      car.velocity.set(0, 0, -24);

      const prop: PropCollider = {
        x: 0,
        z: 15.8,
        baseY: 0,
        topY: 12,
        radius: 1.0,
        kind,
      };

      const ev = car.update(0.05, IDLE_CONTROLS, [prop]);
      expect(ev.propKind).toBe(kind);
      expect(ev.propImpact).toBeGreaterThan(0.3);
      expect(ev.propDamageMultiplier).toBe(expectedMult);
      // Car should bounce back / decelerate rather than passing through
      expect(car.position.z).toBeGreaterThanOrEqual(prop.z + prop.radius + 1.6);
    }
  });
});

describe('CarPhysics — Wet-Road & Snow Handling Modifiers (T-07)', () => {
  function measureStoppingDistance(weather: { wetness: number; snowFactor: number }): number {
    const car = new CarPhysics();
    car.teleportTo(0, 18, 0);
    car.velocity.set(0, 0, -34); // ~122 km/h straight north on flat city avenue
    const startZ = car.position.z;

    for (let i = 0; i < 160; i++) {
      car.update(0.025, { throttle: -1, steer: 0, handbrake: false, boost: false }, [], weather);
      if (car.forwardSpeed <= 0.5) break;
    }
    return Math.abs(car.position.z - startZ);
  }

  it('produces measurably longer stopping distances on wet and snowy roads than dry asphalt', () => {
    const dryDist = measureStoppingDistance({ wetness: 0, snowFactor: 0 });
    const wetDist = measureStoppingDistance({ wetness: 0.9, snowFactor: 0 });
    const snowDist = measureStoppingDistance({ wetness: 0.25, snowFactor: 0.95 });

    expect(wetDist).toBeGreaterThan(dryDist * 1.2);
    expect(snowDist).toBeGreaterThan(wetDist * 1.05);
  });

  it('gives livelier lateral slip in rain/snow while staying stable at highway speeds', () => {
    const measureCornerSlip = (weather: { wetness: number; snowFactor: number }) => {
      const car = new CarPhysics();
      car.teleportTo(0, 18, 0);
      car.velocity.set(0, 0, -32);
      let maxSlip = 0;
      for (let i = 0; i < 24; i++) {
        car.update(
          0.025,
          { throttle: 0.5, steer: 0.85, handbrake: false, boost: false },
          [],
          weather
        );
        maxSlip = Math.max(maxSlip, Math.abs(car.lateralSpeed));
      }
      return maxSlip;
    };

    const drySlip = measureCornerSlip({ wetness: 0, snowFactor: 0 });
    const wetSlip = measureCornerSlip({ wetness: 0.9, snowFactor: 0 });
    const snowSlip = measureCornerSlip({ wetness: 0.25, snowFactor: 0.95 });

    expect(wetSlip).toBeGreaterThan(drySlip);
    expect(snowSlip).toBeGreaterThan(wetSlip);

    // High-speed highway stability check: gentle lane change at ~155 km/h should not spin out
    const highwayCar = new CarPhysics();
    highwayCar.teleportTo(0, 18, 0);
    highwayCar.velocity.set(0, 0, -43);
    for (let i = 0; i < 40; i++) {
      const steer = i < 15 ? 0.25 : 0;
      highwayCar.update(0.025, { throttle: 0.8, steer, handbrake: false, boost: false }, [], {
        wetness: 1,
        snowFactor: 0,
      });
    }
    expect(highwayCar.forwardSpeed).toBeGreaterThan(35);
    expect(Math.abs(highwayCar.lateralSpeed)).toBeLessThan(3.0);
  });
});

describe('CarPhysics — Solid Mountain & Mesa Collisions (#38)', () => {
  it('blocks the car from clipping through Alpine mountain peaks and Red-Rock Canyon mesas with rock impact events', () => {
    const mountain = VISTA_COLLIDERS.find((v) => v.kind === 'mountain')!;
    const mesa = VISTA_COLLIDERS.find((v) => v.kind === 'mesa')!;
    expect(mountain).toBeDefined();
    expect(mesa).toBeDefined();

    for (const vista of [mountain, mesa]) {
      const car = new CarPhysics();
      // Fixed-point solve the exact horizontal perimeter radius at local terrain elevation
      let effR = vista.baseRadius * 0.8;
      for (let iter = 0; iter < 5; iter++) {
        const yAtEdge = sampleSurface(vista.x, vista.z + effR + 2.0).height + 0.85;
        effR = getVistaRadiusAtY(vista, yAtEdge);
      }

      // Spawn just outside the south perimeter of the mountain/mesa and clear 0.5s teleport grace period
      const startZ = vista.z + effR + 2.6;
      car.teleportTo(vista.x, startZ, 0);
      car.update(0.6, IDLE_CONTROLS);
      car.position.z = startZ;
      car.velocity.set(0, 0, -38);

      let maxRockImpact = 0;
      let sawRockKind = false;
      let mult = 0;
      for (let step = 0; step < 8; step++) {
        const ev = car.update(0.04, IDLE_CONTROLS);
        if (ev.propKind === 'rock' && ev.propImpact > maxRockImpact) {
          maxRockImpact = ev.propImpact;
          sawRockKind = true;
          mult = ev.propDamageMultiplier;
        }
        if (maxRockImpact > 0.3) break;
      }

      expect(sawRockKind).toBe(true);
      expect(maxRockImpact).toBeGreaterThan(0.35);
      expect(mult).toBeGreaterThanOrEqual(1.25);
      // Must be deflected outward (cannot penetrate inside the collider radius)
      const distAfter = Math.hypot(car.position.x - vista.x, car.position.z - vista.z);
      const actualR = getVistaRadiusAtY(vista, car.position.y);
      expect(distAfter).toBeGreaterThanOrEqual(actualR + 1.55);
      // Velocity normal component must bounce back (+Z)
      expect(car.velocity.z).toBeGreaterThan(0);

      // Applying impact damage scales with impact and can wreck the car via standard damage loop
      const dmg = car.applyImpactDamage(maxRockImpact, mult);
      expect(dmg).toBeGreaterThan(0);
      for (let hit = 0; hit < 4 && !car.isWrecked; hit++) {
        car.update(0.4, IDLE_CONTROLS);
        car.applyImpactDamage(1.0, mult);
      }
      expect(car.isWrecked).toBe(true);
      expect(car.damage).toBe(100);
    }
  });

  it('keeps Alpine Mountain Highway and Red-Rock Canyon Highway corridors completely clear of vista colliders', () => {
    const safeRoadClearance = WORLD_CONFIG.ROAD_HALF_WIDTH + WORLD_CONFIG.SHOULDER_WIDTH + 4;

    // Sweep Alpine Highway (z = -940..-1800)
    for (let z = -940; z >= -1800; z -= 10) {
      const rx = getRoadCenterX(z);
      const ry = sampleSurface(rx, z).height + 0.8;
      for (const vista of VISTA_COLLIDERS) {
        const dist = Math.hypot(rx - vista.x, z - vista.z);
        const effR = getVistaRadiusAtY(vista, ry);
        expect(dist - effR).toBeGreaterThan(safeRoadClearance);
      }
    }

    // Sweep Red-Rock Canyon Highway (x = -480..-1400)
    for (let x = -480; x >= -1400; x -= 10) {
      const cz = getCanyonRoadCenterZ(x);
      const cy = sampleSurface(x, cz).height + 0.8;
      for (const vista of VISTA_COLLIDERS) {
        const dist = Math.hypot(x - vista.x, cz - vista.z);
        const effR = getVistaRadiusAtY(vista, cy);
        expect(dist - effR).toBeGreaterThan(safeRoadClearance);
      }
    }
  });
});

describe('CarPhysics — Urban/Harbor Landmark Colliders & Bridge Approach Guardrails (#46)', () => {
  it('blocks driving through Central Park Fountain, Harbor Lighthouse, Highway Gantry legs, and Start/Finish Arch pillars', () => {
    const fountain = LANDMARK_CYLINDER_COLLIDERS.find((c) => c.id === 'central-park-fountain')!;
    const lighthouse = LANDMARK_CYLINDER_COLLIDERS.find((c) => c.id === 'harbor-lighthouse')!;

    // 1. Central Park Fountain (car launching/skimming into stone fountain rim at (0, 160))
    {
      const car = new CarPhysics();
      car.teleportTo(fountain.x, fountain.z + fountain.radius + 2.2, 0);
      car.position.y = CITY_CONFIG.GROUND_Y + 0.6;
      car.velocity.set(0, 0, -24);
      const ev = car.update(0.05, IDLE_CONTROLS);
      expect(ev.wallImpact).toBeGreaterThan(0.3);
      expect(
        Math.hypot(car.position.x - fountain.x, car.position.z - fountain.z)
      ).toBeGreaterThanOrEqual(fountain.radius + 1.55);
    }

    // 2. Harbor Wooden Pier is drivable and Coastal Lighthouse blocks solidly
    {
      const pierSurface = sampleSurface(lighthouse.x, lighthouse.z + 10);
      expect(pierSurface.waterSurfaceY).toBeNull();
      const car = new CarPhysics();
      car.teleportTo(lighthouse.x, lighthouse.z + lighthouse.radius + 2.2, 0);
      car.velocity.set(0, 0, -24);
      const ev = car.update(0.05, IDLE_CONTROLS);
      expect(car.isSubmerged).toBe(false);
      expect(ev.wallImpact).toBeGreaterThan(0.3);
      expect(
        Math.hypot(car.position.x - lighthouse.x, car.position.z - lighthouse.z)
      ).toBeGreaterThanOrEqual(lighthouse.radius + 1.55);
    }

    // 3. Highway Gantry steel leg at (12.2, -478)
    {
      const car = new CarPhysics();
      car.teleportTo(12.2, -475.8, 0);
      car.velocity.set(0, 0, -24);
      const ev = car.update(0.05, IDLE_CONTROLS);
      expect(ev.wallImpact).toBeGreaterThan(0.3);
      expect(car.position.z).toBeGreaterThan(-477.4);
    }

    // 4. Start/Finish Arch pillar at (-11.4, 0)
    {
      const car = new CarPhysics();
      car.teleportTo(-11.4, 2.2, 0);
      car.velocity.set(0, 0, -24);
      const ev = car.update(0.05, IDLE_CONTROLS);
      expect(ev.wallImpact).toBeGreaterThan(0.3);
      expect(car.position.z).toBeGreaterThan(0.5);
    }
  });

  it('enforces continuous bridge approach guardrails across the south entrance (z = -492..-504)', () => {
    for (const z of [-494, -500, -504]) {
      const car = new CarPhysics();
      car.teleportTo(CITY_CONFIG.BRIDGE_HALF_WIDTH - 2.0, z, -Math.PI / 2);
      car.velocity.set(18, 0, 0); // Driving sideways toward the bay drop-off
      const ev = car.update(0.08, IDLE_CONTROLS);
      expect(ev.wallImpact).toBeGreaterThan(0.2);
      expect(car.position.x).toBeLessThanOrEqual(CITY_CONFIG.BRIDGE_HALF_WIDTH - 1.49);
      expect(car.isSubmerged).toBe(false);
    }
  });
});

describe('CarPhysics — Switchable Vehicle Specs & Handling (#54)', () => {
  it('updates wheel offsets, ride height, and collision footprint when switching vehicles live', () => {
    const car = new CarPhysics('sports');
    car.teleportTo(0, 18, 0);
    const groundY = sampleSurface(0, 18).height;

    expect(car.getRideHeight()).toBe(VEHICLE_SPECS.sports.rideHeight);

    car.setVehicle('truck');
    expect(car.vehicleId).toBe('truck');
    expect(car.getRideHeight()).toBe(VEHICLE_SPECS.truck.rideHeight);
    expect(car.position.y).toBeCloseTo(groundY + VEHICLE_SPECS.truck.rideHeight, 2);
    expect(car.wheels[0].localOffset.z).toBe(VEHICLE_SPECS.truck.frontAxleZ);
    expect(car.wheels[2].localOffset.z).toBe(VEHICLE_SPECS.truck.rearAxleZ);

    car.setVehicle('bus');
    expect(car.vehicleId).toBe('bus');
    expect(car.wheels[2].localOffset.z - car.wheels[0].localOffset.z).toBeGreaterThan(5.0);

    // Orientation-aware multi-circle footprint stops the long Bus nose-first at full front bumper length (~4.65m)
    const frontExtent =
      Math.abs(Math.min(...VEHICLE_SPECS.bus.collisionCircleOffsets)) +
      VEHICLE_SPECS.bus.collisionRadius;
    const rearExtent =
      Math.max(...VEHICLE_SPECS.bus.collisionCircleOffsets) + VEHICLE_SPECS.bus.collisionRadius;
    expect(frontExtent).toBeGreaterThanOrEqual(4.55);
    expect(rearExtent).toBeGreaterThanOrEqual(4.6);

    const frontProp: PropCollider = {
      x: 0,
      z: 11.8,
      baseY: 0,
      topY: 12,
      radius: 1.0,
      kind: 'rock',
    };
    car.teleportTo(0, 18, 0);
    car.velocity.set(0, 0, -24);
    const noseEv = car.update(0.05, IDLE_CONTROLS, [frontProp]);
    expect(noseEv.propImpact).toBeGreaterThan(0.3);
    expect(car.position.z - frontProp.z).toBeGreaterThanOrEqual(
      frontExtent + frontProp.radius - 0.05
    );

    // Backing up tail-first stops the rear overhang before penetrating obstacles
    const rearProp: PropCollider = {
      x: 0,
      z: 24.2,
      baseY: 0,
      topY: 12,
      radius: 1.0,
      kind: 'rock',
    };
    car.teleportTo(0, 18, 0);
    car.velocity.set(0, 0, 22);
    const tailEv = car.update(0.05, IDLE_CONTROLS, [rearProp]);
    expect(tailEv.propImpact).toBeGreaterThan(0.3);
    expect(rearProp.z - car.position.z).toBeGreaterThanOrEqual(rearExtent + rearProp.radius - 0.05);

    // Rotating the Bus 90 degrees (facing -X) aligns its elongated collision circles along X
    const westProp: PropCollider = {
      x: -6.2,
      z: 18,
      baseY: 0,
      topY: 12,
      radius: 1.0,
      kind: 'rock',
    };
    car.teleportTo(0, 18, Math.PI / 2);
    car.velocity.set(-24, 0, 0);
    const turnedEv = car.update(0.05, IDLE_CONTROLS, [westProp]);
    expect(turnedEv.propImpact).toBeGreaterThan(0.3);
    expect(car.position.x - westProp.x).toBeGreaterThanOrEqual(
      frontExtent + westProp.radius - 0.05
    );

    // Driving the Bus nose-first toward the Start/Finish Arch pillar AABB at (-11.4, 0) stops before the nose penetrates
    car.teleportTo(-11.4, 5.4, 0);
    car.velocity.set(0, 0, -24);
    const archEv = car.update(0.05, IDLE_CONTROLS);
    expect(archEv.wallImpact).toBeGreaterThan(0.3);
    expect(car.position.z).toBeGreaterThanOrEqual(frontExtent + 0.5);
  });

  it('gives Sports GT3 faster acceleration and higher top speed than Metro Bus', () => {
    const runSprint = (id: 'sports' | 'suv' | 'truck' | 'bus') => {
      const car = new CarPhysics(id);
      car.teleportTo(0, 18, 0);
      for (let i = 0; i < 120; i++) {
        car.update(0.05, { throttle: 1, steer: 0, handbrake: false, boost: false });
      }
      return car.speedKmh;
    };

    const sportsSpeed = runSprint('sports');
    const suvSpeed = runSprint('suv');
    const truckSpeed = runSprint('truck');
    const busSpeed = runSprint('bus');

    expect(sportsSpeed).toBeGreaterThan(suvSpeed);
    expect(suvSpeed).toBeGreaterThan(truckSpeed);
    expect(truckSpeed).toBeGreaterThan(busSpeed);
    expect(busSpeed).toBeGreaterThan(95);
  });
});
