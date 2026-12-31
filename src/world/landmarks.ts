import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CITY_CIRCUIT_CHECKPOINTS, CITY_CONFIG, getBridgeHeight } from './cityData';
import { VISTA_COLLIDERS } from './worldData';
import { createHighwaySignMaterial } from './billboardTextures';
import { applyRoadWeatherResponse, getRoadTextureSet } from './roadTextures';

export class LandmarksSystem {
  readonly group = new THREE.Group();

  private readonly ferrisWheelRim: THREE.Group;
  private readonly lighthouseBeam: THREE.Group;
  private readonly fountainPlume: THREE.Mesh;
  private readonly waterMesh: THREE.Mesh;
  private readonly spireHaloMat: THREE.MeshStandardMaterial;
  private bridgeDeckMat!: THREE.MeshStandardMaterial;
  private readonly baseWhiteColor = new THREE.Color(0xffffff);
  private readonly tmpWeatherColor = new THREE.Color();
  private lastBridgeWetness = -1;
  private lastBridgeSnow = -1;
  private readonly checkpointIdleMesh: THREE.InstancedMesh;
  private readonly activeCheckpointRing: THREE.Mesh;
  private readonly activeBeaconBeam: THREE.Mesh;
  private readonly checkpointMatActive: THREE.MeshStandardMaterial;
  private readonly checkpointMatIdle: THREE.MeshStandardMaterial;
  private readonly cpDummy = new THREE.Object3D();
  private lastActiveCheckpointIdx = -1;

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
    const builtCheckpoints = this.buildCircuitCheckpoints();
    this.checkpointIdleMesh = builtCheckpoints.idleMesh;
    this.activeCheckpointRing = builtCheckpoints.activeRing;
    this.activeBeaconBeam = builtCheckpoints.beam;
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

    const glassParts: THREE.BufferGeometry[] = [];
    const haloParts: THREE.BufferGeometry[] = [];
    for (const t of tiers) {
      const tierGeo = new THREE.CylinderGeometry(t.rTop, t.rBot, t.h, 8);
      tierGeo.translate(0, t.y, 0);
      glassParts.push(tierGeo);

      const ringGeo = new THREE.TorusGeometry(t.rTop + 0.6, 0.55, 8, 24);
      ringGeo.rotateX(Math.PI / 2);
      ringGeo.translate(0, t.y + t.h * 0.5, 0);
      haloParts.push(ringGeo);
    }

    const obsGlowGeo = new THREE.TorusGeometry(14.3, 0.7, 8, 32);
    obsGlowGeo.rotateX(Math.PI / 2);
    obsGlowGeo.translate(0, 162, 0);
    haloParts.push(obsGlowGeo);

    const obsDeckGeo = new THREE.CylinderGeometry(14, 10, 6.5, 16);
    obsDeckGeo.translate(0, 162, 0);
    const needleGeo = new THREE.CylinderGeometry(0.25, 2.2, 46, 8);
    needleGeo.translate(0, 223, 0);

    const mergedGlass = mergeGeometries(glassParts, false);
    for (const g of glassParts) g.dispose();
    if (mergedGlass) {
      const mesh = new THREE.Mesh(mergedGlass, glassMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      spireGroup.add(mesh);
    }

    const mergedHalo = mergeGeometries(haloParts, false);
    for (const g of haloParts) g.dispose();
    if (mergedHalo) {
      spireGroup.add(new THREE.Mesh(mergedHalo, this.spireHaloMat));
    }

    const mergedTrim = mergeGeometries([obsDeckGeo, needleGeo], false);
    obsDeckGeo.dispose();
    needleGeo.dispose();
    if (mergedTrim) {
      spireGroup.add(new THREE.Mesh(mergedTrim, trimMat));
    }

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
    const roadTex = getRoadTextureSet();
    this.bridgeDeckMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(roadTex
        ? {
            map: roadTex.bridgeDeck.map,
            bumpMap: roadTex.bridgeDeck.bumpMap,
            roughnessMap: roadTex.bridgeDeck.roughnessMap,
          }
        : { color: 0x262d37 }),
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const girderMat = new THREE.MeshStandardMaterial({
      color: 0x28323e,
      roughness: 0.62,
      metalness: 0.45,
    });
    const jointMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.42,
      metalness: 0.72,
    });
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0xd94836,
      roughness: 0.35,
      metalness: 0.5,
    });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const postGeo = new THREE.CylinderGeometry(0.1, 0.12, 4.6, 5);
    const orbGeo = new THREE.SphereGeometry(0.32, 6, 6);
    const hangerGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 5);

    const dummy = new THREE.Object3D();
    const segs = 88;
    const len = startZ - endZ;

    // 1. Continuous smooth-normal textured asphalt deck ribbon (eliminates faceted box seams!)
    const deckPositions: number[] = [];
    const deckUvs: number[] = [];
    const deckIndices: number[] = [];

    // 2. Continuous under-deck steel girder skirts & soffit
    const girderPositions: number[] = [];
    const girderIndices: number[] = [];

    // 3. Continuous smooth crimson side guardrails (2 extruded barrier ribbons)
    const railPositions: number[] = [];
    const railIndices: number[] = [];

    const postMats: THREE.Matrix4[] = [];
    const orbMats: THREE.Matrix4[] = [];
    const towerMats: THREE.Matrix4[] = [];
    const hangerMats: THREE.Matrix4[] = [];

    let arcDist = 0;
    let prevY = getBridgeHeight(0, startZ) ?? CITY_CONFIG.GROUND_Y;
    let prevZ: number = startZ;

    const deckLift = 0.028; // Matches city & wilderness road overlay elevation cleanly
    const deckDepth = 1.45;
    const railInner = halfW - 0.68;
    const railOuter = halfW - 0.04;
    const railHeight = 1.32;

    for (let i = 0; i <= segs; i++) {
      const z = startZ - (i / segs) * len;
      const y = getBridgeHeight(0, z) ?? CITY_CONFIG.GROUND_Y;
      if (i > 0) {
        arcDist += Math.hypot(z - prevZ, y - prevY);
      }
      prevY = y;
      prevZ = z;

      const v = arcDist / 18;
      // Top asphalt ribbon row (2 verts: left -halfW, right +halfW)
      // Z decreases with i (going North), so F = (0, dy, -dz), R = (+1, 0, 0). R x F = +Y!
      deckPositions.push(-halfW, y + deckLift, z, halfW, y + deckLift, z);
      deckUvs.push(0, v, 1, v);

      if (i < segs) {
        const row = i * 2;
        const next = (i + 1) * 2;
        // (left_i, right_i, left_next) -> edge1=+X, edge2=-Z -> +X x -Z = +Y (upward!)
        deckIndices.push(row, row + 1, next);
        deckIndices.push(row + 1, next + 1, next);
      }

      // Under-deck box girder skirts (left outer face, right outer face, bottom soffit)
      // 4 verts per row: 0=leftTop, 1=leftBot, 2=rightBot, 3=rightTop
      const topY = y + deckLift - 0.01;
      const botY = y - deckDepth;
      girderPositions.push(-halfW, topY, z, -halfW, botY, z, halfW, botY, z, halfW, topY, z);
      if (i < segs) {
        const r0 = i * 4;
        const r1 = (i + 1) * 4;
        // Left face (-X normal)
        girderIndices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
        // Bottom soffit (-Y normal)
        girderIndices.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
        // Right face (+X normal)
        girderIndices.push(r0 + 2, r1 + 2, r0 + 3, r0 + 3, r1 + 2, r1 + 3);
      }

      // Continuous side guardrails (8 verts per row: 4 for left rail, 4 for right rail)
      const rBot = y + deckLift - 0.02;
      const rTop = y + railHeight;
      // Left rail cross-section: outerBot, outerTop, innerTop, innerBot
      railPositions.push(
        -railOuter,
        rBot,
        z,
        -railOuter,
        rTop,
        z,
        -railInner,
        rTop,
        z,
        -railInner,
        rBot,
        z,
        // Right rail cross-section: innerBot, innerTop, outerTop, outerBot
        railInner,
        rBot,
        z,
        railInner,
        rTop,
        z,
        railOuter,
        rTop,
        z,
        railOuter,
        rBot,
        z
      );
      if (i < segs) {
        const b0 = i * 8;
        const b1 = (i + 1) * 8;
        for (const railOff of [0, 4]) {
          const p0 = b0 + railOff;
          const p1 = b1 + railOff;
          // Outer/Inner/Top 3 faces
          railIndices.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1);
          railIndices.push(p0 + 1, p0 + 2, p1 + 1, p0 + 2, p1 + 2, p1 + 1);
          railIndices.push(p0 + 2, p0 + 3, p1 + 2, p0 + 3, p1 + 3, p1 + 2);
        }
      }

      // Glowing deck lamps every 8 segments along the smooth bridge
      if (i > 0 && i < segs && i % 8 === 4) {
        for (const side of [-1, 1]) {
          dummy.position.set(side * (halfW - 0.5), y + 2.6, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          postMats.push(dummy.matrix.clone());

          dummy.position.set(side * (halfW - 0.9), y + 4.9, z);
          dummy.updateMatrix();
          orbMats.push(dummy.matrix.clone());
        }
      }
    }

    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
    deckGeo.setIndex(deckIndices);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, this.bridgeDeckMat);
    deckMesh.receiveShadow = true;
    bridgeGroup.add(deckMesh);

    const girderGeo = new THREE.BufferGeometry();
    girderGeo.setAttribute('position', new THREE.Float32BufferAttribute(girderPositions, 3));
    girderGeo.setIndex(girderIndices);
    girderGeo.computeVertexNormals();
    bridgeGroup.add(new THREE.Mesh(girderGeo, girderMat));

    // Cap both ends of the crimson guardrails so ends at z=-500 and z=-940 render solid
    for (const railOff of [0, 4]) {
      const s0 = railOff; // i = 0 (+Z cap)
      railIndices.push(s0, s0 + 3, s0 + 2, s0, s0 + 2, s0 + 1);
      const e0 = segs * 8 + railOff; // i = segs (-Z cap)
      railIndices.push(e0, e0 + 2, e0 + 3, e0, e0 + 1, e0 + 2);
    }

    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPositions, 3));
    railGeo.setIndex(railIndices);
    railGeo.computeVertexNormals();
    const railMesh = new THREE.Mesh(railGeo, crimsonMat);
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    bridgeGroup.add(railMesh);

    // Continuous crimson approach barrier rails bridging the waterfront/Alpine transitions (z = -491..-500 & -940..-949)
    const approachRailLen = 9.2;
    const approachRailGeo = new THREE.BoxGeometry(
      railOuter - railInner,
      railHeight,
      approachRailLen
    );
    const approachRails = new THREE.InstancedMesh(approachRailGeo, crimsonMat, 4);
    approachRails.castShadow = true;
    approachRails.receiveShadow = true;
    const approachRailX = (railInner + railOuter) * 0.5;
    const approachRailY = CITY_CONFIG.GROUND_Y + railHeight * 0.5;
    const approachCoords: Array<[number, number]> = [
      [-approachRailX, startZ + approachRailLen * 0.5 - 0.1],
      [approachRailX, startZ + approachRailLen * 0.5 - 0.1],
      [-approachRailX, endZ - approachRailLen * 0.5 + 0.1],
      [approachRailX, endZ - approachRailLen * 0.5 + 0.1],
    ];
    for (let a = 0; a < approachCoords.length; a++) {
      dummy.position.set(approachCoords[a][0], approachRailY, approachCoords[a][1]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      approachRails.setMatrixAt(a, dummy.matrix);
    }
    approachRails.instanceMatrix.needsUpdate = true;
    bridgeGroup.add(approachRails);

    // Steel expansion-joint threshold plates at both ends (z = -500 and z = -940)
    const jointGeo = new THREE.BoxGeometry(halfW * 2, 0.05, 0.9);
    const jointMesh = new THREE.InstancedMesh(jointGeo, jointMat, 2);
    jointMesh.receiveShadow = true;
    for (let j = 0; j < 2; j++) {
      const jz = j === 0 ? startZ : endZ;
      dummy.position.set(0, CITY_CONFIG.GROUND_Y + deckLift + 0.015, jz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      jointMesh.setMatrixAt(j, dummy.matrix);
    }
    jointMesh.instanceMatrix.needsUpdate = true;
    bridgeGroup.add(jointMesh);

    const towerZs = [-620, -820];
    const towerTopY = 104;
    for (const tz of towerZs) {
      for (const side of [-1, 1]) {
        dummy.position.set(side * 13.8, (towerTopY - 14) * 0.5, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(4.4, towerTopY + 14, 7.5);
        dummy.updateMatrix();
        towerMats.push(dummy.matrix.clone());
      }
      for (const cy of [42, 68, 94]) {
        dummy.position.set(0, cy, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(31, 4.5, 4.8);
        dummy.updateMatrix();
        towerMats.push(dummy.matrix.clone());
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
          dummy.position.set(cx, deckY + h * 0.5, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, h, 1);
          dummy.updateMatrix();
          hangerMats.push(dummy.matrix.clone());
        }
      }

      const curve = new THREE.CatmullRomCurve3(pts);
      const cableGeo = new THREE.TubeGeometry(curve, 48, 0.65, 6, false);
      bridgeGroup.add(new THREE.Mesh(cableGeo, cableMat));
    }

    const addInstanced = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      mats: THREE.Matrix4[],
      castShadow = false,
      receiveShadow = false
    ) => {
      if (mats.length === 0) return;
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      for (let i = 0; i < mats.length; i++) mesh.setMatrixAt(i, mats[i]);
      mesh.instanceMatrix.needsUpdate = true;
      bridgeGroup.add(mesh);
    };

    addInstanced(postGeo, crimsonMat, postMats);
    addInstanced(orbGeo, lampMat, orbMats);
    addInstanced(unitBox, crimsonMat, towerMats, true, false);
    addInstanced(hangerGeo, cableMat, hangerMats);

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

    const dummy = new THREE.Object3D();
    const legMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.7, 1.1, 44, 6),
      steelMat,
      4
    );
    let legIdx = 0;
    for (const sz of [-5, 5]) {
      for (const sx of [-1, 1]) {
        dummy.position.set(sx * 9, 20, sz);
        dummy.rotation.set(0, 0, sx * 0.42);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        legMesh.setMatrixAt(legIdx++, dummy.matrix);
      }
    }
    legMesh.instanceMatrix.needsUpdate = true;
    base.add(legMesh);

    const wheelRim = new THREE.Group();
    wheelRim.position.set(0, 39, 0);

    const radius = 32;
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.9, 8, 40), neonRimMat);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.65, 0.55, 8, 32), steelMat);
    wheelRim.add(outerRing, innerRing);

    const gondolaColors = [0x38bdf8, 0xfacc15, 0xa855f7, 0x2dd4bf, 0xfb7185];
    const spokeCount = 16;
    const spokeMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.24, 0.24, radius * 2, 5),
      steelMat,
      spokeCount
    );
    const podMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.6, 2.8, 3.2),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      spokeCount
    );
    const color = new THREE.Color();

    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2;
      dummy.position.set(0, 0, 0);
      dummy.rotation.set(0, 0, a);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spokeMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      podMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(gondolaColors[i % gondolaColors.length]);
      podMesh.setColorAt(i, color);
    }
    spokeMesh.instanceMatrix.needsUpdate = true;
    podMesh.instanceMatrix.needsUpdate = true;
    if (podMesh.instanceColor) podMesh.instanceColor.needsUpdate = true;

    wheelRim.add(spokeMesh, podMesh);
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

    // Timber pilings batched into a single InstancedMesh
    const dummy = new THREE.Object3D();
    const pilingMats: THREE.Matrix4[] = [];
    for (let pz = -505; pz >= -582; pz -= 15) {
      for (const sx of [-6.8, 6.8]) {
        dummy.position.set(-155 + sx, CITY_CONFIG.WATER_Y - 1.5, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pilingMats.push(dummy.matrix.clone());
      }
    }
    const pilings = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.45, 0.5, 11, 6),
      woodMat,
      pilingMats.length
    );
    for (let i = 0; i < pilingMats.length; i++) pilings.setMatrixAt(i, pilingMats[i]);
    pilings.instanceMatrix.needsUpdate = true;
    harbor.add(pilings);

    // Coastal Lighthouse at the tip of the pier (-155, -580), merged by stripe material
    const lhX = -155;
    const lhZ = -580;
    const baseY = CITY_CONFIG.WATER_Y + 3.8;
    const whiteParts: THREE.BufferGeometry[] = [];
    const redParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      const segGeo = new THREE.CylinderGeometry(3.8 - i * 0.45, 4.25 - i * 0.45, 5.2, 12);
      segGeo.translate(lhX, baseY + 2.6 + i * 5.2, lhZ);
      if (i % 2 === 0) whiteParts.push(segGeo);
      else redParts.push(segGeo);
    }
    const roofGeo = new THREE.ConeGeometry(2.3, 3.2, 12);
    roofGeo.translate(lhX, baseY + 30.6, lhZ);
    redParts.push(roofGeo);

    const mergedWhite = mergeGeometries(whiteParts, false);
    for (const g of whiteParts) g.dispose();
    if (mergedWhite) {
      const m = new THREE.Mesh(mergedWhite, whiteMat);
      m.castShadow = true;
      harbor.add(m);
    }

    const mergedRed = mergeGeometries(redParts, false);
    for (const g of redParts) g.dispose();
    if (mergedRed) {
      const m = new THREE.Mesh(mergedRed, redMat);
      m.castShadow = true;
      harbor.add(m);
    }

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 1.7, 3.0, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lantern.position.set(lhX, baseY + 27.5, lhZ);
    harbor.add(lantern);

    // Rotating translucent searchlight beam cones merged into 1 draw call
    const beamGroup = new THREE.Group();
    beamGroup.position.set(lhX, baseY + 27.5, lhZ);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const coneL = new THREE.ConeGeometry(16, 120, 12, 1, true);
    coneL.rotateZ(-Math.PI / 2);
    coneL.translate(-60, 0, 0);
    const coneR = new THREE.ConeGeometry(16, 120, 12, 1, true);
    coneR.rotateZ(Math.PI / 2);
    coneR.translate(60, 0, 0);
    const mergedBeam = mergeGeometries([coneL, coneR], false);
    coneL.dispose();
    coneR.dispose();
    if (mergedBeam) {
      beamGroup.add(new THREE.Mesh(mergedBeam, beamMat));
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
    const legL = new THREE.CylinderGeometry(0.42, 0.48, 10.5, 8);
    legL.translate(-12.2, 5.25, 0);
    const legR = new THREE.CylinderGeometry(0.42, 0.48, 10.5, 8);
    legR.translate(12.2, 5.25, 0);
    const truss = new THREE.BoxGeometry(25.2, 0.7, 0.7);
    truss.translate(0, 10.2, 0);
    const frameGeo = mergeGeometries([legL, legR, truss], false) ?? truss;
    legL.dispose();
    legR.dispose();
    if (frameGeo !== truss) truss.dispose();
    const boardGeo = new THREE.BoxGeometry(21, 3.6, 0.35);

    const configs: Array<[number, number, string, string, string]> = [
      [0, -478, '◀ HARBOR PIER', 'GOLDEN BAY BRIDGE ▲', 'FERRIS WHEEL ▶'],
      [0, 392, '◀ RED-ROCK CANYON', 'NEO METRO DOWNTOWN ▲', 'COASTAL HILLS ▶'],
    ];

    const frames = new THREE.InstancedMesh(frameGeo, steelMat, configs.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < configs.length; i++) {
      const [x, z, leftTxt, midTxt, rightTxt] = configs[i];
      dummy.position.set(x, CITY_CONFIG.GROUND_Y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frames.setMatrixAt(i, dummy.matrix);

      const signMat = createHighwaySignMaterial(leftTxt, midTxt, rightTxt);
      const board = new THREE.Mesh(boardGeo, signMat);
      board.position.set(x, CITY_CONFIG.GROUND_Y + 9.6, z + 0.45);
      this.group.add(board);
    }
    frames.instanceMatrix.needsUpdate = true;
    this.group.add(frames);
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

    const dummy = new THREE.Object3D();
    const unitCone = new THREE.ConeGeometry(1, 1, 7);
    const unitMesa = new THREE.CylinderGeometry(0.62, 1, 1, 7);

    const peaks = VISTA_COLLIDERS.filter((v) => v.kind === 'mountain');
    const mountainMesh = new THREE.InstancedMesh(unitCone, alpineMat, peaks.length);
    const capMesh = new THREE.InstancedMesh(unitCone, snowCapMat, peaks.length);
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      dummy.position.set(p.x, p.meshCenterY, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.baseRadius, p.height, p.baseRadius);
      dummy.updateMatrix();
      mountainMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.height * 0.72, p.z);
      dummy.scale.set(p.baseRadius * 0.42, p.height * 0.42, p.baseRadius * 0.42);
      dummy.updateMatrix();
      capMesh.setMatrixAt(i, dummy.matrix);
    }
    mountainMesh.instanceMatrix.needsUpdate = true;
    capMesh.instanceMatrix.needsUpdate = true;
    this.group.add(mountainMesh, capMesh);

    const mesas = VISTA_COLLIDERS.filter((v) => v.kind === 'mesa');
    const mesaMesh = new THREE.InstancedMesh(unitMesa, mesaMat, mesas.length);
    for (let i = 0; i < mesas.length; i++) {
      const m = mesas[i];
      dummy.position.set(m.x, m.meshCenterY, m.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(m.baseRadius, m.height, m.baseRadius);
      dummy.updateMatrix();
      mesaMesh.setMatrixAt(i, dummy.matrix);
    }
    mesaMesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesaMesh);
  }

  private buildCircuitCheckpoints(): {
    idleMesh: THREE.InstancedMesh;
    activeRing: THREE.Mesh;
    beam: THREE.Mesh;
  } {
    const startMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const curbRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
    const curbWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
    const sharedRingGeo = new THREE.TorusGeometry(9.2, 0.45, 10, 28, Math.PI);
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const curbGeo = new THREE.BoxGeometry(0.9, 0.16, 3.6);
    const dummy = new THREE.Object3D();

    const cp0 = CITY_CIRCUIT_CHECKPOINTS[0];
    if (cp0) {
      const arch = new THREE.Group();
      arch.position.set(cp0.x, CITY_CONFIG.GROUND_Y, cp0.z);
      arch.rotation.y = cp0.yaw;

      const archParts = new THREE.InstancedMesh(unitBox, startMat, 3);
      dummy.position.set(-11.4, 5.75, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.4, 11.5, 1.4);
      dummy.updateMatrix();
      archParts.setMatrixAt(0, dummy.matrix);

      dummy.position.set(11.4, 5.75, 0);
      dummy.updateMatrix();
      archParts.setMatrixAt(1, dummy.matrix);

      dummy.position.set(0, 11.0, 0);
      dummy.scale.set(24.4, 2.3, 1.6);
      dummy.updateMatrix();
      archParts.setMatrixAt(2, dummy.matrix);
      archParts.instanceMatrix.needsUpdate = true;
      arch.add(archParts);

      // Red-and-white racing apex curbs batched into 2 InstancedMeshes
      const redMats: THREE.Matrix4[] = [];
      const whiteMats: THREE.Matrix4[] = [];
      dummy.scale.set(1, 1, 1);
      for (let i = -5; i <= 5; i++) {
        const target = i % 2 === 0 ? redMats : whiteMats;
        for (const side of [-1, 1]) {
          dummy.position.set(side * 10.6, 0.08, i * 3.8);
          dummy.updateMatrix();
          target.push(dummy.matrix.clone());
        }
      }
      const redCurbs = new THREE.InstancedMesh(curbGeo, curbRed, redMats.length);
      for (let i = 0; i < redMats.length; i++) redCurbs.setMatrixAt(i, redMats[i]);
      redCurbs.instanceMatrix.needsUpdate = true;

      const whiteCurbs = new THREE.InstancedMesh(curbGeo, curbWhite, whiteMats.length);
      for (let i = 0; i < whiteMats.length; i++) whiteCurbs.setMatrixAt(i, whiteMats[i]);
      whiteCurbs.instanceMatrix.needsUpdate = true;

      arch.add(redCurbs, whiteCurbs);
      this.group.add(arch);
    }

    // Batch all 17 idle checkpoint arches into 1 InstancedMesh + 1 bright active arch (2 draw calls vs 17)
    const idleMesh = new THREE.InstancedMesh(
      sharedRingGeo,
      this.checkpointMatIdle,
      CITY_CIRCUIT_CHECKPOINTS.length
    );
    idleMesh.frustumCulled = false;
    this.group.add(idleMesh);

    const activeRing = new THREE.Mesh(sharedRingGeo, this.checkpointMatActive);
    this.group.add(activeRing);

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
    return { idleMesh, activeRing, beam };
  }

  getBridgeMaterialState(): {
    roughness: number;
    metalness: number;
    envMapIntensity: number;
  } {
    return {
      roughness: this.bridgeDeckMat.roughness,
      metalness: this.bridgeDeckMat.metalness,
      envMapIntensity: this.bridgeDeckMat.envMapIntensity,
    };
  }

  update(
    dt: number,
    time: number,
    nextCheckpointIdx: number,
    nightFactor: number,
    wetness = 0,
    snowFactor = 0,
    showCheckpoints = true
  ): void {
    this.ferrisWheelRim.rotation.z += dt * 0.22;
    this.lighthouseBeam.rotation.y += dt * 0.65;

    // Animated fountain water jet shimmer
    const jetScale = 0.92 + Math.sin(time * 7.5) * 0.12;
    this.fountainPlume.scale.set(1, jetScale, 1);

    this.waterMesh.position.y = CITY_CONFIG.WATER_Y + Math.sin(time * 1.4) * 0.14;

    this.spireHaloMat.emissiveIntensity = 1.1 + nightFactor * 1.8 + Math.sin(time * 2.5) * 0.3;
    this.checkpointMatActive.emissiveIntensity = 1.5 + Math.sin(time * 5.5) * 0.55;

    if (
      Math.abs(wetness - this.lastBridgeWetness) >= 0.004 ||
      Math.abs(snowFactor - this.lastBridgeSnow) >= 0.004
    ) {
      this.lastBridgeWetness = wetness;
      this.lastBridgeSnow = snowFactor;
      applyRoadWeatherResponse(
        this.bridgeDeckMat,
        wetness,
        snowFactor,
        this.baseWhiteColor,
        this.tmpWeatherColor
      );
    }

    this.checkpointIdleMesh.visible = showCheckpoints;
    this.activeCheckpointRing.visible = showCheckpoints;
    this.activeBeaconBeam.visible = showCheckpoints;

    if (showCheckpoints && nextCheckpointIdx !== this.lastActiveCheckpointIdx) {
      this.lastActiveCheckpointIdx = nextCheckpointIdx;
      const d = this.cpDummy;
      for (let i = 0; i < CITY_CIRCUIT_CHECKPOINTS.length; i++) {
        const cp = CITY_CIRCUIT_CHECKPOINTS[i];
        if (i === nextCheckpointIdx) {
          d.position.set(0, -500, 0);
          d.scale.set(0, 0, 0);
          d.updateMatrix();
          this.checkpointIdleMesh.setMatrixAt(i, d.matrix);

          this.activeCheckpointRing.position.set(cp.x, CITY_CONFIG.GROUND_Y + 0.2, cp.z);
          this.activeCheckpointRing.rotation.y = cp.yaw;
          this.activeBeaconBeam.position.set(cp.x, CITY_CONFIG.GROUND_Y, cp.z);
        } else {
          d.position.set(cp.x, CITY_CONFIG.GROUND_Y + 0.2, cp.z);
          d.rotation.set(0, cp.yaw, 0);
          d.scale.set(1, 1, 1);
          d.updateMatrix();
          this.checkpointIdleMesh.setMatrixAt(i, d.matrix);
        }
      }
      this.checkpointIdleMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
