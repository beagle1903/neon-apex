import { describe, expect, it } from 'vitest';
import { CarPhysics } from './carPhysics';
import { CITY_CONFIG } from '../world/cityData';
import { POND_WATER_Y, sampleSurface } from '../world/worldData';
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
      [0, 160],      // Central Park pond center
      [15, 165],     // Central Park pond edge
      [220, -680],   // Coastal Bay east
      [-260, -540],  // Coastal Bay near harbor
      [120, -890],   // Coastal Bay near north shore
      [-580, -180],  // Red-Rock Canyon off-road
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
        car.update(0.025, { throttle: 0.5, steer: 0.85, handbrake: false, boost: false }, [], weather);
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
      highwayCar.update(
        0.025,
        { throttle: 0.8, steer, handbrake: false, boost: false },
        [],
        { wetness: 1, snowFactor: 0 }
      );
    }
    expect(highwayCar.forwardSpeed).toBeGreaterThan(35);
    expect(Math.abs(highwayCar.lateralSpeed)).toBeLessThan(3.0);
  });
});
