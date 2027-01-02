import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AmbientLifeSystem } from './ambientLife';
import { DENSITY_MULTIPLIERS } from '../game/settings';
import { getRoadSignedDistance } from './worldData';
import {
  TRAFFIC_VEHICLE_KINDS,
  buildAllTrafficKindGeometries,
  buildTrafficWheelGeometries,
  disposeTrafficKindGeometries,
} from './npcVehicleMeshes';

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
    for (let step = 0; step < 140; step++) {
      ambient.update(0.1, t, farPlayer, zeroVel);
      t += 0.1;
      if (!sawRedStop && step % 4 === 0) {
        const snap = ambient.getActiveTrafficSnapshot();
        if (snap.some((c) => c.route === 'city' && c.braking && c.currentSpeed < 2.0)) {
          sawRedStop = true;
        }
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

  it('aligns curved Alpine, South, and Canyon highway vehicle headings and lane offsets with the spline tangent', () => {
    const ambient = new AmbientLifeSystem();
    const farPlayer = new THREE.Vector3(2000, 4, 2000);
    const zeroVel = new THREE.Vector3(0, 0, 0);

    const before = ambient.getActiveTrafficSnapshot();
    ambient.update(0.05, 0.05, farPlayer, zeroVel);
    const after = ambient.getActiveTrafficSnapshot();

    let checkedCurvedHighwayCars = 0;
    for (let i = 0; i < before.length; i++) {
      const prev = before[i];
      const next = after[i];
      if (prev.route === 'city') continue;

      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const moved = Math.hypot(dx, dz);
      // Skip wrapped cars or stationary cars
      if (moved < 0.2 || moved > 5) continue;

      const motionX = dx / moved;
      const motionZ = dz / moved;
      const fwdX = -Math.sin(next.yaw);
      const fwdZ = -Math.cos(next.yaw);
      const dot = motionX * fwdX + motionZ * fwdZ;

      // Heading must align closely with actual spline travel direction (dot > 0.998 => < 3.6 deg)
      expect(dot).toBeGreaterThan(0.998);

      // Lateral lane offset from road centerline should remain ~3.5m on curved sections
      const signedDist = Math.abs(getRoadSignedDistance(next.x, next.z));
      expect(signedDist).toBeGreaterThan(3.0);
      expect(signedDist).toBeLessThan(4.0);
      checkedCurvedHighwayCars++;
    }

    expect(checkedCurvedHighwayCars).toBeGreaterThan(10);
  });

  it('awards high-speed Near-Miss passes above 110 km/h with per-vehicle cooldown and blocks low-speed or impact farming (#48)', () => {
    const ambient = new AmbientLifeSystem();
    const snap = ambient.getActiveTrafficSnapshot();
    const target = snap.find((c) => c.route === 'city' && c.axis === 'z' && c.kind !== 'bus')!;
    expect(target).toBeDefined();

    // 1. Passing closely below 110 km/h (~80 km/h = 22.2 m/s) must NOT award a near-miss
    const slowPos = new THREE.Vector3(target.x + 4.1, target.y + 0.8, target.z);
    const slowVel = new THREE.Vector3(0, 0, -22);
    const slowRes = ambient.update(0.016, 1.0, slowPos, slowVel);
    expect(slowRes.nearMissCount).toBe(0);

    // 2. Passing closely at high speed (~144 km/h = 40 m/s) past closest approach without colliding awards 1 near-miss
    const afterSlow = ambient
      .getActiveTrafficSnapshot()
      .find((c) => c.route === 'city' && c.axis === 'z' && c.kind !== 'bus')!;
    const fastPos = new THREE.Vector3(afterSlow.x + 4.1, afterSlow.y + 0.8, afterSlow.z - 1.0);
    const fastVel = new THREE.Vector3(0, 0, -40);
    const fastRes = ambient.update(0.016, 1.02, fastPos, fastVel);
    expect(fastRes.bumpImpact).toBe(0);
    expect(fastRes.nearMissCount).toBe(1);

    // 3. Immediate subsequent frames next to the same car must NOT re-trigger due to cooldown protection
    const repeatRes = ambient.update(0.016, 1.04, fastPos, fastVel);
    expect(repeatRes.nearMissCount).toBe(0);

    // Advance past global near-miss cooldown before testing subsequent encounters
    ambient.update(0.8, 1.84, new THREE.Vector3(2000, 4, 2000), new THREE.Vector3(0, 0, 0));

    // 4. Head-on high-speed approach entering the annulus then colliding on the next frame must NOT award a near-miss
    const headOnTarget = ambient
      .getActiveTrafficSnapshot()
      .find((c) => c.route === 'city' && c.axis === 'z' && c.dir === 1 && c.kind !== 'bus')!;
    expect(headOnTarget).toBeDefined();
    // Frame A: approaching head-on inside 5.4m annulus (4.6m in front of southbound car, moving north at 40 m/s)
    const approachPos = new THREE.Vector3(
      headOnTarget.x,
      headOnTarget.y + 0.8,
      headOnTarget.z + 4.6
    );
    const approachVel = new THREE.Vector3(0, 0, -40);
    const approachRes = ambient.update(0.016, 2.0, approachPos, approachVel);
    expect(approachRes.bumpImpact).toBe(0);
    expect(approachRes.nearMissCount).toBe(0);

    // Frame B: immediately collides on the next frame -> still zero near-miss!
    const crashTarget = ambient
      .getActiveTrafficSnapshot()
      .find((c) => c.route === 'city' && c.axis === 'z' && c.dir === 1 && c.kind !== 'bus')!;
    const crashPos = new THREE.Vector3(crashTarget.x, crashTarget.y + 0.8, crashTarget.z + 1.4);
    const crashRes = ambient.update(0.016, 2.02, crashPos, approachVel);
    expect(crashRes.bumpImpact).toBeGreaterThan(0);
    expect(crashRes.nearMissCount).toBe(0);

    // 5. Clean approaching-then-separating pass awards exactly 1 near-miss only once vehicles are separating
    const passTarget = ambient
      .getActiveTrafficSnapshot()
      .find((c) => c.route === 'city' && c.axis === 'x' && c.kind !== 'bus')!;
    expect(passTarget).toBeDefined();
    const passVel = new THREE.Vector3(-40, 0, 0);
    // Approaching in adjacent lane (ahead +X of car, moving -X) -> armed, not yet awarded
    const prePass = ambient.update(
      0.016,
      3.0,
      new THREE.Vector3(passTarget.x + 2.4, passTarget.y + 0.8, passTarget.z + 3.8),
      passVel
    );
    expect(prePass.nearMissCount).toBe(0);
    // Past closest approach (now -X of car, separating) -> awards 1 near-miss
    const passAfter = ambient
      .getActiveTrafficSnapshot()
      .find((c) => c.route === 'city' && c.axis === 'x' && c.kind !== 'bus')!;
    const postPass = ambient.update(
      0.016,
      3.02,
      new THREE.Vector3(passAfter.x - 1.5, passAfter.y + 0.8, passAfter.z + 3.8),
      passVel
    );
    expect(postPass.bumpImpact).toBe(0);
    expect(postPass.nearMissCount).toBe(1);
  });

  it('builds distinct sculpted instanced traffic geometries for all 5 vehicle kinds with accurate density scaling and clean disposal (#66)', () => {
    const ambient = new AmbientLifeSystem();
    const instancedMeshes: THREE.InstancedMesh[] = [];
    ambient.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        instancedMeshes.push(obj);
      }
    });

    // All traffic (5 kinds + 2 shared wheel meshes) + sailboats (4) + clouds (1) stays tightly batched
    expect(instancedMeshes.length).toBeGreaterThanOrEqual(30);
    expect(instancedMeshes.length).toBeLessThanOrEqual(45);

    // Sculpted traffic paint geometries have richer geometry than plain 24-vertex unit boxes
    const fullCount = ambient.getActiveTrafficSnapshot().length;
    const totalPaintedInstances = instancedMeshes
      .filter((m) => m.castShadow)
      .reduce((sum, m) => sum + m.count, 0);
    expect(totalPaintedInstances).toBe(fullCount);

    for (const shadowMesh of instancedMeshes.filter((m) => m.castShadow)) {
      const pos = shadowMesh.geometry.getAttribute('position');
      expect(pos).toBeDefined();
      expect(pos.count).toBeGreaterThan(100);
    }

    // Scaling traffic density down updates per-kind instanced counts to match active traffic exactly
    ambient.setDensity(DENSITY_MULTIPLIERS.low);
    const lowCount = ambient.getActiveTrafficSnapshot().length;
    const lowPaintedInstances = instancedMeshes
      .filter((m) => m.castShadow)
      .reduce((sum, m) => sum + m.count, 0);
    expect(lowPaintedInstances).toBe(lowCount);

    // Dispose cleans up GPU geometries/materials without throwing
    expect(() => ambient.dispose()).not.toThrow();

    // Verify per-kind proportions and shared unit-radius wheel geometry directly
    const all = buildAllTrafficKindGeometries();
    const wheels = buildTrafficWheelGeometries();
    const sizes: Record<string, THREE.Vector3> = {};
    for (const kind of TRAFFIC_VEHICLE_KINDS) {
      const g = all[kind];
      const box = new THREE.Box3();
      for (const part of [
        g.paint,
        g.trim,
        g.glass,
        g.chrome,
        g.headlight,
        g.taillight,
        g.accentLight,
      ]) {
        if (!part) continue;
        part.computeBoundingBox();
        if (part.boundingBox) box.union(part.boundingBox);
      }
      sizes[kind] = box.getSize(new THREE.Vector3());
    }
    expect(all.taxi.accentLight).not.toBeNull();
    expect(all.van.accentLight).not.toBeNull();
    expect(all.bus.accentLight).not.toBeNull();
    expect(sizes.bus.z).toBeGreaterThan(8.0);
    expect(sizes.bus.y).toBeGreaterThan(2.9);
    expect(sizes.van.z).toBeGreaterThan(sizes.sedan.z + 0.7);
    expect(sizes.van.y).toBeGreaterThan(sizes.sedan.y + 0.5);
    expect(sizes.taxi.y).toBeGreaterThan(sizes.sedan.y + 0.15);
    expect(sizes.coupe.y).toBeLessThan(sizes.sedan.y);

    wheels.tire.computeBoundingBox();
    const tireSize = wheels.tire.boundingBox!.getSize(new THREE.Vector3());
    expect(tireSize.x).toBeCloseTo(1.0, 1);
    expect(tireSize.y).toBeCloseTo(2.0, 1);
    expect(tireSize.z).toBeCloseTo(2.0, 1);

    // Sidewall faces must leave an open annular cavity (r < 0.64) so alloy spokes are never occluded
    const tirePos = wheels.tire.getAttribute('position');
    for (let i = 0; i < tirePos.count; i++) {
      const absX = Math.abs(tirePos.getX(i));
      const radial = Math.hypot(tirePos.getY(i), tirePos.getZ(i));
      if (absX > 0.35) {
        expect(radial).toBeGreaterThanOrEqual(0.63);
      }
    }

    disposeTrafficKindGeometries(all);
    wheels.tire.dispose();
    wheels.rim.dispose();
  });
});
