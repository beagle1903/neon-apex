import { CITY_CIRCUIT_CHECKPOINTS, CITY_CONFIG, isInCityBounds } from '../world/cityData';
import type { RaceTelemetry } from '../ui/hud';

export interface CircuitCheckpointEvent {
  checkpointIndex: number;
  boostGain: number;
  scoreGain: number;
  toast: string;
  lapCompleted: boolean;
  isNewBestLap: boolean;
}

export function getZoneNameAt(x: number, z: number): string {
  if (z <= CITY_CONFIG.BRIDGE_START_Z && z >= CITY_CONFIG.BRIDGE_END_Z && Math.abs(x) < 28) {
    return 'GOLDEN BAY BRIDGE';
  }
  if (z < CITY_CONFIG.BRIDGE_END_Z) {
    return 'ALPINE PEAKS';
  }
  if (isInCityBounds(x, z)) {
    if (x > -72 && x < 72 && z > 88 && z < 232) return 'CENTRAL PARK';
    if (z < -360) return 'HARBOR WATERFRONT';
    if (Math.hypot(x - 40, z + 200) < 120) return 'APEX PLAZA';
    return 'NEO METRO DOWNTOWN';
  }
  if (x < -480) return 'RED-ROCK CANYON';
  return 'COASTAL HIGHLANDS';
}

export class CircuitRaceController {
  private nextCheckpointIdx = 0;
  private lapNumber = 1;
  private lapRunning = false;
  private lapTimeSec = 0;
  private bestLapSec: number | null = null;

  private readonly telemetryScratch: RaceTelemetry = {
    zoneName: 'NEO METRO DOWNTOWN',
    checkpointIndex: 0,
    totalCheckpoints: CITY_CIRCUIT_CHECKPOINTS.length,
    lapNumber: 1,
    lapTimeSec: 0,
    bestLapSec: null,
  };

  get nextCheckpointIndex(): number {
    return this.nextCheckpointIdx;
  }

  get currentLapNumber(): number {
    return this.lapNumber;
  }

  get currentLapTimeSec(): number {
    return this.lapTimeSec;
  }

  get currentBestLapSec(): number | null {
    return this.bestLapSec;
  }

  get isLapRunning(): boolean {
    return this.lapRunning;
  }

  update(dt: number): void {
    if (this.lapRunning) {
      this.lapTimeSec += Math.max(0, dt);
    }
  }

  resetRun(): void {
    this.nextCheckpointIdx = 0;
    this.lapRunning = false;
    this.lapTimeSec = 0;
  }

  checkCheckpoint(playerX: number, playerZ: number): CircuitCheckpointEvent | null {
    const cp = CITY_CIRCUIT_CHECKPOINTS[this.nextCheckpointIdx];
    if (!cp) return null;

    const dx = playerX - cp.x;
    const dz = playerZ - cp.z;
    if (dx * dx + dz * dz >= 16 * 16) return null;

    const hitIndex = this.nextCheckpointIdx;
    let scoreGain = 0;
    let toast = '';
    let lapCompleted = false;
    let isNewBestLap = false;

    if (hitIndex === 0) {
      if (this.lapRunning && this.lapTimeSec > 8) {
        lapCompleted = true;
        if (this.bestLapSec === null || this.lapTimeSec < this.bestLapSec) {
          this.bestLapSec = this.lapTimeSec;
          isNewBestLap = true;
          toast = 'NEW BEST LAP! +1500';
        } else {
          toast = `LAP ${this.lapNumber} COMPLETE! +1500`;
        }
        scoreGain = 1500;
        this.lapNumber += 1;
        this.lapTimeSec = 0;
      } else {
        this.lapRunning = true;
        this.lapTimeSec = 0;
        toast = 'CITY CIRCUIT STARTED!';
      }
    } else {
      scoreGain = 200;
      toast = cp.label
        ? `${cp.label} (${hitIndex}/${CITY_CIRCUIT_CHECKPOINTS.length})`
        : `CHECKPOINT ${hitIndex}/${CITY_CIRCUIT_CHECKPOINTS.length}`;
    }

    this.nextCheckpointIdx = (this.nextCheckpointIdx + 1) % CITY_CIRCUIT_CHECKPOINTS.length;

    return {
      checkpointIndex: hitIndex,
      boostGain: 35,
      scoreGain,
      toast,
      lapCompleted,
      isNewBestLap,
    };
  }

  getTelemetry(playerX: number, playerZ: number): RaceTelemetry {
    const t = this.telemetryScratch;
    t.zoneName = getZoneNameAt(playerX, playerZ);
    t.checkpointIndex = this.nextCheckpointIdx;
    t.totalCheckpoints = CITY_CIRCUIT_CHECKPOINTS.length;
    t.lapNumber = this.lapNumber;
    t.lapTimeSec = this.lapTimeSec;
    t.bestLapSec = this.bestLapSec;
    return t;
  }
}
