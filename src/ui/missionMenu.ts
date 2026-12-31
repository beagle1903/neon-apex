import type { MissionDefinition, MissionMedal, MissionSystem } from '../game/missions';

function formatParTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function formatMedalLabel(medal: MissionMedal): string {
  if (medal === 'gold') return 'GOLD';
  if (medal === 'silver') return 'SILVER';
  if (medal === 'bronze') return 'BRONZE';
  return 'UNRATED';
}

export class MissionMenu {
  private readonly dialog: HTMLDialogElement;
  private readonly progressEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly cancelActiveBtn: HTMLButtonElement;
  private readonly resumeBtn: HTMLButtonElement;

  private isOpenState = false;

  constructor(
    private readonly missions: MissionSystem,
    private readonly onOpenChange: (open: boolean) => void,
    private readonly onLaunchMission: (mission: MissionDefinition) => void,
    private readonly onCancelActiveMission: () => void
  ) {
    this.dialog = document.getElementById('mission-dialog') as HTMLDialogElement;
    this.progressEl = document.getElementById('mission-dialog-progress')!;
    this.listEl = document.getElementById('mission-list')!;
    this.closeBtn = document.getElementById('mission-dialog-close') as HTMLButtonElement;
    this.cancelActiveBtn = document.getElementById(
      'mission-dialog-cancel-active'
    ) as HTMLButtonElement;
    this.resumeBtn = document.getElementById('mission-dialog-resume') as HTMLButtonElement;

    this.bindEvents();
  }

  get isOpen(): boolean {
    return this.isOpenState;
  }

  open(): void {
    if (this.dialog.open) return;
    this.renderList();
    this.isOpenState = true;
    this.dialog.showModal();
    this.onOpenChange(true);
  }

  close(): void {
    if (!this.dialog.open) return;
    this.dialog.close();
    if (this.isOpenState) {
      this.isOpenState = false;
      this.onOpenChange(false);
    }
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

    this.closeBtn.addEventListener('click', () => this.close());
    this.resumeBtn.addEventListener('click', () => this.close());
    this.cancelActiveBtn.addEventListener('click', () => {
      this.onCancelActiveMission();
      this.close();
    });
  }

  private renderList(): void {
    const progress = this.missions.getProgressSummary();
    this.progressEl.textContent = `${progress.completed}/${progress.total} COMPLETED`;

    const active = this.missions.getActiveMission();
    this.cancelActiveBtn.hidden = !active;

    this.listEl.textContent = '';
    for (const mission of this.missions.getCatalog()) {
      const rec = this.missions.getRecord(mission.id);
      const isActive = active?.id === mission.id;

      const card = document.createElement('article');
      card.className = `mission-card${mission.fragile ? ' is-fragile' : ''}${isActive ? ' is-active' : ''}`;

      const top = document.createElement('div');
      top.className = 'mission-card-top';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'mission-card-titles';

      const nameEl = document.createElement('h2');
      nameEl.className = 'mission-card-name';
      nameEl.textContent = mission.name;

      const chips = document.createElement('div');
      chips.className = 'mission-card-chips';

      const biomeChip = document.createElement('span');
      biomeChip.className = 'mission-chip';
      biomeChip.textContent = mission.biome;
      chips.appendChild(biomeChip);

      if (mission.fragile) {
        const fragileChip = document.createElement('span');
        fragileChip.className = 'mission-chip fragile';
        fragileChip.textContent = 'FRAGILE CARGO';
        chips.appendChild(fragileChip);
      }

      const medalChip = document.createElement('span');
      medalChip.className = `mission-chip medal-${rec.bestMedal}`;
      medalChip.textContent =
        rec.bestTimeSec !== null
          ? `${formatMedalLabel(rec.bestMedal)} ${formatParTime(rec.bestTimeSec)}`
          : 'UNRATED';
      chips.appendChild(medalChip);

      titleWrap.appendChild(nameEl);
      titleWrap.appendChild(chips);

      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'btn-launch';
      launchBtn.textContent = isActive ? 'RESTART' : 'START';
      launchBtn.addEventListener('click', () => {
        this.close();
        this.onLaunchMission(mission);
      });

      top.appendChild(titleWrap);
      top.appendChild(launchBtn);

      const desc = document.createElement('p');
      desc.className = 'mission-card-desc';
      desc.textContent = mission.description;

      const pars = document.createElement('div');
      pars.className = 'mission-card-pars';
      const goldSpan = document.createElement('span');
      goldSpan.className = 'par-gold';
      goldSpan.textContent = `GOLD ≤ ${mission.goldSec}s (+${mission.payout.gold})`;
      const silverSpan = document.createElement('span');
      silverSpan.className = 'par-silver';
      silverSpan.textContent = `SILVER ≤ ${mission.silverSec}s`;
      const bronzeSpan = document.createElement('span');
      bronzeSpan.className = 'par-bronze';
      bronzeSpan.textContent = `LIMIT ${mission.bronzeSec}s`;
      pars.append(goldSpan, silverSpan, bronzeSpan);

      card.appendChild(top);
      card.appendChild(desc);
      card.appendChild(pars);
      this.listEl.appendChild(card);
    }
  }
}
