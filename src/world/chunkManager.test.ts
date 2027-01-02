import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ChunkManager } from './chunkManager';
import { getNearbyBuildingColliders } from './cityData';
import { SkyLifeSystem } from './skyDrones';
import { WORLD_CONFIG, getChunkGate, getRoadCenterX, getRoadSlopeX } from './worldData';

function createMockCanvas() {
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {},
    fillText() {},
    strokeText() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  return {
    width: 256,
    height: 256,
    getContext: () => ctx,
  };
}

describe('ChunkManager GPU Disposal & Batched City Signals (#40, #41)', () => {
  beforeEach(() => {
    (globalThis as { document?: unknown }).document = {
      createElement: () => createMockCanvas(),
    };
  });

  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });
  it('disposes chunk-unique geometries and chunk-owned InstancedMeshes without ever disposing sharedGeometries', () => {
    const cm = new ChunkManager();
    cm.setViewRadius(2);

    // Spy on every registered shared BufferGeometry (including trafficLensGeo)
    expect(cm.sharedGeometries.size).toBeGreaterThanOrEqual(20);
    const sharedDisposeSpies = Array.from(cm.sharedGeometries).map((geo) =>
      vi.spyOn(geo, 'dispose')
    );

    // Load city chunks (global cityBatch InstancedMeshes + chunk-unique terrain geometries)
    cm.initAround(0, 160);
    expect(cm.getLoadedChunkCount()).toBeGreaterThan(0);

    // Collect global city batch InstancedMeshes & chunk-unique geometries currently mounted
    const cityBatchSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    cm.group.children[0].traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        cityBatchSpies.push(vi.spyOn(obj, 'dispose'));
      }
    });

    const trackedUniqueGeoSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const seenGeos = new Set<THREE.BufferGeometry>();

    for (let i = 1; i < cm.group.children.length; i++) {
      const chunkGroup = cm.group.children[i];
      chunkGroup.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh &&
          !cm.sharedGeometries.has(obj.geometry) &&
          !seenGeos.has(obj.geometry)
        ) {
          seenGeos.add(obj.geometry);
          trackedUniqueGeoSpies.push(vi.spyOn(obj.geometry, 'dispose'));
        }
      });
    }

    expect(trackedUniqueGeoSpies.length).toBeGreaterThan(0);
    expect(cityBatchSpies.length).toBeGreaterThan(0);

    // Fast-travel far north to Alpine wilderness so all city chunks unload cleanly
    cm.update(0, -1100, 1.0, 0.2);

    // Every previously loaded city chunk terrain geometry & global city batch InstancedMesh must be disposed
    for (const spy of trackedUniqueGeoSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
    for (const spy of cityBatchSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }

    // Now load wilderness chunks (trees, rocks, cacti/posts, ramps/gates) and fast-travel back to city
    cm.initAround(-640, -160); // Red-Rock Canyon wilderness
    const wildInstancedSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const wildUniqueGeoSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const seenWildGeos = new Set<THREE.BufferGeometry>();

    for (let i = 1; i < cm.group.children.length; i++) {
      cm.group.children[i].traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          wildInstancedSpies.push(vi.spyOn(obj, 'dispose'));
        }
        if (
          obj instanceof THREE.Mesh &&
          !cm.sharedGeometries.has(obj.geometry) &&
          !seenWildGeos.has(obj.geometry)
        ) {
          seenWildGeos.add(obj.geometry);
          wildUniqueGeoSpies.push(vi.spyOn(obj.geometry, 'dispose'));
        }
      });
    }

    expect(wildUniqueGeoSpies.length).toBeGreaterThan(0);
    expect(wildInstancedSpies.length).toBeGreaterThan(0);

    // Fast-travel back to downtown city (unloads all canyon wilderness chunks)
    cm.initAround(0, 18);

    for (const spy of wildUniqueGeoSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
    for (const spy of wildInstancedSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }

    // Shrink view radius to trigger setViewRadius disposal path too
    cm.setViewRadius(1, 0, 18);

    // CRITICAL: No shared geometry (including trafficLensGeo) may EVER be disposed
    for (const spy of sharedDisposeSpies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('batches city traffic signals and city structures into compact global InstancedMeshes with live parity color cycling', () => {
    const cm = new ChunkManager();
    cm.setViewRadius(4);
    cm.initAround(0, 18);
    // Stream remaining chunks of the 9x9 grid
    for (let i = 0; i < 20; i++) {
      cm.update(0, 18, i * 0.1, 0.2);
    }

    let meshCount = 0;
    cm.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount++;
      }
    });

    // Across the entire 9x9 Neo Metro Downtown grid (81 chunks), total meshes should stay compact (< 150 vs > 1,300 before)
    expect(meshCount).toBeLessThan(150);

    // Advancing signal time from green phase (t=1) to red phase (t=10) updates batched lens colors without throwing
    expect(() => {
      cm.update(0, 18, 1.0, 0.2);
      cm.update(0, 18, 7.0, 0.2);
      cm.update(0, 18, 10.0, 0.8);
    }).not.toThrow();
  });

  it('reuses the nearby building collider buffer across calls without per-frame array allocations', () => {
    const a = getNearbyBuildingColliders(0, 18);
    const b = getNearbyBuildingColliders(80, -80);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(0);
    expect(typeof a[0].maxY).toBe('number');
  });

  it('modulates road/terrain roughness for wet/snow weather and fades daytime drone cones (#37, #44)', () => {
    const cm = new ChunkManager();
    cm.setViewRadius(1);
    cm.initAround(0, 18);

    // Dry road baseline
    cm.update(0, 18, 1.0, 0, 0, 0);
    const dry = cm.getWeatherMaterialState();
    expect(dry.cityRoadRoughness).toBeGreaterThan(0.8);

    // Wet rain/storm drops roughness & raises reflections
    cm.update(0, 18, 1.1, 0, 1.0, 0);
    const wet = cm.getWeatherMaterialState();
    expect(wet.cityRoadRoughness).toBeLessThan(0.25);
    expect(wet.highwayRoughness).toBeLessThan(0.25);
    expect(wet.cityRoadEnvMapIntensity).toBeGreaterThan(dry.cityRoadEnvMapIntensity + 1.0);
    expect(wet.terrainRoughness).toBeLessThan(dry.terrainRoughness - 0.3);

    // Alpine snow restores matte crystalline roughness
    cm.update(0, 18, 1.2, 0, 0.25, 1.0);
    const snow = cm.getWeatherMaterialState();
    expect(snow.cityRoadRoughness).toBeGreaterThan(0.65);

    // Sky drones fade scanner cones to 0 opacity in daylight and glow at night
    const skyLife = new SkyLifeSystem();
    skyLife.update(0.016, 1.0, 0);
    expect(skyLife.getDroneConeState()).toEqual({ opacity: 0, visible: false });
    skyLife.update(0.016, 2.0, 1.0);
    expect(skyLife.getDroneConeState().visible).toBe(true);
    expect(skyLife.getDroneConeState().opacity).toBeGreaterThan(0.2);
  });

  it('registers sidewalk concrete tree planters as solid prop colliders clear of city lanes (#46)', () => {
    const cm = new ChunkManager();
    cm.setViewRadius(1);
    cm.initAround(40, -40); // Downtown city block (0, -1)

    const nearby = cm.getNearbyPropColliders(40, -40);
    const planters = nearby.filter(
      (p) => p.kind === 'tree' && p.radius >= 1.0 && p.x >= 0 && p.x <= 80 && p.z >= -80 && p.z <= 0
    );
    // Each city block spawns 4 sidewalk planters around its perimeter
    expect(planters.length).toBeGreaterThanOrEqual(4);
    for (const p of planters) {
      // Planters sit on sidewalks (~13.5m from avenue centerline), clear of 11m road half-width
      const distX = Math.min(Math.abs(p.x - 0), Math.abs(p.x - 80));
      const distZ = Math.min(Math.abs(p.z - 0), Math.abs(p.z + 80));
      expect(Math.min(distX, distZ)).toBeGreaterThan(12);
    }
  });

  it('orients rendered highway boost gate meshes perpendicular to curved lanes, seats bases below grade, and triggers pickup across lane width (#68)', () => {
    // Pick a strongly curving Alpine highway boost gate chunk
    let targetGate = null;
    for (let cz = -24; cz <= -14; cz += 2) {
      const z = (cz + 0.5) * WORLD_CONFIG.CHUNK_SIZE;
      const roadX = getRoadCenterX(z);
      const cx = Math.floor(roadX / WORLD_CONFIG.CHUNK_SIZE);
      const g = getChunkGate(cx, cz);
      if (g && Math.abs(getRoadSlopeX(g.z)) > 0.35) {
        targetGate = g;
        break;
      }
    }
    expect(targetGate).not.toBeNull();
    const gate = targetGate!;

    const cm = new ChunkManager();
    cm.setViewRadius(1);
    cm.initAround(gate.x, gate.z);

    // Locate the rendered TorusGeometry boost gate mesh near gate.x/gate.z
    let gateMesh: THREE.Mesh | null = null;
    cm.group.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        obj.geometry instanceof THREE.TorusGeometry &&
        Math.hypot(obj.position.x - gate.x, obj.position.z - gate.z) < 0.5
      ) {
        gateMesh = obj;
      }
    });
    expect(gateMesh).not.toBeNull();
    const mesh = gateMesh!;

    // Geometry must be shared so streaming chunks never re-allocate or leak GPU buffers
    expect(cm.sharedGeometries.has(mesh.geometry)).toBe(true);

    // Compute world-space arch endpoints and verify they straddle the full highway perpendicularly
    mesh.updateMatrixWorld(true);
    const dxdz = getRoadSlopeX(gate.z);
    const len = Math.hypot(1, dxdz);
    const tangent = new THREE.Vector3(dxdz / len, 0, 1 / len);

    const posAttr = mesh.geometry.getAttribute('position');
    let minWorldY = Infinity;
    let maxWorldY = -Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      if (v.y < minWorldY) minWorldY = v.y;
      if (v.y > maxWorldY) maxWorldY = v.y;
    }

    // Bases must embed below road centerline grade so neither leg floats on slopes; apex clears tall vehicles
    expect(minWorldY).toBeLessThan(gate.y - 0.5);
    expect(maxWorldY).toBeGreaterThan(gate.y + 7.5);

    // Arch local +X axis in world space must be perpendicular to the highway tangent
    const worldSpanDir = new THREE.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion).normalize();
    expect(Math.abs(worldSpanDir.dot(tangent))).toBeLessThan(1e-6);

    // Driving through the outer lane (+6.5m from centerline along the arch span) must trigger pickup once
    const outerLaneX = gate.x + worldSpanDir.x * 6.5;
    const outerLaneZ = gate.z + worldSpanDir.z * 6.5;
    const hit = cm.checkGatePickup(outerLaneX, gate.y, outerLaneZ);
    expect(hit?.id).toBe(gate.id);
    // Already collected -> does not trigger again
    expect(cm.checkGatePickup(gate.x, gate.y, gate.z)).toBeNull();
  });
});
