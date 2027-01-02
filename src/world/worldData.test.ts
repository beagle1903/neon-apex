import { describe, expect, it } from 'vitest';
import { CITY_CONFIG, getBridgeHeight } from './cityData';
import {
  POND_WATER_Y,
  WORLD_CONFIG,
  getCanyonRoadCenterZ,
  getChunkGate,
  getRoadCenterX,
  getRoadSlopeX,
  getRoadYaw,
  sampleSurface,
} from './worldData';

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

describe('worldData boost gates & road yaw alignment (#68)', () => {
  it('aligns getRoadYaw with northbound road tangent and orients every boost gate perpendicular to curving highways', () => {
    let checkedCount = 0;
    let curvedCount = 0;

    for (let cz = -28; cz <= 24; cz++) {
      const z = (cz + 0.5) * WORLD_CONFIG.CHUNK_SIZE;
      const roadX = getRoadCenterX(z);
      const cx = Math.floor(roadX / WORLD_CONFIG.CHUNK_SIZE);
      const gate = getChunkGate(cx, cz);
      if (!gate) continue;

      checkedCount++;
      const dxdz = getRoadSlopeX(gate.z);
      const len = Math.hypot(1, dxdz);
      if (Math.abs(dxdz) > 0.35) curvedCount++;

      // Southbound highway tangent T = (dxdz, 0, 1) / len
      const tx = dxdz / len;
      const tz = 1 / len;

      // Three.js rotation.y = yaw maps local +X (arch span) -> (cos(yaw), 0, -sin(yaw))
      // and local +Z (arch drive-through normal) -> (sin(yaw), 0, cos(yaw))
      const spanX = Math.cos(gate.yaw);
      const spanZ = -Math.sin(gate.yaw);
      const normalX = Math.sin(gate.yaw);
      const normalZ = Math.cos(gate.yaw);

      // Arch span must be orthogonal to road tangent; drive-through normal must align with road tangent
      expect(Math.abs(spanX * tx + spanZ * tz)).toBeLessThan(1e-6);
      expect(normalX * tx + normalZ * tz).toBeCloseTo(1, 6);

      // CarPhysics northbound forward vector (-sin(yaw), 0, -cos(yaw)) must align with northbound tangent (-tx, 0, -tz)
      const yaw = getRoadYaw(gate.z);
      expect(-Math.sin(yaw)).toBeCloseTo(-tx, 6);
      expect(-Math.cos(yaw)).toBeCloseTo(-tz, 6);

      // Gate sits on dry road and trigger radius covers full highway lane width at road height (dy = -3.2)
      const surface = sampleSurface(gate.x, gate.z);
      expect(surface.surface).toBe('road');
      expect(surface.waterSurfaceY).toBeNull();
      expect(gate.radius).toBeGreaterThan(Math.hypot(WORLD_CONFIG.ROAD_HALF_WIDTH, 3.2));
    }

    expect(checkedCount).toBeGreaterThanOrEqual(10);
    expect(curvedCount).toBeGreaterThanOrEqual(4);
  });
});
