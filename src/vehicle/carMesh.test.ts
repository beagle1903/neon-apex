import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CarMesh } from './carMesh';
import { CarPhysics } from './carPhysics';
import { VEHICLE_IDS, VEHICLE_SPECS, getNextVehicleId } from './vehicleSpecs';

function createMockCanvas() {
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    quadraticCurveTo() {},
    fill() {},
    stroke() {},
    fillText() {},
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

describe('CarMesh dt-independent visual smoothing (#42)', () => {
  beforeEach(() => {
    (globalThis as { document?: unknown }).document = {
      createElement: () => createMockCanvas(),
    };
  });

  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });
  it('holds wing pitch and brake heat steady when dt === 0 and scales smoothly with real dt', () => {
    const physics = new CarPhysics();
    physics.isBraking = true;
    physics.speedKmh = 120;

    const meshPaused = new CarMesh();
    const initialPitch = meshPaused.getActiveWingPitch();
    const initialHeat = meshPaused.getBrakeHeat();

    // Paused frame (dt = 0) must not advance aero wing or brake heat
    meshPaused.sync(physics, 0.2, 1.0, 0, 0);
    expect(meshPaused.getActiveWingPitch()).toBe(initialPitch);
    expect(meshPaused.getBrakeHeat()).toBe(initialHeat);

    // 30Hz (10 steps * 1/30s) vs 120Hz (40 steps * 1/120s) over identical elapsed time (1/3s)
    const mesh30 = new CarMesh();
    for (let i = 0; i < 10; i++) {
      mesh30.sync(physics, 0.2, i / 30, 0, 1 / 30);
    }

    const mesh120 = new CarMesh();
    for (let i = 0; i < 40; i++) {
      mesh120.sync(physics, 0.2, i / 120, 0, 1 / 120);
    }

    expect(mesh30.getActiveWingPitch()).toBeCloseTo(mesh120.getActiveWingPitch(), 3);
    expect(mesh30.getBrakeHeat()).toBeCloseTo(mesh120.getBrakeHeat(), 3);
    expect(mesh30.getActiveWingPitch()).toBeGreaterThan(initialPitch);
    expect(mesh30.getBrakeHeat()).toBeGreaterThan(0.5);
  });

  it('keeps daytime FOG/RAIN headlights & neon underglow off while preserving bright night beams (#44)', () => {
    const physics = new CarPhysics();
    physics.isBoosting = false;
    const mesh = new CarMesh();

    // Midday FOG/RAIN (nightFactor = 0, lowVis = 0.74): lenses glow, but no harsh ground spot pools or neon underglow
    mesh.sync(physics, 0, 1.0, 0.74, 1 / 60);
    const dayRain = mesh.getLightingState();
    expect(dayRain.headSpotIntensity).toBe(0);
    expect(dayRain.underglowIntensity).toBe(0);
    expect(dayRain.headlightEmissive).toBeGreaterThan(2.0);
    expect(dayRain.drlEmissive).toBeGreaterThan(2.0);

    // Night driving (nightFactor = 1): full headlight ground beams & neon underglow active
    mesh.sync(physics, 1, 1.0, 0, 1 / 60);
    const night = mesh.getLightingState();
    expect(night.headSpotIntensity).toBeGreaterThan(20);
    expect(night.underglowIntensity).toBeGreaterThan(2.5);
  });

  it('switches cleanly across sports, suv, truck, and bus with cached rigs, distinct footprints, livery sync, and clean disposal (#54)', () => {
    const physics = new CarPhysics();
    const mesh = new CarMesh('sports');

    expect(getNextVehicleId('sports')).toBe('suv');
    expect(getNextVehicleId('suv')).toBe('truck');
    expect(getNextVehicleId('truck')).toBe('bus');
    expect(getNextVehicleId('bus')).toBe('sports');

    const lengths: Record<string, number> = {};
    const heights: Record<string, number> = {};

    for (const id of VEHICLE_IDS) {
      physics.setVehicle(id);
      physics.isBraking = true;
      physics.isBoosting = true;
      physics.damage = 40;
      mesh.sync(physics, 1, 1.2, 0, 1 / 60);

      expect(mesh.getVehicleId()).toBe(id);

      // Measure bounding box of built vehicle rig to verify clearly distinct silhouettes/dimensions
      const box = new THREE.Box3().setFromObject(mesh.group);
      const size = box.getSize(new THREE.Vector3());
      lengths[id] = size.z;
      heights[id] = size.y;

      const lightState = mesh.getLightingState();
      expect(lightState.headSpotIntensity).toBeGreaterThan(20);
      expect(lightState.underglowIntensity).toBeGreaterThan(2.5);
    }

    // Bus is markedly longer and taller than Truck, SUV, and Sports coupe
    expect(lengths.bus).toBeGreaterThan(lengths.truck + 2.5);
    expect(lengths.truck).toBeGreaterThan(lengths.sports + 0.8);
    expect(heights.bus).toBeGreaterThan(heights.truck);
    expect(heights.truck).toBeGreaterThan(heights.sports + 0.8);
    expect(heights.suv).toBeGreaterThan(heights.sports + 0.3);

    // Switching back reuses cached rigs without rebuilding
    expect(mesh.getCachedVehicleCount()).toBe(4);
    mesh.setVehicle('sports');
    expect(mesh.getCachedVehicleCount()).toBe(4);

    // Paint livery cycling works across switched models
    const nextPaint = mesh.cyclePaint();
    expect(nextPaint).toBe('MIDNIGHT COBALT');
    mesh.setVehicle('bus');
    expect(mesh.getLiveryName()).toBe('MIDNIGHT COBALT');
    expect(VEHICLE_SPECS.bus.name).toBe('Metro Bus');

    // Clean WebGL lifecycle disposal
    mesh.dispose();
    expect(mesh.getCachedVehicleCount()).toBe(0);
  });

  it('keeps default sports car geometry streamlined while giving the Curved SUV richer detail (#59, #60)', () => {
    const countVertices = (root: THREE.Object3D): number => {
      let total = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const pos = obj.geometry.getAttribute('position');
          if (pos) total += pos.count;
        }
      });
      return total;
    };

    const mesh = new CarMesh('sports');
    const sportsVerts = countVertices(mesh.group);

    mesh.setVehicle('suv');
    const suvVerts = countVertices(mesh.group);

    // Curved SUV now carries visibly richer sculpted/cabin detail than the streamlined sports car
    expect(suvVerts).toBeGreaterThan(sportsVerts);
    mesh.dispose();
  });
});
