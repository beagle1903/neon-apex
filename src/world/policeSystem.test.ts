import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  POLICE_CONFIG,
  PoliceSystem,
  computeHeatLevel,
  computeHeatTierProgress,
  getCooldownDurationForHeat,
  getCruiserMaxSpeedForHeat,
  getEscapeRadiusForHeat,
  getTargetCruiserCount,
} from './policeSystem';
import { getIntersectionSignal, TRAFFIC_LIGHT_CONFIG } from './trafficLights';
import { getNearbyBuildingColliders } from './cityData';
import { sampleSurface } from './worldData';

describe('PoliceSystem', () => {
  it('computes Heat levels, cruiser counts, escape radius, and cooldown scaling monotonically', () => {
    expect(computeHeatLevel(0)).toBe(0);
    expect(computeHeatLevel(1)).toBe(1);
    expect(computeHeatLevel(99)).toBe(1);
    expect(computeHeatLevel(100)).toBe(2);
    expect(computeHeatLevel(250)).toBe(3);
    expect(computeHeatLevel(350)).toBe(4);
    expect(computeHeatLevel(400)).toBe(5);
    expect(computeHeatLevel(999)).toBe(5);

    expect(computeHeatTierProgress(0)).toBe(0);
    expect(computeHeatTierProgress(50)).toBeCloseTo(0.5, 4);
    expect(computeHeatTierProgress(450)).toBe(1);

    expect(getTargetCruiserCount(0)).toBe(0);
    expect(getTargetCruiserCount(1)).toBe(1);
    expect(getTargetCruiserCount(2)).toBe(2);
    expect(getTargetCruiserCount(3)).toBe(3);
    expect(getTargetCruiserCount(4)).toBe(3);
    expect(getTargetCruiserCount(5)).toBe(4);

    for (let h = 1; h < POLICE_CONFIG.MAX_HEAT; h++) {
      expect(getEscapeRadiusForHeat(h + 1)).toBeGreaterThan(getEscapeRadiusForHeat(h));
      expect(getCooldownDurationForHeat(h + 1)).toBeGreaterThan(getCooldownDurationForHeat(h));
      expect(getCruiserMaxSpeedForHeat(h + 1)).toBeGreaterThan(getCruiserMaxSpeedForHeat(h));
    }
  });

  it('generates zero Heat when Police is toggled OFF and clears active pursuits cleanly', () => {
    const police = new PoliceSystem();
    police.setEnabled(false);
    expect(police.isEnabled()).toBe(false);

    expect(police.reportTrafficCrash(0.9, 120, 0, 18, 0)).toBeNull();
    expect(police.reportPropSmash('hydrant', 24, 95, 0, 18, 0)).toBeNull();
    expect(police.reportBillboardSmash(110, 0, 18, 0)).toBeNull();
    expect(police.getHeatLevel()).toBe(0);
    expect(police.getState()).toBe('idle');
    expect(police.getTelemetry().activeUnits).toBe(0);
    expect(police.getMinimapOverlay().active).toBe(false);

    // Re-enable, escalate to Heat 3, then toggle OFF mid-pursuit
    police.setEnabled(true);
    police.addHeat(240, 0, 0, 0, 'traffic');
    expect(police.getHeatLevel()).toBe(3);
    expect(police.getState()).toBe('pursuit');
    expect(police.getTelemetry().activeUnits).toBe(3);
    expect(police.getMinimapOverlay().active).toBe(true);

    police.setEnabled(false);
    expect(police.getHeatLevel()).toBe(0);
    expect(police.getState()).toBe('idle');
    expect(police.getTelemetry().activeUnits).toBe(0);
    expect(police.getTelemetry().sirenIntensity).toBe(0);
    expect(police.getMinimapOverlay().active).toBe(false);
  });

  it('escalates Heat from Level 1 to Level 5 via traffic crashes and heavy prop smashes', () => {
    const police = new PoliceSystem();
    const pos = new THREE.Vector3(0, 4.7, 18);
    const vel = new THREE.Vector3(0, 0, -25);

    const lvl1 = police.reportTrafficCrash(0.6, 95, pos.x, pos.z, 0);
    expect(lvl1).toBe(1);
    expect(police.getTelemetry().activeUnits).toBe(1);

    // Advance past traffic/prop cooldowns and stack infractions to Heat 5
    let t = 1;
    for (let i = 0; i < 6; i++) {
      for (let s = 0; s < 20; s++) {
        t += 0.05;
        police.update(0.05, t, pos, vel, 0, 95, 0.2);
      }
      police.reportTrafficCrash(0.85, 130, pos.x, pos.z, 0);
      police.reportPropSmash('hydrant', 22, 110, pos.x, pos.z, 0);
    }

    expect(police.getHeatLevel()).toBe(5);
    expect(police.getTelemetry().activeUnits).toBe(4);
  });

  it('triggers Heat on high-speed red-light running inside Neo Metro City but ignores green or slow crossings', () => {
    const police = new PoliceSystem();
    // Intersection (0, 0) has parity 0: N/S ('z') is GREEN for t in [0..6.2), RED for t in [8..16)
    const redTime = TRAFFIC_LIGHT_CONFIG.HALF_CYCLE_SEC + 2.0;
    const greenTime = 2.0;
    expect(getIntersectionSignal(0, 0, 'z', redTime)).toBe('red');
    expect(getIntersectionSignal(0, 0, 'z', greenTime)).toBe('green');

    // Slow crossing on red (< 52 km/h) -> no violation
    police.update(
      0.05,
      redTime,
      new THREE.Vector3(0, 4.7, 18),
      new THREE.Vector3(0, 0, -8),
      0,
      28,
      0
    );
    const slowRes = police.update(
      0.05,
      redTime + 0.05,
      new THREE.Vector3(0, 4.7, 12),
      new THREE.Vector3(0, 0, -8),
      0,
      28,
      0
    );
    expect(slowRes.redLightViolation).toBe(false);
    expect(police.getHeatLevel()).toBe(0);

    // High-speed crossing on green -> no violation
    police.update(
      0.05,
      greenTime,
      new THREE.Vector3(0, 4.7, 18),
      new THREE.Vector3(0, 0, -28),
      0,
      100,
      0
    );
    const greenRes = police.update(
      0.05,
      greenTime + 0.05,
      new THREE.Vector3(0, 4.7, 12),
      new THREE.Vector3(0, 0, -28),
      0,
      100,
      0
    );
    expect(greenRes.redLightViolation).toBe(false);
    expect(police.getHeatLevel()).toBe(0);

    // High-speed crossing on red -> violation + Heat Level 1!
    police.update(
      0.05,
      redTime,
      new THREE.Vector3(0, 4.7, 18),
      new THREE.Vector3(0, 0, -28),
      0,
      100,
      0
    );
    const redRes = police.update(
      0.05,
      redTime + 0.05,
      new THREE.Vector3(0, 4.7, 12),
      new THREE.Vector3(0, 0, -28),
      0,
      100,
      0
    );
    expect(redRes.redLightViolation).toBe(true);
    expect(redRes.heatEscalatedTo).toBe(1);
    expect(police.getHeatLevel()).toBe(1);
  });

  it('pursues the player across city streets, avoids buildings, and modulates siren by distance', () => {
    const police = new PoliceSystem();
    const playerPos = new THREE.Vector3(0, 4.7, 0);
    const playerVel = new THREE.Vector3(0, 0, -16);

    police.addHeat(120, playerPos.x, playerPos.z, 0, 'traffic'); // Heat 2 -> 2 cruisers
    const initialCruisers = police.getCruisersDebug().filter((c) => c.active);
    expect(initialCruisers).toHaveLength(2);

    // Spawned cruisers must start on dry ground and outside building colliders
    for (const c of initialCruisers) {
      expect(sampleSurface(c.x, c.z).waterSurfaceY).toBeNull();
      const nearBuildings = getNearbyBuildingColliders(c.x, c.z);
      for (const b of nearBuildings) {
        const inside = c.x > b.minX && c.x < b.maxX && c.z > b.minZ && c.z < b.maxZ;
        expect(inside).toBe(false);
      }
    }

    // Run 3 seconds of pursuit along the avenue
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      playerPos.z -= 16 * 0.05;
      police.update(0.05, t, playerPos, playerVel, 0, 58, 0.85);
    }

    const telemetry = police.getTelemetry();
    expect(telemetry.activeUnits).toBe(2);
    expect(telemetry.nearestDistance).toBeLessThan(POLICE_CONFIG.SIREN_MAX_DIST);
    expect(telemetry.sirenIntensity).toBeGreaterThan(0);

    // Every active cruiser remains outside buildings and dry after pursuing
    for (const c of police.getCruisersDebug().filter((u) => u.active)) {
      expect(sampleSurface(c.x, c.z).waterSurfaceY).toBeNull();
      const nearBuildings = getNearbyBuildingColliders(c.x, c.z);
      for (const b of nearBuildings) {
        const inside =
          c.x > b.minX + 0.1 && c.x < b.maxX - 0.1 && c.z > b.minZ + 0.1 && c.z < b.maxZ - 0.1;
        expect(inside).toBe(false);
      }
    }
  });

  it('fills the Busted bar over 3 seconds when pinned at low speed near a cruiser and triggers BUSTED', () => {
    const police = new PoliceSystem();
    const playerPos = new THREE.Vector3(0, 4.7, 0);
    const stoppedVel = new THREE.Vector3(0, 0, 0);

    police.addHeat(110, playerPos.x, playerPos.z, 0, 'traffic'); // Heat 2

    // Simulate until a cruiser closes in and pins the stationary player for 3 seconds
    let t = 0;
    let bustedResult = null;
    let sawPartialBusted = false;
    for (let i = 0; i < 240; i++) {
      t += 0.05;
      const res = police.update(0.05, t, playerPos, stoppedVel, 0, 0, 0.2);
      const bp = police.getTelemetry().bustedProgress;
      if (bp > 0.1 && bp < 0.95) {
        sawPartialBusted = true;
      }
      if (res.bustedEvent) {
        bustedResult = res.bustedEvent;
        break;
      }
    }

    expect(sawPartialBusted).toBe(true);
    expect(bustedResult).not.toBeNull();
    expect(bustedResult?.heatLevel).toBe(2);
    expect(bustedResult?.scorePenalty).toBe(2 * POLICE_CONFIG.BUSTED_PENALTY_PER_HEAT);
    expect(police.getState()).toBe('busted');
    expect(police.getHeatLevel()).toBe(0);
    expect(police.getTelemetry().activeUnits).toBe(0);
    expect(police.getTelemetry().sirenIntensity).toBe(0);
  });

  it('starts Cooldown when breaking outside the escape ring and awards an ESCAPED bonus upon completion', () => {
    const police = new PoliceSystem();
    const startPos = new THREE.Vector3(0, 4.7, 0);
    const fastVel = new THREE.Vector3(0, 0, -68);

    police.addHeat(150, startPos.x, startPos.z, 0, 'traffic'); // Heat 2
    const escapeRadius = police.getTelemetry().escapeRadius;
    expect(escapeRadius).toBe(getEscapeRadiusForHeat(2));

    // Break out cleanly past the escape search ring and cruise away from cruisers
    const escapePos = new THREE.Vector3(0, 4.7, -(escapeRadius + 90));
    let t = 0;
    let enteredCooldown = false;
    let escapedResult = null;

    for (let i = 0; i < 260; i++) {
      t += 0.05;
      escapePos.z -= 58 * 0.05; // Sustain high escape speed outside the ring
      const res = police.update(0.05, t, escapePos, fastVel, 0, 210, 0.3);
      if (police.getState() === 'cooldown') {
        enteredCooldown = true;
      }
      if (res.escapedEvent) {
        escapedResult = res.escapedEvent;
        break;
      }
    }

    expect(enteredCooldown).toBe(true);
    expect(escapedResult).not.toBeNull();
    expect(escapedResult?.heatLevel).toBe(2);
    expect(escapedResult?.scoreBonus).toBe(2 * POLICE_CONFIG.ESCAPE_BONUS_PER_HEAT);
    expect(police.getState()).toBe('escaped');
    expect(police.getHeatLevel()).toBe(0);
    expect(police.getTelemetry().activeUnits).toBe(0);

    // After result banner hold window, settles back to idle
    for (let i = 0; i < 80; i++) {
      t += 0.05;
      police.update(0.05, t, escapePos, fastVel, 0, 120, 0.3);
    }
    expect(police.getState()).toBe('idle');
  });
});
