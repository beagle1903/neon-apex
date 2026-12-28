import { CITY_CIRCUIT_CHECKPOINTS, CITY_CONFIG } from '../world/cityData';
import { getCanyonRoadCenterZ, getRoadCenterX } from '../world/worldData';
import { TrafficPoint } from '../world/ambientLife';

export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly size = 164;
  private readonly worldRadius = 360; // Meters visible from center to edge

  constructor() {
    this.canvas = document.getElementById('hud-minimap') as HTMLCanvasElement;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    nextCpIdx: number,
    traffic: readonly TrafficPoint[]
  ): void {
    const ctx = this.ctx;
    const s = this.size;
    const half = s * 0.5;
    const scale = half / this.worldRadius;

    ctx.clearRect(0, 0, s, s);

    // Clip to rounded radar circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    // Base background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, s, s);

    // Transform into heading-up player-centered space
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(playerYaw);
    ctx.scale(scale, scale);
    ctx.translate(-playerX, -playerZ);

    // 1. Coastal Bay Water
    ctx.fillStyle = '#0e4c6b';
    ctx.fillRect(-1200, CITY_CONFIG.BAY_END_Z, 2400, CITY_CONFIG.BAY_START_Z - CITY_CONFIG.BAY_END_Z);

    // 2. City Plateau footprint
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(
      CITY_CONFIG.MIN_X,
      CITY_CONFIG.MIN_Z,
      CITY_CONFIG.MAX_X - CITY_CONFIG.MIN_X,
      CITY_CONFIG.MAX_Z - CITY_CONFIG.MIN_Z
    );

    // 3. Central Park green
    ctx.fillStyle = '#1f5e3b';
    ctx.fillRect(-68, 92, 136, 136);

    // 4. City Avenue Grid
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = CITY_CONFIG.ROAD_WIDTH * 0.72;
    const pitch = CITY_CONFIG.BLOCK_PITCH;
    ctx.beginPath();
    for (let gx = CITY_CONFIG.MIN_X; gx <= CITY_CONFIG.MAX_X; gx += pitch) {
      ctx.moveTo(gx, CITY_CONFIG.MIN_Z);
      ctx.lineTo(gx, CITY_CONFIG.MAX_Z);
    }
    for (let gz = CITY_CONFIG.MIN_Z; gz <= CITY_CONFIG.MAX_Z; gz += pitch) {
      ctx.moveTo(CITY_CONFIG.MIN_X, gz);
      ctx.lineTo(CITY_CONFIG.MAX_X, gz);
    }
    ctx.stroke();

    // 5. Golden Bay Suspension Bridge span
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(CITY_CONFIG.BRIDGE_X, CITY_CONFIG.BRIDGE_START_Z);
    ctx.lineTo(CITY_CONFIG.BRIDGE_X, CITY_CONFIG.BRIDGE_END_Z);
    ctx.stroke();

    // 5.5 Wilderness Highways (Alpine North, Southern Coastal & Red-Rock Canyon West)
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 15;
    ctx.beginPath();
    for (let z = CITY_CONFIG.BRIDGE_END_Z; z >= -1600; z -= 40) {
      const rx = getRoadCenterX(z);
      if (z === CITY_CONFIG.BRIDGE_END_Z) ctx.moveTo(rx, z);
      else ctx.lineTo(rx, z);
    }
    for (let z = CITY_CONFIG.MAX_Z; z <= 1120; z += 40) {
      const rx = getRoadCenterX(z);
      if (z === CITY_CONFIG.MAX_Z) ctx.moveTo(rx, z);
      else ctx.lineTo(rx, z);
    }
    for (let x = CITY_CONFIG.MIN_X; x >= -1320; x -= 40) {
      const cz = getCanyonRoadCenterZ(x);
      if (x === CITY_CONFIG.MIN_X) ctx.moveTo(x, cz);
      else ctx.lineTo(x, cz);
    }
    ctx.stroke();

    // 6. City Circuit Track loop
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    CITY_CIRCUIT_CHECKPOINTS.forEach((cp, idx) => {
      if (idx === 0) ctx.moveTo(cp.x, cp.z);
      else ctx.lineTo(cp.x, cp.z);
    });
    ctx.closePath();
    ctx.stroke();

    // 7. Major Landmarks (Apex Spire & Ferris Wheel)
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(40, -200, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.arc(190, -496, 12, 0, Math.PI * 2);
    ctx.fill();

    // 7.5 Live nearby traffic blips on radar
    for (const t of traffic) {
      if (Math.abs(t.x - playerX) > this.worldRadius || Math.abs(t.z - playerZ) > this.worldRadius) {
        continue;
      }
      ctx.fillStyle = t.isBus ? '#38bdf8' : 'rgba(226, 232, 240, 0.72)';
      ctx.beginPath();
      ctx.arc(t.x, t.z, t.isBus ? 8 : 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8. Active Next Checkpoint dot
    const activeCp = CITY_CIRCUIT_CHECKPOINTS[nextCpIdx];
    if (activeCp) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(activeCp.x, activeCp.z, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // If next checkpoint is outside radar radius, draw directional edge pip
    if (activeCp) {
      const dx = activeCp.x - playerX;
      const dz = activeCp.z - playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > this.worldRadius * 0.88) {
        const cos = Math.cos(playerYaw);
        const sin = Math.sin(playerYaw);
        const rx = dx * cos - dz * sin;
        const rz = dx * sin + dz * cos;
        const angle = Math.atan2(rz, rx);
        const edgeR = half - 10;
        const ex = half + Math.cos(angle) * edgeR;
        const ey = half + Math.sin(angle) * edgeR;
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player chevron in center (pointing straight up)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(half, half - 8);
    ctx.lineTo(half + 6, half + 6);
    ctx.lineTo(half, half + 3);
    ctx.lineTo(half - 6, half + 6);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Subtle radar outer ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.stroke();
  }
}
