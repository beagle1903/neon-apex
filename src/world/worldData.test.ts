import { describe, expect, it } from 'vitest';
import { CITY_CONFIG, getBridgeHeight } from './cityData';
import { POND_WATER_Y, getCanyonRoadCenterZ, sampleSurface } from './worldData';

describe('worldData.sampleSurface', () => {
  it('classifies downtown start avenue as dry road', () => {
    const sample = sampleSurface(0, 18);
    expect(sample.surface).toBe('road');
    expect(sample.waterSurfaceY).toBeNull();
    expect(sample.height).toBeCloseTo(CITY_CONFIG.GROUND_Y, 2);
  });

  it('classifies Golden Bay Bridge deck as dry bridge with zero-slope smooth endpoints (#45)', () => {
    const sample = sampleSurface(0, -720);
    expect(sample.surface).toBe('bridge');
    expect(sample.waterSurfaceY).toBeNull();
    expect(sample.height).toBeCloseTo(CITY_CONFIG.BRIDGE_PEAK_Y, 2);

    const startH = getBridgeHeight(0, CITY_CONFIG.BRIDGE_START_Z)!;
    const startNextH = getBridgeHeight(0, CITY_CONFIG.BRIDGE_START_Z - 1.0)!;
    const endH = getBridgeHeight(0, CITY_CONFIG.BRIDGE_END_Z)!;
    const endPrevH = getBridgeHeight(0, CITY_CONFIG.BRIDGE_END_Z + 1.0)!;

    expect(startH).toBeCloseTo(CITY_CONFIG.GROUND_Y, 4);
    expect(endH).toBeCloseTo(CITY_CONFIG.GROUND_Y, 4);
    // Cosine-bell arch has dY/dZ = 0 at both endpoints (1m step rises < 0.01m vs ~0.13m with sine arch)
    expect(Math.abs(startNextH - startH)).toBeLessThan(0.01);
    expect(Math.abs(endPrevH - endH)).toBeLessThan(0.01);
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

  it('classifies the entire Red-Rock Canyon highway corridor as dry road above WATER_Y', () => {
    for (let x = -1350; x <= -485; x += 5) {
      const cz = getCanyonRoadCenterZ(x);
      for (const laneOff of [-3.5, 0, 3.5]) {
        const sample = sampleSurface(x, cz + laneOff);
        expect(sample.surface).toBe('road');
        expect(sample.waterSurfaceY).toBeNull();
        expect(sample.height).toBeGreaterThan(CITY_CONFIG.WATER_Y + 0.5);
      }
    }
  });

  it('flattens terrain and classifies outer lanes of all 4 city perimeter avenues as road', () => {
    const perimeterSpots: Array<[number, number]> = [
      [483, 120], // East avenue outer lane
      [485, -120], // East avenue outer lane near hills
      [490, 405], // SE corner intersection outer corner
      [-485, 120], // West avenue outer lane
      [120, 405], // South avenue outer lane
      [120, -485], // North waterfront avenue outer lane
    ];
    for (const [x, z] of perimeterSpots) {
      const sample = sampleSurface(x, z);
      expect(sample.surface).toBe('road');
      expect(sample.height).toBeCloseTo(CITY_CONFIG.GROUND_Y, 4);
    }
  });
});
