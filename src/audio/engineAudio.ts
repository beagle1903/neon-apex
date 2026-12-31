export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private sirenOsc1: OscillatorNode | null = null;
  private sirenOsc2: OscillatorNode | null = null;
  private sirenFilter: BiquadFilterNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private lastAudioTime = 0;

  muted = false;
  paused = false;
  private initialized = false;

  unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted || this.paused ? 0 : 0.28;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine synth (sawtooth + sub triangle through resonant lowpass)
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      filter.Q.value = 3.2;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.14;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 65;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 32.5;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();

      this.osc1 = osc1;
      this.osc2 = osc2;
      this.engineFilter = filter;
      this.engineGain = engGain;

      // Shared white noise buffer for tire screech & wind
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire screech voice
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;

      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1280;
      screechFilter.Q.value = 7.5;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;

      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();
      this.screechGain = screechGain;

      // Wind rush voice
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 420;

      const windGain = ctx.createGain();
      windGain.gain.value = 0;

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();
      this.windGain = windGain;

      // Subtle rain ambience voice
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1650;
      rainFilter.Q.value = 0.7;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;

      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();
      this.rainGain = rainGain;

      // Police Interceptor wail/yelp siren voice (routes through masterGain so Mute/Pause apply automatically)
      const sirenFilter = ctx.createBiquadFilter();
      sirenFilter.type = 'bandpass';
      sirenFilter.frequency.value = 1080;
      sirenFilter.Q.value = 1.8;

      const sirenGain = ctx.createGain();
      sirenGain.gain.value = 0;

      const sirenOsc1 = ctx.createOscillator();
      sirenOsc1.type = 'sawtooth';
      sirenOsc1.frequency.value = 680;

      const sirenOsc2 = ctx.createOscillator();
      sirenOsc2.type = 'triangle';
      sirenOsc2.frequency.value = 684;

      sirenOsc1.connect(sirenFilter);
      sirenOsc2.connect(sirenFilter);
      sirenFilter.connect(sirenGain);
      sirenGain.connect(master);

      sirenOsc1.start();
      sirenOsc2.start();

      this.sirenOsc1 = sirenOsc1;
      this.sirenOsc2 = sirenOsc2;
      this.sirenFilter = sirenFilter;
      this.sirenGain = sirenGain;
      this.lastAudioTime = ctx.currentTime;

      this.initialized = true;
    } catch {
      // Ignore if audio context cannot be created
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.syncMasterGain();
    return this.muted;
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.syncMasterGain();
  }

  private syncMasterGain(): void {
    if (this.masterGain && this.ctx) {
      const target = this.muted || this.paused ? 0 : 0.28;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  update(
    rpm: number,
    speedKmh: number,
    driftIntensity: number,
    isBoosting: boolean,
    onAsphalt: boolean,
    isSubmerged = false,
    rainIntensity = 0,
    policeSirenIntensity = 0,
    policeSirenUrgency = 0
  ): void {
    if (
      !this.initialized ||
      !this.ctx ||
      !this.osc1 ||
      !this.osc2 ||
      !this.engineFilter ||
      !this.engineGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const audioDt = Math.max(0, Math.min(0.1, now - this.lastAudioTime));
    this.lastAudioTime = now;

    const baseFreq = isSubmerged ? 38 : 52 + rpm * 135 + (isBoosting ? 28 : 0);
    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.osc2.frequency.setTargetAtTime(baseFreq * 0.502, now, 0.06);

    const cutoff = isSubmerged ? 140 : 260 + rpm * 1250 + (isBoosting ? 700 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    const gainTarget = isSubmerged ? 0.04 : 0.14 + rpm * 0.12 + (isBoosting ? 0.08 : 0);
    this.engineGain.gain.setTargetAtTime(gainTarget, now, 0.06);

    if (this.screechGain) {
      const targetScreech = isSubmerged
        ? 0
        : onAsphalt
          ? driftIntensity * 0.16
          : driftIntensity * 0.04;
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.05);
    }

    if (this.windGain) {
      const windLevel = isSubmerged ? 0 : Math.max(0, (speedKmh - 50) / 180) * 0.22;
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.08);
    }

    if (this.rainGain) {
      const clampedRain = Math.max(0, Math.min(1, rainIntensity));
      const rainLevel = isSubmerged ? 0 : clampedRain * 0.085;
      this.rainGain.gain.setTargetAtTime(rainLevel, now, 0.15);
    }

    if (this.sirenGain && this.sirenOsc1 && this.sirenOsc2 && this.sirenFilter) {
      const clampedIntensity = Math.max(0, Math.min(1, policeSirenIntensity));
      const clampedUrgency = Math.max(0, Math.min(1, policeSirenUrgency));
      if (clampedIntensity > 0.005 && !isSubmerged) {
        // Blend smoothly between slow Wail (~0.26 Hz) and rapid Yelp (~1.95 Hz)
        const sweepHz = 0.26 + clampedUrgency * 1.69;
        this.sirenPhase = (this.sirenPhase + audioDt * sweepHz) % 1;
        const sweep = 0.5 - 0.5 * Math.cos(this.sirenPhase * Math.PI * 2);
        const lowF = 620 + clampedUrgency * 60;
        const highF = 1360 + clampedUrgency * 160;
        const freq = lowF + sweep * (highF - lowF);
        this.sirenOsc1.frequency.setTargetAtTime(freq, now, 0.025);
        this.sirenOsc2.frequency.setTargetAtTime(freq * 1.006, now, 0.025);
        this.sirenFilter.frequency.setTargetAtTime(freq * 1.15, now, 0.03);
        this.sirenGain.gain.setTargetAtTime(clampedIntensity * 0.16, now, 0.06);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }
  }

  playThunder(intensity = 0.8): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.35, Math.min(1, intensity));
    const duration = 2.1 + clamped * 0.85;

    // Rolling filtered noise rumble with subtle crackle surges
    const len = Math.floor(this.ctx.sampleRate * duration);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const attack = Math.min(1, t / 0.06);
      const decay = Math.exp(-t * 2.5);
      const surge = 0.65 + 0.35 * Math.sin(t * Math.PI * 6.5) * Math.sin(t * Math.PI * 2.2);
      data[i] = (Math.random() * 2 - 1) * attack * decay * surge;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280 + clamped * 140, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + duration);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.45 + clamped * 0.35, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    // Deep sub-bass thunder shockwave
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(62, now);
    subOsc.frequency.exponentialRampToValueAtTime(26, now + 1.35);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.32 * clamped, now + 0.08);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 1.5);
  }

  playWaterSplash(intensity = 0.8): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.35, Math.min(1, intensity));

    // Broadband splash noise swoosh sweeping downward
    const len = Math.floor(this.ctx.sampleRate * 0.65);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env =
        Math.sin(Math.min(1, i / (len * 0.12)) * Math.PI * 0.5) * Math.exp(-i / (len * 0.32));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.6);
    filter.Q.value = 0.9;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.45 + clamped * 0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    // Muffled underwater sub-thump + rising bubble blips
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(95, now);
    subOsc.frequency.exponentialRampToValueAtTime(32, now + 0.35);
    subGain.gain.setValueAtTime(0.32 * clamped, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.4);

    for (let b = 0; b < 5; b++) {
      const t0 = now + 0.25 + b * 0.22 + Math.random() * 0.08;
      const bOsc = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bOsc.type = 'sine';
      const baseF = 180 + Math.random() * 140;
      bOsc.frequency.setValueAtTime(baseF, t0);
      bOsc.frequency.exponentialRampToValueAtTime(baseF * 2.1, t0 + 0.11);
      bGain.gain.setValueAtTime(0.07, t0);
      bGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
      bOsc.connect(bGain);
      bGain.connect(this.masterGain);
      bOsc.start(t0);
      bOsc.stop(t0 + 0.13);
    }
  }

  playLandingThud(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    gain.gain.setValueAtTime(Math.min(0.45, 0.18 + intensity * 0.3), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playCrashCrunch(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Metallic crunch noise burst + low bass thump
    const len = Math.floor(this.ctx.sampleRate * 0.22);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 520 + intensity * 480;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.min(0.6, 0.22 + intensity * 0.42), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    this.playLandingThud(Math.min(1, intensity + 0.25));
  }

  playWreckBoom(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.55);

    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.62);

    this.playCrashCrunch(1);
  }

  playGateChime(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.16, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  playCarHorn(isHeavy = false, intensity = 0.8): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.35, Math.min(1, intensity));
    const jitter = (Math.random() - 0.5) * 14;
    const f1 = (isHeavy ? 242 : 412) + jitter;
    const f2 = f1 * (isHeavy ? 1.25 : 1.26); // Classic dual-tone major third horn

    const triggerBlast = (t0: number, dur: number, vol: number) => {
      if (!this.ctx || !this.masterGain) return;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = isHeavy ? 620 : 1120;
      filter.Q.value = 1.6;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.02);
      gain.gain.setValueAtTime(vol * 0.92, t0 + dur - 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      osc1.frequency.setValueAtTime(f1, t0);
      osc2.frequency.setValueAtTime(f2, t0);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(t0 + dur + 0.02);
      osc2.stop(t0 + dur + 0.02);
    };

    const vol = (isHeavy ? 0.24 : 0.2) * clamped;
    if (clamped > 0.78) {
      // Snappy angry double-honk on close cut-off
      triggerBlast(now, 0.14, vol);
      triggerBlast(now + 0.19, 0.26, vol);
    } else {
      triggerBlast(now, 0.28, vol);
    }
  }

  playPropSmash(kind: 'cone' | 'bench' | 'bollard' | 'hydrant', impactSpeed = 18): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.3, Math.min(1, impactSpeed / 32));

    const len = Math.floor(this.ctx.sampleRate * 0.14);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value =
      kind === 'cone' ? 920 : kind === 'bench' ? 460 : kind === 'hydrant' ? 760 : 1240;
    filter.Q.value = kind === 'hydrant' || kind === 'bollard' ? 3.2 : 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18 + intensity * 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    // Metallic clank for hydrant / bollard or hollow pop for cone/bench
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = kind === 'hydrant' || kind === 'bollard' ? 'triangle' : 'sine';
    const startF = kind === 'cone' ? 210 : kind === 'bench' ? 145 : kind === 'hydrant' ? 540 : 420;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.42, now + 0.12);
    oGain.gain.setValueAtTime(0.18 * intensity, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playHydrantGeyser(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const duration = 1.9;
    const len = Math.floor(this.ctx.sampleRate * duration);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.min(1, t / 0.06) * Math.exp(-t * 1.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(980, now + duration);
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  playBillboardSmash(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // Shattering glass/panel burst
    const len = Math.floor(this.ctx.sampleRate * 0.34);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1400;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    // Celebratory neon arpeggio chime
    const freqs = [587.33, 783.99, 1046.5, 1318.51];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.048;
      osc.frequency.setValueAtTime(f, t0);
      cGain.gain.setValueAtTime(0.18, t0);
      cGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
      osc.connect(cGain);
      cGain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.34);
    });
  }

  playMissionStart(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.065;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.18, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });
  }

  playMissionComplete(medal: 'bronze' | 'silver' | 'gold'): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes =
      medal === 'gold'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : medal === 'silver'
          ? [493.88, 622.25, 739.99, 987.77]
          : [440, 554.37, 659.25, 880];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.07;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.2, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.44);
    });
  }

  playCargoWarning(remainingIntegrity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const urgency = 1 - Math.max(0, Math.min(100, remainingIntegrity)) / 100;
    const baseFreq = 680 + urgency * 320;
    for (let i = 0; i < 2; i++) {
      const t0 = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(baseFreq, t0);
      osc.frequency.setValueAtTime(baseFreq * 0.84, t0 + 0.045);
      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.1);
    }
  }

  playMissionFail(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [330, 277.18, 220];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 640;

      const t0 = now + idx * 0.11;
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 0.88, t0 + 0.24);
      gain.gain.setValueAtTime(0.16, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.28);
    });
  }

  playPoliceDispatch(heatLevel = 1): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const baseF = 860 + Math.min(5, Math.max(1, heatLevel)) * 75;

    // Crisp dual-beep radio dispatch chirp
    for (let i = 0; i < 2; i++) {
      const t0 = now + i * 0.095;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 0 ? baseF : baseF * 1.24, t0);
      gain.gain.setValueAtTime(0.09, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.085);
    }
  }

  playPoliceBusted(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [392, 311.13, 233.08, 174.61];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      filter.type = 'lowpass';
      filter.frequency.value = 720;
      const t0 = now + idx * 0.12;
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 0.9, t0 + 0.26);
      gain.gain.setValueAtTime(0.18, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  playPoliceEscaped(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.065;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.19, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    });
  }

  playBoostEngage(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // 1. Nitrous ignition whoosh (bandpass noise sweeping upward)
    const dur = 0.32;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.min(1, t / 0.12) * Math.exp(-t * 3.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.18);
    filter.frequency.exponentialRampToValueAtTime(920, now + dur);
    filter.Q.value = 1.8;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.32, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);

    // 2. Rising turbine spool whine
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.24);
    oGain.gain.setValueAtTime(0.001, now);
    oGain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playGearShift(newGear = 2): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const clampedGear = Math.max(2, Math.min(5, newGear));

    // Brief momentary engine torque dip for authentic gear-change feel
    if (this.engineGain && this.osc1) {
      const curGain = this.engineGain.gain.value;
      this.engineGain.gain.setValueAtTime(Math.max(0.05, curGain * 0.55), now);
      this.engineGain.gain.setTargetAtTime(Math.max(0.14, curGain), now + 0.045, 0.04);
    }

    // Crisp turbo blow-off flutter burst
    const dur = 0.13;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const flutter = 0.65 + 0.35 * Math.sin(t * Math.PI * 6);
      data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 4.2) * flutter;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200 + clampedGear * 160, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + dur);
    filter.Q.value = 4.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    // Subtle mechanical shift thump
    const thump = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(165, now);
    thump.frequency.exponentialRampToValueAtTime(75, now + 0.065);
    tGain.gain.setValueAtTime(0.11, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    thump.connect(tGain);
    tGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.08);
  }

  playCountdownTick(secondsLeft: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const isCritical = secondsLeft <= 3;
    const freq = secondsLeft <= 1 ? 1318.51 : isCritical ? 1046.5 : 880;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isCritical ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(isCritical ? 0.16 : 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playNearMiss(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // Air-shear pass whoosh
    const dur = 0.19;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.sin(t * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(1850, now + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(480, now + dur);
    filter.Q.value = 1.6;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);

    // Subtle crisp reward chime
    const notes = [880, 1318.51];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.04;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    });
  }
}
