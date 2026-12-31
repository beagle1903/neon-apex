import * as THREE from 'three';
import type { CarPhysics } from '../vehicle/carPhysics';
import { sampleSurface } from '../world/worldData';
import { type BoxCollider, getNearbyBuildingColliders } from '../world/cityData';

export type CameraMode = 'chase' | 'far' | 'hood' | 'showcase';

function intersectSegmentBox(
  ax: number,
  ay: number,
  az: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxT: number
): number | null {
  let tMin = 0;
  let tMax = maxT;

  if (Math.abs(dx) < 1e-6) {
    if (ax < minX || ax > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t0 = (minX - ax) * inv;
    let t1 = (maxX - ax) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-6) {
    if (ay < minY || ay > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t0 = (minY - ay) * inv;
    let t1 = (maxY - ay) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < minZ || az > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t0 = (minZ - az) * inv;
    let t1 = (maxZ - az) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return null;
  }

  return tMin;
}

export class ChaseCamera {
  mode: CameraMode = 'chase';
  private orbitAngle = 0.65;

  private readonly currentPos = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly anchorPos = new THREE.Vector3();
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

  private clampForBuildingOcclusion(
    anchor: THREE.Vector3,
    target: THREE.Vector3,
    colliders: readonly BoxCollider[]
  ): boolean {
    if (colliders.length === 0) return false;

    const dx = target.x - anchor.x;
    const dy = target.y - anchor.y;
    const dz = target.z - anchor.z;
    if (dx * dx + dy * dy + dz * dz < 1e-4) return false;

    const pad = 0.72;
    let bestT = 1.0;

    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      const hitT = intersectSegmentBox(
        anchor.x,
        anchor.y,
        anchor.z,
        dx,
        dy,
        dz,
        b.minX - pad,
        b.maxX + pad,
        -50,
        b.maxY + 0.4,
        b.minZ - pad,
        b.maxZ + pad,
        bestT
      );

      if (hitT !== null) {
        if (hitT > 0.001) {
          bestT = hitT;
        } else {
          // Anchor itself is within the padding margin; test against tighter facade bounds
          const tightT = intersectSegmentBox(
            anchor.x,
            anchor.y,
            anchor.z,
            dx,
            dy,
            dz,
            b.minX - 0.18,
            b.maxX + 0.18,
            -50,
            b.maxY + 0.2,
            b.minZ - 0.18,
            b.maxZ + 0.18,
            bestT
          );
          if (tightT !== null && tightT > 0.001) {
            bestT = tightT;
          }
        }
      }
    }

    let occluded = false;
    if (bestT < 1.0) {
      target.set(anchor.x + dx * bestT, anchor.y + dy * bestT, anchor.z + dz * bestT);
      occluded = true;
    }

    // Safety push-out: guarantee camera point never rests inside any building AABB
    const safePad = 0.42;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (target.y > b.maxY + 0.35) continue;
      if (
        target.x > b.minX - safePad &&
        target.x < b.maxX + safePad &&
        target.z > b.minZ - safePad &&
        target.z < b.maxZ + safePad
      ) {
        const penLeft = Math.abs(target.x - (b.minX - safePad));
        const penRight = Math.abs(b.maxX + safePad - target.x);
        const penTop = Math.abs(target.z - (b.minZ - safePad));
        const penBot = Math.abs(b.maxZ + safePad - target.z);
        const minPen = Math.min(penLeft, penRight, penTop, penBot);
        if (minPen === penLeft) target.x = b.minX - safePad;
        else if (minPen === penRight) target.x = b.maxX + safePad;
        else if (minPen === penTop) target.z = b.minZ - safePad;
        else target.z = b.maxZ + safePad;
        occluded = true;
      }
    }

    return occluded;
  }

  update(camera: THREE.PerspectiveCamera, car: CarPhysics, dt: number): void {
    const fwd = car.getForward(this.tmpFwd);
    const right = car.getRight(this.tmpRight);
    const camSpec = car.spec.camera;
    const isHood = this.mode === 'hood' && !car.isSubmerged;
    const anchorY = car.isSubmerged
      ? Math.max(car.position.y, car.submergedWaterY)
      : car.position.y;
    this.anchorPos.set(car.position.x, anchorY + camSpec.occlusionAnchorY, car.position.z);

    if (this.mode === 'showcase') {
      this.orbitAngle += dt * 0.52;
      const radius = camSpec.showcaseRadius;
      const angle = car.yaw + this.orbitAngle;
      this.desiredPos.set(
        car.position.x + Math.sin(angle) * radius,
        car.position.y + camSpec.showcaseHeight,
        car.position.z + Math.cos(angle) * radius
      );
      const s = sampleSurface(this.desiredPos.x, this.desiredPos.z);
      const minY = Math.max(s.height, s.waterSurfaceY ?? -Infinity) + 1.3;
      if (this.desiredPos.y < minY) {
        this.desiredPos.y = minY;
      }
      this.desiredLook.set(
        car.position.x,
        Math.max(
          car.position.y + camSpec.showcaseLookY,
          car.isSubmerged ? car.submergedWaterY - 0.5 : -Infinity
        ),
        car.position.z
      );
    } else if (isHood) {
      this.desiredPos.copy(car.position).addScaledVector(fwd, camSpec.hoodForward);
      this.desiredPos.y += camSpec.hoodHeight;
      this.desiredLook.copy(car.position).addScaledVector(fwd, 28);
      this.desiredLook.y += camSpec.hoodLookY;
    } else {
      const dist = this.mode === 'far' ? camSpec.farDist : camSpec.chaseDist;
      const height = this.mode === 'far' ? camSpec.farHeight : camSpec.chaseHeight;
      const steerLead = -car.steerAngle * 2.2;

      this.desiredPos
        .set(car.position.x, anchorY, car.position.z)
        .addScaledVector(fwd, -dist)
        .addScaledVector(right, steerLead * 0.45);
      this.desiredPos.y += height;

      // Prevent camera from dipping below terrain or water surface
      const s = sampleSurface(this.desiredPos.x, this.desiredPos.z);
      const minFloor = Math.max(
        s.height,
        s.waterSurfaceY ?? -Infinity,
        car.isSubmerged ? car.submergedWaterY : -Infinity
      );
      if (this.desiredPos.y < minFloor + 1.5) {
        this.desiredPos.y = minFloor + 1.5;
      }

      this.desiredLook
        .copy(car.position)
        .addScaledVector(fwd, car.isSubmerged ? 1.5 : camSpec.chaseLookAhead)
        .addScaledVector(right, steerLead * 0.35);
      this.desiredLook.y += car.isSubmerged ? 0.25 : camSpec.chaseLookY;
    }

    const nearbyColliders = isHood
      ? null
      : getNearbyBuildingColliders(car.position.x, car.position.z);
    if (nearbyColliders) {
      this.clampForBuildingOcclusion(this.anchorPos, this.desiredPos, nearbyColliders);
    }

    if (!this.initialized) {
      this.currentPos.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
      this.initialized = true;
    } else {
      const posLerp = isHood ? 1 : 1 - Math.exp(-7.5 * dt);
      const lookLerp = isHood ? 1 : 1 - Math.exp(-11 * dt);
      this.currentPos.lerp(this.desiredPos, posLerp);
      this.currentLook.lerp(this.desiredLook, lookLerp);

      // Keep camera safely clear of skyscraper facades even during rapid drift/spin transitions
      if (nearbyColliders) {
        this.clampForBuildingOcclusion(this.anchorPos, this.currentPos, nearbyColliders);
      }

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
