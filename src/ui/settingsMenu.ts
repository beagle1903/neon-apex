import type {
  DensityLevel,
  GameSettings,
  MaxDprOption,
  NamedGraphicsPreset,
  SettingsStore,
  ShadowQuality,
  ViewRadiusOption,
} from '../game/settings';
import type { VehicleId } from '../vehicle/vehicleSpecs';

export class SettingsMenu {
  private readonly dialog: HTMLDialogElement;
  private readonly fpsEl: HTMLElement;
  private readonly presetBadgeEl: HTMLElement;
  private readonly vehicleButtons: HTMLButtonElement[];
  private readonly presetButtons: HTMLButtonElement[];
  private readonly shadowButtons: HTMLButtonElement[];
  private readonly viewRadiusButtons: HTMLButtonElement[];
  private readonly dprButtons: HTMLButtonElement[];
  private readonly trafficButtons: HTMLButtonElement[];
  private readonly pedButtons: HTMLButtonElement[];
  private readonly weatherButtons: HTMLButtonElement[];
  private readonly policeToggle: HTMLInputElement;
  private readonly policeStatusEl: HTMLElement;
  private readonly billboardCountEl: HTMLElement;
  private readonly resetBillboardsBtn: HTMLButtonElement;
  private readonly missionCountEl: HTMLElement;
  private readonly resetMissionsBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;

  private isOpenState = false;

  constructor(
    private readonly store: SettingsStore,
    private readonly onOpenChange: (open: boolean) => void,
    private readonly onResetBillboards?: () => void,
    private readonly onResetMissions?: () => void
  ) {
    this.dialog = document.getElementById('settings-dialog') as HTMLDialogElement;
    this.fpsEl = document.getElementById('settings-fps')!;
    this.presetBadgeEl = document.getElementById('settings-preset-badge')!;
    this.vehicleButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="vehicleModel"]')
    );
    this.presetButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="preset"]')
    );
    this.shadowButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="shadowQuality"]')
    );
    this.viewRadiusButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="viewRadius"]')
    );
    this.dprButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="maxDpr"]')
    );
    this.trafficButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="trafficDensity"]')
    );
    this.pedButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="pedestrianDensity"]')
    );
    this.weatherButtons = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-setting="weatherDensity"]')
    );
    this.policeToggle = document.getElementById('settings-police-toggle') as HTMLInputElement;
    this.policeStatusEl = document.getElementById('settings-police-status')!;
    this.billboardCountEl = document.getElementById('settings-billboard-count')!;
    this.resetBillboardsBtn = document.getElementById(
      'settings-reset-billboards'
    ) as HTMLButtonElement;
    this.missionCountEl = document.getElementById('settings-mission-count')!;
    this.resetMissionsBtn = document.getElementById('settings-reset-missions') as HTMLButtonElement;
    this.resetBtn = document.getElementById('settings-reset') as HTMLButtonElement;
    this.resumeBtn = document.getElementById('settings-resume') as HTMLButtonElement;
    this.closeBtn = document.getElementById('settings-close') as HTMLButtonElement;

    this.bindEvents();
    this.syncFromSettings(this.store.get());
    this.store.subscribe((s) => this.syncFromSettings(s));
  }

  get isOpen(): boolean {
    return this.isOpenState;
  }

  open(): void {
    if (this.dialog.open) return;
    this.isOpenState = true;
    this.syncFromSettings(this.store.get());
    this.dialog.showModal();
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.dialog.open) return;
    this.dialog.close();
  }

  toggle(): void {
    if (this.dialog.open) {
      this.close();
    } else {
      this.open();
    }
  }

  updateFps(fps: number): void {
    if (!this.isOpenState) return;
    this.fpsEl.textContent = `${fps} FPS`;
  }

  updateBillboardProgress(smashed: number, total: number): void {
    this.billboardCountEl.textContent = `${smashed}/${total}`;
  }

  updateMissionProgress(completed: number, total: number): void {
    this.missionCountEl.textContent = `${completed}/${total}`;
  }

  private bindEvents(): void {
    this.dialog.addEventListener('close', () => {
      this.dialog.returnValue = '';
      if (this.isOpenState) {
        this.isOpenState = false;
        this.onOpenChange(false);
      }
    });

    // Light-dismiss fallback for browsers without native closedby="any" support
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent): boolean => {
        const r = this.dialog.getBoundingClientRect();
        return (
          e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        );
      };
      let pressedOutside = false;
      this.dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e);
      });
      this.dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) {
          this.dialog.close();
        }
      });
    }

    this.resumeBtn.addEventListener('click', () => this.close());
    this.closeBtn.addEventListener('click', () => this.close());
    this.resetBtn.addEventListener('click', () => this.store.resetDefaults());

    for (const btn of this.vehicleButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ vehicleModel: btn.dataset.value as VehicleId });
      });
    }

    for (const btn of this.presetButtons) {
      btn.addEventListener('click', () => {
        const val = btn.dataset.value as NamedGraphicsPreset;
        this.store.applyPreset(val);
      });
    }

    for (const btn of this.shadowButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ shadowQuality: btn.dataset.value as ShadowQuality });
      });
    }

    for (const btn of this.viewRadiusButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ viewRadius: Number(btn.dataset.value) as ViewRadiusOption });
      });
    }

    for (const btn of this.dprButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ maxDpr: Number(btn.dataset.value) as MaxDprOption });
      });
    }

    for (const btn of this.trafficButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ trafficDensity: btn.dataset.value as DensityLevel });
      });
    }

    for (const btn of this.pedButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ pedestrianDensity: btn.dataset.value as DensityLevel });
      });
    }

    for (const btn of this.weatherButtons) {
      btn.addEventListener('click', () => {
        this.store.update({ weatherDensity: btn.dataset.value as DensityLevel });
      });
    }

    this.policeToggle.addEventListener('change', () => {
      this.store.update({ policeEnabled: this.policeToggle.checked });
    });

    this.resetBillboardsBtn.addEventListener('click', () => {
      this.onResetBillboards?.();
    });

    this.resetMissionsBtn.addEventListener('click', () => {
      this.onResetMissions?.();
    });
  }

  private syncFromSettings(s: Readonly<GameSettings>): void {
    this.presetBadgeEl.textContent = s.preset.toUpperCase();
    this.presetBadgeEl.classList.toggle('is-custom', s.preset === 'custom');

    this.setActiveGroup(this.vehicleButtons, s.vehicleModel);
    this.setActiveGroup(this.presetButtons, s.preset);
    this.setActiveGroup(this.shadowButtons, s.shadowQuality);
    this.setActiveGroup(this.viewRadiusButtons, String(s.viewRadius));
    this.setActiveGroup(this.dprButtons, String(s.maxDpr));
    this.setActiveGroup(this.trafficButtons, s.trafficDensity);
    this.setActiveGroup(this.pedButtons, s.pedestrianDensity);
    this.setActiveGroup(this.weatherButtons, s.weatherDensity);

    this.policeToggle.checked = s.policeEnabled;
    this.policeStatusEl.textContent = s.policeEnabled ? 'ON' : 'OFF';
    this.policeStatusEl.classList.toggle('is-on', s.policeEnabled);
  }

  private setActiveGroup(buttons: HTMLButtonElement[], value: string): void {
    for (const btn of buttons) {
      const active = btn.dataset.value === value;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }
}
