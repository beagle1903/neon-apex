import * as THREE from 'three';
import type { CarPhysics } from '../vehicle/carPhysics';
import { CITY_CONFIG } from '../world/cityData';
import type { WeatherAtmosphere } from '../world/weather';
import type { ParticleSystem } from './particles';

export class VehicleVfxController {
  private particleTimer = 0;
  private sprayTimer = 0;
  private skidTimer = 0;
  private smokeTimer = 0;
  private bubbleTimer = 0;

  // Scratch forward vector reused across all vehicle particle emission paths (zero per-frame allocs)
  private readonly tmpForward = new THREE.Vector3();

  update(
    dt: number,
    car: CarPhysics,
    weather: WeatherAtmosphere,
    particles: ParticleSystem,
    vfxScale: number
  ): void {
    this.particleTimer += dt;
    this.sprayTimer += dt;
    this.skidTimer += dt;
    this.smokeTimer += dt;
    this.bubbleTimer += dt;

    // Rising foam & bubbles while sinking underwater
    if (car.isSubmerged) {
      if (this.bubbleTimer >= 0.085 / vfxScale) {
        this.bubbleTimer = 0;
        particles.spawnWaterBubble(car.position.x, car.submergedWaterY, car.position.z);
      }
      return;
    }

    const vfx = car.spec.vfx;
    const wheelR = car.spec.wheelRadius;

    // Progressive engine hood smoke & fire sparks based on damage %
    const smokeInterval = (car.isWrecked ? 0.04 : 0.075) / vfxScale;
    if (car.damage >= 35 && this.smokeTimer >= smokeInterval) {
      this.smokeTimer = 0;
      const fwd = car.getForward(this.tmpForward);
      const hoodX = car.position.x + fwd.x * vfx.hoodSmokeForward;
      const hoodY = car.position.y + vfx.hoodSmokeY;
      const hoodZ = car.position.z + fwd.z * vfx.hoodSmokeForward;
      const severe = car.damage >= 70;

      particles.spawnPuff(
        hoodX + (Math.random() - 0.5) * 0.55,
        hoodY,
        hoodZ + (Math.random() - 0.5) * 0.55,
        (Math.random() - 0.5) * 1.3,
        3.2 + Math.random() * 1.8,
        (Math.random() - 0.5) * 1.3,
        severe ? 0x1e242b : 0xdbe4ee,
        0.45,
        severe ? 2.25 : 1.55,
        severe ? 1.2 : 0.95
      );

      if (severe && Math.random() < (car.isWrecked ? 0.85 : 0.45)) {
        particles.spawnEmissive(
          hoodX + (Math.random() - 0.5) * 0.4,
          hoodY + 0.1,
          hoodZ + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 1.5,
          2.6 + Math.random() * 1.6,
          (Math.random() - 0.5) * 1.5,
          Math.random() < 0.5 ? 0xf97316 : 0xfacc15,
          0.32,
          0.95,
          0.45,
          1.35,
          2.4
        );
      }
    }

    const rearL = car.wheels[2];
    const rearR = car.wheels[3];
    const onOffroad =
      car.surface === 'grass' || car.surface === 'sand' || car.surface === 'shoulder';

    // Wet-road water spray / Alpine snow rooster tails behind grounded tires at speed
    const isSnowSpray = weather.snowFactor > 0.35;
    const sprayStrength = isSnowSpray ? weather.snowFactor : weather.wetness;
    const onSpraySurface =
      car.surface === 'road' ||
      car.surface === 'bridge' ||
      car.surface === 'ramp' ||
      car.surface === 'shoulder' ||
      (isSnowSpray && onOffroad);
    if (
      onSpraySurface &&
      sprayStrength > 0.18 &&
      car.speedKmh > 26 &&
      this.sprayTimer >= 0.04 / vfxScale
    ) {
      this.sprayTimer = 0;
      const fwd = car.getForward(this.tmpForward);
      const speedNorm = Math.min(1, (car.speedKmh - 24) / 140);
      const sprayIntensity = sprayStrength * (0.35 + speedNorm * 0.65);
      const backSpeed = Math.min(10, car.speedKmh * 0.055);
      const sprayBack = wheelR * 0.875;
      const sprayDrop = wheelR * 0.55;
      if (rearL.grounded) {
        particles.spawnTireSpray(
          rearL.worldPos.x - fwd.x * sprayBack,
          rearL.worldPos.y - sprayDrop,
          rearL.worldPos.z - fwd.z * sprayBack,
          -fwd.x * backSpeed,
          0.35 + speedNorm * 0.85,
          -fwd.z * backSpeed,
          sprayIntensity,
          isSnowSpray
        );
      }
      if (rearR.grounded) {
        particles.spawnTireSpray(
          rearR.worldPos.x - fwd.x * sprayBack,
          rearR.worldPos.y - sprayDrop,
          rearR.worldPos.z - fwd.z * sprayBack,
          -fwd.x * backSpeed,
          0.35 + speedNorm * 0.85,
          -fwd.z * backSpeed,
          sprayIntensity,
          isSnowSpray
        );
      }
    }

    if (this.particleTimer >= 0.032 / vfxScale) {
      this.particleTimer = 0;

      if (car.surface === 'water' && car.speedKmh > 12) {
        particles.spawnPuff(
          rearL.worldPos.x,
          CITY_CONFIG.WATER_Y + 0.15,
          rearL.worldPos.z,
          (Math.random() - 0.5) * 3,
          2.2 + Math.random() * 1.5,
          (Math.random() - 0.5) * 3,
          0xbae6fd,
          0.35,
          1.4,
          0.55
        );
        particles.spawnPuff(
          rearR.worldPos.x,
          CITY_CONFIG.WATER_Y + 0.15,
          rearR.worldPos.z,
          (Math.random() - 0.5) * 3,
          2.2 + Math.random() * 1.5,
          (Math.random() - 0.5) * 3,
          0xbae6fd,
          0.35,
          1.4,
          0.55
        );
      } else if (car.isDrifting) {
        const smokeColor = onOffroad ? 0xc2b280 : 0xe2e8f0;
        const tireBottomDrop = wheelR * 0.45;
        if (rearL.grounded) {
          particles.spawnPuff(
            rearL.worldPos.x,
            rearL.worldPos.y - tireBottomDrop,
            rearL.worldPos.z,
            (Math.random() - 0.5) * 1.5,
            0.8 + Math.random() * 0.8,
            (Math.random() - 0.5) * 1.5,
            smokeColor,
            0.35,
            1.45,
            0.65
          );
        }
        if (rearR.grounded) {
          particles.spawnPuff(
            rearR.worldPos.x,
            rearR.worldPos.y - tireBottomDrop,
            rearR.worldPos.z,
            (Math.random() - 0.5) * 1.5,
            0.8 + Math.random() * 0.8,
            (Math.random() - 0.5) * 1.5,
            smokeColor,
            0.35,
            1.45,
            0.65
          );
        }
      } else if (onOffroad && car.speedKmh > 30) {
        const w = Math.random() < 0.5 ? rearL : rearR;
        if (w.grounded) {
          particles.spawnPuff(
            w.worldPos.x,
            w.worldPos.y - wheelR * 0.5,
            w.worldPos.z,
            (Math.random() - 0.5) * 1.2,
            0.6 + Math.random() * 0.6,
            (Math.random() - 0.5) * 1.2,
            car.surface === 'sand' ? 0xd9a05b : 0xa39570,
            0.25,
            1.1,
            0.5
          );
        }
      }

      if (car.isBoosting) {
        const fwd = car.getForward(this.tmpForward);
        particles.spawnEmissive(
          car.position.x - fwd.x * vfx.exhaustBack,
          car.position.y + vfx.exhaustY,
          car.position.z - fwd.z * vfx.exhaustBack,
          -fwd.x * 7.5 + (Math.random() - 0.5) * 1.8,
          0.35,
          -fwd.z * 7.5 + (Math.random() - 0.5) * 1.8,
          Math.random() < 0.35 ? 0xe0f2fe : 0x38bdf8,
          0.26,
          0.62,
          0.24,
          1.3,
          0.4
        );
      }
    }

    if (car.isDrifting && this.skidTimer >= 0.03) {
      this.skidTimer = 0;
      const skidDrop = wheelR * 0.8;
      if (rearL.grounded) {
        particles.addSkidMark(
          rearL.worldPos.x,
          rearL.worldPos.y - skidDrop,
          rearL.worldPos.z,
          car.yaw
        );
      }
      if (rearR.grounded) {
        particles.addSkidMark(
          rearR.worldPos.x,
          rearR.worldPos.y - skidDrop,
          rearR.worldPos.z,
          car.yaw
        );
      }
    }
  }

  spawnCrashSparks(
    car: CarPhysics,
    impact: number,
    particles: ParticleSystem,
    densityScale: number
  ): void {
    const sparkCount = Math.max(
      2,
      Math.round(Math.min(16, 6 + Math.round(impact * 10)) * densityScale)
    );
    const sparkY = car.spec.vfx.sparkY;
    for (let i = 0; i < sparkCount; i++) {
      particles.spawnEmissive(
        car.position.x,
        car.position.y + sparkY,
        car.position.z,
        (Math.random() - 0.5) * 13,
        2.6 + Math.random() * 5.2,
        (Math.random() - 0.5) * 13,
        i % 2 === 0 ? 0xf59e0b : 0xfef08a,
        0.2,
        0.38,
        0.36 + Math.random() * 0.16,
        1.5,
        -11.5
      );
    }
  }

  spawnWreckFireball(car: CarPhysics, particles: ParticleSystem): void {
    for (let i = 0; i < 20; i++) {
      const isFire = i < 10;
      if (isFire) {
        particles.spawnEmissive(
          car.position.x + (Math.random() - 0.5) * 1.4,
          car.position.y + 0.35,
          car.position.z + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 6.5,
          2.8 + Math.random() * 4.8,
          (Math.random() - 0.5) * 6.5,
          i % 3 === 0 ? 0xfef08a : 0xf97316,
          0.58,
          1.7,
          0.58,
          1.45,
          2.2
        );
      } else {
        particles.spawnPuff(
          car.position.x + (Math.random() - 0.5) * 1.4,
          car.position.y + 0.35,
          car.position.z + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 6.5,
          2.5 + Math.random() * 5,
          (Math.random() - 0.5) * 6.5,
          0x1f2937,
          0.7,
          2.6,
          1.15,
          0.72,
          1.2
        );
      }
    }
  }
}
