import { CITY_CIRCUIT_CHECKPOINTS, CITY_CONFIG } from '../world/cityData';
import { getCanyonRoadCenterZ, getRoadCenterX } from '../world/worldData';
import type { TrafficPoint } from '../world/ambientLife';
import type { MinimapMissionOverlay } from '../game/missions';
import type { MinimapPoliceOverlay } from '../world/policeSystem';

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
    traffic: readonly TrafficPoint[],
    missionOverlay?: MinimapMissionOverlay,
    elapsedSec = 0,
    policeOverlay?: MinimapPoliceOverlay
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
    ctx.fillRect(
      -1200,
      CITY_CONFIG.BAY_END_Z,
      2400,
      CITY_CONFIG.BAY_START_Z - CITY_CONFIG.BAY_END_Z
    );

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

    const missionActive = Boolean(missionOverlay?.activeTarget);

    // 6. City Circuit Track loop (dimmed during active missions so GPS route pops)
    ctx.strokeStyle = missionActive ? 'rgba(56, 189, 248, 0.24)' : 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = missionActive ? 7 : 10;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    CITY_CIRCUIT_CHECKPOINTS.forEach((cp, idx) => {
      if (idx === 0) ctx.moveTo(cp.x, cp.z);
      else ctx.lineTo(cp.x, cp.z);
    });
    ctx.closePath();
    ctx.stroke();

    // 6.5 Active Mission GPS Route Guide Line (street-grid-aware dashed polyline)
    if (missionActive && missionOverlay?.activeTarget) {
      const tgt = missionOverlay.activeTarget;
      const routePts = missionOverlay.routePoints;
      const routeColor = tgt.urgent ? '#f97316' : tgt.fragile ? '#facc15' : '#4ade80';

      ctx.save();
      ctx.strokeStyle = routeColor;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([20, 14]);
      ctx.lineDashOffset = -elapsedSec * 42;
      ctx.beginPath();
      ctx.moveTo(playerX, playerZ);
      if (routePts && routePts.length > 0) {
        for (let i = 0; i < routePts.length; i++) {
          ctx.lineTo(routePts[i].x, routePts[i].z);
        }
      } else {
        ctx.lineTo(tgt.x, tgt.z);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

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
      if (
        Math.abs(t.x - playerX) > this.worldRadius ||
        Math.abs(t.z - playerZ) > this.worldRadius
      ) {
        continue;
      }
      ctx.fillStyle = t.isBus ? '#38bdf8' : 'rgba(226, 232, 240, 0.72)';
      ctx.beginPath();
      ctx.arc(t.x, t.z, t.isBus ? 8 : 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7.8 Police Pursuit Escape Search Radius & Flashing Interceptor Blips
    if (policeOverlay?.active) {
      const isCooldown = policeOverlay.state === 'cooldown';
      const flashToggle = Math.floor(elapsedSec * 7.5) % 2 === 0;

      // Dashed Escape Search Radius ring around last sighting center
      ctx.save();
      ctx.fillStyle = isCooldown
        ? 'rgba(56, 189, 248, 0.09)'
        : flashToggle
          ? 'rgba(239, 68, 68, 0.09)'
          : 'rgba(59, 130, 246, 0.09)';
      ctx.beginPath();
      ctx.arc(
        policeOverlay.searchCenterX,
        policeOverlay.searchCenterZ,
        policeOverlay.escapeRadius,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.strokeStyle = isCooldown
        ? 'rgba(56, 189, 248, 0.9)'
        : flashToggle
          ? 'rgba(239, 68, 68, 0.92)'
          : 'rgba(59, 130, 246, 0.92)';
      ctx.lineWidth = 6;
      ctx.setLineDash([16, 11]);
      ctx.lineDashOffset = -elapsedSec * 28;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Flashing red/blue police interceptor blips
      for (const u of policeOverlay.units) {
        if (
          Math.abs(u.x - playerX) > this.worldRadius * 1.05 ||
          Math.abs(u.z - playerZ) > this.worldRadius * 1.05
        ) {
          continue;
        }
        const unitRed = Math.floor(elapsedSec * 9 + u.flashPhase * 3) % 2 === 0;
        ctx.fillStyle = unitRed ? 'rgba(239, 68, 68, 0.35)' : 'rgba(59, 130, 246, 0.35)';
        ctx.beginPath();
        ctx.arc(u.x, u.z, 17, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = unitRed ? '#ef4444' : '#3b82f6';
        ctx.beginPath();
        ctx.arc(u.x, u.z, 10.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(u.x, u.z, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8. Active Next Checkpoint dot (hidden while a Mission is active)
    const activeCp = missionActive ? undefined : CITY_CIRCUIT_CHECKPOINTS[nextCpIdx];
    if (activeCp) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(activeCp.x, activeCp.z, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8.5 Mission Start Pads (when idle) or Pulsing Active Mission Target Beacon
    if (missionOverlay) {
      for (const pad of missionOverlay.startPads) {
        if (
          Math.abs(pad.x - playerX) > this.worldRadius * 1.15 ||
          Math.abs(pad.z - playerZ) > this.worldRadius * 1.15
        ) {
          continue;
        }
        const padColor = pad.completed ? '#22c55e' : pad.fragile ? '#f59e0b' : '#38bdf8';
        ctx.strokeStyle = padColor;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(pad.x, pad.z, 17, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = padColor;
        ctx.beginPath();
        ctx.arc(pad.x, pad.z, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      if (missionOverlay.activeTarget) {
        const tgt = missionOverlay.activeTarget;
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * (tgt.urgent ? 9 : 5));
        const tgtColor = tgt.urgent ? '#f97316' : tgt.fragile ? '#facc15' : '#22c55e';

        ctx.strokeStyle = tgtColor;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(tgt.x, tgt.z, 22 + pulse * 14, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = tgtColor;
        ctx.beginPath();
        ctx.arc(tgt.x, tgt.z, 16, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(tgt.x, tgt.z, 6, 0, Math.PI * 2);
        ctx.fill();
      }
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

    // Active Mission edge-clamped directional GPS arrow when target is off-radar
    if (missionOverlay?.activeTarget) {
      const tgt = missionOverlay.activeTarget;
      const dx = tgt.x - playerX;
      const dz = tgt.z - playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > this.worldRadius * 0.84) {
        const cos = Math.cos(playerYaw);
        const sin = Math.sin(playerYaw);
        const rx = dx * cos - dz * sin;
        const rz = dx * sin + dz * cos;
        const angle = Math.atan2(rz, rx);
        const edgeR = half - 13;
        const ex = half + Math.cos(angle) * edgeR;
        const ey = half + Math.sin(angle) * edgeR;
        const arrowColor = tgt.urgent ? '#f97316' : tgt.fragile ? '#facc15' : '#22c55e';

        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(angle);
        ctx.fillStyle = arrowColor;
        ctx.strokeStyle = '#081226';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-6, -6);
        ctx.lineTo(-3, 0);
        ctx.lineTo(-6, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Off-radar flashing police interceptor edge pips during active pursuit
    if (policeOverlay?.active) {
      const cos = Math.cos(playerYaw);
      const sin = Math.sin(playerYaw);
      const edgeR = half - 10;
      for (const u of policeOverlay.units) {
        const dx = u.x - playerX;
        const dz = u.z - playerZ;
        const dist = Math.hypot(dx, dz);
        if (dist > this.worldRadius * 0.9) {
          const rx = dx * cos - dz * sin;
          const rz = dx * sin + dz * cos;
          const angle = Math.atan2(rz, rx);
          const ex = half + Math.cos(angle) * edgeR;
          const ey = half + Math.sin(angle) * edgeR;
          const unitRed = Math.floor(elapsedSec * 9 + u.flashPhase * 3) % 2 === 0;
          ctx.fillStyle = unitRed ? '#ef4444' : '#3b82f6';
          ctx.beginPath();
          ctx.arc(ex, ey, 5, 0, Math.PI * 2);
          ctx.fill();
        }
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
