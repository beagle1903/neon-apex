import * as THREE from 'three';
import {
  CITY_CIRCUIT_CHECKPOINTS,
  CITY_CONFIG,
  getBridgeHeight,
} from './cityData';
import { createHighwaySignMaterial } from './billboardTextures';

export class LandmarksSystem {
  readonly group = new THREE.Group();

  private readonly ferrisWheelRim: THREE.Group;
  private readonly lighthouseBeam: THREE.Group;
  private readonly fountainPlume: THREE.Mesh;
  private readonly waterMesh: THREE.Mesh;
  private readonly spireHaloMat: THREE.MeshStandardMaterial;
  private readonly checkpointRings: THREE.Mesh[] = [];
  private readonly activeBeaconBeam: THREE.Mesh;
  private readonly checkpointMatActive: THREE.MeshStandardMaterial;
  private readonly checkpointMatIdle: THREE.MeshStandardMaterial;

  constructor() {
    this.spireHaloMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.6,
    });
    this.buildApexSpire();
    this.buildSuspensionBridge();
    this.waterMesh = this.buildBayWater();
    this.ferrisWheelRim = this.buildFerrisWheel();
    this.lighthouseBeam = this.buildHarborPierAndLighthouse();
    this.fountainPlume = this.buildCentralParkFountain();
    this.buildHighwayGantries();
    this.buildDistantVista();

    this.checkpointMatActive = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.45,
    });
    this.checkpointMatIdle = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.52,
      roughness: 0.3,
    });
    this.activeBeaconBeam = this.buildCircuitCheckpoints();
  }

  private buildApexSpire(): void {
    const spireGroup = new THREE.Group();
    spireGroup.position.set(40, CITY_CONFIG.GROUND_Y, -200);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      emissive: 0x0c2540,
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.8,
      flatShading: true,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.3,
      metalness: 0.7,
    });

    const tiers: Array<{ rBot: number; rTop: number; h: number; y: number }> = [
      { rBot: 20, rTop: 17, h: 48, y: 24 },
      { rBot: 16, rTop: 13, h: 56, y: 76 },
      { rBot: 12, rTop: 8.5, h: 54, y: 131 },
      { rBot: 7.5, rTop: 4.0, h: 42, y: 179 },
    ];

    for (const t of tiers) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(t.rTop, t.rBot, t.h, 8), glassMat);
      mesh.position.y = t.y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      spireGroup.add(mesh);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(t.rTop + 0.6, 0.55, 8, 24),
        this.spireHaloMat
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = t.y + t.h * 0.5;
      spireGroup.add(ring);
    }

    const obsDeck = new THREE.Mesh(new THREE.CylinderGeometry(14, 10, 6.5, 16), trimMat);
    obsDeck.position.y = 162;
    spireGroup.add(obsDeck);

    const obsGlow = new THREE.Mesh(
      new THREE.TorusGeometry(14.3, 0.7, 8, 32),
      this.spireHaloMat
    );
    obsGlow.rotation.x = Math.PI / 2;
    obsGlow.position.y = 162;
    spireGroup.add(obsGlow);

    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 2.2, 46, 8), trimMat);
    needle.position.y = 223;
    spireGroup.add(needle);

    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(1.4, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff3b30 })
    );
    tip.position.y = 247;
    spireGroup.add(tip);

    this.group.add(spireGroup);
  }

  private buildSuspensionBridge(): void {
    const bridgeGroup = new THREE.Group();
    const startZ = CITY_CONFIG.BRIDGE_START_Z;
    const endZ = CITY_CONFIG.BRIDGE_END_Z;
    const halfW = CITY_CONFIG.BRIDGE_HALF_WIDTH;

    const crimsonMat = new THREE.MeshStandardMaterial({
      color: 0xc83e2b,
      roughness: 0.42,
      metalness: 0.35,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x262c35,
      roughness: 0.85,
    });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0xd94836,
      roughness: 0.35,
      metalness: 0.5,
    });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });

    const segs = 44;
    const len = startZ - endZ;
    const segLen = len / segs;

    for (let i = 0; i < segs; i++) {
      const z0 = startZ - i * segLen;
      const z1 = z0 - segLen;
      const zm = (z0 + z1) * 0.5;
      const y0 = getBridgeHeight(0, z0) ?? CITY_CONFIG.GROUND_Y;
      const y1 = getBridgeHeight(0, z1) ?? CITY_CONFIG.GROUND_Y;
      const ym = (y0 + y1) * 0.5;
      const pitch = Math.atan2(y1 - y0, segLen);
      const actualLen = Math.hypot(segLen, y1 - y0) + 0.15;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 1.4, actualLen), deckMat);
      deck.position.set(0, ym - 0.7, zm);
      deck.rotation.x = pitch;
      deck.receiveShadow = true;
      bridgeGroup.add(deck);

      if (i % 2 === 0) {
        const dash = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.08, actualLen * 0.55),
          stripeMat
        );
        dash.position.set(0, ym + 0.04, zm);
        dash.rotation.x = pitch;
        bridgeGroup.add(dash);
      }

      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 1.35, actualLen),
          crimsonMat
        );
        rail.position.set(side * (halfW - 0.35), ym + 0.65, zm);
        rail.rotation.x = pitch;
        bridgeGroup.add(rail);

        // Glowing deck lamps every 4 segments along the bridge
        if (i % 4 === 2) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 4.6, 5), crimsonMat);
          post.position.set(side * (halfW - 0.5), ym + 2.6, zm);
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), lampMat);
          orb.position.set(side * (halfW - 0.9), ym + 4.9, zm);
          bridgeGroup.add(post, orb);
        }
      }
    }

    const towerZs = [-620, -820];
    const towerTopY = 104;
    for (const tz of towerZs) {
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(4.4, towerTopY + 14, 7.5), crimsonMat);
        leg.position.set(side * 13.8, (towerTopY - 14) * 0.5, tz);
        leg.castShadow = true;
        bridgeGroup.add(leg);
      }
      for (const cy of [42, 68, 94]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(31, 4.5, 4.8), crimsonMat);
        beam.position.set(0, cy, tz);
        bridgeGroup.add(beam);
      }
    }

    for (const side of [-1, 1]) {
      const cx = side * 13.2;
      const pts: THREE.Vector3[] = [];
      const cableSegs = 40;
      for (let i = 0; i <= cableSegs; i++) {
        const z = startZ - (i / cableSegs) * len;
        let cy: number;
        if (z > -620) {
          const u = (z - -620) / (startZ - -620);
          cy = towerTopY * (1 - u) * (1 - u) + (CITY_CONFIG.GROUND_Y + 4) * (1 - (1 - u) * (1 - u));
        } else if (z > -820) {
          const u = (z - -720) / 100;
          cy = 29 + u * u * (towerTopY - 29);
        } else {
          const u = (-820 - z) / (-820 - endZ);
          cy = towerTopY * (1 - u) * (1 - u) + (CITY_CONFIG.GROUND_Y + 4) * (1 - (1 - u) * (1 - u));
        }
        pts.push(new THREE.Vector3(cx, cy, z));

        if (i > 1 && i < cableSegs - 1 && i % 2 === 0) {
          const deckY = getBridgeHeight(0, z) ?? CITY_CONFIG.GROUND_Y;
          const h = Math.max(0.5, cy - deckY);
          const hanger = new THREE.Mesh(
            new THREE.CylinderGeometry(0.16, 0.16, h, 5),
            cableMat
          );
          hanger.position.set(cx, deckY + h * 0.5, z);
          bridgeGroup.add(hanger);
        }
      }

      const curve = new THREE.CatmullRomCurve3(pts);
      const cableGeo = new THREE.TubeGeometry(curve, 48, 0.65, 6, false);
      bridgeGroup.add(new THREE.Mesh(cableGeo, cableMat));
    }

    this.group.add(bridgeGroup);
  }

  private buildBayWater(): THREE.Mesh {
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0e7490,
      emissive: 0x083344,
      emissiveIntensity: 0.35,
      roughness: 0.16,
      metalness: 0.65,
      transparent: true,
      opacity: 0.88,
    });

    const bayGeo = new THREE.PlaneGeometry(2400, 440, 24, 8);
    bayGeo.rotateX(-Math.PI / 2);
    const bay = new THREE.Mesh(bayGeo, waterMat);
    bay.position.set(0, CITY_CONFIG.WATER_Y, -720);
    bay.receiveShadow = true;
    this.group.add(bay);

    const pondGeo = new THREE.CircleGeometry(21, 24);
    pondGeo.rotateX(-Math.PI / 2);
    const pond = new THREE.Mesh(pondGeo, waterMat);
    pond.position.set(0, CITY_CONFIG.GROUND_Y - 0.65, 160);
    this.group.add(pond);

    return bay;
  }

  private buildFerrisWheel(): THREE.Group {
    const base = new THREE.Group();
    base.position.set(190, CITY_CONFIG.GROUND_Y, -496);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.75,
    });
    const neonRimMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });

    for (const sz of [-5, 5]) {
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 44, 6), steelMat);
        leg.position.set(sx * 9, 20, sz);
        leg.rotation.z = sx * 0.42;
        base.add(leg);
      }
    }

    const wheelRim = new THREE.Group();
    wheelRim.position.set(0, 39, 0);

    const radius = 32;
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.9, 8, 40), neonRimMat);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.65, 0.55, 8, 32), steelMat);
    wheelRim.add(outerRing, innerRing);

    const gondolaColors = [0x38bdf8, 0xfacc15, 0xa855f7, 0x2dd4bf, 0xfb7185];
    const spokeCount = 16;
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, radius * 2, 5), steelMat);
      spoke.rotation.z = a;
      wheelRim.add(spoke);

      const podMat = new THREE.MeshStandardMaterial({
        color: gondolaColors[i % gondolaColors.length],
        emissive: gondolaColors[i % gondolaColors.length],
        emissiveIntensity: 0.9,
      });
      const pod = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 3.2), podMat);
      pod.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      wheelRim.add(pod);
    }

    base.add(wheelRim);
    this.group.add(base);
    return wheelRim;
  }

  private buildHarborPierAndLighthouse(): THREE.Group {
    // Wooden harbor boardwalk pier jutting into the bay west of the bridge + striped coastal lighthouse
    const harbor = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.9 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });

    // Pier deck extending out from z=-495 to z=-585 at x=-155
    const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 92), woodMat);
    pierDeck.position.set(-155, CITY_CONFIG.WATER_Y + 3.2, -540);
    pierDeck.receiveShadow = true;
    harbor.add(pierDeck);

    // Timber pilings
    for (let pz = -505; pz >= -582; pz -= 15) {
      for (const sx of [-6.8, 6.8]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 11, 6), woodMat);
        piling.position.set(-155 + sx, CITY_CONFIG.WATER_Y - 1.5, pz);
        harbor.add(piling);
      }
    }

    // Coastal Lighthouse at the tip of the pier (-155, -580)
    const lhX = -155;
    const lhZ = -580;
    const baseY = CITY_CONFIG.WATER_Y + 3.8;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(3.8 - i * 0.45, 4.25 - i * 0.45, 5.2, 12),
        i % 2 === 0 ? whiteMat : redMat
      );
      seg.position.set(lhX, baseY + 2.6 + i * 5.2, lhZ);
      seg.castShadow = true;
      harbor.add(seg);
    }

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 1.7, 3.0, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lantern.position.set(lhX, baseY + 27.5, lhZ);
    harbor.add(lantern);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 3.2, 12), redMat);
    roof.position.set(lhX, baseY + 30.6, lhZ);
    harbor.add(roof);

    // Rotating translucent searchlight beam cones
    const beamGroup = new THREE.Group();
    beamGroup.position.set(lhX, baseY + 27.5, lhZ);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const dir of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(16, 120, 12, 1, true), beamMat);
      cone.rotation.z = dir * (Math.PI / 2);
      cone.position.x = dir * 60;
      beamGroup.add(cone);
    }
    harbor.add(beamGroup);

    this.group.add(harbor);
    return beamGroup;
  }

  private buildCentralParkFountain(): THREE.Mesh {
    const fountain = new THREE.Group();
    fountain.position.set(0, CITY_CONFIG.GROUND_Y - 0.65, 160);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.7 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.75, 8, 24), stoneMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.6;
    fountain.add(rim);

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.8, 2.4, 12), stoneMat);
    pedestal.position.y = 1.2;
    fountain.add(pedestal);

    const plume = new THREE.Mesh(
      new THREE.ConeGeometry(2.6, 8.5, 12),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.68,
      })
    );
    plume.rotation.x = Math.PI;
    plume.position.y = 6.2;
    fountain.add(plume);

    this.group.add(fountain);
    return plume;
  }

  private buildHighwayGantries(): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.4,
      metalness: 0.75,
    });

    const addGantry = (
      x: number,
      z: number,
      leftTxt: string,
      midTxt: string,
      rightTxt: string
    ) => {
      const g = new THREE.Group();
      g.position.set(x, CITY_CONFIG.GROUND_Y, z);

      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 10.5, 8), steelMat);
        leg.position.set(side * 12.2, 5.25, 0);
        g.add(leg);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(25.2, 0.7, 0.7), steelMat);
      truss.position.set(0, 10.2, 0);
      g.add(truss);

      const signMat = createHighwaySignMaterial(leftTxt, midTxt, rightTxt);
      const board = new THREE.Mesh(new THREE.BoxGeometry(21, 3.6, 0.35), signMat);
      board.position.set(0, 9.6, 0.45);
      g.add(board);

      this.group.add(g);
    };

    // North Bay Bridge Approach Gantry
    addGantry(0, -478, '◀ HARBOR PIER', 'GOLDEN BAY BRIDGE ▲', 'FERRIS WHEEL ▶');
    // South City Entrance Gantry
    addGantry(0, 392, '◀ RED-ROCK CANYON', 'NEO METRO DOWNTOWN ▲', 'COASTAL HILLS ▶');
  }

  private buildDistantVista(): void {
    const alpineMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.95,
      flatShading: true,
    });
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.85,
      flatShading: true,
    });
    const mesaMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      roughness: 0.95,
      flatShading: true,
    });

    const peaks: Array<[number, number, number, number]> = [
      [-420, -1250, 260, 210],
      [-140, -1340, 280, 260],
      [210, -1280, 250, 235],
      [540, -1200, 290, 200],
      [-760, -1100, 240, 185],
    ];
    for (const [px, pz, r, h] of peaks) {
      const mountain = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), alpineMat);
      mountain.position.set(px, h * 0.42, pz);
      this.group.add(mountain);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.42, 7), snowCapMat);
      cap.position.set(px, h * 0.72, pz);
      this.group.add(cap);
    }

    const mesas: Array<[number, number, number, number]> = [
      [-820, -180, 115, 115],
      [-920, 180, 145, 130],
      [-760, 460, 120, 95],
    ];
    for (const [mx, mz, r, h] of mesas) {
      const mesa = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r, h, 7), mesaMat);
      mesa.position.set(mx, h * 0.44, mz);
      this.group.add(mesa);
    }
  }

  private buildCircuitCheckpoints(): THREE.Mesh {
    const startMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const curbRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
    const curbWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });

    for (const cp of CITY_CIRCUIT_CHECKPOINTS) {
      if (cp.index === 0) {
        const arch = new THREE.Group();
        arch.position.set(cp.x, CITY_CONFIG.GROUND_Y, cp.z);
        arch.rotation.y = cp.yaw;

        for (const side of [-1, 1]) {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 11.5, 1.4), startMat);
          pillar.position.set(side * 11.4, 5.75, 0);
          arch.add(pillar);
        }
        const crossbar = new THREE.Mesh(new THREE.BoxGeometry(24.4, 2.3, 1.6), startMat);
        crossbar.position.set(0, 11.0, 0);
        arch.add(crossbar);

        // Red-and-white racing apex curbs along the Start/Finish straight
        for (let i = -5; i <= 5; i++) {
          const mat = i % 2 === 0 ? curbRed : curbWhite;
          for (const side of [-1, 1]) {
            const curb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 3.6), mat);
            curb.position.set(side * 10.6, 0.08, i * 3.8);
            arch.add(curb);
          }
        }
        this.group.add(arch);
      }

      const ringGeo = new THREE.TorusGeometry(9.2, 0.45, 10, 28, Math.PI);
      const ring = new THREE.Mesh(ringGeo, this.checkpointMatIdle);
      ring.position.set(cp.x, CITY_CONFIG.GROUND_Y + 0.2, cp.z);
      ring.rotation.y = cp.yaw;
      this.group.add(ring);
      this.checkpointRings.push(ring);
    }

    const beamGeo = new THREE.CylinderGeometry(1.4, 2.8, 190, 12, 1, true);
    beamGeo.translate(0, 95, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    this.group.add(beam);
    return beam;
  }

  update(dt: number, time: number, nextCheckpointIdx: number, nightFactor: number): void {
    this.ferrisWheelRim.rotation.z += dt * 0.22;
    this.lighthouseBeam.rotation.y += dt * 0.65;

    // Animated fountain water jet shimmer
    const jetScale = 0.92 + Math.sin(time * 7.5) * 0.12;
    this.fountainPlume.scale.set(1, jetScale, 1);

    this.waterMesh.position.y = CITY_CONFIG.WATER_Y + Math.sin(time * 1.4) * 0.14;

    this.spireHaloMat.emissiveIntensity = 1.1 + nightFactor * 1.8 + Math.sin(time * 2.5) * 0.3;
    this.checkpointMatActive.emissiveIntensity = 1.5 + Math.sin(time * 5.5) * 0.55;

    for (let i = 0; i < this.checkpointRings.length; i++) {
      this.checkpointRings[i].material =
        i === nextCheckpointIdx ? this.checkpointMatActive : this.checkpointMatIdle;
    }

    const activeCp = CITY_CIRCUIT_CHECKPOINTS[nextCheckpointIdx];
    if (activeCp) {
      this.activeBeaconBeam.position.set(activeCp.x, CITY_CONFIG.GROUND_Y, activeCp.z);
    }
  }
}
