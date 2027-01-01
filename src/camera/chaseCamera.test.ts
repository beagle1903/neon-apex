import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ChaseCamera } from './chaseCamera';
import { CarPhysics } from '../vehicle/carPhysics';
import { getBlockBuildings } from '../world/cityData';

describe('ChaseCamera', () => {
  it('cycles through all four camera modes in order', () => {
    const cam = new ChaseCamera();
    expect(cam.mode).toBe('chase');
    expect(cam.cycleMode()).toBe('far');
    expect(cam.cycleMode()).toBe('hood');
    expect(cam.cycleMode()).toBe('showcase');
    expect(cam.cycleMode()).toBe('chase');
  });

  it('positions camera cleanly across modes and clamps above terrain and water floor', () => {
    const chaseCam = new ChaseCamera();
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 1900);
    const car = new CarPhysics();

    // Chase snap
    chaseCam.snap(camera, car);
    expect(camera.position.y).toBeGreaterThan(car.position.y);

    // Hood mode sits near front hood above chassis
    chaseCam.mode = 'hood';
    chaseCam.snap(camera, car);
    expect(camera.position.y).toBeCloseTo(car.position.y + 1.25, 2);

    // Submerged car clamps camera safely above water surface
    chaseCam.mode = 'chase';
    car.isSubmerged = true;
    car.submergedWaterY = -2.0;
    car.position.set(0, -9.0, -700);
    chaseCam.snap(camera, car);
    expect(camera.position.y).toBeGreaterThanOrEqual(car.submergedWaterY + 1.35);

    // Showcase orbit advances smoothly with dt
    chaseCam.mode = 'showcase';
    car.isSubmerged = false;
    car.teleportTo(0, 18, 0);
    chaseCam.snap(camera, car);
    const x0 = camera.position.x;
    chaseCam.update(camera, car, 0.5);
    expect(camera.position.x).not.toBeCloseTo(x0, 2);
  });

  it('scales FOV with speed/boost and avoids redundant updateProjectionMatrix calls once FOV converges', () => {
    const chaseCam = new ChaseCamera();
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 1900);
    const car = new CarPhysics();

    const projSpy = vi.spyOn(camera, 'updateProjectionMatrix');

    // Stationary at chase base FOV (62) -> FOV delta is 0, so updateProjectionMatrix is not called
    car.speedKmh = 0;
    car.isBoosting = false;
    chaseCam.snap(camera, car);
    expect(projSpy).not.toHaveBeenCalled();

    // Accelerate & boost -> FOV increases and updates projection matrix
    car.speedKmh = 180;
    car.isBoosting = true;
    chaseCam.update(camera, car, 0.05);
    expect(projSpy).toHaveBeenCalled();
    expect(camera.fov).toBeGreaterThan(62);

    // Converge FOV completely, then verify steady-state frames stop calling updateProjectionMatrix
    for (let i = 0; i < 60; i++) {
      chaseCam.update(camera, car, 0.1);
    }
    projSpy.mockClear();
    chaseCam.update(camera, car, 0.016);
    chaseCam.update(camera, car, 0.016);
    expect(projSpy).not.toHaveBeenCalled();
  });

  it('pulls CHASE, FAR, and SHOWCASE cameras clear of skyscraper facades to prevent building occlusion (#46)', () => {
    const buildings = getBlockBuildings(0, -1);
    expect(buildings.length).toBeGreaterThan(0);
    // Pick the westernmost building in block (0, -1) facing the x=0 avenue
    const tower = buildings.reduce((best, b) => (b.minX < best.minX ? b : best), buildings[0]);

    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 1900);
    const car = new CarPhysics();

    // Place the car adjacent to the building's west facade facing west (-X), so the camera behind it (+X) would land inside the tower
    car.teleportTo(tower.minX - 2.6, tower.z, Math.PI / 2);

    for (const mode of ['chase', 'far'] as const) {
      const chaseCam = new ChaseCamera();
      chaseCam.mode = mode;
      chaseCam.snap(camera, car);

      // Camera must stay strictly outside the building's west face (never clipping inside the tower AABB)
      const insideTower =
        camera.position.x > tower.minX &&
        camera.position.x < tower.maxX &&
        camera.position.z > tower.minZ &&
        camera.position.z < tower.maxZ &&
        camera.position.y < tower.maxY;
      expect(insideTower).toBe(false);
      expect(camera.position.x).toBeLessThanOrEqual(tower.minX - 0.35);

      // Smooth update frames must also remain clear of the facade
      for (let i = 0; i < 10; i++) {
        chaseCam.update(camera, car, 0.016);
        expect(camera.position.x).toBeLessThanOrEqual(tower.minX - 0.35);
      }
    }

    // Showcase orbit around the car adjacent to the tower must never enter the building interior across a full 360-degree sweep
    const showcaseCam = new ChaseCamera();
    showcaseCam.mode = 'showcase';
    showcaseCam.snap(camera, car);
    for (let i = 0; i < 40; i++) {
      showcaseCam.update(camera, car, 0.35);
      const inside =
        camera.position.x > tower.minX &&
        camera.position.x < tower.maxX &&
        camera.position.z > tower.minZ &&
        camera.position.z < tower.maxZ &&
        camera.position.y < tower.maxY;
      expect(inside).toBe(false);
    }
  });

  it('scales chase distance, camera height, and hood position for larger vehicles like Truck and Bus (#54)', () => {
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 1900);
    const chaseCam = new ChaseCamera();

    const sports = new CarPhysics('sports');
    sports.teleportTo(0, 18, 0);
    chaseCam.mode = 'chase';
    chaseCam.snap(camera, sports);
    const sportsDist = camera.position.z - sports.position.z;
    const sportsHeight = camera.position.y - sports.position.y;

    const truck = new CarPhysics('truck');
    truck.teleportTo(0, 18, 0);
    chaseCam.snap(camera, truck);
    const truckDist = camera.position.z - truck.position.z;
    const truckHeight = camera.position.y - truck.position.y;

    const bus = new CarPhysics('bus');
    bus.teleportTo(0, 18, 0);
    chaseCam.snap(camera, bus);
    const busDist = camera.position.z - bus.position.z;
    const busHeight = camera.position.y - bus.position.y;

    expect(truckDist).toBeGreaterThan(sportsDist + 2);
    expect(truckHeight).toBeGreaterThan(sportsHeight + 1);
    expect(busDist).toBeGreaterThan(truckDist + 2.5);
    expect(busHeight).toBeGreaterThan(truckHeight + 1.2);

    // Hood camera sits near the front windshield of the long bus
    chaseCam.mode = 'hood';
    chaseCam.snap(camera, bus);
    expect(bus.position.z - camera.position.z).toBeGreaterThan(3.5);
  });
});
