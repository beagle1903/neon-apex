import * as THREE from 'three';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
}

export class ParticleSystem {
  readonly group = new THREE.Group();

  private readonly maxParticles = 240;
  private activeMaxParticles = 240;
  private density = 1;
  private readonly particles: Particle[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private cursor = 0;

  // Pooled skid marks
  private readonly maxSkids = 260;
  private activeMaxSkids = 260;
  private readonly skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;

  constructor() {
    const geo = new THREE.IcosahedronGeometry(0.45, 0);
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.95,
      metalness: 0.0,
      flatShading: true,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxParticles);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        startScale: 0.3,
        endScale: 1,
        color: new THREE.Color(0xffffff),
      });
      this.mesh.setMatrixAt(i, zeroMatrix);
      this.mesh.setColorAt(i, white);
    }
    this.group.add(this.mesh);

    // Skid mark pool
    const skidGeo = new THREE.PlaneGeometry(0.34, 0.95);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x111418,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.maxSkids);
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skidMesh.frustumCulled = false;
    for (let i = 0; i < this.maxSkids; i++) {
      this.skidMesh.setMatrixAt(i, zeroMatrix);
    }
    this.group.add(this.skidMesh);
  }

  setDensity(multiplier: number): void {
    const clamped = Math.max(0.2, Math.min(1, multiplier));
    this.density = clamped;

    const nextParticles = Math.max(32, Math.min(this.maxParticles, Math.round(this.maxParticles * clamped)));
    const nextSkids = Math.max(48, Math.min(this.maxSkids, Math.round(this.maxSkids * clamped)));

    if (nextParticles < this.activeMaxParticles) {
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      for (let i = nextParticles; i < this.activeMaxParticles; i++) {
        this.particles[i].active = false;
        this.mesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    this.activeMaxParticles = nextParticles;
    this.mesh.count = nextParticles;
    this.cursor = this.cursor % nextParticles;

    this.activeMaxSkids = nextSkids;
    this.skidMesh.count = nextSkids;
    this.skidCursor = this.skidCursor % nextSkids;
  }

  getActiveLimits(): { maxParticles: number; maxSkids: number; density: number } {
    return {
      maxParticles: this.activeMaxParticles,
      maxSkids: this.activeMaxSkids,
      density: this.density,
    };
  }

  spawnPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    startScale = 0.35,
    endScale = 1.4,
    maxAge = 0.65
  ): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.activeMaxParticles;

    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.color.setHex(colorHex);
  }

  spawnLandingBurst(x: number, y: number, z: number, intensity: number): void {
    const count = Math.max(3, Math.round((8 + intensity * 10) * this.density));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 2.5 + Math.random() * 4.5 * intensity;
      this.spawnPuff(
        x + Math.cos(a) * 0.8,
        y + 0.15,
        z + Math.sin(a) * 0.8,
        Math.cos(a) * spd,
        1.2 + Math.random() * 2.2,
        Math.sin(a) * spd,
        0xc2b280,
        0.4,
        1.6,
        0.7
      );
    }
  }

  spawnWaterSplash(x: number, waterY: number, z: number, intensity = 1): void {
    const count = Math.max(6, Math.round((20 + intensity * 14) * this.density));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const radius = 0.6 + Math.random() * 1.4;
      const spd = 3.2 + Math.random() * 6.5 * Math.max(0.5, intensity);
      const isFoam = i % 3 === 0;
      this.spawnPuff(
        x + Math.cos(a) * radius,
        waterY + 0.15,
        z + Math.sin(a) * radius,
        Math.cos(a) * spd,
        4.2 + Math.random() * 5.2 * Math.max(0.6, intensity),
        Math.sin(a) * spd,
        isFoam ? 0xf0f9ff : 0x7dd3fc,
        isFoam ? 0.5 : 0.38,
        isFoam ? 1.85 : 1.35,
        0.75 + Math.random() * 0.45
      );
    }
  }

  spawnWaterBubble(x: number, waterY: number, z: number): void {
    this.spawnPuff(
      x + (Math.random() - 0.5) * 2.2,
      waterY + 0.08,
      z + (Math.random() - 0.5) * 2.6,
      (Math.random() - 0.5) * 1.4,
      1.1 + Math.random() * 1.5,
      (Math.random() - 0.5) * 1.4,
      Math.random() < 0.5 ? 0xe0f2fe : 0xbae6fd,
      0.26,
      1.05,
      0.7 + Math.random() * 0.35
    );
  }

  spawnTireSpray(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    intensity: number,
    isSnow = false
  ): void {
    const clamped = Math.max(0.2, Math.min(1, intensity));
    const color = isSnow
      ? Math.random() < 0.5
        ? 0xf8fafc
        : 0xe2e8f0
      : Math.random() < 0.5
        ? 0xdbeafe
        : 0xbae6fd;

    this.spawnPuff(
      x + (Math.random() - 0.5) * 0.28,
      y + 0.08,
      z + (Math.random() - 0.5) * 0.28,
      vx + (Math.random() - 0.5) * 1.4,
      vy + 0.7 + Math.random() * (1.2 + clamped * 1.4),
      vz + (Math.random() - 0.5) * 1.4,
      color,
      0.2 + clamped * 0.14,
      0.85 + clamped * 0.75,
      0.34 + clamped * 0.22
    );
  }

  spawnHydrantGeyser(x: number, y: number, z: number, strength = 1): void {
    const clamped = Math.max(0.1, Math.min(1, strength));
    const count = Math.max(1, Math.round((2 + clamped * 2) * this.density));
    for (let i = 0; i < count; i++) {
      const spread = 0.65 + (1 - clamped) * 0.4;
      const isFoam = i % 2 === 0;
      this.spawnPuff(
        x + (Math.random() - 0.5) * 0.22,
        y + 0.15,
        z + (Math.random() - 0.5) * 0.22,
        (Math.random() - 0.5) * spread * 2.2,
        7.5 + clamped * (5.5 + Math.random() * 3.0),
        (Math.random() - 0.5) * spread * 2.2,
        isFoam ? 0xf0f9ff : 0x7dd3fc,
        0.24 + clamped * 0.12,
        1.15 + clamped * 0.55,
        0.55 + clamped * 0.3
      );
    }
  }

  spawnBillboardShatter(
    x: number,
    y: number,
    z: number,
    accentHex: number,
    carVx: number,
    carVz: number
  ): void {
    const count = Math.max(8, Math.round(22 * this.density));
    const palette = [accentHex, 0xf8fafc, 0xfacc15, 0x38bdf8];
    for (let i = 0; i < count; i++) {
      const color = palette[i % palette.length];
      this.spawnPuff(
        x + (Math.random() - 0.5) * 4.5,
        y + (Math.random() - 0.5) * 2.4,
        z + (Math.random() - 0.5) * 1.6,
        carVx * 0.45 + (Math.random() - 0.5) * 11,
        2.5 + Math.random() * 6.5,
        carVz * 0.45 + (Math.random() - 0.5) * 11,
        color,
        0.38,
        0.85,
        0.65 + Math.random() * 0.45
      );
    }
  }

  spawnPropDebris(x: number, y: number, z: number, kind: 'tree' | 'rock' | 'cactus', intensity: number): void {
    const count = Math.max(2, Math.round(Math.min(12, 4 + Math.round(intensity * 8)) * this.density));
    const palette =
      kind === 'rock'
        ? [0x94a3b8, 0xa89078, 0x78716c]
        : kind === 'cactus'
          ? [0x4d7c0f, 0x3f7a44, 0x84cc16]
          : [0x6b4423, 0x2d6a4f, 0x4b8f4c];

    for (let i = 0; i < count; i++) {
      const color = palette[i % palette.length];
      this.spawnPuff(
        x + (Math.random() - 0.5) * 1.1,
        y + 0.25 + Math.random() * 0.5,
        z + (Math.random() - 0.5) * 1.1,
        (Math.random() - 0.5) * (6 + intensity * 6),
        2.0 + Math.random() * 3.8,
        (Math.random() - 0.5) * (6 + intensity * 6),
        color,
        0.22,
        0.55,
        0.48 + Math.random() * 0.25
      );
    }
  }

  addSkidMark(x: number, y: number, z: number, yaw: number): void {
    this.dummy.position.set(x, y + 0.04, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidCursor, this.dummy.matrix);
    this.skidCursor = (this.skidCursor + 1) % this.activeMaxSkids;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.activeMaxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      anyChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const t = p.age / p.maxAge;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-2.2 * dt));
      p.vel.y += 0.9 * dt; // Gentle smoke rise

      const scale = (p.startScale + (p.endScale - p.startScale) * t) * (1 - t * 0.55);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(t * 2, t * 1.5, 0);
      this.dummy.scale.setScalar(Math.max(0.001, scale));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, p.color);
    }

    if (anyChanged) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) {
        this.mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
