import type { CarPhysics } from '../vehicle/carPhysics';
import type { CameraMode } from '../camera/chaseCamera';
import type { WeatherState } from '../world/weather';
import type { BillboardProgress } from '../world/destructibles';
import type { MissionTelemetry } from '../game/missions';
import type { PoliceTelemetry } from '../world/policeSystem';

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

function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.max(0, Math.round(meters))} m`;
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
  private readonly missionsBadgeEl: HTMLElement;
  private readonly missionPanelEl: HTMLElement;
  private readonly missionNameEl: HTMLElement;
  private readonly missionFragileEl: HTMLElement;
  private readonly missionTimerEl: HTMLElement;
  private readonly missionDistEl: HTMLElement;
  private readonly missionMedalEl: HTMLElement;
  private readonly cargoRowEl: HTMLElement;
  private readonly cargoPctEl: HTMLElement;
  private readonly cargoMeterEl: HTMLProgressElement;
  private readonly policeBadgeEl: HTMLElement;
  private readonly policePanelEl: HTMLElement;
  private readonly policeStateEl: HTMLElement;
  private readonly policeUnitsEl: HTMLElement;
  private readonly policeHeatLabelEl: HTMLElement;
  private readonly policeStarsEl: HTMLElement;
  private readonly policeHeatMeterEl: HTMLProgressElement;
  private readonly policeBustedRowEl: HTMLElement;
  private readonly policeBustedPctEl: HTMLElement;
  private readonly policeBustedMeterEl: HTMLProgressElement;
  private readonly policeCooldownRowEl: HTMLElement;
  private readonly policeCooldownPctEl: HTMLElement;
  private readonly policeCooldownMeterEl: HTMLProgressElement;
  private readonly pursuitBannerEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly driftBannerEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly controlsEl: HTMLElement;
  private readonly vehicleBadgeEl: HTMLElement;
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
    this.missionsBadgeEl = document.getElementById('hud-missions')!;
    this.missionPanelEl = document.getElementById('hud-mission')!;
    this.missionNameEl = document.getElementById('hud-mission-name')!;
    this.missionFragileEl = document.getElementById('hud-mission-fragile')!;
    this.missionTimerEl = document.getElementById('hud-mission-timer')!;
    this.missionDistEl = document.getElementById('hud-mission-dist')!;
    this.missionMedalEl = document.getElementById('hud-mission-medal')!;
    this.cargoRowEl = document.getElementById('hud-cargo-row')!;
    this.cargoPctEl = document.getElementById('hud-cargo-pct')!;
    this.cargoMeterEl = document.getElementById('hud-cargo-meter') as HTMLProgressElement;
    this.policeBadgeEl = document.getElementById('hud-police-badge')!;
    this.policePanelEl = document.getElementById('hud-police')!;
    this.policeStateEl = document.getElementById('hud-police-state')!;
    this.policeUnitsEl = document.getElementById('hud-police-units')!;
    this.policeHeatLabelEl = document.getElementById('hud-police-heat-label')!;
    this.policeStarsEl = document.getElementById('hud-police-stars')!;
    this.policeHeatMeterEl = document.getElementById(
      'hud-police-heat-meter'
    ) as HTMLProgressElement;
    this.policeBustedRowEl = document.getElementById('hud-police-busted-row')!;
    this.policeBustedPctEl = document.getElementById('hud-police-busted-pct')!;
    this.policeBustedMeterEl = document.getElementById(
      'hud-police-busted-meter'
    ) as HTMLProgressElement;
    this.policeCooldownRowEl = document.getElementById('hud-police-cooldown-row')!;
    this.policeCooldownPctEl = document.getElementById('hud-police-cooldown-pct')!;
    this.policeCooldownMeterEl = document.getElementById(
      'hud-police-cooldown-meter'
    ) as HTMLProgressElement;
    this.pursuitBannerEl = document.getElementById('hud-pursuit-banner')!;
    this.fpsEl = document.getElementById('hud-fps')!;
    this.driftBannerEl = document.getElementById('hud-drift')!;
    this.toastEl = document.getElementById('hud-toast')!;
    this.controlsEl = document.getElementById('hud-controls')!;
    this.vehicleBadgeEl = document.getElementById('hud-vehicle')!;
    this.camBadgeEl = document.getElementById('hud-cam')!;
    this.audioBadgeEl = document.getElementById('hud-audio')!;

    // Auto-collapse the controls reference card on compact desktop viewports (toggleable via [H])
    if (typeof window !== 'undefined' && window.innerWidth <= 1180) {
      this.controlsEl.classList.add('collapsed');
    }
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
    race: RaceTelemetry,
    mission?: MissionTelemetry,
    police?: PoliceTelemetry,
    drawCalls?: number,
    geometries?: number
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

    const missionActive = mission?.state === 'active' && mission.activeMission !== null;
    if (missionActive && mission.activeMission) {
      this.raceEl.textContent = mission.fragile
        ? `FRAGILE DELIVERY  •  ${mission.activeMission.biome}`
        : `MISSION ACTIVE  •  ${mission.activeMission.biome}`;
    } else {
      const bestText =
        race.bestLapSec !== null ? `  •  BEST ${formatLapTime(race.bestLapSec)}` : '';
      this.raceEl.textContent = `LAP ${race.lapNumber}  •  CP ${race.checkpointIndex}/${race.totalCheckpoints}  •  ${formatLapTime(race.lapTimeSec)}${bestText}`;
    }

    const surfaceLabel = car.isSubmerged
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
    if (mission) {
      this.missionsBadgeEl.textContent = `MISSIONS ${mission.completedCount}/${mission.totalCount} [J]`;
      this.updateMissionPanel(mission);
    }
    if (police) {
      this.updatePolicePanel(police);
    }
    this.fpsEl.textContent = `${fps} FPS`;
    if (drawCalls !== undefined && geometries !== undefined) {
      this.fpsEl.dataset.drawCalls = String(drawCalls);
      this.fpsEl.dataset.geometries = String(geometries);
    }
    this.vehicleBadgeEl.textContent = `VEH: ${car.spec.shortLabel} [B]`;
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

  private updateMissionPanel(mission: MissionTelemetry): void {
    const active = mission.state === 'active' && mission.activeMission !== null;
    this.missionPanelEl.hidden = !active;
    if (!active || !mission.activeMission) return;

    const urgent = mission.remainingSec <= 10;
    this.missionPanelEl.classList.toggle('is-fragile', mission.fragile);
    this.missionPanelEl.classList.toggle('is-urgent', urgent);
    this.missionPanelEl.classList.toggle('is-hit', mission.cargoHitFlash > 0.15);

    this.missionNameEl.textContent = mission.activeMission.name;
    this.missionFragileEl.hidden = !mission.fragile;

    this.missionTimerEl.textContent = formatLapTime(mission.remainingSec);
    this.missionTimerEl.classList.toggle('urgent', urgent);

    this.missionDistEl.textContent = formatDistance(mission.distanceMeters);

    const medalUpper = mission.targetMedal.toUpperCase();
    this.missionMedalEl.textContent = `${medalUpper} ≤ ${mission.targetThresholdSec}s`;
    this.missionMedalEl.className = `mission-stat-value medal-${mission.targetMedal}`;

    this.cargoRowEl.hidden = !mission.fragile;
    if (mission.fragile) {
      const pct = Math.max(0, Math.min(100, Math.round(mission.cargoIntegrity)));
      this.cargoPctEl.textContent = `${pct}%`;
      this.cargoPctEl.classList.toggle('warn', pct > 35 && pct <= 70);
      this.cargoPctEl.classList.toggle('critical', pct <= 35);
      this.cargoMeterEl.value = pct;
      const fill =
        pct <= 35
          ? 'linear-gradient(90deg, #ef4444, #f97316)'
          : pct <= 70
            ? 'linear-gradient(90deg, #eab308, #f59e0b)'
            : '#22c55e';
      this.cargoMeterEl.style.setProperty('--progress-bar-fill', fill);
    }
  }

  private updatePolicePanel(police: PoliceTelemetry): void {
    const inActiveChase =
      police.enabled && (police.state === 'pursuit' || police.state === 'cooldown');
    this.policeBadgeEl.textContent = police.enabled ? 'POLICE: ON [P]' : 'POLICE: OFF [P]';
    this.policeBadgeEl.classList.toggle('is-off', !police.enabled);
    this.policeBadgeEl.classList.toggle('is-pursuit', inActiveChase);

    const showPanel =
      police.enabled &&
      (police.heatLevel > 0 || police.state === 'busted' || police.state === 'escaped');
    this.policePanelEl.hidden = !showPanel;

    // Outcome center banner for BUSTED / ESCAPED
    if (police.enabled && police.state === 'busted') {
      this.pursuitBannerEl.textContent =
        police.lastOutcomePenalty > 0
          ? `BUSTED!  -${police.lastOutcomePenalty.toLocaleString()} PTS`
          : 'BUSTED!';
      this.pursuitBannerEl.classList.add('visible', 'is-busted');
      this.pursuitBannerEl.classList.remove('is-escaped');
    } else if (police.enabled && police.state === 'escaped') {
      this.pursuitBannerEl.textContent = `ESCAPED!  +${police.lastOutcomeBonus.toLocaleString()} PTS`;
      this.pursuitBannerEl.classList.add('visible', 'is-escaped');
      this.pursuitBannerEl.classList.remove('is-busted');
    } else {
      this.pursuitBannerEl.classList.remove('visible', 'is-busted', 'is-escaped');
    }

    if (!showPanel) return;

    this.policePanelEl.classList.toggle('is-pursuit', police.state === 'pursuit');
    this.policePanelEl.classList.toggle('is-cooldown', police.state === 'cooldown');
    this.policePanelEl.classList.toggle('is-busted', police.state === 'busted');
    this.policePanelEl.classList.toggle('is-escaped', police.state === 'escaped');
    this.policePanelEl.classList.toggle('is-heat-high', police.heatLevel >= 4);

    this.policeStateEl.textContent =
      police.state === 'cooldown'
        ? 'COOLDOWN'
        : police.state === 'busted'
          ? 'BUSTED'
          : police.state === 'escaped'
            ? 'ESCAPED'
            : 'PURSUIT';

    this.policeUnitsEl.textContent =
      police.activeUnits === 1
        ? '1 INTERCEPTOR'
        : police.activeUnits > 1
          ? `${police.activeUnits} INTERCEPTORS`
          : police.state === 'escaped'
            ? `+${police.lastOutcomeBonus.toLocaleString()} PTS`
            : police.state === 'busted'
              ? `-${police.lastOutcomePenalty.toLocaleString()} PTS`
              : 'CLEAR';

    const displayHeat =
      police.heatLevel > 0 ? police.heatLevel : Math.max(0, police.lastOutcomeHeat);
    this.policeHeatLabelEl.textContent =
      displayHeat > 0 ? `HEAT LEVEL ${displayHeat}` : 'HEAT CLEAR';
    const clampedStars = Math.max(0, Math.min(5, displayHeat));
    this.policeStarsEl.textContent = '★'.repeat(clampedStars) + '☆'.repeat(5 - clampedStars);
    this.policeHeatMeterEl.value = Math.round(
      (police.heatLevel > 0 ? police.heatProgress : 0) * 100
    );

    const showBusted = police.state === 'pursuit' && police.bustedProgress > 0.01;
    this.policeBustedRowEl.hidden = !showBusted;
    if (showBusted) {
      const pct = Math.min(100, Math.round(police.bustedProgress * 100));
      this.policeBustedPctEl.textContent = `${pct}%`;
      this.policeBustedMeterEl.value = pct;
    }

    const showCooldown = police.state === 'cooldown';
    this.policeCooldownRowEl.hidden = !showCooldown;
    if (showCooldown) {
      const pct = Math.min(100, Math.round(police.cooldownProgress * 100));
      this.policeCooldownPctEl.textContent = `${pct}%`;
      this.policeCooldownMeterEl.value = pct;
    }
  }
}
