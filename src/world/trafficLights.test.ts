import { describe, expect, it } from 'vitest';
import {
  TRAFFIC_LIGHT_CONFIG,
  TrafficLightController,
  getIntersectionSignal,
  getPhaseSignals,
} from './trafficLights';

describe('TrafficLightController (T-08)', () => {
  it('cycles smoothly through green, yellow, and red without NS and EW ever green simultaneously', () => {
    const seenNs = new Set<string>();
    const seenEw = new Set<string>();

    for (const parity of [0, 1] as const) {
      for (let t = 0; t < TRAFFIC_LIGHT_CONFIG.FULL_CYCLE_SEC; t += 0.25) {
        const sig = getPhaseSignals(t, parity);
        seenNs.add(sig.ns);
        seenEw.add(sig.ew);

        // Safety invariant: conflicting axes are NEVER simultaneously green or yellow
        expect(sig.ns === 'green' && sig.ew === 'green').toBe(false);
        expect(sig.ns === 'green' && sig.ew === 'yellow').toBe(false);
        expect(sig.ns === 'yellow' && sig.ew === 'green').toBe(false);
      }
    }

    expect(seenNs).toEqual(new Set(['green', 'yellow', 'red']));
    expect(seenEw).toEqual(new Set(['green', 'yellow', 'red']));
  });

  it('provides consistent grid and world queries via TrafficLightController', () => {
    const ctrl = new TrafficLightController();
    ctrl.update(2.0); // Parity 0: NS green, EW red
    expect(ctrl.getSignalAtGrid(0, 0, 'z')).toBe('green');
    expect(ctrl.getSignalAtGrid(0, 0, 'x')).toBe('red');
    expect(ctrl.getSignalAtWorld(0, 0, 'z')).toBe('green');
    expect(getIntersectionSignal(1, 0, 'z', 2.0)).toBe('red'); // Parity 1 opposite phase
    expect(getIntersectionSignal(1, 0, 'x', 2.0)).toBe('green');
  });
});
