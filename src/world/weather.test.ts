import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALPINE_SNOW_Z, WeatherSystem } from './weather';
import { DENSITY_MULTIPLIERS } from '../game/settings';

describe('WeatherSystem — State Controller, Biome Snow & Precipitation (T-04/T-05/T-06)', () => {
  it('cycles weather states smoothly and updates badge labels', () => {
    const weather = new WeatherSystem(0);
    const cityPos = new THREE.Vector3(0, 4, 18);
    const vel = new THREE.Vector3(0, 0, -20);

    expect(weather.getState()).toBe('clear');
    expect(weather.getBadgeLabel()).toBe('CLEAR');

    expect(weather.cycleWeather()).toBe('fog');
    expect(weather.getBadgeLabel()).toBe('FOG');
    for (let i = 0; i < 60; i++) weather.update(0.05, cityPos, vel);
    expect(weather.getAtmosphere().fogFactor).toBeGreaterThan(0.9);
    expect(weather.getAtmosphere().precipIntensity).toBeLessThan(0.05);

    expect(weather.cycleWeather()).toBe('rain');
    expect(weather.getBadgeLabel()).toBe('RAIN');
    for (let i = 0; i < 80; i++) weather.update(0.05, cityPos, vel);
    const rainAtmos = weather.getAtmosphere();
    expect(rainAtmos.wetness).toBeGreaterThan(0.65);
    expect(rainAtmos.precipIntensity).toBeGreaterThan(0.65);
    expect(rainAtmos.snowFactor).toBeLessThan(0.05);

    expect(weather.cycleWeather()).toBe('storm');
    expect(weather.getBadgeLabel()).toBe('STORM');

    expect(weather.cycleWeather()).toBe('snow');
    expect(weather.getBadgeLabel()).toBe('SNOW');
    expect(weather.getToastLabel()).toBe('SNOW');
    for (let i = 0; i < 80; i++) weather.update(0.05, cityPos, vel);
    const snowAtmos = weather.getAtmosphere();
    expect(snowAtmos.snowFactor).toBeGreaterThan(0.9);
    expect(snowAtmos.precipIntensity).toBeGreaterThan(0.65);
    expect(weather.getActiveParticleCounts().snow).toBeGreaterThan(200);
    expect(weather.getActiveParticleCounts().rain).toBe(0);

    expect(weather.cycleWeather()).toBe('clear');
    expect(weather.getBadgeLabel()).toBe('CLEAR');
    for (let i = 0; i < 100; i++) weather.update(0.05, cityPos, vel);
    expect(weather.getAtmosphere().snowFactor).toBeLessThan(0.05);
    expect(weather.getActiveParticleCounts().snow).toBe(0);
  });

  it('supports direct global snow selection across non-alpine and alpine coordinates (#61)', () => {
    const weather = new WeatherSystem(0);
    const cityPos = new THREE.Vector3(0, 4, 18);
    const alpinePos = new THREE.Vector3(0, 12, ALPINE_SNOW_Z - 45);
    const vel = new THREE.Vector3(0, 0, -22);

    weather.setWeather('snow', true);
    weather.update(0.05, cityPos, vel);
    expect(weather.getState()).toBe('snow');
    expect(weather.getBaseState()).toBe('snow');
    expect(weather.getBadgeLabel()).toBe('SNOW');
    expect(weather.getToastLabel()).toBe('SNOW');
    expect(weather.getAtmosphere().snowFactor).toBe(1);
    expect(weather.getActiveParticleCounts().snow).toBeGreaterThan(200);
    expect(weather.getActiveParticleCounts().rain).toBe(0);

    // Crossing into Alpine keeps global snow active without false state-change flicker
    const alpineEv = weather.update(0.05, alpinePos, vel);
    expect(alpineEv.effectiveStateChanged).toBe(false);
    expect(weather.getState()).toBe('snow');
    expect(weather.getBadgeLabel()).toBe('SNOW');
  });

  it('overrides active precipitation to snow north of Golden Bay (z < -920)', () => {
    const weather = new WeatherSystem(0);
    const cityPos = new THREE.Vector3(0, 4, 18);
    const alpinePos = new THREE.Vector3(0, 12, ALPINE_SNOW_Z - 45);
    const vel = new THREE.Vector3(0, 0, -25);

    weather.setWeather('rain', true);
    weather.update(0.05, cityPos, vel);
    expect(weather.getState()).toBe('rain');
    expect(weather.getActiveParticleCounts().rain).toBeGreaterThan(0);
    expect(weather.getActiveParticleCounts().snow).toBe(0);

    // Fast-travel to Alpine highway
    const transitionEv = weather.update(0.05, alpinePos, vel);
    expect(transitionEv.effectiveStateChanged).toBe(true);
    expect(transitionEv.newState).toBe('snow');
    expect(weather.getState()).toBe('snow');
    expect(weather.getBadgeLabel()).toBe('SNOW');

    for (let i = 0; i < 60; i++) weather.update(0.05, alpinePos, vel);
    expect(weather.getAtmosphere().snowFactor).toBeGreaterThan(0.9);
    expect(weather.getActiveParticleCounts().snow).toBeGreaterThan(200);
    expect(weather.getActiveParticleCounts().rain).toBe(0);

    // Storm-tier Alpine weather displays BLIZZARD badge and emits 0 rain streaks
    weather.setWeather('storm', false);
    for (let i = 0; i < 60; i++) weather.update(0.05, alpinePos, vel);
    expect(weather.getState()).toBe('snow');
    expect(weather.getBadgeLabel()).toBe('BLIZZARD');
    expect(weather.getToastLabel()).toBe('ALPINE BLIZZARD');
    expect(weather.getActiveParticleCounts().rain).toBe(0);
    expect(weather.getActiveParticleCounts().snow).toBeGreaterThan(400);

    // Returning south across Golden Bay restores storm/rain
    weather.setWeather('rain', false);
    const backEv = weather.update(0.05, cityPos, vel);
    expect(backEv.effectiveStateChanged).toBe(true);
    expect(backEv.newState).toBe('rain');
  });

  it('emits periodic lightning flashes and delayed thunder in storm mode', () => {
    const weather = new WeatherSystem(0);
    const cityPos = new THREE.Vector3(0, 4, 0);
    const vel = new THREE.Vector3(0, 0, -15);

    weather.setWeather('storm', true);
    let maxFlash = 0;
    let thunderCount = 0;

    // Simulate 16 seconds of storm
    for (let i = 0; i < 320; i++) {
      const ev = weather.update(0.05, cityPos, vel);
      maxFlash = Math.max(maxFlash, weather.getAtmosphere().lightningFlash);
      if (ev.thunderIntensity > 0) thunderCount++;
    }

    expect(maxFlash).toBeGreaterThan(0.7);
    expect(thunderCount).toBeGreaterThanOrEqual(1);
  });

  it('scales active rain and snow particle counts with weatherDensity setting', () => {
    const weather = new WeatherSystem(0);
    const cityPos = new THREE.Vector3(0, 4, 0);
    const alpinePos = new THREE.Vector3(0, 12, ALPINE_SNOW_Z - 50);
    const vel = new THREE.Vector3(0, 0, -20);

    weather.setWeather('storm', true);
    weather.setDensity(DENSITY_MULTIPLIERS.high);
    weather.update(0.05, cityPos, vel);
    const highRain = weather.getActiveParticleCounts().rain;

    weather.setDensity(DENSITY_MULTIPLIERS.low);
    weather.update(0.05, cityPos, vel);
    const lowRain = weather.getActiveParticleCounts().rain;

    expect(highRain).toBeGreaterThan(lowRain);
    expect(lowRain).toBeLessThanOrEqual(Math.ceil(highRain * DENSITY_MULTIPLIERS.low) + 2);

    // Verify snow also scales down on Low preset
    weather.setDensity(DENSITY_MULTIPLIERS.high);
    for (let i = 0; i < 80; i++) weather.update(0.05, alpinePos, vel);
    const highSnow = weather.getActiveParticleCounts().snow;

    weather.setDensity(DENSITY_MULTIPLIERS.low);
    weather.update(0.05, alpinePos, vel);
    const lowSnow = weather.getActiveParticleCounts().snow;

    expect(highSnow).toBeGreaterThan(lowSnow);
  });
});
