import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from './input';
import { GameLoop } from './loop';

class MockWindowTarget {
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, event: unknown = {}): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) {
      fn(event);
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

describe('Input', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('tracks keydown/keyup, suppresses repeat wasPressed, clears on endFrame/blur, and detaches on destroy', () => {
    const mockWin = new MockWindowTarget();
    (globalThis as { window?: unknown }).window = mockWin;

    const input = new Input();
    expect(mockWin.listenerCount('keydown')).toBe(1);
    expect(mockWin.listenerCount('keyup')).toBe(1);
    expect(mockWin.listenerCount('blur')).toBe(1);

    mockWin.dispatch('keydown', { code: 'KeyW' });
    expect(input.isDown('KeyW')).toBe(true);
    expect(input.wasPressed('KeyW')).toBe(true);

    // End frame clears justPressed while key remains down
    input.endFrame();
    expect(input.isDown('KeyW')).toBe(true);
    expect(input.wasPressed('KeyW')).toBe(false);

    // OS key-repeat while held does NOT re-trigger wasPressed
    mockWin.dispatch('keydown', { code: 'KeyW' });
    expect(input.wasPressed('KeyW')).toBe(false);

    // Key up releases held state
    mockWin.dispatch('keyup', { code: 'KeyW' });
    expect(input.isDown('KeyW')).toBe(false);

    // Window blur clears both held and justPressed states
    mockWin.dispatch('keydown', { code: 'Space' });
    expect(input.isDown('Space')).toBe(true);
    expect(input.wasPressed('Space')).toBe(true);
    mockWin.dispatch('blur');
    expect(input.isDown('Space')).toBe(false);
    expect(input.wasPressed('Space')).toBe(false);

    // Destroy removes all listeners cleanly
    input.destroy();
    expect(mockWin.listenerCount('keydown')).toBe(0);
    expect(mockWin.listenerCount('keyup')).toBe(0);
    expect(mockWin.listenerCount('blur')).toBe(0);
  });
});

describe('GameLoop', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
    delete (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
  });

  it('clamps dt to 50ms across tab switches and cancels animation frame on stop', () => {
    let nextId = 1;
    const rafCallbacks = new Map<number, (now: number) => void>();

    const rafSpy = vi.fn((cb: (now: number) => void) => {
      const id = nextId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = rafSpy;
    (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = cancelSpy;

    vi.spyOn(performance, 'now').mockReturnValue(1000);

    const dts: number[] = [];
    const fpsReadings: number[] = [];
    const loop = new GameLoop({
      update: (dt) => dts.push(dt),
      render: (fps) => fpsReadings.push(fps),
    });

    loop.start();
    // Idempotent start does not schedule duplicate frames
    loop.start();
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Normal 16ms frame
    const cb1 = rafCallbacks.get(1)!;
    rafCallbacks.delete(1);
    cb1(1016);
    expect(dts[0]).toBeCloseTo(0.016, 4);

    // Huge 4-second tab-switch stall -> clamped strictly to 0.05s (50ms)
    const cb2 = rafCallbacks.get(2)!;
    rafCallbacks.delete(2);
    cb2(5016);
    expect(dts[1]).toBe(0.05);
    expect(fpsReadings).toHaveLength(2);

    loop.stop();
    expect(cancelSpy).toHaveBeenCalledWith(3);
  });
});
