import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { DestructibleSystem, getBonusBillboardSpecs } from './destructibles';

function createMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe('DestructibleSystem — Roadside Props, Hydrants & Bonus Billboards (T-12/T-13/T-14)', () => {
  beforeEach(() => {
    (
      globalThis as unknown as { window?: { localStorage: ReturnType<typeof createMockStorage> } }
    ).window = {
      localStorage: createMockStorage(),
    };
  });

  it('launches cones/benches on impact with minimal car speed loss and respawns when far away', () => {
    const sys = new DestructibleSystem();
    const cone = sys.getFirstPropOfKind('cone')!;
    const before = sys.getPropSummary();

    const pos = new THREE.Vector3(cone.x, cone.y + 0.7, cone.z);
    const vel = new THREE.Vector3(0, 0, -25);
    const hitRes = sys.update(0.05, 1, pos, vel);

    expect(hitRes.propHits.some((h) => h.kind === 'cone')).toBe(true);
    // Minimal speed penalty (car keeps >95% of forward speed)
    expect(Math.abs(vel.z)).toBeGreaterThan(24);
    expect(sys.getPropSummary().intact).toBeLessThan(before.intact);

    // Let cone fly, settle, and drive far away so it resets cleanly
    const farPos = new THREE.Vector3(500, cone.y + 0.7, 500);
    const zeroVel = new THREE.Vector3();
    for (let i = 0; i < 320; i++) {
      sys.update(0.05, 2 + i * 0.05, farPos, zeroVel);
    }
    expect(sys.getPropSummary().intact).toBe(before.intact);
  });

  it('triggers a ~6s tapering water geyser when a fire hydrant is struck', () => {
    const sys = new DestructibleSystem();
    const hydrant = sys.getFirstPropOfKind('hydrant')!;

    const pos = new THREE.Vector3(hydrant.x, hydrant.y + 0.7, hydrant.z);
    const vel = new THREE.Vector3(0, 0, -22);
    const first = sys.update(0.05, 1, pos, vel);

    expect(first.propHits.some((h) => h.kind === 'hydrant')).toBe(true);
    expect(sys.getPropSummary().activeGeysers).toBe(1);

    let geyserPulseCount = first.geyserPulses.length;
    const away = new THREE.Vector3(0, 4.7, 18);
    // Simulate 5.5s: geyser should actively emit pulses
    for (let i = 0; i < 110; i++) {
      const res = sys.update(0.05, 1.05 + i * 0.05, away, new THREE.Vector3());
      geyserPulseCount += res.geyserPulses.length;
    }
    expect(geyserPulseCount).toBeGreaterThan(50);

    // After another 1.5s (>6.2s total), geyser should taper off to 0
    for (let i = 0; i < 30; i++) {
      sys.update(0.05, 7 + i * 0.05, away, new THREE.Vector3());
    }
    expect(sys.getPropSummary().activeGeysers).toBe(0);
  });

  it('smashes bonus billboards, persists progress across reloads, and resets cleanly', () => {
    const specs = getBonusBillboardSpecs();
    expect(specs.length).toBe(18);

    const sys1 = new DestructibleSystem();
    expect(sys1.getBillboardProgress()).toEqual({ smashed: 0, total: 18 });

    const bb = specs[0];
    const pos = new THREE.Vector3(bb.x, 4.8, bb.z);
    const vel = new THREE.Vector3(0, 0, -30);
    const res = sys1.update(0.05, 1, pos, vel);

    expect(res.billboardSmashes).toHaveLength(1);
    expect(res.billboardSmashes[0].id).toBe(bb.id);
    expect(res.billboardSmashes[0].smashedCount).toBe(1);
    expect(res.billboardSmashes[0].totalCount).toBe(18);

    // Driving through the same billboard again should NOT re-trigger
    const second = sys1.update(0.05, 1.05, pos, vel);
    expect(second.billboardSmashes).toHaveLength(0);

    // Fresh instance simulates page reload and restores persisted progress
    const sys2 = new DestructibleSystem();
    expect(sys2.getBillboardProgress()).toEqual({ smashed: 1, total: 18 });

    // Resetting clears persisted progress
    const afterReset = sys2.resetBillboards();
    expect(afterReset).toEqual({ smashed: 0, total: 18 });
    const sys3 = new DestructibleSystem();
    expect(sys3.getBillboardProgress()).toEqual({ smashed: 0, total: 18 });
  });
});
