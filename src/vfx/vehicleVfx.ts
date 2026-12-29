import * as THREE from 'three';
import { CarPhysics } from '../vehicle/carPhysics';
import { CITY_CONFIG } from '../world/cityData';
import type { WeatherAtmosphere } from '../world/weather';
import { ParticleSystem } from './particles';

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

    // Progressive engine hood smoke & fire sparks based on damage %
    const smokeInterval = (car.isWrecked ? 0.04 : 0.075) / vfxScale;
    if (car.damage >= 35 && this.smokeTimer >= smokeInterval) {
      this.smokeTimer = 0;
      const fwd = car.getForward(this.tmpForward);
      const hoodX = car.position.x + fwd.x * 1.15;
      const hoodY = car.position.y + 0.72;
      const hoodZ = car.position.z + fwd.z * 1.15;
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
        particles.spawnPuff(
          hoodX + (Math.random() - 0.5) * 0.4,
          hoodY + 0.1,
          hoodZ + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 1.5,
          2.6 + Math.random() * 1.6,
          (Math.random() - 0.5) * 1.5,
          Math.random() < 0.5 ? 0xf97316 : 0xfacc15,
          0.3,
          0.9,
          0.45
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
      if (rearL.grounded) {
        particles.spawnTireSpray(
          rearL.worldPos.x - fwd.x * 0.35,
          rearL.worldPos.y - 0.22,
          rearL.worldPos.z - fwd.z * 0.35,
          -fwd.x * backSpeed,
          0.35 + speedNorm * 0.85,
          -fwd.z * backSpeed,
          sprayIntensity,
          isSnowSpray
        );
      }
      if (rearR.grounded) {
        particles.spawnTireSpray(
          rearR.worldPos.x - fwd.x * 0.35,
          rearR.worldPos.y - 0.22,
          rearR.worldPos.z - fwd.z * 0.35,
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
        if (rearL.grounded) {
          particles.spawnPuff(
            rearL.worldPos.x,
            rearL.worldPos.y - 0.18,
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
            rearR.worldPos.y - 0.18,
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
            w.worldPos.y - 0.2,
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
        particles.spawnPuff(
          car.position.x - fwd.x * 2.2,
          car.position.y - 0.05,
          car.position.z - fwd.z * 2.2,
          -fwd.x * 6 + (Math.random() - 0.5) * 2,
          0.3,
          -fwd.z * 6 + (Math.random() - 0.5) * 2,
          0x38bdf8,
          0.22,
          0.55,
          0.24
        );
      }
    }

    if (car.isDrifting && this.skidTimer >= 0.03) {
      this.skidTimer = 0;
      if (rearL.grounded) {
        particles.addSkidMark(rearL.worldPos.x, rearL.worldPos.y - 0.32, rearL.worldPos.z, car.yaw);
      }
      if (rearR.grounded) {
        particles.addSkidMark(rearR.worldPos.x, rearR.worldPos.y - 0.32, rearR.worldPos.z, car.yaw);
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
      Math.round(Math.min(14, 5 + Math.round(impact * 10)) * densityScale)
    );
    for (let i = 0; i < sparkCount; i++) {
      particles.spawnPuff(
        car.position.x,
        car.position.y + 0.15,
        car.position.z,
        (Math.random() - 0.5) * 11,
        2.2 + Math.random() * 4.5,
        (Math.random() - 0.5) * 11,
        i % 2 === 0 ? 0xf59e0b : 0xfef08a,
        0.18,
        0.38,
        0.34
      );
    }
  }

  spawnWreckFireball(car: CarPhysics, particles: ParticleSystem): void {
    for (let i = 0; i < 18; i++) {
      const isFire = i < 8;
      particles.spawnPuff(
        car.position.x + (Math.random() - 0.5) * 1.4,
        car.position.y + 0.35,
        car.position.z + (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 7,
        2.5 + Math.random() * 5,
        (Math.random() - 0.5) * 7,
        isFire ? 0xf97316 : 0x1f2937,
        isFire ? 0.55 : 0.7,
        isFire ? 1.6 : 2.6,
        isFire ? 0.55 : 1.15
      );
    }
  }
}
