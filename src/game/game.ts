import { Input } from '../engine/input';

interface Vec2 {
  x: number;
  y: number;
}

export class Game {
  private width = 800;
  private height = 600;

  private player: Vec2 = { x: 400, y: 300 };
  private readonly playerRadius = 16;
  private readonly speed = 320;

  private target: Vec2 = { x: 200, y: 200 };
  private readonly targetRadius = 10;

  private score = 0;

  constructor(private readonly input: Input) {}

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.player.x = Math.min(Math.max(this.player.x, this.playerRadius), width - this.playerRadius);
    this.player.y = Math.min(Math.max(this.player.y, this.playerRadius), height - this.playerRadius);
    this.spawnTargetIfOutOfBounds();
  }

  update(dt: number): void {
    let dx = 0;
    let dy = 0;

    if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) dy -= 1;
    if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) dy += 1;
    if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) dx -= 1;
    if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) dx += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    this.player.x += dx * this.speed * dt;
    this.player.y += dy * this.speed * dt;

    // Keep player inside viewport
    this.player.x = Math.min(Math.max(this.player.x, this.playerRadius), this.width - this.playerRadius);
    this.player.y = Math.min(Math.max(this.player.y, this.playerRadius), this.height - this.playerRadius);

    // Check collectible pickup
    const dist = Math.hypot(this.player.x - this.target.x, this.player.y - this.target.y);
    if (dist < this.playerRadius + this.targetRadius) {
      this.score += 1;
      this.spawnTarget();
    }

    this.input.endFrame();
  }

  render(ctx: CanvasRenderingContext2D, fps: number): void {
    // Background
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    const gridSize = 48;
    ctx.beginPath();
    for (let x = 0; x < this.width; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
    }
    for (let y = 0; y < this.height; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
    }
    ctx.stroke();

    // Target orb
    ctx.beginPath();
    ctx.arc(this.target.x, this.target.y, this.targetRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();

    // Player
    ctx.beginPath();
    ctx.arc(this.player.x, this.player.y, this.playerRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    // HUD
    ctx.fillStyle = '#e6edf3';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText(`Score: ${this.score}`, 20, 32);

    ctx.fillStyle = '#8b949e';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`WASD / Arrow keys to move  •  ${fps} FPS`, 20, 54);
  }

  private spawnTarget(): void {
    const pad = 48;
    this.target.x = pad + Math.random() * Math.max(1, this.width - pad * 2);
    this.target.y = pad + Math.random() * Math.max(1, this.height - pad * 2);
  }

  private spawnTargetIfOutOfBounds(): void {
    if (
      this.target.x < this.targetRadius ||
      this.target.x > this.width - this.targetRadius ||
      this.target.y < this.targetRadius ||
      this.target.y > this.height - this.targetRadius
    ) {
      this.spawnTarget();
    }
  }
}
