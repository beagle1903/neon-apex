import { type VehicleId, isVehicleId } from '../vehicle/vehicleSpecs';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'custom';
export type NamedGraphicsPreset = 'low' | 'medium' | 'high';
export type ShadowQuality = 'off' | 'low' | 'high';
export type DensityLevel = 'low' | 'normal' | 'high';
export type ViewRadiusOption = 2 | 3 | 4;
export type MaxDprOption = 1 | 1.5 | 2;

export interface GameSettings {
  preset: GraphicsPreset;
  shadowQuality: ShadowQuality;
  viewRadius: ViewRadiusOption;
  maxDpr: MaxDprOption;
  trafficDensity: DensityLevel;
  pedestrianDensity: DensityLevel;
  weatherDensity: DensityLevel;
  policeEnabled: boolean;
  vehicleModel: VehicleId;
}

export type SettingsListener = (settings: Readonly<GameSettings>) => void;

export const DENSITY_MULTIPLIERS: Record<DensityLevel, number> = {
  low: 0.35,
  normal: 0.7,
  high: 1.0,
};

export const SHADOW_MAP_SIZES: Record<ShadowQuality, number> = {
  off: 0,
  low: 1024,
  high: 2048,
};

type GraphicsFields = Omit<GameSettings, 'preset' | 'policeEnabled' | 'vehicleModel'>;

export const GRAPHICS_PRESETS: Record<NamedGraphicsPreset, GraphicsFields> = {
  low: {
    shadowQuality: 'off',
    viewRadius: 2,
    maxDpr: 1,
    trafficDensity: 'low',
    pedestrianDensity: 'low',
    weatherDensity: 'low',
  },
  medium: {
    shadowQuality: 'low',
    viewRadius: 3,
    maxDpr: 1.5,
    trafficDensity: 'normal',
    pedestrianDensity: 'normal',
    weatherDensity: 'normal',
  },
  high: {
    shadowQuality: 'high',
    viewRadius: 4,
    maxDpr: 2,
    trafficDensity: 'high',
    pedestrianDensity: 'high',
    weatherDensity: 'high',
  },
};

export const DEFAULT_SETTINGS: Readonly<GameSettings> = Object.freeze({
  preset: 'high',
  ...GRAPHICS_PRESETS.high,
  policeEnabled: true,
  vehicleModel: 'sports',
});

const STORAGE_KEY = 'neon-apex:settings:v1';

const VALID_SHADOW: readonly ShadowQuality[] = ['off', 'low', 'high'];
const VALID_DENSITY: readonly DensityLevel[] = ['low', 'normal', 'high'];
const VALID_VIEW_RADIUS: readonly ViewRadiusOption[] = [2, 3, 4];
const VALID_DPR: readonly MaxDprOption[] = [1, 1.5, 2];

function inferPreset(s: GraphicsFields): GraphicsPreset {
  for (const name of ['low', 'medium', 'high'] as const) {
    const p = GRAPHICS_PRESETS[name];
    if (
      s.shadowQuality === p.shadowQuality &&
      s.viewRadius === p.viewRadius &&
      s.maxDpr === p.maxDpr &&
      s.trafficDensity === p.trafficDensity &&
      s.pedestrianDensity === p.pedestrianDensity &&
      s.weatherDensity === p.weatherDensity
    ) {
      return name;
    }
  }
  return 'custom';
}

function sanitizeSettings(raw: unknown): GameSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;

  const shadowQuality = VALID_SHADOW.includes(obj.shadowQuality as ShadowQuality)
    ? (obj.shadowQuality as ShadowQuality)
    : DEFAULT_SETTINGS.shadowQuality;

  const viewRadius = VALID_VIEW_RADIUS.includes(obj.viewRadius as ViewRadiusOption)
    ? (obj.viewRadius as ViewRadiusOption)
    : DEFAULT_SETTINGS.viewRadius;

  const maxDpr = VALID_DPR.includes(obj.maxDpr as MaxDprOption)
    ? (obj.maxDpr as MaxDprOption)
    : DEFAULT_SETTINGS.maxDpr;

  const trafficDensity = VALID_DENSITY.includes(obj.trafficDensity as DensityLevel)
    ? (obj.trafficDensity as DensityLevel)
    : DEFAULT_SETTINGS.trafficDensity;

  const pedestrianDensity = VALID_DENSITY.includes(obj.pedestrianDensity as DensityLevel)
    ? (obj.pedestrianDensity as DensityLevel)
    : DEFAULT_SETTINGS.pedestrianDensity;

  const weatherDensity = VALID_DENSITY.includes(obj.weatherDensity as DensityLevel)
    ? (obj.weatherDensity as DensityLevel)
    : DEFAULT_SETTINGS.weatherDensity;

  const policeEnabled =
    typeof obj.policeEnabled === 'boolean' ? obj.policeEnabled : DEFAULT_SETTINGS.policeEnabled;

  const vehicleModel = isVehicleId(obj.vehicleModel)
    ? obj.vehicleModel
    : DEFAULT_SETTINGS.vehicleModel;

  const graphics: GraphicsFields = {
    shadowQuality,
    viewRadius,
    maxDpr,
    trafficDensity,
    pedestrianDensity,
    weatherDensity,
  };

  return {
    preset: inferPreset(graphics),
    ...graphics,
    policeEnabled,
    vehicleModel,
  };
}

export class SettingsStore {
  private current: GameSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor() {
    this.current = this.load();
  }

  get(): Readonly<GameSettings> {
    return this.current;
  }

  applyPreset(preset: NamedGraphicsPreset): void {
    const fields = GRAPHICS_PRESETS[preset];
    this.current = {
      preset,
      ...fields,
      policeEnabled: this.current.policeEnabled,
      vehicleModel: this.current.vehicleModel,
    };
    this.persistAndNotify();
  }

  update(patch: Partial<Omit<GameSettings, 'preset'>>): void {
    const merged = sanitizeSettings({
      ...this.current,
      ...patch,
    });
    this.current = merged;
    this.persistAndNotify();
  }

  resetDefaults(): void {
    this.current = { ...DEFAULT_SETTINGS };
    this.persistAndNotify();
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private load(): GameSettings {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return sanitizeSettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private persistAndNotify(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      // Ignore storage quota or private browsing errors
    }
    for (const listener of this.listeners) {
      listener(this.current);
    }
  }
}
