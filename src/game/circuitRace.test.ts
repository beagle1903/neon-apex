import { describe, expect, it } from 'vitest';
import { CircuitRaceController, getZoneNameAt } from './circuitRace';
import { CITY_CIRCUIT_CHECKPOINTS } from '../world/cityData';

describe('CircuitRaceController & Zone Classification', () => {
  it('tracks checkpoint progression, lap timing, best lap updates, and reset cleanly', () => {
    const race = new CircuitRaceController();
    expect(race.nextCheckpointIndex).toBe(0);
    expect(race.currentLapNumber).toBe(1);
    expect(race.isLapRunning).toBe(false);

    // Far away from start line -> no hit
    expect(race.checkCheckpoint(200, 200)).toBeNull();

    // Cross start/finish line (index 0) -> starts lap 1
    const start = CITY_CIRCUIT_CHECKPOINTS[0];
    const startEv = race.checkCheckpoint(start.x, start.z);
    expect(startEv).not.toBeNull();
    expect(startEv?.toast).toBe('CITY CIRCUIT STARTED!');
    expect(startEv?.lapCompleted).toBe(false);
    expect(race.isLapRunning).toBe(true);
    expect(race.nextCheckpointIndex).toBe(1);

    // Advance timer through all remaining checkpoints
    for (let i = 1; i < CITY_CIRCUIT_CHECKPOINTS.length; i++) {
      race.update(2.0);
      const cp = CITY_CIRCUIT_CHECKPOINTS[i];
      const ev = race.checkCheckpoint(cp.x, cp.z);
      expect(ev).not.toBeNull();
      expect(ev?.scoreGain).toBe(200);
      expect(ev?.boostGain).toBe(35);
    }
    expect(race.nextCheckpointIndex).toBe(0);

    // Cross finish line after > 8s -> completes Lap 1 with NEW BEST LAP
    race.update(2.5);
    const lap1Ev = race.checkCheckpoint(start.x, start.z);
    expect(lap1Ev?.lapCompleted).toBe(true);
    expect(lap1Ev?.isNewBestLap).toBe(true);
    expect(lap1Ev?.scoreGain).toBe(1500);
    expect(race.currentLapNumber).toBe(2);
    expect(race.currentBestLapSec).not.toBeNull();
    const lap1Best = race.currentBestLapSec!;

    // Telemetry object is reused in place (zero per-frame alloc)
    const t1 = race.getTelemetry(0, 18);
    const t2 = race.getTelemetry(0, -520);
    expect(t1).toBe(t2);
    expect(t2.zoneName).toBe('GOLDEN BAY BRIDGE');

    // Reset clears active run while preserving best lap
    race.resetRun();
    expect(race.nextCheckpointIndex).toBe(0);
    expect(race.isLapRunning).toBe(false);
    expect(race.currentLapTimeSec).toBe(0);
    expect(race.currentBestLapSec).toBe(lap1Best);
  });

  it('classifies iconic open-world zones accurately', () => {
    expect(getZoneNameAt(0, 18)).toBe('NEO METRO DOWNTOWN');
    expect(getZoneNameAt(0, 160)).toBe('CENTRAL PARK');
    expect(getZoneNameAt(40, -200)).toBe('APEX PLAZA');
    expect(getZoneNameAt(160, -400)).toBe('HARBOR WATERFRONT');
    expect(getZoneNameAt(0, -650)).toBe('GOLDEN BAY BRIDGE');
    expect(getZoneNameAt(0, -1100)).toBe('ALPINE PEAKS');
    expect(getZoneNameAt(-600, -160)).toBe('RED-ROCK CANYON');
    expect(getZoneNameAt(600, 500)).toBe('COASTAL HIGHLANDS');
  });
});
