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
import {
  buildPoliceInterceptorGeometries,
  disposePoliceInterceptorGeometries,
} from './npcVehicleMeshes';

describe('PoliceSystem', () => {
  it('computes Heat levels, cruiser counts, escape radius, and cooldown scaling monotonically', () => {
    expect(computeHeatLevel(0)).toBe(0);
    expect(computeHeatLevel(1)).toBe(1);
    expect(computeHeatLevel(99)).toBe(1);
    expect(computeHeatLevel(100)).toBe(2);
    expect(computeHeatLevel(259)).toBe(2);
    expect(computeHeatLevel(260)).toBe(3);
    expect(computeHeatLevel(480)).toBe(4);
    expect(computeHeatLevel(760)).toBe(5);
    expect(computeHeatLevel(999)).toBe(5);

    expect(computeHeatTierProgress(0)).toBe(0);
    expect(computeHeatTierProgress(50)).toBeCloseTo(0.5, 4);
    expect(computeHeatTierProgress(180)).toBeCloseTo(0.5, 4);
    expect(computeHeatTierProgress(800)).toBe(1);

    expect(getTargetCruiserCount(0)).toBe(0);
    expect(getTargetCruiserCount(1)).toBe(1);
    expect(getTargetCruiserCount(2)).toBe(2);
    expect(getTargetCruiserCount(3)).toBe(2);
    expect(getTargetCruiserCount(4)).toBe(3);
    expect(getTargetCruiserCount(5)).toBe(4);

    for (let h = 1; h < POLICE_CONFIG.MAX_HEAT; h++) {
      expect(getEscapeRadiusForHeat(h + 1)).toBeGreaterThan(getEscapeRadiusForHeat(h));
      expect(getCooldownDurationForHeat(h + 1)).toBeGreaterThan(getCooldownDurationForHeat(h));
      expect(getCruiserMaxSpeedForHeat(h + 1)).toBeGreaterThan(getCruiserMaxSpeedForHeat(h));
    }

    // Playable top-speed cap: cruisers remain outrunnable even at Heat 5
    expect(getCruiserMaxSpeedForHeat(1)).toBeLessThanOrEqual(30);
    expect(getCruiserMaxSpeedForHeat(5)).toBeLessThanOrEqual(42);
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
    police.addHeat(280, 0, 0, 0, 'traffic');
    expect(police.getHeatLevel()).toBe(3);
    expect(police.getState()).toBe('pursuit');
    expect(police.getTelemetry().activeUnits).toBe(2);
    expect(police.getMinimapOverlay().active).toBe(true);

    police.setEnabled(false);
    expect(police.getHeatLevel()).toBe(0);
    expect(police.getState()).toBe('idle');
    expect(police.getTelemetry().activeUnits).toBe(0);
    expect(police.getTelemetry().sirenIntensity).toBe(0);
    expect(police.getMinimapOverlay().active).toBe(false);
  });

  it('escalates Heat gradually from Level 1 to Level 5 without spiking to 5 stars from a few bumps (#62)', () => {
    const police = new PoliceSystem();
    const pos = new THREE.Vector3(0, 4.7, 18);
    const vel = new THREE.Vector3(0, 0, -25);

    const lvl1 = police.reportTrafficCrash(0.6, 95, pos.x, pos.z, 0);
    expect(lvl1).toBe(1);
    expect(police.getTelemetry().activeUnits).toBe(1);

    // 3 typical traffic/prop infractions should stay at low/mid heat (never jumping straight to 5 stars)
    let t = 1;
    for (let i = 0; i < 3; i++) {
      for (let s = 0; s < 40; s++) {
        t += 0.05;
        police.update(0.05, t, pos, vel, 0, 95, 0.2);
      }
      police.reportTrafficCrash(0.55, 90, pos.x, pos.z, 0);
      police.reportPropSmash('hydrant', 20, 95, pos.x, pos.z, 0);
    }
    expect(police.getHeatLevel()).toBeGreaterThanOrEqual(2);
    expect(police.getHeatLevel()).toBeLessThanOrEqual(3);

    // Sustained reckless mayhem across many infractions still climbs all the way to Heat 5
    for (let i = 0; i < 12; i++) {
      for (let s = 0; s < 40; s++) {
        t += 0.05;
        police.update(0.05, t, pos, vel, 0, 130, 0.2);
      }
      police.reportTrafficCrash(0.9, 140, pos.x, pos.z, 0);
      police.reportPropSmash('hydrant', 24, 120, pos.x, pos.z, 0);
    }

    expect(police.getHeatLevel()).toBe(5);
    expect(police.getTelemetry().activeUnits).toBe(4);
  });

  it('decays excess within-tier heat progress after clean driving without dropping active pursuit tier (#62)', () => {
    const police = new PoliceSystem();
    // Drive cleanly along the open southern highway (outside city red-light intersections)
    const pos = new THREE.Vector3(0, 4.7, 900);
    const vel = new THREE.Vector3(0, 0, 24);

    police.addHeat(190, pos.x, pos.z, Math.PI, 'traffic'); // Mid Heat 2 (100..260)
    const initialProgress = police.getTelemetry().heatProgress;
    expect(police.getHeatLevel()).toBe(2);
    expect(initialProgress).toBeGreaterThan(0.5);

    // Drive cleanly for 10 seconds with no new infractions
    let t = 0;
    for (let i = 0; i < 200; i++) {
      t += 0.05;
      pos.z += 24 * 0.05;
      police.update(0.05, t, pos, vel, Math.PI, 86, 0.1);
    }

    expect(police.getHeatLevel()).toBe(2);
    expect(police.getTelemetry().heatProgress).toBeLessThan(initialProgress);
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

  it('fills the Busted bar over 4 seconds when pinned at low speed near a cruiser and triggers BUSTED', () => {
    const police = new PoliceSystem();
    const playerPos = new THREE.Vector3(0, 4.7, 0);
    const stoppedVel = new THREE.Vector3(0, 0, 0);

    police.addHeat(110, playerPos.x, playerPos.z, 0, 'traffic'); // Heat 2

    // Simulate until a cruiser closes in and pins the stationary player for BUSTED_DURATION_SEC
    let t = 0;
    let bustedResult = null;
    let sawPartialBusted = false;
    for (let i = 0; i < 360; i++) {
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

  it('builds detailed sculpted interceptor cruisers sharing static geometries across all 4 pooled units and disposes cleanly (#66)', () => {
    const police = new PoliceSystem();
    const cruiserRoots = police.group.children.filter((c) => c instanceof THREE.Group);
    expect(cruiserRoots).toHaveLength(POLICE_CONFIG.MAX_CRUISERS);

    const uniqueGeos = new Set<THREE.BufferGeometry>();
    let totalVerticesPerCruiser = 0;
    let firstCruiserWheelGroups = 0;

    cruiserRoots.forEach((root, idx) => {
      let verts = 0;
      for (const child of root.children) {
        if (child instanceof THREE.Group) {
          if (idx === 0) firstCruiserWheelGroups += 1;
        }
      }
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          uniqueGeos.add(obj.geometry);
          const pos = obj.geometry.getAttribute('position');
          if (pos) verts += pos.count;
        }
      });
      if (idx === 0) {
        totalVerticesPerCruiser = verts;
      } else {
        expect(verts).toBe(totalVerticesPerCruiser);
      }

      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      expect(size.x).toBeGreaterThan(1.8);
      expect(size.x).toBeLessThan(2.5);
      expect(size.y).toBeGreaterThan(1.5);
      expect(size.y).toBeLessThan(2.0);
      expect(size.z).toBeGreaterThan(4.4);
      expect(size.z).toBeLessThan(5.0);
    });

    // 4 articulated wheel groups per cruiser, rich sculpted geometry, and shared static GPU buffers
    expect(firstCruiserWheelGroups).toBe(4);
    expect(totalVerticesPerCruiser).toBeGreaterThan(1500);
    // 11 static/lightbar shared geometries + 3 shared wheel geometries = 14 unique geometries across all 4 cruisers
    expect(uniqueGeos.size).toBe(14);

    // Police tire sidewalls must leave an open annular cavity so 5-spoke pursuit rims & rotors are visible
    const policeGeos = buildPoliceInterceptorGeometries();
    const tirePos = policeGeos.wheelTire.getAttribute('position');
    const rimOpening = policeGeos.wheelRadius * 0.65;
    for (let i = 0; i < tirePos.count; i++) {
      const absX = Math.abs(tirePos.getX(i));
      const radial = Math.hypot(tirePos.getY(i), tirePos.getZ(i));
      if (absX > 0.1) {
        expect(radial).toBeGreaterThanOrEqual(rimOpening - 0.005);
      }
    }
    disposePoliceInterceptorGeometries(policeGeos);

    expect(() => police.dispose()).not.toThrow();
  });
});
