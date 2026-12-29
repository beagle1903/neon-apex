import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ChaseCamera } from './chaseCamera';
import { CarPhysics } from '../vehicle/carPhysics';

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
});
