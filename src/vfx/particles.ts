import * as THREE from 'three';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  gravity: number;
  drag: number;
  peakAlpha: number;
  color: THREE.Color;
}

export class ParticleSystem {
  readonly group = new THREE.Group();

  // Pool 1: Soft alpha-fading volumetric smoke, dust, tire spray, splashes & debris
  private readonly maxSoft = 240;
  private activeMaxSoft = 240;
  private readonly softParticles: Particle[] = [];
  private readonly softMesh: THREE.InstancedMesh;
  private readonly softAlphaArray: Float32Array;
  private readonly softAlphaAttr: THREE.InstancedBufferAttribute;
  private softCursor = 0;

  // Pool 2: Additive unlit emissive crash sparks, turbo flames, wreck fire & neon billboard shards
  private readonly maxEmissive = 160;
  private activeMaxEmissive = 160;
  private readonly emissiveParticles: Particle[] = [];
  private readonly emissiveMesh: THREE.InstancedMesh;
  private emissiveCursor = 0;

  // Pool 3: Tire drift skid marks
  private readonly maxSkids = 260;
  private activeMaxSkids = 260;
  private readonly skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;

  private density = 1;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpLookTarget = new THREE.Vector3();

  constructor() {
    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(0xffffff);
    const black = new THREE.Color(0x000000);

    // 1. Soft Volumetric Pool (smooth sphere + per-instance alpha + Fresnel edge feathering)
    const softGeo = new THREE.IcosahedronGeometry(0.46, 1);
    this.softAlphaArray = new Float32Array(this.maxSoft);
    this.softAlphaAttr = new THREE.InstancedBufferAttribute(this.softAlphaArray, 1);
    this.softAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    softGeo.setAttribute('instanceAlpha', this.softAlphaAttr);

    const softMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
    });
    softMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float instanceAlpha;\nvarying float vInstanceAlpha;'
        )
        .replace(
          'vViewPosition = - mvPosition.xyz;',
          `vViewPosition = - mvPosition.xyz;
          vec3 softN = normalize(transformedNormal);
          vec3 softV = normalize(vViewPosition);
          float edgeSoft = pow(clamp(abs(dot(softN, softV)), 0.0, 1.0), 0.72);
          vInstanceAlpha = instanceAlpha * (0.22 + 0.78 * edgeSoft);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vInstanceAlpha;')
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.a *= vInstanceAlpha;'
        );
    };
    softMat.customProgramCacheKey = () => 'soft-volumetric-particle-v1';

    this.softMesh = new THREE.InstancedMesh(softGeo, softMat, this.maxSoft);
    this.softMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.softMesh.frustumCulled = false;
    this.softMesh.renderOrder = 2;

    for (let i = 0; i < this.maxSoft; i++) {
      this.softParticles.push(createEmptyParticle());
      this.softMesh.setMatrixAt(i, zeroMatrix);
      this.softMesh.setColorAt(i, white);
      this.softAlphaArray[i] = 0;
    }
    this.group.add(this.softMesh);

    // 2. Additive Emissive Pool (self-luminous sparks, turbo jets, fireballs, neon shards)
    const emissiveGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const emissiveMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.emissiveMesh = new THREE.InstancedMesh(emissiveGeo, emissiveMat, this.maxEmissive);
    this.emissiveMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.emissiveMesh.frustumCulled = false;
    this.emissiveMesh.renderOrder = 3;

    for (let i = 0; i < this.maxEmissive; i++) {
      this.emissiveParticles.push(createEmptyParticle());
      this.emissiveMesh.setMatrixAt(i, zeroMatrix);
      this.emissiveMesh.setColorAt(i, black);
    }
    this.group.add(this.emissiveMesh);

    // 3. Skid mark pool
    const skidGeo = new THREE.PlaneGeometry(0.34, 0.95);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x111418,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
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

    const nextSoft = Math.max(32, Math.min(this.maxSoft, Math.round(this.maxSoft * clamped)));
    const nextEmissive = Math.max(
      24,
      Math.min(this.maxEmissive, Math.round(this.maxEmissive * clamped))
    );
    const nextSkids = Math.max(48, Math.min(this.maxSkids, Math.round(this.maxSkids * clamped)));

    if (nextSoft < this.activeMaxSoft) {
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      for (let i = nextSoft; i < this.activeMaxSoft; i++) {
        this.softParticles[i].active = false;
        this.softAlphaArray[i] = 0;
        this.softMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.softMesh.instanceMatrix.needsUpdate = true;
      this.softAlphaAttr.needsUpdate = true;
    }

    if (nextEmissive < this.activeMaxEmissive) {
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.tmpColor.setRGB(0, 0, 0);
      for (let i = nextEmissive; i < this.activeMaxEmissive; i++) {
        this.emissiveParticles[i].active = false;
        this.emissiveMesh.setMatrixAt(i, this.dummy.matrix);
        this.emissiveMesh.setColorAt(i, this.tmpColor);
      }
      this.emissiveMesh.instanceMatrix.needsUpdate = true;
      if (this.emissiveMesh.instanceColor) {
        this.emissiveMesh.instanceColor.needsUpdate = true;
      }
    }

    this.activeMaxSoft = nextSoft;
    this.softMesh.count = nextSoft;
    this.softCursor = this.softCursor % nextSoft;

    this.activeMaxEmissive = nextEmissive;
    this.emissiveMesh.count = nextEmissive;
    this.emissiveCursor = this.emissiveCursor % nextEmissive;

    this.activeMaxSkids = nextSkids;
    this.skidMesh.count = nextSkids;
    this.skidCursor = this.skidCursor % nextSkids;
  }

  getActiveLimits(): {
    maxParticles: number;
    maxEmissive: number;
    maxSkids: number;
    density: number;
  } {
    return {
      maxParticles: this.activeMaxSoft,
      maxEmissive: this.activeMaxEmissive,
      maxSkids: this.activeMaxSkids,
      density: this.density,
    };
  }

  getActiveCounts(): { soft: number; emissive: number } {
    let soft = 0;
    for (let i = 0; i < this.activeMaxSoft; i++) {
      if (this.softParticles[i].active) soft++;
    }
    let emissive = 0;
    for (let i = 0; i < this.activeMaxEmissive; i++) {
      if (this.emissiveParticles[i].active) emissive++;
    }
    return { soft, emissive };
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
    maxAge = 0.65,
    peakAlpha = 0.68,
    gravity = 0.9
  ): void {
    const p = this.softParticles[this.softCursor];
    this.softCursor = (this.softCursor + 1) % this.activeMaxSoft;

    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.drag = 2.2;
    p.peakAlpha = peakAlpha;
    p.color.setHex(colorHex);
  }

  spawnEmissive(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    startScale = 0.22,
    endScale = 0.55,
    maxAge = 0.36,
    intensity = 1.15,
    gravity = -4.5
  ): void {
    const p = this.emissiveParticles[this.emissiveCursor];
    this.emissiveCursor = (this.emissiveCursor + 1) % this.activeMaxEmissive;

    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.drag = 1.6;
    p.peakAlpha = intensity;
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
        1.7,
        0.72,
        0.58,
        0.5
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
        isFoam ? 0.48 : 0.36,
        isFoam ? 1.85 : 1.35,
        0.75 + Math.random() * 0.45,
        0.65,
        -6.5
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
      0.7 + Math.random() * 0.35,
      0.55,
      0.8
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
      0.95 + clamped * 0.85,
      0.38 + clamped * 0.24,
      isSnow ? 0.62 : 0.44,
      isSnow ? -1.4 : -2.6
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
        0.55 + clamped * 0.3,
        0.62,
        -9.0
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
      const px = x + (Math.random() - 0.5) * 4.5;
      const py = y + (Math.random() - 0.5) * 2.4;
      const pz = z + (Math.random() - 0.5) * 1.6;
      const vx = carVx * 0.45 + (Math.random() - 0.5) * 11;
      const vy = 2.5 + Math.random() * 6.5;
      const vz = carVz * 0.45 + (Math.random() - 0.5) * 11;

      if (i % 3 !== 0) {
        // Luminous neon glass shards in the additive emissive pool
        this.spawnEmissive(
          px,
          py,
          pz,
          vx,
          vy,
          vz,
          color,
          0.34,
          0.72,
          0.58 + Math.random() * 0.38,
          1.25,
          -8.5
        );
      } else {
        // Soft dust/confetti burst in the volumetric pool
        this.spawnPuff(
          px,
          py,
          pz,
          vx * 0.7,
          vy * 0.7,
          vz * 0.7,
          color,
          0.38,
          1.05,
          0.75,
          0.55,
          -2.5
        );
      }
    }
  }

  spawnPropDebris(
    x: number,
    y: number,
    z: number,
    kind: 'tree' | 'rock' | 'cactus',
    intensity: number
  ): void {
    const count = Math.max(
      2,
      Math.round(Math.min(12, 4 + Math.round(intensity * 8)) * this.density)
    );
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
        0.58,
        0.48 + Math.random() * 0.25,
        0.78,
        -6.5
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
    // 1. Update soft volumetric smoke/dust/spray pool
    let softChanged = false;
    for (let i = 0; i < this.activeMaxSoft; i++) {
      const p = this.softParticles[i];
      if (!p.active) continue;

      softChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.softAlphaArray[i] = 0;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.softMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const t = p.age / p.maxAge;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.vel.y += p.gravity * dt;

      // Smooth ease-out expansion + smooth alpha fade-in / dissolve-out (zero hard pop-out!)
      const easeOut = 1 - (1 - t) * (1 - t);
      const scale = p.startScale + (p.endScale - p.startScale) * easeOut;
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = Math.max(0, 1 - t) ** 1.35;
      this.softAlphaArray[i] = p.peakAlpha * fadeIn * fadeOut;

      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(t * 1.6, t * 1.2, 0);
      this.dummy.scale.setScalar(Math.max(0.001, scale));
      this.dummy.updateMatrix();
      this.softMesh.setMatrixAt(i, this.dummy.matrix);
      this.softMesh.setColorAt(i, p.color);
    }

    if (softChanged) {
      this.softMesh.instanceMatrix.needsUpdate = true;
      this.softAlphaAttr.needsUpdate = true;
      if (this.softMesh.instanceColor) {
        this.softMesh.instanceColor.needsUpdate = true;
      }
    }

    // 2. Update additive unlit emissive spark/fire/turbo/neon pool
    let emissiveChanged = false;
    for (let i = 0; i < this.activeMaxEmissive; i++) {
      const p = this.emissiveParticles[i];
      if (!p.active) continue;

      emissiveChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.emissiveMesh.setMatrixAt(i, this.dummy.matrix);
        this.tmpColor.setRGB(0, 0, 0);
        this.emissiveMesh.setColorAt(i, this.tmpColor);
        continue;
      }

      const t = p.age / p.maxAge;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.vel.y += p.gravity * dt;

      const scale = (p.startScale + (p.endScale - p.startScale) * t) * (1 - t * 0.45);
      const speedSq = p.vel.lengthSq();
      const stretch = speedSq > 16 ? Math.min(2.8, 1 + Math.sqrt(speedSq) * 0.08) : 1;

      this.dummy.position.copy(p.pos);
      if (stretch > 1.05) {
        this.tmpLookTarget.copy(p.pos).add(p.vel);
        this.dummy.lookAt(this.tmpLookTarget);
        this.dummy.scale.set(
          Math.max(0.001, scale * 0.72),
          Math.max(0.001, scale * 0.72),
          Math.max(0.001, scale * stretch)
        );
      } else {
        this.dummy.rotation.set(t * 3, t * 2.2, 0);
        this.dummy.scale.setScalar(Math.max(0.001, scale));
      }
      this.dummy.updateMatrix();
      this.emissiveMesh.setMatrixAt(i, this.dummy.matrix);

      // Additive fade: multiplying color smoothly to 0 dissolves cleanly to transparent
      const fadeIn = Math.min(1, t / 0.07);
      const fadeOut = Math.max(0, 1 - t) ** 1.45;
      this.tmpColor.copy(p.color).multiplyScalar(p.peakAlpha * fadeIn * fadeOut);
      this.emissiveMesh.setColorAt(i, this.tmpColor);
    }

    if (emissiveChanged) {
      this.emissiveMesh.instanceMatrix.needsUpdate = true;
      if (this.emissiveMesh.instanceColor) {
        this.emissiveMesh.instanceColor.needsUpdate = true;
      }
    }
  }
}

function createEmptyParticle(): Particle {
  return {
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 1,
    startScale: 0.3,
    endScale: 1,
    gravity: 0.9,
    drag: 2.2,
    peakAlpha: 0.7,
    color: new THREE.Color(0xffffff),
  };
}
