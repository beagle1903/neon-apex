import { CarPhysics } from '../vehicle/carPhysics';
import { CameraMode } from '../camera/chaseCamera';
import type { WeatherState } from '../world/weather';
import type { BillboardProgress } from '../world/destructibles';

export interface RaceTelemetry {
  zoneName: string;
  checkpointIndex: number;
  totalCheckpoints: number;
  lapNumber: number;
  lapTimeSec: number;
  bestLapSec: number | null;
}

function formatLapTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export class Hud {
  private readonly speedEl: HTMLElement;
  private readonly gearEl: HTMLElement;
  private readonly rpmFillEl: HTMLElement;
  private readonly boostFillEl: HTMLElement;
  private readonly damageFillEl: HTMLElement;
  private readonly damagePctEl: HTMLElement;
  private readonly damageFlashEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly zoneEl: HTMLElement;
  private readonly raceEl: HTMLElement;
  private readonly surfaceEl: HTMLElement;
  private readonly timeEl: HTMLElement;
  private readonly weatherEl: HTMLElement;
  private readonly billboardsEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly driftBannerEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly controlsEl: HTMLElement;
  private readonly camBadgeEl: HTMLElement;
  private readonly audioBadgeEl: HTMLElement;

  private toastTimer = 0;
  private damageFlashAlpha = 0;

  constructor() {
    this.speedEl = document.getElementById('hud-speed')!;
    this.gearEl = document.getElementById('hud-gear')!;
    this.rpmFillEl = document.getElementById('hud-rpm-fill')!;
    this.boostFillEl = document.getElementById('hud-boost-fill')!;
    this.damageFillEl = document.getElementById('hud-damage-fill')!;
    this.damagePctEl = document.getElementById('hud-damage-pct')!;
    this.damageFlashEl = document.getElementById('hud-damage-flash')!;
    this.scoreEl = document.getElementById('hud-score')!;
    this.zoneEl = document.getElementById('hud-zone')!;
    this.raceEl = document.getElementById('hud-race')!;
    this.surfaceEl = document.getElementById('hud-surface')!;
    this.timeEl = document.getElementById('hud-time')!;
    this.weatherEl = document.getElementById('hud-weather')!;
    this.billboardsEl = document.getElementById('hud-billboards')!;
    this.fpsEl = document.getElementById('hud-fps')!;
    this.driftBannerEl = document.getElementById('hud-drift')!;
    this.toastEl = document.getElementById('hud-toast')!;
    this.controlsEl = document.getElementById('hud-controls')!;
    this.camBadgeEl = document.getElementById('hud-cam')!;
    this.audioBadgeEl = document.getElementById('hud-audio')!;
  }

  toggleControls(): void {
    this.controlsEl.classList.toggle('collapsed');
  }

  showToast(text: string, danger = false): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.toggle('danger', danger);
    this.toastEl.classList.add('visible');
    this.toastTimer = danger ? 2.4 : 2.1;
  }

  flashDamage(intensity: number): void {
    this.damageFlashAlpha = Math.min(1, Math.max(this.damageFlashAlpha, 0.35 + intensity * 0.65));
    this.damageFlashEl.style.opacity = String(this.damageFlashAlpha);
  }

  update(
    dt: number,
    car: CarPhysics,
    fps: number,
    timeLabel: string,
    weatherState: WeatherState,
    weatherLabel: string,
    billboards: BillboardProgress,
    camMode: CameraMode,
    muted: boolean,
    race: RaceTelemetry
  ): void {
    this.speedEl.textContent = String(Math.round(car.speedKmh));
    this.gearEl.textContent = car.gear;
    this.rpmFillEl.style.width = `${Math.round(car.rpm * 100)}%`;
    this.rpmFillEl.style.background =
      car.rpm > 0.85 ? '#ef4444' : car.rpm > 0.65 ? '#f59e0b' : '#38bdf8';

    this.boostFillEl.style.width = `${Math.round(car.boost)}%`;

    // Visual Damage % gauge
    const dmg = Math.round(car.damage);
    this.damagePctEl.textContent = `${dmg}%`;
    this.damageFillEl.style.width = `${dmg}%`;
    this.damagePctEl.classList.toggle('warn', dmg >= 35 && dmg < 70);
    this.damagePctEl.classList.toggle('critical', dmg >= 70);
    this.damageFillEl.style.background =
      dmg >= 70
        ? 'linear-gradient(90deg, #f97316, #ef4444)'
        : dmg >= 35
          ? 'linear-gradient(90deg, #eab308, #f97316)'
          : '#22c55e';

    if (this.damageFlashAlpha > 0) {
      this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 2.4);
      this.damageFlashEl.style.opacity = String(this.damageFlashAlpha);
    }

    this.scoreEl.textContent = car.totalScore.toLocaleString();
    this.zoneEl.textContent = race.zoneName;

    const bestText = race.bestLapSec !== null ? `  •  BEST ${formatLapTime(race.bestLapSec)}` : '';
    this.raceEl.textContent = `LAP ${race.lapNumber}  •  CP ${race.checkpointIndex}/${race.totalCheckpoints}  •  ${formatLapTime(race.lapTimeSec)}${bestText}`;

    const surfaceLabel =
      car.isSubmerged
        ? 'SUBMERGED'
        : car.groundedCount === 0
          ? 'AIRBORNE'
          : car.surface === 'road'
            ? 'ASPHALT'
            : car.surface === 'bridge'
              ? 'BRIDGE DECK'
              : car.surface === 'sidewalk'
                ? 'SIDEWALK'
                : car.surface === 'ramp'
                  ? 'STUNT RAMP'
                  : car.surface.toUpperCase();
    this.surfaceEl.textContent = surfaceLabel;
    this.timeEl.textContent = timeLabel;
    this.weatherEl.textContent = weatherLabel;
    this.weatherEl.className = `badge weather-${weatherState}`;
    this.billboardsEl.textContent = `SMASH ${billboards.smashed}/${billboards.total}`;
    this.fpsEl.textContent = `${fps} FPS`;
    this.camBadgeEl.textContent = `CAM: ${camMode.toUpperCase()}`;
    this.audioBadgeEl.textContent = muted ? 'AUDIO: OFF' : 'AUDIO: ON';

    if (car.currentDriftScore >= 10) {
      this.driftBannerEl.textContent = `DRIFT +${Math.round(car.currentDriftScore)}`;
      this.driftBannerEl.classList.add('visible');
    } else if (car.airTime > 0.35) {
      this.driftBannerEl.textContent = `AIR TIME ${car.airTime.toFixed(1)}s`;
      this.driftBannerEl.classList.add('visible');
    } else {
      this.driftBannerEl.classList.remove('visible');
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('visible');
      }
    }
  }
}
