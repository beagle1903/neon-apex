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

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
    rainIntensity = 0
  ): void {
    if (!this.initialized || !this.ctx || !this.osc1 || !this.osc2 || !this.engineFilter || !this.engineGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const baseFreq = isSubmerged ? 38 : 52 + rpm * 135 + (isBoosting ? 28 : 0);
    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.osc2.frequency.setTargetAtTime(baseFreq * 0.502, now, 0.06);

    const cutoff = isSubmerged ? 140 : 260 + rpm * 1250 + (isBoosting ? 700 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    const gainTarget = isSubmerged ? 0.04 : 0.14 + rpm * 0.12 + (isBoosting ? 0.08 : 0);
    this.engineGain.gain.setTargetAtTime(gainTarget, now, 0.06);

    if (this.screechGain) {
      const targetScreech = isSubmerged ? 0 : onAsphalt ? driftIntensity * 0.16 : driftIntensity * 0.04;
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
      const env = Math.sin(Math.min(1, i / (len * 0.12)) * Math.PI * 0.5) * Math.exp(-i / (len * 0.32));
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
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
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
}
