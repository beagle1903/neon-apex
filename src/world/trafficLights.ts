import { CITY_CONFIG } from './cityData';

export type SignalColor = 'green' | 'yellow' | 'red';
export type TrafficAxis = 'x' | 'z';

export interface IntersectionSignals {
  ns: SignalColor;
  ew: SignalColor;
}

export const TRAFFIC_LIGHT_CONFIG = {
  GREEN_SEC: 6.2,
  YELLOW_SEC: 1.4,
  ALL_RED_SEC: 0.4,
  HALF_CYCLE_SEC: 8.0,
  FULL_CYCLE_SEC: 16.0,
  // Stop line sits ahead of the zebra crosswalk (ROAD_WIDTH/2 = 11m, crosswalk at ~12.4m)
  STOP_LINE_OFFSET: CITY_CONFIG.ROAD_WIDTH * 0.5 + 4.5,
} as const;

export function getIntersectionParity(ix: number, iz: number): 0 | 1 {
  return (((ix + iz) & 1) as 0 | 1);
}

export function getPhaseSignals(time: number, parity: 0 | 1 = 0): IntersectionSignals {
  const { GREEN_SEC, YELLOW_SEC, HALF_CYCLE_SEC, FULL_CYCLE_SEC } = TRAFFIC_LIGHT_CONFIG;
  const offset = parity === 1 ? HALF_CYCLE_SEC : 0;
  const t = (((time + offset) % FULL_CYCLE_SEC) + FULL_CYCLE_SEC) % FULL_CYCLE_SEC;

  if (t < GREEN_SEC) {
    return { ns: 'green', ew: 'red' };
  }
  if (t < GREEN_SEC + YELLOW_SEC) {
    return { ns: 'yellow', ew: 'red' };
  }
  if (t < HALF_CYCLE_SEC) {
    return { ns: 'red', ew: 'red' };
  }

  const ewT = t - HALF_CYCLE_SEC;
  if (ewT < GREEN_SEC) {
    return { ns: 'red', ew: 'green' };
  }
  if (ewT < GREEN_SEC + YELLOW_SEC) {
    return { ns: 'red', ew: 'yellow' };
  }
  return { ns: 'red', ew: 'red' };
}

export function getIntersectionSignal(
  ix: number,
  iz: number,
  axis: TrafficAxis,
  time: number
): SignalColor {
  const signals = getPhaseSignals(time, getIntersectionParity(ix, iz));
  return axis === 'z' ? signals.ns : signals.ew;
}

export class TrafficLightController {
  private currentTime = 0;

  update(time: number): void {
    this.currentTime = time;
  }

  getTime(): number {
    return this.currentTime;
  }

  getGroupSignals(parity: 0 | 1): IntersectionSignals {
    return getPhaseSignals(this.currentTime, parity);
  }

  getSignalAtWorld(worldX: number, worldZ: number, axis: TrafficAxis): SignalColor {
    const ix = Math.round(worldX / CITY_CONFIG.BLOCK_PITCH);
    const iz = Math.round(worldZ / CITY_CONFIG.BLOCK_PITCH);
    return getIntersectionSignal(ix, iz, axis, this.currentTime);
  }

  getSignalAtGrid(ix: number, iz: number, axis: TrafficAxis): SignalColor {
    return getIntersectionSignal(ix, iz, axis, this.currentTime);
  }
}
