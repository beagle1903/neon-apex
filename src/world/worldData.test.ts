import { describe, expect, it } from 'vitest';
import { CITY_CONFIG } from './cityData';
import { POND_WATER_Y, getCanyonRoadCenterZ, sampleSurface } from './worldData';

describe('worldData.sampleSurface', () => {
  it('classifies downtown start avenue as dry road', () => {
    const sample = sampleSurface(0, 18);
    expect(sample.surface).toBe('road');
    expect(sample.waterSurfaceY).toBeNull();
    expect(sample.height).toBeCloseTo(CITY_CONFIG.GROUND_Y, 2);
  });

  it('classifies Golden Bay Bridge deck as dry bridge above water', () => {
    const sample = sampleSurface(0, -720);
    expect(sample.surface).toBe('bridge');
    expect(sample.waterSurfaceY).toBeNull();
    expect(sample.height).toBeGreaterThan(CITY_CONFIG.GROUND_Y + 5);
  });

  it('detects Coastal Bay sea with true seabed depth below WATER_Y', () => {
    const sample = sampleSurface(200, -700);
    expect(sample.surface).toBe('water');
    expect(sample.waterSurfaceY).toBe(CITY_CONFIG.WATER_Y);
    expect(sample.height).toBeLessThan(CITY_CONFIG.WATER_Y);
  });

  it('detects Central Park pond as water with true lakebed depth below POND_WATER_Y', () => {
    const sample = sampleSurface(0, 160);
    expect(sample.surface).toBe('water');
    expect(sample.waterSurfaceY).toBe(POND_WATER_Y);
    expect(sample.height).toBeLessThan(POND_WATER_Y - 1);
  });

  it('classifies Red-Rock Canyon highway centerline as dry road', () => {
    const x = -720;
    const z = getCanyonRoadCenterZ(x);
    const sample = sampleSurface(x, z);
    expect(sample.surface).toBe('road');
    expect(sample.waterSurfaceY).toBeNull();
  });
});
