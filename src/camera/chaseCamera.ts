import * as THREE from 'three';
import { CarPhysics } from '../vehicle/carPhysics';
import { sampleSurface } from '../world/worldData';

export type CameraMode = 'chase' | 'far' | 'hood' | 'showcase';

export class ChaseCamera {
  mode: CameraMode = 'chase';
  private orbitAngle = 0.65;

  private readonly currentPos = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private initialized = false;

  cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'far', 'hood', 'showcase'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.mode;
  }

  snap(camera: THREE.PerspectiveCamera, car: CarPhysics): void {
    this.initialized = false;
    this.update(camera, car, 1);
  }

  update(camera: THREE.PerspectiveCamera, car: CarPhysics, dt: number): void {
    const fwd = car.getForward(this.tmpFwd);
    const right = car.getRight(this.tmpRight);

    if (this.mode === 'showcase') {
      this.orbitAngle += dt * 0.52;
      const radius = 5.4;
      const angle = car.yaw + this.orbitAngle;
      this.desiredPos.set(
        car.position.x + Math.sin(angle) * radius,
        car.position.y + 1.55,
        car.position.z + Math.cos(angle) * radius
      );
      const s = sampleSurface(this.desiredPos.x, this.desiredPos.z);
      const minY = Math.max(s.height, s.waterSurfaceY ?? -Infinity) + 1.3;
      if (this.desiredPos.y < minY) {
        this.desiredPos.y = minY;
      }
      this.desiredLook.set(car.position.x, Math.max(car.position.y + 0.35, car.isSubmerged ? car.submergedWaterY - 0.5 : -Infinity), car.position.z);
    } else if (this.mode === 'hood' && !car.isSubmerged) {
      this.desiredPos.copy(car.position).addScaledVector(fwd, 0.35);
      this.desiredPos.y += 1.25;
      this.desiredLook.copy(car.position).addScaledVector(fwd, 28);
      this.desiredLook.y += 0.85;
    } else {
      const dist = this.mode === 'far' ? 12.5 : 8.2;
      const height = this.mode === 'far' ? 5.2 : 3.35;
      const steerLead = -car.steerAngle * 2.2;

      const anchorY = car.isSubmerged ? Math.max(car.position.y, car.submergedWaterY) : car.position.y;
      this.desiredPos
        .set(car.position.x, anchorY, car.position.z)
        .addScaledVector(fwd, -dist)
        .addScaledVector(right, steerLead * 0.45);
      this.desiredPos.y += height;

      // Prevent camera from dipping below terrain or water surface
      const s = sampleSurface(this.desiredPos.x, this.desiredPos.z);
      const minFloor = Math.max(s.height, s.waterSurfaceY ?? -Infinity, car.isSubmerged ? car.submergedWaterY : -Infinity);
      if (this.desiredPos.y < minFloor + 1.5) {
        this.desiredPos.y = minFloor + 1.5;
      }

      this.desiredLook
        .copy(car.position)
        .addScaledVector(fwd, car.isSubmerged ? 1.5 : 6.5)
        .addScaledVector(right, steerLead * 0.35);
      this.desiredLook.y += car.isSubmerged ? 0.25 : 1.05;
    }

    if (!this.initialized) {
      this.currentPos.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
      this.initialized = true;
    } else {
      const posLerp = this.mode === 'hood' && !car.isSubmerged ? 1 : 1 - Math.exp(-7.5 * dt);
      const lookLerp = this.mode === 'hood' && !car.isSubmerged ? 1 : 1 - Math.exp(-11 * dt);
      this.currentPos.lerp(this.desiredPos, posLerp);
      this.currentLook.lerp(this.desiredLook, lookLerp);

      // Keep camera safely above the water plane even during lerp transitions
      if (car.isSubmerged && this.currentPos.y < car.submergedWaterY + 1.35) {
        this.currentPos.y = car.submergedWaterY + 1.35;
      }
    }

    // Dynamic FOV for crisp sense of speed (only recompute projection matrix when FOV meaningfully changes)
    const speedRatio = Math.min(1, car.speedKmh / 200);
    const baseFov = this.mode === 'showcase' ? 46 : this.mode === 'hood' ? 72 : 62;
    const targetFov = baseFov + speedRatio * 18 + (car.isBoosting ? 7 : 0);
    const nextFov = camera.fov + (targetFov - camera.fov) * Math.min(1, dt * 6);
    if (Math.abs(nextFov - camera.fov) > 0.01) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
  }
}
