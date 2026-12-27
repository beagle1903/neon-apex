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
