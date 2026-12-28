import { describe, expect, it } from 'vitest';
import { ParticleSystem } from './particles';
import { DENSITY_MULTIPLIERS } from '../game/settings';

describe('ParticleSystem.setDensity', () => {
  it('scales active particle and skid mark pool capacities with weatherDensity presets', () => {
    const ps = new ParticleSystem();
    const high = ps.getActiveLimits();
    expect(high.density).toBe(1);

    ps.setDensity(DENSITY_MULTIPLIERS.normal);
    const normal = ps.getActiveLimits();
    expect(normal.maxParticles).toBeLessThan(high.maxParticles);
    expect(normal.maxSkids).toBeLessThan(high.maxSkids);

    ps.setDensity(DENSITY_MULTIPLIERS.low);
    const low = ps.getActiveLimits();
    expect(low.maxParticles).toBeLessThan(normal.maxParticles);
    expect(low.maxSkids).toBeLessThan(normal.maxSkids);

    // Restoring high restores full capacity cleanly
    ps.setDensity(DENSITY_MULTIPLIERS.high);
    expect(ps.getActiveLimits().maxParticles).toBe(high.maxParticles);
  });

  it('keeps particle updates and bursts safe across downscale and upscale transitions', () => {
    const ps = new ParticleSystem();
    ps.spawnWaterSplash(0, 0, 0, 1);
    ps.spawnLandingBurst(0, 0, 0, 1);
    ps.spawnPropDebris(0, 0, 0, 'rock', 0.9);
    ps.update(0.05);

    ps.setDensity(DENSITY_MULTIPLIERS.low);
    ps.spawnWaterSplash(0, 0, 0, 1);
    ps.update(0.05);

    ps.setDensity(DENSITY_MULTIPLIERS.high);
    ps.spawnPropDebris(0, 0, 0, 'tree', 0.7);
    ps.spawnTireSpray(0, 0.2, 0, 0, 0.5, 4, 0.8, false);
    ps.spawnTireSpray(0, 0.2, 0, 0, 0.5, 4, 0.9, true);
    ps.update(0.05);

    expect(ps.getActiveLimits().density).toBe(1);
  });
});
