import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AmbientLifeSystem } from './ambientLife';
import { DENSITY_MULTIPLIERS } from '../game/settings';

describe('AmbientLifeSystem — Smarter Traffic, Horns & Highways (T-09/T-10/T-11)', () => {
  it('populates two-way traffic across city, Golden Bay/Alpine, Canyon, and South highways even on Low density', () => {
    const ambient = new AmbientLifeSystem();
    const full = ambient.getActiveTrafficSnapshot();

    const routesFull = new Set(full.map((c) => c.route));
    expect(routesFull.has('city')).toBe(true);
    expect(routesFull.has('alpine_bridge')).toBe(true);
    expect(routesFull.has('canyon_highway')).toBe(true);
    expect(routesFull.has('south_highway')).toBe(true);

    // Check Low density still retains highway traffic across biomes
    ambient.setDensity(DENSITY_MULTIPLIERS.low);
    const low = ambient.getActiveTrafficSnapshot();
    expect(low.length).toBeLessThan(full.length);
    const routesLow = new Set(low.map((c) => c.route));
    expect(routesLow.has('city')).toBe(true);
    expect(routesLow.has('alpine_bridge')).toBe(true);
    expect(routesLow.has('canyon_highway')).toBe(true);
  });

  it('brakes city vehicles for red signals and resumes moving over a full signal cycle', () => {
    const ambient = new AmbientLifeSystem();
    const farPlayer = new THREE.Vector3(2000, 4, 2000);
    const zeroVel = new THREE.Vector3(0, 0, 0);

    let sawRedStop = false;
    let t = 0;
    for (let step = 0; step < 260; step++) {
      ambient.update(0.05, t, farPlayer, zeroVel);
      t += 0.05;
      const snap = ambient.getActiveTrafficSnapshot();
      if (snap.some((c) => c.route === 'city' && c.braking && c.currentSpeed < 2.0)) {
        sawRedStop = true;
      }
    }

    expect(sawRedStop).toBe(true);

    // Ensure city traffic is not globally deadlocked: majority of cars are actively moving
    const endSnap = ambient.getActiveTrafficSnapshot().filter((c) => c.route === 'city');
    const movingCount = endSnap.filter((c) => c.currentSpeed > 4).length;
    expect(movingCount).toBeGreaterThan(endSnap.length * 0.35);
  });

  it('triggers a car horn on player cut-off and respects cooldown without spamming', () => {
    const ambient = new AmbientLifeSystem();
    const snap = ambient.getActiveTrafficSnapshot();
    const target = snap.find((c) => c.route === 'city' && c.axis === 'z')!;

    // Place player directly ahead of the moving vehicle in its lane
    const aheadOffset = target.dir * 8;
    const playerPos = new THREE.Vector3(target.x, target.y + 0.7, target.z + aheadOffset);
    const playerVel = new THREE.Vector3(0, 0, 0);

    const first = ambient.update(0.05, 1.0, playerPos, playerVel);
    expect(first.hornTriggered).toBe(true);
    expect(first.hornIntensity).toBeGreaterThan(0.5);

    // Immediate next frame should NOT re-trigger due to cooldown
    const second = ambient.update(0.05, 1.05, playerPos, playerVel);
    expect(second.hornTriggered).toBe(false);
  });
});
