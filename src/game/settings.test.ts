import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, GRAPHICS_PRESETS, SettingsStore } from './settings';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('SettingsStore (#9 / T-01)', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
  });

  it('loads defaults when localStorage is empty or corrupted', () => {
    const fresh = new SettingsStore();
    expect(fresh.get()).toEqual(DEFAULT_SETTINGS);

    storage.setItem('neon-apex:settings:v1', '{not valid json');
    const recovered = new SettingsStore();
    expect(recovered.get()).toEqual(DEFAULT_SETTINGS);

    storage.setItem(
      'neon-apex:settings:v1',
      JSON.stringify({
        shadowQuality: 'ultra-fake',
        viewRadius: 99,
        policeEnabled: 'yes',
        vehicleModel: 'spaceship',
      })
    );
    const sanitized = new SettingsStore();
    expect(sanitized.get()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists presets, preserves policeEnabled and vehicleModel, and notifies subscribers', () => {
    const store = new SettingsStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.update({ policeEnabled: false, vehicleModel: 'bus' });
    store.applyPreset('low');

    expect(store.get()).toEqual({
      preset: 'low',
      ...GRAPHICS_PRESETS.low,
      policeEnabled: false,
      vehicleModel: 'bus',
    });
    expect(listener).toHaveBeenCalledTimes(2);

    // Reloading a new SettingsStore instance restores exact saved state
    const reloaded = new SettingsStore();
    expect(reloaded.get()).toEqual(store.get());
  });

  it('infers custom preset on individual edits and resets cleanly', () => {
    const store = new SettingsStore();
    store.update({ viewRadius: 2 });
    expect(store.get().preset).toBe('custom');
    expect(store.get().viewRadius).toBe(2);

    store.resetDefaults();
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
  });
});
