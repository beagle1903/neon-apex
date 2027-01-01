import * as THREE from 'three';
import { CITY_CONFIG } from './cityData';

export type WeatherBaseState = 'clear' | 'fog' | 'rain' | 'storm' | 'snow';
export type WeatherState = WeatherBaseState;

export interface WeatherAtmosphere {
  state: WeatherState;
  baseState: WeatherBaseState;
  wetness: number; // 0..1 road surface wetness
  snowFactor: number; // 0..1 snow precipitation & road snow blend
  fogFactor: number; // 0..1 additional atmospheric fog
  overcastFactor: number; // 0..1 cloud cover dimming & sky desaturation
  precipIntensity: number; // 0..1 active precipitation intensity
  lightningFlash: number; // 0..1 instantaneous storm lightning pulse
  windStrength: number; // 0..1 wind gust strength
}

export interface WeatherUpdateEvents {
  thunderIntensity: number; // > 0 on the frame distant thunder should play
  effectiveStateChanged: boolean;
  newState: WeatherState;
}

export const ALPINE_SNOW_Z: number = CITY_CONFIG.BAY_END_Z; // -920

const BASE_WEATHER_CYCLE: readonly WeatherBaseState[] = ['clear', 'fog', 'rain', 'storm', 'snow'];

interface WeatherTargets {
  wetness: number;
  snowFactor: number;
  fogFactor: number;
  overcastFactor: number;
  precipIntensity: number;
  windStrength: number;
}

function getTargets(baseState: WeatherBaseState, effectiveState: WeatherState): WeatherTargets {
  if (effectiveState === 'snow') {
    const heavy = baseState === 'storm';
    return {
      wetness: heavy ? 0.28 : 0.2,
      snowFactor: 1.0,
      fogFactor: heavy ? 0.72 : 0.48,
      overcastFactor: heavy ? 0.72 : 0.52,
      precipIntensity: heavy ? 1.0 : 0.8,
      windStrength: heavy ? 0.82 : 0.4,
    };
  }

  switch (effectiveState) {
    case 'fog':
      return {
        wetness: 0.08,
        snowFactor: 0,
        fogFactor: 1.0,
        overcastFactor: 0.48,
        precipIntensity: 0,
        windStrength: 0.15,
      };
    case 'rain':
      return {
        wetness: 0.85,
        snowFactor: 0,
        fogFactor: 0.42,
        overcastFactor: 0.68,
        precipIntensity: 0.74,
        windStrength: 0.55,
      };
    case 'storm':
      return {
        wetness: 1.0,
        snowFactor: 0,
        fogFactor: 0.72,
        overcastFactor: 0.94,
        precipIntensity: 1.0,
        windStrength: 1.0,
      };
    default:
      // 'clear'
      return {
        wetness: 0,
        snowFactor: 0,
        fogFactor: 0,
        overcastFactor: 0,
        precipIntensity: 0,
        windStrength: 0.1,
      };
  }
}

function wrapCoord(val: number, center: number, span: number): number {
  const half = span * 0.5;
  let rel = val - center;
  rel = ((((rel + half) % span) + span) % span) - half;
  return center + rel;
}

function createSnowflakeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(235, 246, 255, 0.85)');
  grad.addColorStop(1, 'rgba(220, 240, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class WeatherSystem {
  readonly group = new THREE.Group();

  private baseState: WeatherBaseState = 'clear';
  private effectiveState: WeatherState = 'clear';
  private inAlpine = false;

  // Smooth transition scalars
  private wetness = 0;
  private snowFactor = 0;
  private fogFactor = 0;
  private overcastFactor = 0;
  private precipIntensity = 0;
  private lightningFlash = 0;
  private windStrength = 0.1;

  // Auto-weather progression (resets whenever player cycles manually)
  private autoCycleTimer = 0;
  private readonly autoCycleIntervalSec: number;

  // Storm lightning & delayed thunder state
  private lightningCooldown = 3.2;
  private secondaryFlashTimer = 0;
  private pendingThunderDelay = -1;
  private pendingThunderIntensity = 0;

  // Precipitation particle pools (single draw call each)
  private density = 1.0;
  private readonly maxRainDrops = 900;
  private readonly maxSnowFlakes = 800;
  private activeRainCount = 0;
  private activeSnowCount = 0;

  private readonly boxW = 72;
  private readonly boxH = 34;
  private readonly boxD = 72;
  private readonly boxYOffset = 10;

  private readonly rainData: Float32Array; // [x, y, z, speed] * maxRainDrops
  private readonly rainPositions: Float32Array; // 2 vertices * 3 floats * maxRainDrops
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly rainLines: THREE.LineSegments;

  private readonly snowData: Float32Array; // [x, y, z, speed, phase] * maxSnowFlakes
  private readonly snowPositions: Float32Array; // 3 floats * maxSnowFlakes
  private readonly snowGeo: THREE.BufferGeometry;
  private readonly snowMat: THREE.PointsMaterial;
  private readonly snowPoints: THREE.Points;

  private elapsed = 0;

  constructor(autoCycleIntervalSec = 120) {
    this.autoCycleIntervalSec = autoCycleIntervalSec;

    // 1. Rain streaks geometry (LineSegments)
    this.rainData = new Float32Array(this.maxRainDrops * 4);
    this.rainPositions = new Float32Array(this.maxRainDrops * 2 * 3);
    for (let i = 0; i < this.maxRainDrops; i++) {
      const idx = i * 4;
      this.rainData[idx] = (Math.random() - 0.5) * this.boxW;
      this.rainData[idx + 1] = (Math.random() - 0.5) * this.boxH + this.boxYOffset;
      this.rainData[idx + 2] = (Math.random() - 0.5) * this.boxD;
      this.rainData[idx + 3] = 34 + Math.random() * 12;
    }

    this.rainGeo = new THREE.BufferGeometry();
    const rainPosAttr = new THREE.BufferAttribute(this.rainPositions, 3);
    rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.rainGeo.setAttribute('position', rainPosAttr);
    this.rainGeo.setDrawRange(0, 0);

    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe8ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      fog: true,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.group.add(this.rainLines);

    // 2. Snowflakes geometry (Points)
    this.snowData = new Float32Array(this.maxSnowFlakes * 5);
    this.snowPositions = new Float32Array(this.maxSnowFlakes * 3);
    for (let i = 0; i < this.maxSnowFlakes; i++) {
      const idx = i * 5;
      this.snowData[idx] = (Math.random() - 0.5) * this.boxW;
      this.snowData[idx + 1] = (Math.random() - 0.5) * this.boxH + this.boxYOffset;
      this.snowData[idx + 2] = (Math.random() - 0.5) * this.boxD;
      this.snowData[idx + 3] = 3.2 + Math.random() * 2.4;
      this.snowData[idx + 4] = Math.random() * Math.PI * 2;
    }

    this.snowGeo = new THREE.BufferGeometry();
    const snowPosAttr = new THREE.BufferAttribute(this.snowPositions, 3);
    snowPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.snowGeo.setAttribute('position', snowPosAttr);
    this.snowGeo.setDrawRange(0, 0);

    const snowTex = createSnowflakeTexture();
    this.snowMat = new THREE.PointsMaterial({
      color: 0xf1f7ff,
      size: 0.42,
      ...(snowTex ? { map: snowTex } : {}),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      fog: true,
    });
    this.snowPoints = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.group.add(this.snowPoints);
  }

  private readonly atmosphereSnapshot: WeatherAtmosphere = {
    state: 'clear',
    baseState: 'clear',
    wetness: 0,
    snowFactor: 0,
    fogFactor: 0,
    overcastFactor: 0,
    precipIntensity: 0,
    lightningFlash: 0,
    windStrength: 0,
  };

  getAtmosphere(): WeatherAtmosphere {
    const snap = this.atmosphereSnapshot;
    snap.state = this.effectiveState;
    snap.baseState = this.baseState;
    snap.wetness = this.wetness;
    snap.snowFactor = this.snowFactor;
    snap.fogFactor = this.fogFactor;
    snap.overcastFactor = this.overcastFactor;
    snap.precipIntensity = this.precipIntensity;
    snap.lightningFlash = this.lightningFlash;
    snap.windStrength = this.windStrength;
    return snap;
  }

  getState(): WeatherState {
    return this.effectiveState;
  }

  getBaseState(): WeatherBaseState {
    return this.baseState;
  }

  getBadgeLabel(): string {
    switch (this.effectiveState) {
      case 'clear':
        return 'CLEAR';
      case 'fog':
        return 'FOG';
      case 'rain':
        return 'RAIN';
      case 'storm':
        return 'STORM';
      case 'snow':
        return this.baseState === 'storm' ? 'BLIZZARD' : 'SNOW';
    }
  }

  getToastLabel(): string {
    if (this.effectiveState === 'snow') {
      if (this.baseState === 'storm') return 'ALPINE BLIZZARD';
      if (this.inAlpine && this.baseState === 'rain') return 'ALPINE SNOW';
      return 'SNOW';
    }
    return this.getBadgeLabel();
  }

  setDensity(multiplier: number): void {
    this.density = Math.max(0.2, Math.min(1, multiplier));
  }

  getActiveParticleCounts(): {
    rain: number;
    snow: number;
    maxRain: number;
    maxSnow: number;
    density: number;
  } {
    return {
      rain: this.activeRainCount,
      snow: this.activeSnowCount,
      maxRain: this.maxRainDrops,
      maxSnow: this.maxSnowFlakes,
      density: this.density,
    };
  }

  cycleWeather(): WeatherState {
    const idx = BASE_WEATHER_CYCLE.indexOf(this.baseState);
    const next = BASE_WEATHER_CYCLE[(idx + 1) % BASE_WEATHER_CYCLE.length];
    this.setWeather(next, false);
    return this.effectiveState;
  }

  setWeather(state: WeatherBaseState, instant = false): void {
    this.baseState = state;
    this.autoCycleTimer = 0;
    this.effectiveState = this.resolveEffectiveState(this.baseState, this.inAlpine);

    if (this.effectiveState === 'storm') {
      this.lightningCooldown = Math.min(this.lightningCooldown, 2.2);
    } else {
      this.secondaryFlashTimer = 0;
      this.pendingThunderDelay = -1;
    }

    if (instant) {
      const targets = getTargets(this.baseState, this.effectiveState);
      this.wetness = targets.wetness;
      this.snowFactor = targets.snowFactor;
      this.fogFactor = targets.fogFactor;
      this.overcastFactor = targets.overcastFactor;
      this.precipIntensity = targets.precipIntensity;
      this.windStrength = targets.windStrength;
      this.lightningFlash = 0;
    }
  }

  private resolveEffectiveState(base: WeatherBaseState, inAlpine: boolean): WeatherState {
    if (base === 'snow') {
      return 'snow';
    }
    if (inAlpine && (base === 'rain' || base === 'storm')) {
      return 'snow';
    }
    return base;
  }

  update(
    dt: number,
    anchorPos: THREE.Vector3,
    carVelocity: THREE.Vector3,
    nightFactor = 0
  ): WeatherUpdateEvents {
    this.elapsed += dt;

    // 1. Optional gradual auto-weather progression
    if (this.autoCycleIntervalSec > 0) {
      this.autoCycleTimer += dt;
      if (this.autoCycleTimer >= this.autoCycleIntervalSec) {
        this.autoCycleTimer = 0;
        const idx = BASE_WEATHER_CYCLE.indexOf(this.baseState);
        this.baseState = BASE_WEATHER_CYCLE[(idx + 1) % BASE_WEATHER_CYCLE.length];
      }
    }

    // 2. Biome snow override north of Golden Bay (z < -920)
    const prevEffective = this.effectiveState;
    this.inAlpine = anchorPos.z < ALPINE_SNOW_Z;
    this.effectiveState = this.resolveEffectiveState(this.baseState, this.inAlpine);
    const effectiveStateChanged = prevEffective !== this.effectiveState;

    // 3. Smoothly interpolate atmospheric & surface scalars
    const targets = getTargets(this.baseState, this.effectiveState);
    const atmosLerp = 1 - Math.exp(-dt * 1.6);
    this.fogFactor += (targets.fogFactor - this.fogFactor) * atmosLerp;
    this.overcastFactor += (targets.overcastFactor - this.overcastFactor) * atmosLerp;
    this.precipIntensity += (targets.precipIntensity - this.precipIntensity) * atmosLerp;
    this.windStrength += (targets.windStrength - this.windStrength) * atmosLerp;

    const snowLerp = 1 - Math.exp(-dt * 1.9);
    this.snowFactor += (targets.snowFactor - this.snowFactor) * snowLerp;

    const wetRate = targets.wetness > this.wetness ? 0.55 : 0.28;
    const wetLerp = 1 - Math.exp(-dt * wetRate);
    this.wetness += (targets.wetness - this.wetness) * wetLerp;

    // 4. Storm lightning flash pulses & delayed thunder audio trigger
    this.lightningFlash *= Math.exp(-dt * 7.5);
    if (this.lightningFlash < 0.004) {
      this.lightningFlash = 0;
    }

    let thunderIntensity = 0;
    if (this.effectiveState === 'storm' && this.precipIntensity > 0.45) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningFlash = 0.92 + Math.random() * 0.08;
        this.lightningCooldown = 5.5 + Math.random() * 6.5;
        if (Math.random() < 0.48) {
          this.secondaryFlashTimer = 0.12 + Math.random() * 0.08;
        }
        this.pendingThunderDelay = 0.35 + Math.random() * 0.8;
        this.pendingThunderIntensity = 0.65 + Math.random() * 0.35;
      }

      if (this.secondaryFlashTimer > 0) {
        this.secondaryFlashTimer -= dt;
        if (this.secondaryFlashTimer <= 0) {
          this.lightningFlash = Math.max(this.lightningFlash, 0.62 + Math.random() * 0.25);
        }
      }
    } else {
      this.secondaryFlashTimer = 0;
    }

    if (this.pendingThunderDelay >= 0) {
      this.pendingThunderDelay -= dt;
      if (this.pendingThunderDelay <= 0) {
        thunderIntensity = this.pendingThunderIntensity;
        this.pendingThunderDelay = -1;
      }
    }

    // 5. Update precipitation particle fields
    this.updatePrecipitation(dt, anchorPos, carVelocity, nightFactor);

    return {
      thunderIntensity,
      effectiveStateChanged,
      newState: this.effectiveState,
    };
  }

  private updatePrecipitation(
    dt: number,
    anchorPos: THREE.Vector3,
    carVelocity: THREE.Vector3,
    nightFactor: number
  ): void {
    // Shift precipitation volume slightly ahead of car motion so rain/snow stays dense in front of camera
    const leadX = Math.max(-18, Math.min(18, carVelocity.x * 0.35));
    const leadZ = Math.max(-18, Math.min(18, carVelocity.z * 0.35));
    const cx = anchorPos.x + leadX;
    const cy = anchorPos.y + this.boxYOffset;
    const cz = anchorPos.z + leadZ;

    const isAlpineSnow = this.effectiveState === 'snow';
    const rainAmount = isAlpineSnow ? 0 : this.precipIntensity * (1 - this.snowFactor);
    const snowAmount = isAlpineSnow
      ? this.precipIntensity * Math.max(this.snowFactor, 0.25)
      : this.precipIntensity * this.snowFactor;

    const targetRain =
      rainAmount > 0.02
        ? Math.min(this.maxRainDrops, Math.round(this.maxRainDrops * this.density * rainAmount))
        : 0;
    const targetSnow =
      snowAmount > 0.02
        ? Math.min(this.maxSnowFlakes, Math.round(this.maxSnowFlakes * this.density * snowAmount))
        : 0;

    this.activeRainCount = targetRain;
    this.activeSnowCount = targetSnow;

    // Rain streaks
    if (targetRain > 0) {
      const windX = 3.5 * this.windStrength;
      const windZ = 1.8 * this.windStrength;
      const streakTime = 0.036 + this.windStrength * 0.014;
      const slantX = (-carVelocity.x * 0.55 + windX) * streakTime;
      const slantZ = (-carVelocity.z * 0.55 + windZ) * streakTime;

      const data = this.rainData;
      const pos = this.rainPositions;

      for (let i = 0; i < targetRain; i++) {
        const dIdx = i * 4;
        const fallSpeed = data[dIdx + 3] * (0.9 + this.windStrength * 0.25);

        let x = data[dIdx] + windX * dt;
        let y = data[dIdx + 1] - fallSpeed * dt;
        let z = data[dIdx + 2] + windZ * dt;

        x = wrapCoord(x, cx, this.boxW);
        y = wrapCoord(y, cy, this.boxH);
        z = wrapCoord(z, cz, this.boxD);

        data[dIdx] = x;
        data[dIdx + 1] = y;
        data[dIdx + 2] = z;

        const streakY = fallSpeed * streakTime;
        const pIdx = i * 6;
        pos[pIdx] = x;
        pos[pIdx + 1] = y;
        pos[pIdx + 2] = z;
        pos[pIdx + 3] = x - slantX;
        pos[pIdx + 4] = y + streakY;
        pos[pIdx + 5] = z - slantZ;
      }

      this.rainLines.visible = true;
      this.rainGeo.setDrawRange(0, targetRain * 2);
      (this.rainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.rainMat.opacity = Math.min(
        0.72,
        0.28 + rainAmount * 0.24 + nightFactor * 0.1 + this.lightningFlash * 0.25
      );
    } else {
      this.rainLines.visible = false;
      this.rainGeo.setDrawRange(0, 0);
    }

    // Snowflakes
    if (targetSnow > 0) {
      const windX = 2.4 * this.windStrength;
      const windZ = 1.2 * this.windStrength;
      const data = this.snowData;
      const pos = this.snowPositions;

      for (let i = 0; i < targetSnow; i++) {
        const dIdx = i * 5;
        const fallSpeed = data[dIdx + 3];
        const phase = data[dIdx + 4];
        const swayX = Math.sin(this.elapsed * 1.45 + phase) * 1.35;
        const swayZ = Math.cos(this.elapsed * 1.15 + phase * 1.3) * 1.1;

        let x = data[dIdx] + (windX + swayX) * dt;
        let y = data[dIdx + 1] - fallSpeed * dt;
        let z = data[dIdx + 2] + (windZ + swayZ) * dt;

        x = wrapCoord(x, cx, this.boxW);
        y = wrapCoord(y, cy, this.boxH);
        z = wrapCoord(z, cz, this.boxD);

        data[dIdx] = x;
        data[dIdx + 1] = y;
        data[dIdx + 2] = z;

        const pIdx = i * 3;
        pos[pIdx] = x;
        pos[pIdx + 1] = y;
        pos[pIdx + 2] = z;
      }

      this.snowPoints.visible = true;
      this.snowGeo.setDrawRange(0, targetSnow);
      (this.snowGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.snowMat.opacity = Math.min(0.92, 0.45 + snowAmount * 0.42);
    } else {
      this.snowPoints.visible = false;
      this.snowGeo.setDrawRange(0, 0);
    }
  }
}
