import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  MISSION_CATALOG,
  MissionSystem,
  calculateMissionPayout,
  computeMissionRoute,
  evaluateMissionMedal,
} from './missions';
import { CITY_CIRCUIT_CHECKPOINTS } from '../world/cityData';
import { getCanyonRoadCenterZ, getRoadCenterX, sampleSurface } from '../world/worldData';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('MissionSystem', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('authors 6 cross-biome routes that all start and finish on drivable road/bridge surfaces', () => {
    expect(MISSION_CATALOG).toHaveLength(6);

    const biomes = new Set(MISSION_CATALOG.map((m) => m.biome));
    expect(biomes.has('NEO METRO')).toBe(true);
    expect(biomes.has('GOLDEN BAY')).toBe(true);
    expect(biomes.has('ALPS')).toBe(true);
    expect(biomes.has('RED-ROCK CANYON')).toBe(true);

    const fragileCount = MISSION_CATALOG.filter((m) => m.fragile).length;
    expect(fragileCount).toBeGreaterThanOrEqual(2);

    for (const mission of MISSION_CATALOG) {
      const startSurf = sampleSurface(mission.startX, mission.startZ);
      const endSurf = sampleSurface(mission.endX, mission.endZ);

      expect(['road', 'bridge']).toContain(startSurf.surface);
      expect(['road', 'bridge']).toContain(endSurf.surface);
      expect(startSurf.waterSurfaceY).toBeNull();
      expect(endSurf.waterSurfaceY).toBeNull();

      expect(mission.goldSec).toBeLessThan(mission.silverSec);
      expect(mission.silverSec).toBeLessThan(mission.bronzeSec);

      // Start pads should not sit directly on top of a City Circuit checkpoint
      for (const cp of CITY_CIRCUIT_CHECKPOINTS) {
        const distToCp = Math.hypot(mission.startX - cp.x, mission.startZ - cp.z);
        expect(distToCp).toBeGreaterThan(25);
      }
    }
  });

  it('starts a mission when driving into a glowing world start pad and completes at destination', () => {
    const sys = new MissionSystem('test:missions:trigger');
    const first = MISSION_CATALOG[0];
    expect(sys.getState()).toBe('idle');

    // Drive into start pad
    const startEv = sys.update(0.1, 1.0, new THREE.Vector3(first.startX, 4.7, first.startZ));
    expect(startEv.started?.id).toBe(first.id);
    expect(sys.getState()).toBe('active');
    expect(sys.getMinimapOverlay().activeTarget).toEqual({
      x: first.endX,
      z: first.endZ,
      fragile: first.fragile,
      urgent: false,
    });

    // Advance partway through time
    const midEv = sys.update(10, 11.0, new THREE.Vector3(first.startX, 4.7, first.startZ - 100));
    expect(midEv.completed).toBeNull();
    expect(midEv.failed).toBeNull();
    const telemetry = sys.getTelemetry(new THREE.Vector3(first.startX, 4.7, first.startZ - 100));
    expect(telemetry.remainingSec).toBeCloseTo(first.bronzeSec - 10, 2);
    expect(telemetry.distanceMeters).toBeGreaterThan(0);

    // Reach destination well within Gold par
    const finishEv = sys.update(2, 13.0, new THREE.Vector3(first.endX, 4.7, first.endZ));
    expect(finishEv.completed).not.toBeNull();
    expect(finishEv.completed?.medal).toBe('gold');
    expect(finishEv.completed?.scoreAwarded).toBe(first.payout.gold);
    expect(finishEv.completed?.isNewBest).toBe(true);
    expect(sys.getState()).toBe('completed');

    // After brief result hold window, settles back to idle
    sys.update(3.2, 16.5, new THREE.Vector3(first.endX + 50, 4.7, first.endZ));
    expect(sys.getState()).toBe('idle');
  });

  it('awards Gold/Silver/Bronze medals accurately and persists best times in localStorage', () => {
    const storage = createMemoryStorage();
    (globalThis as { window?: { localStorage: Storage } }).window = { localStorage: storage };

    const mission = MISSION_CATALOG[0];
    expect(evaluateMissionMedal(mission, mission.goldSec - 1)).toBe('gold');
    expect(evaluateMissionMedal(mission, mission.goldSec + 1)).toBe('silver');
    expect(evaluateMissionMedal(mission, mission.silverSec + 1)).toBe('bronze');
    expect(evaluateMissionMedal(mission, mission.bronzeSec + 1)).toBe('none');

    const sys1 = new MissionSystem('test:missions:persist');
    sys1.startMission(mission.id);
    // Complete in Silver time
    sys1.update(mission.goldSec + 3, 25, new THREE.Vector3(mission.startX, 4.7, mission.startZ));
    const silverFinish = sys1.update(0.5, 25.5, new THREE.Vector3(mission.endX, 4.7, mission.endZ));
    expect(silverFinish.completed?.medal).toBe('silver');

    // Reload from localStorage and beat with Gold time
    const sys2 = new MissionSystem('test:missions:persist');
    expect(sys2.getRecord(mission.id).bestMedal).toBe('silver');
    expect(sys2.getProgressSummary().completed).toBe(1);

    sys2.startMission(mission.id);
    sys2.update(mission.goldSec - 4, 40, new THREE.Vector3(mission.startX, 4.7, mission.startZ));
    const goldFinish = sys2.update(0.5, 40.5, new THREE.Vector3(mission.endX, 4.7, mission.endZ));
    expect(goldFinish.completed?.medal).toBe('gold');
    expect(goldFinish.completed?.isNewBest).toBe(true);

    const sys3 = new MissionSystem('test:missions:persist');
    expect(sys3.getRecord(mission.id).bestMedal).toBe('gold');
    expect(sys3.getRecord(mission.id).completions).toBe(2);

    // Reset clears records
    const resetSummary = sys3.resetRecords();
    expect(resetSummary.completed).toBe(0);
    expect(sys3.getRecord(mission.id).bestMedal).toBe('none');
  });

  it('fails cleanly on timeout and cancels cleanly without immediately re-triggering on start pad', () => {
    const sys = new MissionSystem('test:missions:timeout');
    const mission = MISSION_CATALOG[2];

    sys.startMission(mission.id);
    const timeoutEv = sys.update(
      mission.bronzeSec + 1,
      50,
      new THREE.Vector3(mission.startX, 4.7, mission.startZ)
    );
    expect(timeoutEv.failed?.failReason).toBe('timeout');
    expect(sys.getState()).toBe('failed');

    // Cancel active mission while parked on start pad
    sys.startMission(mission.id);
    const cancelled = sys.cancelMission();
    expect(cancelled?.id).toBe(mission.id);
    expect(sys.getState()).toBe('idle');

    // Should NOT re-trigger immediately on the next frame while parked on start pad
    const retriggerCheck = sys.update(
      0.1,
      51,
      new THREE.Vector3(mission.startX, 4.7, mission.startZ)
    );
    expect(retriggerCheck.started).toBeNull();
  });

  it('scales fragile cargo payout proportionally with integrity and fails with cargo_destroyed at 0%', () => {
    const fragileMission = MISSION_CATALOG.find((m) => m.fragile)!;
    expect(fragileMission).toBeDefined();

    // Clean 100% integrity -> full payout
    expect(calculateMissionPayout(fragileMission, 'gold', 100)).toBe(fragileMission.payout.gold);
    // 50% integrity -> half payout
    expect(calculateMissionPayout(fragileMission, 'gold', 50)).toBe(
      Math.round(fragileMission.payout.gold * 0.5)
    );

    // Partial cargo damage reduces completion bonus proportionally
    const sys = new MissionSystem('test:missions:fragile');
    sys.startMission(fragileMission.id);
    const hit1 = sys.applyCargoImpact(0.5, 'wall');
    expect(hit1).not.toBeNull();
    expect(hit1!.loss).toBeGreaterThan(0);
    expect(hit1!.remaining).toBeLessThan(100);
    expect(hit1!.failed).toBeNull();

    // Complete delivery with partial integrity
    const finishEv = sys.update(
      10,
      10,
      new THREE.Vector3(fragileMission.endX, 4.7, fragileMission.endZ)
    );
    expect(finishEv.completed).not.toBeNull();
    expect(finishEv.completed?.cargoIntegrity).toBe(hit1!.remaining);
    expect(finishEv.completed?.scoreAwarded).toBe(
      calculateMissionPayout(fragileMission, 'gold', hit1!.remaining)
    );

    // Repeated heavy impacts drain integrity to 0% and fail with cargo_destroyed
    sys.startMission(fragileMission.id);
    let destroyedOutcome = null;
    for (let i = 0; i < 6; i++) {
      // Advance past impact cooldown
      sys.update(0.5, 20 + i, new THREE.Vector3(fragileMission.startX, 4.7, fragileMission.startZ));
      const dmg = sys.applyCargoImpact(1.0, 'traffic');
      if (dmg?.failed) {
        destroyedOutcome = dmg.failed;
        break;
      }
    }
    expect(destroyedOutcome).not.toBeNull();
    expect(destroyedOutcome?.failReason).toBe('cargo_destroyed');
    expect(destroyedOutcome?.cargoIntegrity).toBe(0);
    expect(sys.getState()).toBe('failed');
  });

  it('handles SecurityError from restricted window.localStorage access without throwing', () => {
    const restrictedWindow = {};
    Object.defineProperty(restrictedWindow, 'localStorage', {
      get() {
        throw new DOMException('Storage access denied', 'SecurityError');
      },
    });
    (globalThis as { window?: unknown }).window = restrictedWindow;

    expect(() => {
      const sys = new MissionSystem('test:missions:restricted');
      const mission = MISSION_CATALOG[0];
      sys.startMission(mission.id);
      sys.update(10, 10, new THREE.Vector3(mission.endX, 4.7, mission.endZ));
      sys.resetRecords();
    }).not.toThrow();
  });

  it('computes street-grid-aware mission routes and drives the 3D navigation chevron (#48)', () => {
    // 1. Downtown Express route: (80, 0) -> (400, -400) should include a 90-degree city grid turn waypoint
    const cityRoute = computeMissionRoute(80, 0, 400, -400);
    expect(cityRoute.length).toBeGreaterThanOrEqual(2);
    expect(cityRoute[cityRoute.length - 1]).toEqual({ x: 400, z: -400 });
    // First waypoint should stay aligned on an avenue before turning
    expect(cityRoute[0].x === 80 || cityRoute[0].z === 0).toBe(true);

    // 1b. Near-destination turn (< 95m on a different avenue) must preserve the 90-degree avenue corner instead of cutting through blocks
    const nearTurnRoute = computeMissionRoute(320, -360, 400, -400);
    expect(nearTurnRoute.length).toBeGreaterThanOrEqual(2);
    expect(nearTurnRoute[0]).toEqual({ x: 320, z: -400 });
    expect(nearTurnRoute[nearTurnRoute.length - 1]).toEqual({ x: 400, z: -400 });

    // 1c. Wilderness Alpine Summit Run & Canyon Dash routes must follow curved highway centerlines
    const alpineMission = MISSION_CATALOG.find((m) => m.id === 'alpine-summit-run')!;
    const alpineRoute = computeMissionRoute(
      alpineMission.startX,
      alpineMission.startZ,
      alpineMission.endX,
      alpineMission.endZ
    );
    expect(alpineRoute.length).toBeGreaterThanOrEqual(8);
    for (const pt of alpineRoute) {
      expect(Math.abs(pt.x - getRoadCenterX(pt.z))).toBeLessThan(1.0);
    }

    const canyonMission = MISSION_CATALOG.find((m) => m.id === 'canyon-dash')!;
    const canyonRoute = computeMissionRoute(
      canyonMission.startX,
      canyonMission.startZ,
      canyonMission.endX,
      canyonMission.endZ
    );
    expect(canyonRoute.length).toBeGreaterThanOrEqual(8);
    for (const pt of canyonRoute) {
      if (pt.x < -480) {
        expect(Math.abs(pt.z - getCanyonRoadCenterZ(pt.x))).toBeLessThan(1.0);
      }
    }

    // 2. Cross-biome Canyon -> City -> Bridge -> Alps route should pass through Canyon gateway & Golden Bay Bridge
    const crossRoute = computeMissionRoute(-720, -100, 0, -980);
    expect(crossRoute.some((p) => p.x === -480 && p.z === -160)).toBe(true);
    expect(crossRoute.some((p) => p.x === 0 && p.z === -480)).toBe(true);
    expect(crossRoute[crossRoute.length - 1]).toEqual({ x: 0, z: -980 });

    // 3. 3D navigation chevron shows during active missions, tracks player & route, and hides on cancel
    const sys = new MissionSystem('test:missions:nav');
    expect(sys.getNavigationChevronState().visible).toBe(false);

    const mission = MISSION_CATALOG[0];
    sys.startMission(mission.id);
    sys.update(0.1, 1.0, new THREE.Vector3(mission.startX, 4.7, mission.startZ));

    const nav = sys.getNavigationChevronState();
    expect(nav.visible).toBe(true);
    expect(nav.y).toBeGreaterThan(6.5);
    expect(sys.getMinimapOverlay().routePoints?.length).toBeGreaterThanOrEqual(1);

    sys.cancelMission();
    expect(sys.getNavigationChevronState().visible).toBe(false);
  });
});
