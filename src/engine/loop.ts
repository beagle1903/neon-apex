export interface LoopCallbacks {
  update: (dt: number) => void;
  render: (fps: number) => void;
}

export class GameLoop {
  private rafId: number | null = null;
  private lastTime = 0;
  private fps = 60;
  private frameCount = 0;
  private fpsTimer = 0;

  constructor(private readonly callbacks: LoopCallbacks) {}

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tick = (now: number) => {
    // Clamp dt to 50ms so tab switches do not cause huge physics jumps
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.frameCount++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.frameCount / this.fpsTimer);
      this.frameCount = 0;
      this.fpsTimer = 0;
    }

    this.callbacks.update(dt);
    this.callbacks.render(this.fps);

    this.rafId = requestAnimationFrame(this.tick);
  };
}
