import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CITY_CONFIG } from './cityData';
import { getCanyonRoadCenterZ, getRoadCenterX, sampleSurface } from './worldData';

export type DestructiblePropKind = 'cone' | 'bench' | 'bollard' | 'hydrant';

export interface DestructibleHitEvent {
  kind: DestructiblePropKind;
  x: number;
  y: number;
  z: number;
  impactSpeed: number;
}

export interface HydrantGeyserPulse {
  x: number;
  y: number;
  z: number;
  strength: number;
}

export interface BillboardSmashEvent {
  id: string;
  x: number;
  y: number;
  z: number;
  colorHex: number;
  smashedCount: number;
  totalCount: number;
  allCompleted: boolean;
}

export interface DestructibleUpdateResult {
  propHits: DestructibleHitEvent[];
  geyserPulses: HydrantGeyserPulse[];
  billboardSmashes: BillboardSmashEvent[];
}

export interface BillboardProgress {
  smashed: number;
  total: number;
}

export interface BonusBillboardSpec {
  id: string;
  x: number;
  z: number;
  yaw: number;
  colorHex: number;
  label: string;
}

interface DestructibleProp {
  kind: DestructiblePropKind;
  instanceIdx: number;
  originX: number;
  originY: number;
  originZ: number;
  originYaw: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  radius: number;
  halfH: number;
  state: 'intact' | 'flying' | 'settled';
  settleTimer: number;
  geyserTimer: number;
  geyserEmitAcc: number;
}

interface BonusBillboardInstance {
  spec: BonusBillboardSpec;
  y: number;
  mesh: THREE.Group;
  panelMat: THREE.MeshStandardMaterial;
}

const BILLBOARD_STORAGE_KEY = 'neon-apex:billboards:v1';
const HYDRANT_GEYSER_DURATION_SEC = 6.2;

function createBonusBillboardTexture(accentHex: number, label: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const hexStr = `#${accentHex.toString(16).padStart(6, '0')}`;

  // Dark cyber backdrop with neon frame
  ctx.fillStyle = '#091024';
  ctx.fillRect(0, 0, 512, 256);

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, `${hexStr}44`);
  grad.addColorStop(0.5, '#0f172a');
  grad.addColorStop(1, `${hexStr}55`);
  ctx.fillStyle = grad;
  ctx.fillRect(10, 10, 492, 236);

  // Diagonal caution/speed chevrons
  ctx.fillStyle = `${hexStr}33`;
  for (let i = -2; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 52, 246);
    ctx.lineTo(i * 52 + 24, 246);
    ctx.lineTo(i * 52 + 62, 10);
    ctx.lineTo(i * 52 + 38, 10);
    ctx.closePath();
    ctx.fill();
  }

  // Outer glowing border
  ctx.strokeStyle = hexStr;
  ctx.lineWidth = 12;
  ctx.strokeRect(12, 12, 488, 232);

  // Typography
  ctx.textAlign = 'center';
  ctx.fillStyle = hexStr;
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('NEON APEX', 256, 76);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 56px system-ui, sans-serif';
  ctx.fillText('SMASH BONUS', 256, 148);

  ctx.fillStyle = '#facc15';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText(`${label}  •  +500 PTS`, 256, 206);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getBonusBillboardSpecs(): BonusBillboardSpec[] {
  const alpineZ1 = -1035;
  const alpineZ2 = -1240;
  const canyonX1 = -640;
  const canyonX2 = -890;

  return [
    { id: 'bb-01', x: 11.5, z: -64, yaw: 0, colorHex: 0x38bdf8, label: 'DOWNTOWN' },
    { id: 'bb-02', x: -11.5, z: -172, yaw: 0, colorHex: 0xf43f5e, label: 'APEX PLAZA' },
    { id: 'bb-03', x: 76, z: -280, yaw: Math.PI / 2, colorHex: 0xa855f7, label: 'MIDTOWN' },
    { id: 'bb-04', x: 240, z: -388, yaw: Math.PI / 2, colorHex: 0x22d3ee, label: 'HARBOR' },
    { id: 'bb-05', x: 332, z: -120, yaw: 0, colorHex: 0xfacc15, label: 'EAST TOWERS' },
    { id: 'bb-06', x: 308, z: 120, yaw: 0, colorHex: 0x4ade80, label: 'SKYLINE' },
    { id: 'bb-07', x: 120, z: 252, yaw: Math.PI / 2, colorHex: 0xf97316, label: 'SOUTH BLVD' },
    { id: 'bb-08', x: -38, z: 122, yaw: 0.4, colorHex: 0x34d399, label: 'CENTRAL PARK' },
    { id: 'bb-09', x: 42, z: 196, yaw: -0.4, colorHex: 0x38bdf8, label: 'PARK POND' },
    { id: 'bb-10', x: -200, z: 228, yaw: Math.PI / 2, colorHex: 0xe879f9, label: 'EMERALD WAY' },
    { id: 'bb-11', x: -332, z: 40, yaw: 0, colorHex: 0xfacc15, label: 'WEST MIDTOWN' },
    { id: 'bb-12', x: -240, z: -228, yaw: Math.PI / 2, colorHex: 0xf43f5e, label: 'WEST LOOP' },
    { id: 'bb-13', x: -148, z: -40, yaw: 0, colorHex: 0x22d3ee, label: 'CHICANE' },
    { id: 'bb-14', x: -12, z: -472, yaw: 0, colorHex: 0xfb923c, label: 'BRIDGE GATE' },
    {
      id: 'bb-15',
      x: getRoadCenterX(alpineZ1) + 7.5,
      z: alpineZ1,
      yaw: 0.15,
      colorHex: 0x60a5fa,
      label: 'ALPINE PASS',
    },
    {
      id: 'bb-16',
      x: getRoadCenterX(alpineZ2) - 7.5,
      z: alpineZ2,
      yaw: -0.15,
      colorHex: 0xa855f7,
      label: 'PEAK RUN',
    },
    {
      id: 'bb-17',
      x: canyonX1,
      z: getCanyonRoadCenterZ(canyonX1) + 7.5,
      yaw: Math.PI / 2,
      colorHex: 0xf97316,
      label: 'RED ROCK',
    },
    {
      id: 'bb-18',
      x: canyonX2,
      z: getCanyonRoadCenterZ(canyonX2) - 7.5,
      yaw: Math.PI / 2,
      colorHex: 0xfacc15,
      label: 'MESA RUN',
    },
  ];
}

export class DestructibleSystem {
  readonly group = new THREE.Group();

  private readonly props: DestructibleProp[] = [];
  private readonly coneMesh: THREE.InstancedMesh;
  private readonly benchMesh: THREE.InstancedMesh;
  private readonly bollardMesh: THREE.InstancedMesh;
  private readonly hydrantMesh: THREE.InstancedMesh;
  private readonly hydrantStubMesh: THREE.InstancedMesh;

  private readonly billboards: BonusBillboardInstance[] = [];
  private billboardStructureMesh!: THREE.InstancedMesh;
  private readonly smashedBillboards = new Set<string>();
  private readonly validBillboardIds = new Set<string>();

  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.buildPropData();

    const cones = this.props.filter((p) => p.kind === 'cone');
    const benches = this.props.filter((p) => p.kind === 'bench');
    const bollards = this.props.filter((p) => p.kind === 'bollard');
    const hydrants = this.props.filter((p) => p.kind === 'hydrant');

    // Traffic Cones
    const coneGeo = new THREE.ConeGeometry(0.32, 0.88, 8);
    coneGeo.translate(0, 0.44, 0);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.45,
      metalness: 0.08,
    });
    this.coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, Math.max(1, cones.length));
    this.coneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coneMesh.frustumCulled = false;
    this.coneMesh.castShadow = false;

    // Sidewalk Benches
    const benchGeo = new THREE.BoxGeometry(2.15, 0.72, 0.68);
    benchGeo.translate(0, 0.36, 0);
    const benchMat = new THREE.MeshStandardMaterial({
      color: 0x9a5b32,
      roughness: 0.82,
      metalness: 0.12,
    });
    this.benchMesh = new THREE.InstancedMesh(benchGeo, benchMat, Math.max(1, benches.length));
    this.benchMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.benchMesh.frustumCulled = false;
    this.benchMesh.castShadow = false;

    // Street Bollards
    const bollardGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.05, 8);
    bollardGeo.translate(0, 0.525, 0);
    const bollardMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.72,
    });
    this.bollardMesh = new THREE.InstancedMesh(
      bollardGeo,
      bollardMat,
      Math.max(1, bollards.length)
    );
    this.bollardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bollardMesh.frustumCulled = false;
    this.bollardMesh.castShadow = false;

    // Breakable Fire Hydrants + Ground Stub
    const hydrantGeo = new THREE.CylinderGeometry(0.21, 0.27, 0.94, 8);
    hydrantGeo.translate(0, 0.47, 0);
    const hydrantMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.38,
      metalness: 0.45,
    });
    this.hydrantMesh = new THREE.InstancedMesh(
      hydrantGeo,
      hydrantMat,
      Math.max(1, hydrants.length)
    );
    this.hydrantMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.hydrantMesh.frustumCulled = false;
    this.hydrantMesh.castShadow = false;

    const stubGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.16, 8);
    stubGeo.translate(0, 0.08, 0);
    const stubMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      roughness: 0.65,
      metalness: 0.5,
    });
    this.hydrantStubMesh = new THREE.InstancedMesh(stubGeo, stubMat, Math.max(1, hydrants.length));
    this.hydrantStubMesh.frustumCulled = false;

    this.group.add(
      this.coneMesh,
      this.benchMesh,
      this.bollardMesh,
      this.hydrantMesh,
      this.hydrantStubMesh
    );

    this.syncAllPropMatrices();
    for (const h of hydrants) {
      this.dummy.position.set(h.originX, h.originY, h.originZ);
      this.dummy.rotation.set(0, h.originYaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.hydrantStubMesh.setMatrixAt(h.instanceIdx, this.dummy.matrix);
    }
    this.hydrantStubMesh.instanceMatrix.needsUpdate = true;

    // Smashable Bonus Billboards (18 total, persisted via localStorage)
    this.buildBillboards();
    this.loadBillboardProgress();
    this.syncBillboardVisibility();
  }

  private buildPropData(): void {
    const sidewalkY = CITY_CONFIG.GROUND_Y + 0.16;
    const roadY = CITY_CONFIG.GROUND_Y;
    const halfRoad = CITY_CONFIG.ROAD_WIDTH * 0.5;
    const counters: Record<DestructiblePropKind, number> = {
      cone: 0,
      bench: 0,
      bollard: 0,
      hydrant: 0,
    };

    const addProp = (kind: DestructiblePropKind, x: number, y: number, z: number, yaw = 0) => {
      const radius = kind === 'bench' ? 0.95 : kind === 'hydrant' ? 0.45 : 0.4;
      const halfH = kind === 'bench' ? 0.36 : kind === 'bollard' ? 0.52 : 0.45;
      this.props.push({
        kind,
        instanceIdx: counters[kind]++,
        originX: x,
        originY: y,
        originZ: z,
        originYaw: yaw,
        x,
        y,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: yaw,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        radius,
        halfH,
        state: 'intact',
        settleTimer: 0,
        geyserTimer: 0,
        geyserEmitAcc: 0,
      });
    };

    // High-visibility starting-area props along Central Ave near spawn (x=0, z=18)
    for (let i = 0; i < 4; i++) {
      addProp('cone', 10.6, roadY, -6 - i * 4.5, 0);
      addProp('cone', -10.6, roadY, -12 - i * 4.5, 0);
    }
    addProp('hydrant', 12.2, sidewalkY, -28, 0);
    addProp('hydrant', -12.2, sidewalkY, -28, Math.PI);
    addProp('bench', 13.0, sidewalkY, -44, Math.PI / 2);
    addProp('bench', -13.0, sidewalkY, -44, -Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      addProp('bollard', 11.8, sidewalkY, -78 - i * 4, 0);
      addProp('bollard', -11.8, sidewalkY, -78 - i * 4, 0);
    }

    // Populate downtown & midtown city blocks deterministically
    const pitch = CITY_CONFIG.BLOCK_PITCH;
    for (let bx = -4; bx <= 3; bx++) {
      for (let bz = -5; bz <= 3; bz++) {
        const ox = bx * pitch;
        const oz = bz * pitch;
        const isPark = bx >= -1 && bx <= 0 && bz >= 1 && bz <= 2;

        // Fire hydrants on selected downtown sidewalk corners
        if (Math.abs(bx + bz) % 2 === 0 && !isPark) {
          addProp('hydrant', ox + halfRoad + 1.5, sidewalkY, oz + halfRoad + 5.2, 0);
        }

        // Sidewalk benches along avenues & Central Park promenade
        addProp('bench', ox + halfRoad + 2.6, sidewalkY, oz + 32, Math.PI / 2);
        if ((bx + bz) % 2 === 0) {
          addProp('bench', ox + 48, sidewalkY, oz + halfRoad + 2.6, 0);
        }

        // Urban street bollards near block corners
        if (!isPark && Math.abs(bx) <= 3 && Math.abs(bz) <= 4) {
          addProp('bollard', ox + halfRoad + 1.1, sidewalkY, oz + halfRoad + 9.0, 0);
          addProp('bollard', ox + halfRoad + 9.0, sidewalkY, oz + halfRoad + 1.1, 0);
        }

        // Traffic cone clusters near selected corners
        if ((bx * 3 + bz * 5) % 4 === 0) {
          for (let c = 0; c < 3; c++) {
            addProp('cone', ox + halfRoad - 0.6, roadY, oz + 20 + c * 3.8, 0);
          }
        }
      }
    }
  }

  private buildBillboards(): void {
    const specs = getBonusBillboardSpecs();
    const legLGeo = new THREE.CylinderGeometry(0.14, 0.16, 2.2, 6);
    legLGeo.translate(-2.3, 1.1, 0);
    const legRGeo = new THREE.CylinderGeometry(0.14, 0.16, 2.2, 6);
    legRGeo.translate(2.3, 1.1, 0);
    const frameGeo = new THREE.BoxGeometry(6.6, 3.55, 0.24);
    frameGeo.translate(0, 2.45, 0);
    const structureGeo = mergeGeometries([legLGeo, legRGeo, frameGeo], false) ?? frameGeo;
    legLGeo.dispose();
    legRGeo.dispose();
    if (structureGeo !== frameGeo) frameGeo.dispose();

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.65,
    });
    const frontGeo = new THREE.PlaneGeometry(6.2, 3.15);
    frontGeo.translate(0, 2.45, 0.14);
    const backGeo = new THREE.PlaneGeometry(6.2, 3.15);
    backGeo.rotateY(Math.PI);
    backGeo.translate(0, 2.45, -0.14);
    const panelPairGeo = mergeGeometries([frontGeo, backGeo], false) ?? frontGeo;
    backGeo.dispose();
    if (panelPairGeo !== frontGeo) frontGeo.dispose();

    this.billboardStructureMesh = new THREE.InstancedMesh(structureGeo, frameMat, specs.length);
    this.billboardStructureMesh.frustumCulled = false;
    this.group.add(this.billboardStructureMesh);

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      this.validBillboardIds.add(spec.id);
      const y = sampleSurface(spec.x, spec.z).height;
      const g = new THREE.Group();
      g.position.set(spec.x, y, spec.z);
      g.rotation.y = spec.yaw;

      const tex = createBonusBillboardTexture(spec.colorHex, spec.label);
      const panelMat = new THREE.MeshStandardMaterial({
        color: tex ? 0xffffff : spec.colorHex,
        ...(tex ? { map: tex, emissiveMap: tex } : {}),
        emissive: new THREE.Color(spec.colorHex),
        emissiveIntensity: 0.85,
        roughness: 0.25,
        metalness: 0.1,
      });

      const panels = new THREE.Mesh(panelPairGeo, panelMat);

      g.add(panels);
      this.group.add(g);

      this.billboards.push({ spec, y, mesh: g, panelMat });
    }
    this.syncBillboardStructures();
  }

  private syncBillboardStructures(): void {
    const d = this.dummy;
    for (let i = 0; i < this.billboards.length; i++) {
      const bb = this.billboards[i];
      if (this.smashedBillboards.has(bb.spec.id)) {
        d.position.set(0, -500, 0);
        d.rotation.set(0, 0, 0);
        d.scale.set(0, 0, 0);
      } else {
        d.position.set(bb.spec.x, bb.y, bb.spec.z);
        d.rotation.set(0, bb.spec.yaw, 0);
        d.scale.set(1, 1, 1);
      }
      d.updateMatrix();
      this.billboardStructureMesh.setMatrixAt(i, d.matrix);
    }
    this.billboardStructureMesh.instanceMatrix.needsUpdate = true;
  }

  getBillboardProgress(): BillboardProgress {
    return {
      smashed: this.smashedBillboards.size,
      total: this.billboards.length,
    };
  }

  getPropSummary(): { total: number; intact: number; activeGeysers: number } {
    let intact = 0;
    let activeGeysers = 0;
    for (const p of this.props) {
      if (p.state === 'intact') intact++;
      if (p.geyserTimer > 0) activeGeysers++;
    }
    return { total: this.props.length, intact, activeGeysers };
  }

  getFirstPropOfKind(kind: DestructiblePropKind): { x: number; y: number; z: number } | null {
    const p = this.props.find((item) => item.kind === kind);
    return p ? { x: p.originX, y: p.originY, z: p.originZ } : null;
  }

  resetBillboards(): BillboardProgress {
    this.smashedBillboards.clear();
    this.saveBillboardProgress();
    this.syncBillboardVisibility();
    return this.getBillboardProgress();
  }

  resetAllProps(): void {
    for (const p of this.props) {
      p.state = 'intact';
      p.x = p.originX;
      p.y = p.originY;
      p.z = p.originZ;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.rx = 0;
      p.ry = p.originYaw;
      p.rz = 0;
      p.vrx = 0;
      p.vry = 0;
      p.vrz = 0;
      p.settleTimer = 0;
      p.geyserTimer = 0;
      p.geyserEmitAcc = 0;
    }
    this.syncAllPropMatrices();
  }

  update(
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    nightFactor = 0
  ): DestructibleUpdateResult {
    const propHits: DestructibleHitEvent[] = [];
    const geyserPulses: HydrantGeyserPulse[] = [];
    const billboardSmashes: BillboardSmashEvent[] = [];

    const carRadius = 1.65;
    const carSpeed = Math.hypot(playerVel.x, playerVel.z);

    let coneDirty = false;
    let benchDirty = false;
    let bollardDirty = false;
    let hydrantDirty = false;

    const markDirty = (kind: DestructiblePropKind) => {
      if (kind === 'cone') coneDirty = true;
      else if (kind === 'bench') benchDirty = true;
      else if (kind === 'bollard') bollardDirty = true;
      else hydrantDirty = true;
    };

    // 1. Update destructible street props & fire hydrants
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];

      // Active hydrant water geyser jet (~6.2 seconds tapering off smoothly)
      if (p.geyserTimer > 0) {
        p.geyserTimer = Math.max(0, p.geyserTimer - dt);
        p.geyserEmitAcc += dt;
        if (p.geyserEmitAcc >= 0.042) {
          p.geyserEmitAcc = 0;
          const strength = Math.min(1, p.geyserTimer / 1.5);
          if (strength > 0.04) {
            geyserPulses.push({
              x: p.originX,
              y: p.originY + 0.14,
              z: p.originZ,
              strength,
            });
          }
        }
      }

      if (p.state === 'intact') {
        const dx = p.x - playerPos.x;
        const dz = p.z - playerPos.z;
        const hitDist = carRadius + p.radius;
        if (dx * dx + dz * dz < hitDist * hitDist && Math.abs(playerPos.y - (p.y + 0.6)) < 2.2) {
          const dist = Math.max(0.05, Math.hypot(dx, dz));
          const nx = dx / dist;
          const nz = dz / dist;

          p.state = 'flying';
          p.settleTimer = 0;
          const launchBoost = 4.2 + carSpeed * 0.28;
          p.vx = playerVel.x * 1.12 + nx * launchBoost;
          p.vz = playerVel.z * 1.12 + nz * launchBoost;
          p.vy = Math.min(12.5, 4.8 + carSpeed * 0.22);

          const spinBase = 4.5 + Math.min(12, carSpeed * 0.35);
          p.vrx = (nx >= 0 ? 1 : -1) * spinBase;
          p.vry = (Math.sin(i * 1.7) >= 0 ? 1 : -1) * spinBase * 0.7;
          p.vrz = (nz >= 0 ? -1 : 1) * spinBase;

          // Lightweight tactile slowdown without stopping the player car dead
          const slowMult = p.kind === 'bench' || p.kind === 'hydrant' ? 0.97 : 0.988;
          playerVel.x *= slowMult;
          playerVel.z *= slowMult;

          if (p.kind === 'hydrant') {
            p.geyserTimer = HYDRANT_GEYSER_DURATION_SEC;
            p.geyserEmitAcc = 0.05; // Emit immediately on impact frame
          }

          propHits.push({
            kind: p.kind,
            x: p.originX,
            y: p.originY + 0.4,
            z: p.originZ,
            impactSpeed: carSpeed,
          });
        }
      } else if (p.state === 'flying') {
        p.vy -= 22 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;

        const floorY = p.originY + p.halfH * 0.35;
        if (p.y < floorY) {
          p.y = floorY;
          if (p.vy < -1.1) {
            p.vy = -p.vy * 0.32;
            p.vx *= 0.72;
            p.vz *= 0.72;
            p.vrx *= 0.72;
            p.vry *= 0.72;
            p.vrz *= 0.72;
          } else {
            p.vy = 0;
            p.vx *= Math.exp(-5.5 * dt);
            p.vz *= Math.exp(-5.5 * dt);
            p.vrx *= Math.exp(-6 * dt);
            p.vry *= Math.exp(-6 * dt);
            p.vrz *= Math.exp(-6 * dt);
            if (Math.hypot(p.vx, p.vz) < 0.35) {
              p.state = 'settled';
            }
          }
        }

        this.writePropMatrix(p);
        markDirty(p.kind);
      } else if (p.state === 'settled') {
        p.settleTimer += dt;
        // Cleanly respawn knocked street props once the player drives far away
        const distFromOrigin = Math.hypot(playerPos.x - p.originX, playerPos.z - p.originZ);
        if (p.geyserTimer <= 0 && p.settleTimer > 10 && distFromOrigin > 85) {
          p.state = 'intact';
          p.x = p.originX;
          p.y = p.originY;
          p.z = p.originZ;
          p.rx = 0;
          p.ry = p.originYaw;
          p.rz = 0;
          p.settleTimer = 0;
          this.writePropMatrix(p);
          markDirty(p.kind);
        }
      }
    }

    if (coneDirty) this.coneMesh.instanceMatrix.needsUpdate = true;
    if (benchDirty) this.benchMesh.instanceMatrix.needsUpdate = true;
    if (bollardDirty) this.bollardMesh.instanceMatrix.needsUpdate = true;
    if (hydrantDirty) this.hydrantMesh.instanceMatrix.needsUpdate = true;

    // 2. Update & check Smashable Bonus Billboards
    const pulse = 0.78 + nightFactor * 0.85 + Math.sin(time * 3.8) * 0.18;
    for (let i = 0; i < this.billboards.length; i++) {
      const bb = this.billboards[i];
      if (this.smashedBillboards.has(bb.spec.id)) continue;

      bb.panelMat.emissiveIntensity = pulse;

      // Oriented box collision check against billboard panel
      const dx = playerPos.x - bb.spec.x;
      const dz = playerPos.z - bb.spec.z;
      const dy = playerPos.y - (bb.y + 2.0);
      if (Math.abs(dy) > 3.2) continue;

      const cos = Math.cos(-bb.spec.yaw);
      const sin = Math.sin(-bb.spec.yaw);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;

      if (Math.abs(localX) < 4.5 && Math.abs(localZ) < 2.4) {
        this.smashedBillboards.add(bb.spec.id);
        bb.mesh.visible = false;
        this.syncBillboardStructures();
        this.saveBillboardProgress();

        billboardSmashes.push({
          id: bb.spec.id,
          x: bb.spec.x,
          y: bb.y + 2.2,
          z: bb.spec.z,
          colorHex: bb.spec.colorHex,
          smashedCount: this.smashedBillboards.size,
          totalCount: this.billboards.length,
          allCompleted: this.smashedBillboards.size === this.billboards.length,
        });
      }
    }

    return {
      propHits,
      geyserPulses,
      billboardSmashes,
    };
  }

  private writePropMatrix(p: DestructibleProp): void {
    this.dummy.position.set(p.x, p.y, p.z);
    this.dummy.rotation.set(p.rx, p.ry, p.rz);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    if (p.kind === 'cone') this.coneMesh.setMatrixAt(p.instanceIdx, this.dummy.matrix);
    else if (p.kind === 'bench') this.benchMesh.setMatrixAt(p.instanceIdx, this.dummy.matrix);
    else if (p.kind === 'bollard') this.bollardMesh.setMatrixAt(p.instanceIdx, this.dummy.matrix);
    else this.hydrantMesh.setMatrixAt(p.instanceIdx, this.dummy.matrix);
  }

  private syncAllPropMatrices(): void {
    for (const p of this.props) {
      this.writePropMatrix(p);
    }
    this.coneMesh.instanceMatrix.needsUpdate = true;
    this.benchMesh.instanceMatrix.needsUpdate = true;
    this.bollardMesh.instanceMatrix.needsUpdate = true;
    this.hydrantMesh.instanceMatrix.needsUpdate = true;
  }

  private syncBillboardVisibility(): void {
    for (const bb of this.billboards) {
      bb.mesh.visible = !this.smashedBillboards.has(bb.spec.id);
    }
    this.syncBillboardStructures();
  }

  private loadBillboardProgress(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(BILLBOARD_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const id of parsed) {
        if (typeof id === 'string' && this.validBillboardIds.has(id)) {
          this.smashedBillboards.add(id);
        }
      }
    } catch {
      // Ignore storage or JSON errors
    }
  }

  private saveBillboardProgress(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        BILLBOARD_STORAGE_KEY,
        JSON.stringify(Array.from(this.smashedBillboards))
      );
    } catch {
      // Ignore quota / private browsing errors
    }
  }
}
