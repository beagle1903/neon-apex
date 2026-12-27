import * as THREE from 'three';
import { createBillboardMaterials } from './billboardTextures';

interface SkyDrone {
  group: THREE.Group;
  rotors: THREE.Mesh[];
  ledMat: THREE.MeshBasicMaterial;
  scanCone: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  speed: number;
  phase: number;
  bobAmp: number;
  ledColor: number;
}

interface Bird {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  cx: number;
  cz: number;
  radius: number;
  y: number;
  speed: number;
  phase: number;
}

export class SkyLifeSystem {
  readonly group = new THREE.Group();

  private readonly drones: SkyDrone[] = [];
  private readonly blimp: THREE.Group;
  private readonly birds: Bird[] = [];
  private blimpAngle = 0.4;

  constructor() {
    this.spawnDrones();
    this.blimp = this.buildSkylineBlimp();
    this.spawnBirds();
  }

  private spawnDrones(): void {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.7,
    });
    const armMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.4,
      metalness: 0.8,
    });
    const rotorMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const cargoMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.5,
    });

    const ledColors = [0x38bdf8, 0x22c55e, 0xf43f5e, 0xfacc15, 0xa855f7];

    // Strategic patrol paths right in the visible sky over Downtown avenues, Start/Finish, Apex Plaza, Central Park & Bay Bridge!
    const patrols: Array<[number, number, number, number, number, number]> = [
      // [centerX, centerZ, radiusX, radiusZ, altitudeY, speed]
      [0, -45, 22, 48, 20, 0.55], // Right above the Start/Finish avenue so you see it immediately!
      [0, -145, 32, 58, 26, -0.46], // Low boulevard camera drone flying right along the skyscraper canyon!
      [40, -200, 62, 62, 60, 0.32], // High patrol orbiting Apex Spire
      [-80, -80, 55, 45, 28, 0.48],
      [80, -80, 55, 45, 31, -0.45],
      [0, -320, 42, 70, 26, 0.5], // Main boulevard drone
      [160, -360, 65, 50, 36, -0.38],
      [-160, -240, 60, 60, 32, 0.44],
      [240, -120, 50, 75, 40, 0.36],
      [-240, 40, 55, 65, 30, -0.46],
      [0, 160, 52, 52, 24, 0.48], // Sweeping over Central Park fountain
      [120, 160, 48, 55, 35, -0.4],
      [-120, 160, 48, 55, 38, 0.38],
      [0, -560, 35, 85, 38, 0.42], // Patrolling Golden Bay Suspension Bridge
      [0, -760, 35, 90, 46, -0.36],
      [190, -496, 55, 55, 56, 0.34], // Orbiting the Harbor Ferris Wheel
      [320, -240, 45, 85, 44, 0.38],
      [-320, -120, 45, 85, 42, -0.4],
    ];

    patrols.forEach(([cx, cz, rx, rz, y, speed], idx) => {
      const drone = new THREE.Group();

      // Sleek hexagonal fuselage
      const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 0.7, 6), bodyMat);
      drone.add(fuselage);

      // Delivery pod / camera gimbal underneath
      const pod = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.65, 1.1),
        idx % 2 === 0 ? cargoMat : bodyMat
      );
      pod.position.y = -0.62;
      drone.add(pod);

      // X-frame arms & 4 spinning rotors
      const rotors: THREE.Mesh[] = [];
      const armAngles = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
      for (const a of armAngles) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.22), armMat);
        arm.rotation.y = a;
        arm.position.set(Math.cos(a) * 1.1, 0.12, -Math.sin(a) * 1.1);
        drone.add(arm);

        const rotor = new THREE.Mesh(new THREE.CircleGeometry(0.95, 10), rotorMat);
        rotor.rotation.x = -Math.PI / 2;
        rotor.position.set(Math.cos(a) * 2.05, 0.3, -Math.sin(a) * 2.05);
        drone.add(rotor);
        rotors.push(rotor);
      }

      // Bright nav LED ring / beacon
      const ledColor = ledColors[idx % ledColors.length];
      const ledMat = new THREE.MeshBasicMaterial({ color: ledColor });
      const ledRing = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.14, 6, 16), ledMat);
      ledRing.rotation.x = Math.PI / 2;
      ledRing.position.y = 0.08;
      drone.add(ledRing);

      // Translucent downward spotlight / scanner cone (makes drones easy & cool to spot in the sky!)
      const coneGeo = new THREE.ConeGeometry(4.2, 16, 12, 1, true);
      coneGeo.translate(0, -8, 0);
      const coneMat = new THREE.MeshBasicMaterial({
        color: ledColor,
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const scanCone = new THREE.Mesh(coneGeo, coneMat);
      scanCone.position.y = -0.8;
      drone.add(scanCone);

      drone.scale.setScalar(1.35);
      this.group.add(drone);
      this.drones.push({
        group: drone,
        rotors,
        ledMat,
        scanCone,
        centerX: cx,
        centerZ: cz,
        radiusX: rx,
        radiusZ: rz,
        baseY: y,
        speed,
        phase: idx * 0.9,
        bobAmp: 1.8 + (idx % 3) * 0.8,
        ledColor,
      });
    });
  }

  private buildSkylineBlimp(): THREE.Group {
    const blimp = new THREE.Group();

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.25,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.4,
    });
    const gondolaMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.6,
    });

    // Ellipsoid airship envelope
    const hull = new THREE.Mesh(new THREE.SphereGeometry(14, 20, 14), hullMat);
    hull.scale.set(1, 0.92, 2.75);
    blimp.add(hull);

    // Tail stabilizer fins
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.9, 20, 12), finMat);
    vFin.position.set(0, 0, 31);
    const hFin = new THREE.Mesh(new THREE.BoxGeometry(20, 0.9, 12), finMat);
    hFin.position.set(0, 0, 31);
    blimp.add(vFin, hFin);

    // Underslung passenger gondola
    const gondola = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4.2, 13), gondolaMat);
    gondola.position.set(0, -14.2, -2);
    blimp.add(gondola);

    // Glowing neon billboards on both flanks of the airship!
    const bbMat = createBillboardMaterials()[0];
    for (const side of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(34, 11), bbMat);
      sign.position.set(side * 14.3, 0, 0);
      sign.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
      blimp.add(sign);
    }

    // Glowing nose & tail beacons
    const noseLight = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    noseLight.position.set(0, 0, -39);
    const tailLight = new THREE.Mesh(
      new THREE.SphereGeometry(1.4, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e })
    );
    tailLight.position.set(0, 10.5, 34);
    blimp.add(noseLight, tailLight);

    this.group.add(blimp);
    return blimp;
  }

  private spawnBirds(): void {
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      side: THREE.DoubleSide,
    });
    const wingGeo = new THREE.PlaneGeometry(1.2, 0.42);
    wingGeo.translate(0.6, 0, 0);

    // Circling flocks over Central Park and the Coastal Bay
    for (let i = 0; i < 16; i++) {
      const overBay = i >= 8;
      const g = new THREE.Group();
      const wingL = new THREE.Mesh(wingGeo, wingMat);
      wingL.rotation.x = -Math.PI / 2;
      wingL.rotation.y = Math.PI;
      const wingR = new THREE.Mesh(wingGeo, wingMat);
      wingR.rotation.x = -Math.PI / 2;
      g.add(wingL, wingR);
      this.group.add(g);

      this.birds.push({
        group: g,
        wingL,
        wingR,
        cx: overBay ? (i % 2 === 0 ? -90 : 120) : 0,
        cz: overBay ? -640 : 160,
        radius: 28 + (i % 5) * 12,
        y: (overBay ? 34 : 26) + (i % 4) * 5,
        speed: 0.45 + (i % 4) * 0.08,
        phase: i * 1.1,
      });
    }
  }

  update(dt: number, time: number, nightFactor: number): void {
    // 1. Update patrolling sky drones
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      const angle = time * d.speed + d.phase;
      const nextAngle = angle + 0.05 * Math.sign(d.speed);

      const x = d.centerX + Math.cos(angle) * d.radiusX;
      const z = d.centerZ + Math.sin(angle) * d.radiusZ;
      const y = d.baseY + Math.sin(time * 1.6 + d.phase) * d.bobAmp;

      const nx = d.centerX + Math.cos(nextAngle) * d.radiusX;
      const nz = d.centerZ + Math.sin(nextAngle) * d.radiusZ;

      d.group.position.set(x, y, z);
      d.group.rotation.y = Math.atan2(nx - x, nz - z);
      // Slight forward flight pitch
      d.group.rotation.x = 0.14;

      // Fast rotor spin
      for (const r of d.rotors) {
        r.rotation.z += dt * 28;
      }

      // Blink nav LEDs & brighten spotlight cones at night
      const blink = Math.sin(time * 5 + i) > -0.35;
      d.ledMat.color.setHex(blink ? d.ledColor : 0x1e293b);
      (d.scanCone.material as THREE.MeshBasicMaterial).opacity = 0.08 + nightFactor * 0.16;
    }

    // 2. Cruise the glowing Skyline Blimp majestically above Downtown
    this.blimpAngle += dt * 0.055;
    const bx = Math.cos(this.blimpAngle) * 260;
    const bz = -180 + Math.sin(this.blimpAngle) * 220;
    const by = 112 + Math.sin(time * 0.45) * 4;
    this.blimp.position.set(bx, by, bz);
    // Point tangent along ellipse
    const tx = -Math.sin(this.blimpAngle) * 260;
    const tz = Math.cos(this.blimpAngle) * 220;
    this.blimp.rotation.y = Math.atan2(-tx, -tz);

    // 3. Flapping circling birds over Central Park & Coastal Bay
    for (const b of this.birds) {
      const a = time * b.speed + b.phase;
      const x = b.cx + Math.cos(a) * b.radius;
      const z = b.cz + Math.sin(a) * b.radius;
      b.group.position.set(x, b.y + Math.sin(time * 2 + b.phase) * 1.2, z);
      b.group.rotation.y = -a;

      const flap = Math.sin(time * 9 + b.phase) * 0.48;
      b.wingL.rotation.z = -flap;
      b.wingR.rotation.z = flap;
    }
  }
}
