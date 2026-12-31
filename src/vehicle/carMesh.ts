import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarPhysics } from './carPhysics';
import { createCarTextures } from './carTextures';

function mergeStaticMeshesInGroup(group: THREE.Group, exclude: ReadonlySet<THREE.Object3D>): void {
  group.updateMatrixWorld(true);
  const buckets = new Map<
    string,
    {
      material: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      meshes: THREE.Mesh[];
    }
  >();

  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    if (exclude.has(child)) continue;
    if (child.children.length > 0) continue;
    if (Array.isArray(child.material)) continue;

    const key = child.material.uuid;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: child.material,
        castShadow: child.castShadow,
        receiveShadow: child.receiveShadow,
        meshes: [],
      };
      buckets.set(key, bucket);
    } else {
      bucket.castShadow = bucket.castShadow || child.castShadow;
      bucket.receiveShadow = bucket.receiveShadow || child.receiveShadow;
    }
    bucket.meshes.push(child);
  }

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    const prepared: THREE.BufferGeometry[] = [];
    let allHaveUv = true;
    for (const m of bucket.meshes) {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrix);
      if (!g.getAttribute('normal')) {
        g.computeVertexNormals();
      }
      if (!g.getAttribute('uv')) {
        allHaveUv = false;
      }
      prepared.push(g);
    }

    for (const g of prepared) {
      for (const name of Object.keys(g.attributes)) {
        if (name !== 'position' && name !== 'normal' && !(allHaveUv && name === 'uv')) {
          g.deleteAttribute(name);
        }
      }
    }

    const merged = mergeGeometries(prepared, false);
    for (const g of prepared) g.dispose();
    if (!merged) continue;

    for (const m of bucket.meshes) {
      group.remove(m);
      m.geometry.dispose();
    }

    const combined = new THREE.Mesh(merged, bucket.material);
    combined.castShadow = bucket.castShadow;
    combined.receiveShadow = bucket.receiveShadow;
    group.add(combined);
  }
}

interface PaintLivery {
  name: string;
  body: number;
  stripe: number;
  caliper: number;
  underglow: number;
}

const LIVERIES: PaintLivery[] = [
  { name: 'CRIMSON GT', body: 0xdc2626, stripe: 0xf8fafc, caliper: 0xfacc15, underglow: 0x38bdf8 },
  {
    name: 'MIDNIGHT COBALT',
    body: 0x1d4ed8,
    stripe: 0x38bdf8,
    caliper: 0xef4444,
    underglow: 0x60a5fa,
  },
  {
    name: 'SUNBURST GOLD',
    body: 0xeab308,
    stripe: 0x111827,
    caliper: 0xdc2626,
    underglow: 0xf59e0b,
  },
  {
    name: 'EMERALD SPEC',
    body: 0x059669,
    stripe: 0xd1fae5,
    caliper: 0xfacc15,
    underglow: 0x34d399,
  },
  {
    name: 'PEARL CARBON',
    body: 0xf1f5f9,
    stripe: 0xe11d48,
    caliper: 0xe11d48,
    underglow: 0xa855f7,
  },
];

export class CarMesh {
  readonly group = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly wheelPivots: THREE.Group[] = [];
  private readonly wheelSpinGroups: THREE.Group[] = [];
  private readonly suspensionArms: THREE.Mesh[] = [];
  private readonly coilSprings: THREE.Mesh[] = [];

  private readonly paintMat: THREE.MeshPhysicalMaterial;
  private readonly stripeMat: THREE.MeshStandardMaterial;
  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly f1RainLightMat: THREE.MeshStandardMaterial;
  private readonly reverseLightMat: THREE.MeshStandardMaterial;
  private readonly headlightMat: THREE.MeshStandardMaterial;
  private readonly drlMat: THREE.MeshStandardMaterial;
  private readonly rotorGlowMat: THREE.MeshStandardMaterial;

  private readonly headSpotL: THREE.SpotLight;
  private readonly headSpotR: THREE.SpotLight;
  private readonly underglowLight: THREE.PointLight;

  private readonly boostFlames: THREE.Mesh[] = [];
  private readonly boostInnerFlames: THREE.Mesh[] = [];
  private readonly wingAssembly = new THREE.Group();
  private readonly activeWingBladeGroup = new THREE.Group();
  private readonly steeringWheelGroup = new THREE.Group();
  private readonly frontSplitterGroup = new THREE.Group();
  private readonly hoodVentMesh: THREE.Mesh;

  private readonly baseBodyColor = new THREE.Color();
  private readonly scorchedColor = new THREE.Color(0x272022);

  private liveryIdx = 0;
  private brakeHeat = 0;
  private activeWingPitch = 0.14;

  constructor() {
    this.group.add(this.bodyGroup);

    const tex = createCarTextures();
    const livery = LIVERIES[0];
    this.baseBodyColor.setHex(livery.body);

    // Glossy clearcoat metallic automotive paint
    this.paintMat = new THREE.MeshPhysicalMaterial({
      color: livery.body,
      roughness: 0.16,
      metalness: 0.55,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });

    this.stripeMat = new THREE.MeshStandardMaterial({
      color: livery.stripe,
      roughness: 0.22,
      metalness: 0.25,
    });

    this.accentMat = new THREE.MeshStandardMaterial({
      color: livery.caliper,
      roughness: 0.28,
      metalness: 0.55,
    });

    const carbonMat = new THREE.MeshStandardMaterial({
      map: tex.carbonMap,
      bumpMap: tex.carbonBump,
      bumpScale: 0.015,
      roughness: 0.34,
      metalness: 0.42,
    });

    const grilleMat = new THREE.MeshStandardMaterial({
      map: tex.grilleMap,
      roughness: 0.72,
      metalness: 0.48,
    });

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.12,
      metalness: 0.95,
    });

    const titaniumTipMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.2,
      metalness: 0.92,
    });

    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x1b212b,
      roughness: 0.46,
      metalness: 0.75,
    });

    const goldFoilMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.25,
      metalness: 0.88,
    });

    // Fast, crisp transparent reflective glass (no heavy multi-pass transmission -> stays 60 FPS!)
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0c1c30,
      roughness: 0.06,
      metalness: 0.88,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
    });

    const interiorMat = new THREE.MeshStandardMaterial({
      color: 0x191d24,
      roughness: 0.88,
    });

    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfef3c7,
      emissiveIntensity: 1.4,
      roughness: 0.1,
    });

    this.drlMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x7dd3fc,
      emissiveIntensity: 1.9,
      roughness: 0.12,
    });

    const amberLedMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xff2233,
      emissiveIntensity: 0.8,
      roughness: 0.18,
    });

    this.f1RainLightMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xff1122,
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });

    this.reverseLightMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      roughness: 0.2,
    });

    this.rotorGlowMat = new THREE.MeshStandardMaterial({
      map: tex.rotorMap,
      color: 0xdbe4ee,
      emissive: 0xff4500,
      emissiveIntensity: 0,
      roughness: 0.3,
      metalness: 0.88,
    });

    // =========================================================================
    // 1. SLEEK LOWER GT3 CHASSIS TUB (STOPS AT BELTLINE y=0.47 SO CABIN & ENGINE ARE OPEN!)
    // =========================================================================
    // Note: rotateY(-Math.PI/2) maps shape X -> +Z (rear), -X -> -Z (front)
    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-2.06, -0.05); // Front nose bottom
    lowerShape.lineTo(-2.04, 0.24); // Front bumper face
    lowerShape.quadraticCurveTo(-1.5, 0.42, -0.78, 0.47); // Sleek sloping hood up to windshield cowl
    lowerShape.lineTo(0.68, 0.47); // Open cockpit beltline
    lowerShape.lineTo(0.84, 0.32); // Recessed rear engine bay floor drop!
    lowerShape.lineTo(1.56, 0.32); // Engine bay rear wall
    lowerShape.lineTo(1.72, 0.47); // Rear decklid tail
    lowerShape.lineTo(2.04, 0.46); // Rear ducktail lip
    lowerShape.lineTo(2.06, 0.12); // Rear bumper face
    lowerShape.lineTo(1.9, -0.1); // Rear diffuser undercut
    lowerShape.lineTo(-1.9, -0.1); // Flat carbon underbody
    lowerShape.closePath();

    const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.035,
      bevelSegments: 3,
    });
    lowerGeo.translate(0, 0, -0.83);
    lowerGeo.rotateY(-Math.PI / 2);

    const lowerBody = new THREE.Mesh(lowerGeo, this.paintMat);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.bodyGroup.add(lowerBody);

    // Side door shoulders flanking the open cockpit & engine bay (leaving center hollow for interior & V8!)
    for (const side of [-1, 1]) {
      const doorUpper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 2.58), this.paintMat);
      doorUpper.position.set(side * 0.83, 0.38, 0.56);
      doorUpper.castShadow = true;
      this.bodyGroup.add(doorUpper);

      // Sleek rear flying-buttress fastback sails framing the transparent engine deck
      const buttressShape = new THREE.Shape();
      buttressShape.moveTo(0.54, 0.98);
      buttressShape.lineTo(1.82, 0.5);
      buttressShape.lineTo(1.48, 0.47);
      buttressShape.lineTo(0.54, 0.86);
      buttressShape.closePath();
      const buttressGeo = new THREE.ExtrudeGeometry(buttressShape, {
        depth: 0.13,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.015,
        bevelSegments: 2,
      });
      buttressGeo.translate(0, 0, -0.065);
      buttressGeo.rotateY(-Math.PI / 2);
      const buttress = new THREE.Mesh(buttressGeo, this.paintMat);
      buttress.position.set(side * 0.72, 0, 0);
      buttress.castShadow = true;
      this.bodyGroup.add(buttress);
    }

    // Low-slung sculpted widebody fender haunches hugging the 4 tires cleanly
    const fenderShape = new THREE.Shape();
    fenderShape.moveTo(-0.56, -0.08);
    fenderShape.quadraticCurveTo(-0.46, 0.38, 0.0, 0.43);
    fenderShape.quadraticCurveTo(0.46, 0.38, 0.56, -0.08);
    fenderShape.closePath();

    const fenderGeo = new THREE.ExtrudeGeometry(fenderShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 3,
    });
    fenderGeo.translate(0, 0, -0.09);
    fenderGeo.rotateY(-Math.PI / 2);

    const haunchSpots: Array<[number, number, number, number]> = [
      [-0.89, -1.35, 0.96, 1.02],
      [0.89, -1.35, 0.96, 1.02],
      [-0.92, 1.35, 1.06, 1.1],
      [0.92, 1.35, 1.06, 1.1],
    ];
    for (const [hx, hz, scaleY, scaleZ] of haunchSpots) {
      const haunch = new THREE.Mesh(fenderGeo, this.paintMat);
      haunch.position.set(hx, 0.02, hz);
      haunch.scale.set(1, scaleY, scaleZ);
      haunch.castShadow = true;
      this.bodyGroup.add(haunch);

      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 8, 20, Math.PI), carbonMat);
      lip.rotation.y = Math.PI / 2;
      lip.position.set(hx + Math.sign(hx) * 0.09, -0.09, hz);
      this.bodyGroup.add(lip);
    }

    // GT3 fender aero louver gills over front wheel wells
    for (const side of [-1, 1]) {
      for (let g = 0; g < 3; g++) {
        const gill = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.022, 0.065), carbonMat);
        gill.position.set(side * 0.86, 0.45, -1.52 + g * 0.12);
        gill.rotation.x = 0.16;
        this.bodyGroup.add(gill);
      }
    }

    // =========================================================================
    // 2. OPEN FRAMED GREENHOUSE, TRANSPARENT GLASS, FULL COCKPIT & STEERING WHEEL
    // =========================================================================
    // Carbon roof panel + roof intake scoop + shark fin + pitot tube
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.055, 0.98), carbonMat);
    roofCap.position.set(0, 0.985, 0.14);
    roofCap.castShadow = true;
    this.bodyGroup.add(roofCap);

    // Painted roof side rails + sleek A-pillars & B-pillars framing the glass!
    for (const side of [-1, 1]) {
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.66, 0.075), darkMetalMat);
      aPillar.position.set(side * 0.72, 0.74, -0.56);
      aPillar.rotation.x = 0.78;
      aPillar.rotation.z = side * 0.15;
      this.bodyGroup.add(aPillar);

      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.07), darkMetalMat);
      bPillar.position.set(side * 0.75, 0.73, 0.44);
      bPillar.rotation.z = side * 0.18;
      this.bodyGroup.add(bPillar);

      const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 1.0), this.paintMat);
      roofRail.position.set(side * 0.68, 0.985, 0.14);
      this.bodyGroup.add(roofRail);

      // Side window transparent glass pane
      const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.46), glassMat);
      sideGlass.position.set(side * 0.77, 0.72, -0.02);
      sideGlass.rotation.y = side * (Math.PI / 2);
      sideGlass.rotation.order = 'YXZ';
      sideGlass.rotation.x = -0.18;
      this.bodyGroup.add(sideGlass);
    }

    // Raked transparent front windshield + top tinted sun-strip banner
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.68), glassMat);
    windshield.position.set(0, 0.74, -0.57);
    windshield.rotation.x = -0.82;
    this.bodyGroup.add(windshield);

    const sunStrip = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.09, 0.02), darkMetalMat);
    sunStrip.position.set(0, 0.94, -0.37);
    sunStrip.rotation.x = -0.82;
    this.bodyGroup.add(sunStrip);

    // Transparent fastback rear glass over the V8 engine bay
    const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 1.18), glassMat);
    rearGlass.position.set(0, 0.74, 1.14);
    rearGlass.rotation.x = 1.14;
    this.bodyGroup.add(rearGlass);

    // Roof air scoop, shark fin & telemetry pitot mast
    const roofScoop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.46), this.paintMat);
    roofScoop.position.set(0, 1.05, -0.04);
    const roofScoopMouth = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.04), grilleMat);
    roofScoopMouth.position.set(0, 1.05, -0.27);
    const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 4), carbonMat);
    sharkFin.position.set(0, 1.07, 0.52);
    sharkFin.rotation.x = -0.35;
    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6), chromeMat);
    pitot.position.set(0.28, 1.09, -0.2);
    this.bodyGroup.add(roofScoop, roofScoopMouth, sharkFin, pitot);

    // Windshield wipers sitting cleanly on lower windshield
    for (const wx of [-0.26, 0.22]) {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.022, 0.025), darkMetalMat);
      wiper.position.set(wx, 0.52, -0.8);
      wiper.rotation.y = 0.2;
      this.bodyGroup.add(wiper);
    }

    // Full Interior Cockpit (now 100% VISIBLE through the clear tinted glass!)
    const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 1.24), interiorMat);
    cockpitFloor.position.set(0, 0.22, -0.02);
    this.bodyGroup.add(cockpitFloor);

    for (const side of [-1, 1]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.44), interiorMat);
      seatBase.position.set(side * 0.34, 0.3, 0.08);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.1), interiorMat);
      seatBack.position.set(side * 0.34, 0.58, 0.28);
      seatBack.rotation.x = -0.2;
      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), interiorMat);
      headrest.position.set(side * 0.34, 0.84, 0.34);
      this.bodyGroup.add(seatBase, seatBack, headrest);

      // Colored 4-point racing harness straps
      for (const ho of [-0.09, 0.09]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.03), this.accentMat);
        strap.position.set(side * 0.34 + ho, 0.62, 0.22);
        strap.rotation.x = -0.2;
        this.bodyGroup.add(strap);
      }

      // Tubular racing roll-cage bars
      const cageMain = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.68, 8),
        this.accentMat
      );
      cageMain.position.set(side * 0.58, 0.64, 0.46);
      cageMain.rotation.x = 0.18;
      const cageDiag = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.72, 6),
        this.accentMat
      );
      cageDiag.position.set(side * 0.58, 0.66, 0.8);
      cageDiag.rotation.x = -0.78;
      this.bodyGroup.add(cageMain, cageDiag);
    }
    const cageCross = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 1.18, 8),
      this.accentMat
    );
    cageCross.rotation.z = Math.PI / 2;
    cageCross.position.set(0, 0.86, 0.5);
    this.bodyGroup.add(cageCross);

    // Dashboard + Glowing Digital Telemetry Cluster + Center Console + Shifter
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 0.38), interiorMat);
    dash.position.set(0, 0.5, -0.52);
    const dashScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.14),
      new THREE.MeshBasicMaterial({ map: tex.dashMap })
    );
    dashScreen.position.set(-0.34, 0.58, -0.32);
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.82), carbonMat);
    consoleBox.position.set(0, 0.34, -0.08);
    const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), chromeMat);
    shifter.position.set(0, 0.52, -0.16);
    this.bodyGroup.add(dash, dashScreen, consoleBox, shifter);

    // Animated GT3 Steering Wheel (turns smoothly with steering input!)
    this.steeringWheelGroup.position.set(-0.34, 0.58, -0.24);
    this.steeringWheelGroup.rotation.x = -0.26;
    const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 8, 18), carbonMat);
    const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.025), darkMetalMat);
    const swTopMark = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.045, 0.03), this.accentMat);
    swTopMark.position.y = 0.14;
    this.steeringWheelGroup.add(swRim, swSpoke, swTopMark);
    this.bodyGroup.add(this.steeringWheelGroup);

    // =========================================================================
    // 3. VISIBLE MID-REAR TWIN-TURBO V8 ENGINE BAY UNDER TRANSPARENT LOUVERED GLASS
    // =========================================================================
    const engineGroup = new THREE.Group();
    engineGroup.position.set(0, 0.38, 1.15);

    const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.2, 0.72), darkMetalMat);
    engineGroup.add(engineBlock);

    for (const side of [-1, 1]) {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, 0.68), this.paintMat);
      bank.position.set(side * 0.28, 0.14, 0);
      bank.rotation.z = -side * 0.34;
      engineGroup.add(bank);

      const plenum = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.62, 10), chromeMat);
      plenum.rotation.x = Math.PI / 2;
      plenum.position.set(side * 0.14, 0.23, 0);
      engineGroup.add(plenum);

      const turbo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.032, 8, 12), chromeMat);
      turbo.position.set(side * 0.26, 0.18, 0.38);
      engineGroup.add(turbo);
    }
    const heatShield = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.3, 0.04), goldFoilMat);
    heatShield.position.set(0, 0.14, -0.4);
    engineGroup.add(heatShield);

    // Carbon diagonal X-brace + floating carbon louvers above the V8
    for (const dir of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.98, 6), carbonMat);
      brace.rotation.z = Math.PI / 2;
      brace.rotation.y = dir * 0.62;
      brace.position.set(0, 0.32, 0);
      engineGroup.add(brace);
    }
    for (let lv = 0; lv < 4; lv++) {
      const louver = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.022, 0.09), carbonMat);
      louver.position.set(0, 0.45 - lv * 0.08, -0.3 + lv * 0.22);
      louver.rotation.x = -0.35;
      engineGroup.add(louver);
    }
    this.bodyGroup.add(engineGroup);

    // =========================================================================
    // 4. FLUSH HOOD STRIPES, EXTRACTOR VENT, SIDE SKIRTS, MIRRORS & FUEL CAP
    // =========================================================================
    // Hood slopes smoothly from y=0.29 at z=-2.02 up to y=0.50 at z=-0.78 (~angle 0.165 rad)
    for (const sx of [-0.2, 0.2]) {
      const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 1.12), this.stripeMat);
      hoodStripe.position.set(sx, 0.425, -1.42);
      hoodStripe.rotation.x = 0.16;
      this.bodyGroup.add(hoodStripe);

      const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 0.94), this.stripeMat);
      roofStripe.position.set(sx, 1.018, 0.14);
      this.bodyGroup.add(roofStripe);
    }

    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.04, 0.36), carbonMat);
    hoodVent.position.set(0, 0.43, -1.38);
    hoodVent.rotation.x = 0.16;
    const hoodMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.26), grilleMat);
    hoodMesh.rotation.x = -Math.PI / 2;
    hoodMesh.position.y = 0.022;
    hoodVent.add(hoodMesh);
    this.hoodVentMesh = hoodVent;
    this.bodyGroup.add(hoodVent);

    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 1.94), carbonMat);
      skirt.position.set(side * 0.96, -0.11, 0);
      this.bodyGroup.add(skirt);

      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.26), carbonMat);
      fin.position.set(side * 1.03, -0.02, 0.72);
      this.bodyGroup.add(fin);

      const sideScoop = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.26, 0.48), carbonMat);
      sideScoop.position.set(side * 0.92, 0.22, 0.58);
      const sideGrille = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.36), grilleMat);
      sideGrille.position.set(side * 0.96, 0.22, 0.58);
      this.bodyGroup.add(sideScoop, sideGrille);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.2), darkMetalMat);
      handle.position.set(side * 0.92, 0.43, 0.12);
      this.bodyGroup.add(handle);

      // Sculpted aero wing mirror + amber LED indicator strip
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.06), carbonMat);
      stalk.position.set(side * 0.92, 0.56, -0.58);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.095, 0.16), carbonMat);
      housing.position.set(side * 1.04, 0.6, -0.56);
      const turnStrip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.02), amberLedMat);
      turnStrip.position.set(side * 1.04, 0.6, -0.645);
      this.bodyGroup.add(stalk, housing, turnStrip);

      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.14), amberLedMat);
      marker.position.set(side * 0.98, 0.12, -1.78);
      this.bodyGroup.add(marker);
    }

    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.022, 12), chromeMat);
    fuelCap.position.set(0.84, 0.515, 1.08);
    this.bodyGroup.add(fuelCap);

    // =========================================================================
    // 5. FRONT SPLITTER, TIE RODS, INTERCOOLER GRILLE, TOW HOOK & CLEAN PROJECTOR HEADLIGHTS
    // =========================================================================
    this.frontSplitterGroup.position.set(0, -0.11, -2.02);
    const splitterBlade = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.065, 0.52), carbonMat);
    this.frontSplitterGroup.add(splitterBlade);

    for (const side of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 6), chromeMat);
      rod.position.set(side * 0.44, 0.12, -0.14);
      rod.rotation.x = -0.35;
      this.frontSplitterGroup.add(rod);

      for (const cy of [0.12, 0.23]) {
        const canard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.26), carbonMat);
        canard.position.set(side * 0.96, cy, 0.12);
        canard.rotation.z = side * 0.25;
        this.frontSplitterGroup.add(canard);
      }
    }
    this.bodyGroup.add(this.frontSplitterGroup);

    // Clean proud front intake grille with silver intercooler core behind it + red tow hook
    const intercooler = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 0.05), chromeMat);
    intercooler.position.set(0, 0.06, -2.09);
    const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.22, 0.04), grilleMat);
    frontGrille.position.set(0, 0.06, -2.125);
    const towHook = new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.018, 6, 14),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.6 })
    );
    towHook.rotation.x = Math.PI / 2;
    towHook.position.set(0.48, -0.04, -2.24);
    const frontEmblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), chromeMat);
    frontEmblem.scale.set(1.4, 0.7, 0.4);
    frontEmblem.position.set(0, 0.25, -2.12);
    this.bodyGroup.add(intercooler, frontGrille, towHook, frontEmblem);

    // Clean, unclipped recessed projector headlight housings + dual lenses + L-shaped LED DRLs
    for (const side of [-1, 1]) {
      const hlGroup = new THREE.Group();
      hlGroup.position.set(side * 0.65, 0.24, -2.08);
      hlGroup.rotation.y = side * -0.14;

      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.15, 0.14), darkMetalMat);
      hlGroup.add(housing);

      for (const lx of [-0.11, 0.11]) {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), this.headlightMat);
        lens.scale.set(1, 0.85, 0.55);
        lens.position.set(lx, 0.015, -0.065);
        hlGroup.add(lens);
      }

      const drlH = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.028, 0.04), this.drlMat);
      drlH.position.set(0, -0.065, -0.065);
      const drlV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.12, 0.04), this.drlMat);
      drlV.position.set(side * 0.215, 0, -0.065);
      hlGroup.add(drlH, drlV);

      this.bodyGroup.add(hlGroup);
    }

    // =========================================================================
    // 6. REAR DIFFUSER, 3D OLED TAIL BLADES, HRZN-01 LICENSE PLATE & ACTIVE GT3 WING
    // =========================================================================
    const rearFascia = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.28, 0.06), grilleMat);
    rearFascia.position.set(0, 0.3, 2.1);
    this.bodyGroup.add(rearFascia);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.22, 0.4), carbonMat);
    diffuser.position.set(0, -0.06, 2.0);
    this.bodyGroup.add(diffuser);

    for (const fx of [-0.74, -0.46, -0.18, 0.18, 0.46, 0.74]) {
      const strake = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.22, 0.42), carbonMat);
      strake.position.set(fx, -0.07, 2.04);
      this.bodyGroup.add(strake);
    }

    // Center F1-style rain/brake strobe lamp in diffuser
    const f1Lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.06), this.f1RainLightMat);
    f1Lamp.position.set(0, -0.05, 2.22);
    this.bodyGroup.add(f1Lamp);

    // Full-width glowing 3D OLED tail blade + triple stacked outer brake blades
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.05, 0.06), this.brakeLightMat);
    tailBar.position.set(0, 0.37, 2.135);
    this.bodyGroup.add(tailBar);

    for (const side of [-1, 1]) {
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.07), this.brakeLightMat);
        blade.position.set(side * (0.55 + b * 0.14), 0.34, 2.135);
        this.bodyGroup.add(blade);
      }

      const revLight = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.055, 0.07),
        this.reverseLightMat
      );
      revLight.position.set(side * 0.36, 0.24, 2.14);
      this.bodyGroup.add(revLight);
    }

    // Crisp custom motorsport license plate ("HRZN-01") cleanly proud of rear fascia!
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.19, 0.03),
      new THREE.MeshStandardMaterial({ map: tex.plateMap, roughness: 0.35 })
    );
    plate.position.set(0, 0.16, 2.155);
    this.bodyGroup.add(plate);

    // Active Aero GT3 Rear Wing with swan-neck struts & louvered endplates
    this.wingAssembly.position.set(0, 0.52, 1.9);

    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.22), darkMetalMat);
      strut.position.set(side * 0.56, 0.14, -0.04);
      strut.rotation.x = -0.14;
      this.wingAssembly.add(strut);

      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, 0.24), chromeMat);
      clasp.position.set(side * 0.56, 0.37, 0.02);
      this.wingAssembly.add(clasp);
    }

    this.activeWingBladeGroup.position.set(0, 0.34, 0.02);
    const wingMain = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.055, 0.36), carbonMat);
    wingMain.castShadow = true;
    const gurneyFlap = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.045, 0.03), this.accentMat);
    gurneyFlap.position.set(0, 0.035, 0.17);
    this.activeWingBladeGroup.add(wingMain, gurneyFlap);

    for (const side of [-1, 1]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.48), this.paintMat);
      endplate.position.set(side * 1.02, 0, 0);
      const endTrim = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.04, 0.46), this.stripeMat);
      endTrim.position.set(side * 1.02, -0.1, 0);
      this.activeWingBladeGroup.add(endplate, endTrim);
    }
    this.wingAssembly.add(this.activeWingBladeGroup);
    this.bodyGroup.add(this.wingAssembly);

    // Quad burnt-titanium exhaust tips with dark hollow bores & dual-layer boost flames
    const outerFlameMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
    });
    const innerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.96,
    });

    for (const sx of [-0.58, -0.36, 0.36, 0.58]) {
      const outerPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.065, 0.26, 12),
        titaniumTipMat
      );
      outerPipe.rotation.x = Math.PI / 2;
      outerPipe.position.set(sx, -0.06, 2.16);
      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.06, 10), interiorMat);
      bore.rotation.x = Math.PI / 2;
      bore.position.set(sx, -0.06, 2.28);
      this.bodyGroup.add(outerPipe, bore);
    }

    for (const sx of [-0.47, 0.47]) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.15, 9), outerFlameMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(sx, -0.06, 2.72);
      flame.visible = false;
      this.bodyGroup.add(flame);
      this.boostFlames.push(flame);

      const core = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.6, 8), innerFlameMat);
      core.rotation.x = Math.PI / 2;
      core.position.set(sx, -0.06, 2.48);
      core.visible = false;
      this.bodyGroup.add(core);
      this.boostInnerFlames.push(core);
    }

    // =========================================================================
    // 7. HEADLIGHT BEAMS & NIGHT UNDERGLOW
    // =========================================================================
    this.headSpotL = this.createHeadlight(-0.65);
    this.headSpotR = this.createHeadlight(0.65);

    this.underglowLight = new THREE.PointLight(livery.underglow, 0, 9.5, 1.8);
    this.underglowLight.position.set(0, -0.18, 0);
    this.bodyGroup.add(this.underglowLight);

    // =========================================================================
    // 8. DOUBLE-WISHBONE SUSPENSION, HOLLOW DEEP-DISH 10-SPOKE WHEELS & DRILLED BRAKES
    // =========================================================================
    const tireTreadMat = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      bumpMap: tex.tireTreadBump,
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.04,
    });
    const tireSideMat = new THREE.MeshStandardMaterial({
      map: tex.tireSidewallMap,
      roughness: 0.85,
      metalness: 0.05,
    });
    const forgedAlloyMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.16,
      metalness: 0.9,
      side: THREE.DoubleSide,
    });

    const wheelCoords: Array<[number, number, number, number]> = [
      [-0.98, -0.32, -1.35, -1],
      [0.98, -0.32, -1.35, 1],
      [-1.0, -0.32, 1.35, -1],
      [1.0, -0.32, 1.35, 1],
    ];

    // Ring geometry for crisp tire sidewalls so the wheel center stays 100% HOLLOW & OPEN!
    const sidewallRingGeo = new THREE.RingGeometry(0.268, 0.4, 24);
    const lipRingGeo = new THREE.TorusGeometry(0.27, 0.02, 8, 24);
    lipRingGeo.rotateY(Math.PI / 2);

    for (const [wx, wy, wz, side] of wheelCoords) {
      // Visible suspension A-arm & colored coilover spring
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.14), darkMetalMat);
      arm.position.set(side * 0.7, -0.24, wz);
      this.bodyGroup.add(arm);
      this.suspensionArms.push(arm);

      const spring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.34, 8),
        this.accentMat
      );
      spring.position.set(side * 0.76, -0.12, wz);
      spring.rotation.z = side * 0.24;
      this.bodyGroup.add(spring);
      this.coilSprings.push(spring);

      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);

      // 6-Piston Painted Brake Caliper clearly visible right behind the open 10-spoke wheel face!
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.13), this.accentMat);
      caliper.position.set(side * 0.02, 0.07, 0.14);
      const caliperPlate = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.055, 0.05), chromeMat);
      caliperPlate.position.set(side * 0.02, 0.07, 0.14);
      pivot.add(caliper, caliperPlate);

      const spinGroup = new THREE.Group();

      // Open-ended tire tread band + hollow sidewall rings (so wheel face is NEVER occluded!)
      const tireBandGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.34, 24, 1, true);
      tireBandGeo.rotateZ(Math.PI / 2);
      const tireBand = new THREE.Mesh(tireBandGeo, tireTreadMat);
      tireBand.castShadow = true;
      spinGroup.add(tireBand);

      const outerSidewall = new THREE.Mesh(sidewallRingGeo, tireSideMat);
      outerSidewall.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
      outerSidewall.position.x = side * 0.17;
      spinGroup.add(outerSidewall);

      const innerSidewall = new THREE.Mesh(sidewallRingGeo, tireTreadMat);
      innerSidewall.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;
      innerSidewall.position.x = -side * 0.17;
      spinGroup.add(innerSidewall);

      // Open-ended deep-dish polished alloy barrel + gleaming outer lip ring
      const barrelGeo = new THREE.CylinderGeometry(0.268, 0.268, 0.33, 22, 1, true);
      barrelGeo.rotateZ(Math.PI / 2);
      const barrel = new THREE.Mesh(barrelGeo, forgedAlloyMat);
      spinGroup.add(barrel);

      const outerLip = new THREE.Mesh(lipRingGeo, chromeMat);
      outerLip.position.x = side * 0.16;
      spinGroup.add(outerLip);

      // Recessed inner backplate behind the brake rotor
      const innerBack = new THREE.Mesh(new THREE.CircleGeometry(0.25, 16), darkMetalMat);
      innerBack.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
      innerBack.position.x = -side * 0.1;
      spinGroup.add(innerBack);

      // Cross-drilled metallic brake rotor (clearly visible behind the 10 spokes & glows hot orange!)
      const rotorGeo = new THREE.CylinderGeometry(0.215, 0.215, 0.032, 20);
      rotorGeo.rotateZ(Math.PI / 2);
      const rotor = new THREE.Mesh(rotorGeo, this.rotorGlowMat);
      rotor.position.x = side * 0.0;
      spinGroup.add(rotor);

      // Crisp Split-5 (10-Spoke) Concave Forged Alloy Spokes clearly visible in front of the rotor & caliper!
      for (let pair = 0; pair < 5; pair++) {
        const baseA = (pair / 5) * Math.PI * 2;
        for (const spread of [-0.16, 0.16]) {
          const a = baseA + spread;
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.23, 0.028), forgedAlloyMat);
          spoke.position.set(side * 0.135, Math.cos(a) * 0.135, Math.sin(a) * 0.135);
          spoke.rotation.x = a;
          spinGroup.add(spoke);
        }
      }

      // Center hub ring + anodized center-lock hex nut
      const hubBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 0.07, 12),
        forgedAlloyMat
      );
      hubBase.rotation.z = Math.PI / 2;
      hubBase.position.x = side * 0.125;
      const centerLock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.056, 0.055, 6),
        this.accentMat
      );
      centerLock.rotation.z = Math.PI / 2;
      centerLock.position.x = side * 0.165;
      spinGroup.add(hubBase, centerLock);

      pivot.add(spinGroup);
      this.group.add(pivot);

      this.wheelPivots.push(pivot);
      this.wheelSpinGroups.push(spinGroup);
    }

    // Batch static car sub-meshes per material to dramatically cut draw calls while preserving every animated sub-part
    const animatedExclusions = new Set<THREE.Object3D>([
      this.hoodVentMesh,
      ...this.suspensionArms,
      ...this.coilSprings,
      ...this.boostFlames,
      ...this.boostInnerFlames,
    ]);
    mergeStaticMeshesInGroup(this.bodyGroup, animatedExclusions);
    mergeStaticMeshesInGroup(this.wingAssembly, animatedExclusions);
    mergeStaticMeshesInGroup(this.activeWingBladeGroup, animatedExclusions);
    mergeStaticMeshesInGroup(this.frontSplitterGroup, animatedExclusions);
    mergeStaticMeshesInGroup(this.steeringWheelGroup, animatedExclusions);
    for (const spinGroup of this.wheelSpinGroups) {
      mergeStaticMeshesInGroup(spinGroup, animatedExclusions);
    }
  }

  getActiveWingPitch(): number {
    return this.activeWingPitch;
  }

  getBrakeHeat(): number {
    return this.brakeHeat;
  }

  getLightingState(): {
    headSpotIntensity: number;
    underglowIntensity: number;
    headlightEmissive: number;
    drlEmissive: number;
  } {
    return {
      headSpotIntensity: this.headSpotL.intensity,
      underglowIntensity: this.underglowLight.intensity,
      headlightEmissive: this.headlightMat.emissiveIntensity,
      drlEmissive: this.drlMat.emissiveIntensity,
    };
  }

  cyclePaint(): string {
    this.liveryIdx = (this.liveryIdx + 1) % LIVERIES.length;
    const liv = LIVERIES[this.liveryIdx];
    this.baseBodyColor.setHex(liv.body);
    this.paintMat.color.copy(this.baseBodyColor);
    this.stripeMat.color.setHex(liv.stripe);
    this.accentMat.color.setHex(liv.caliper);
    this.underglowLight.color.setHex(liv.underglow);
    return liv.name;
  }

  private createHeadlight(offsetX: number): THREE.SpotLight {
    const light = new THREE.SpotLight(0xfff4d9, 0, 95, Math.PI / 3.4, 0.85, 1.0);
    light.position.set(offsetX, 0.36, -2.14);
    const target = new THREE.Object3D();
    target.position.set(offsetX * 1.15, -0.3, -36);
    this.bodyGroup.add(target);
    light.target = target;
    this.bodyGroup.add(light);
    return light;
  }

  sync(
    physics: CarPhysics,
    nightFactor: number,
    time: number,
    rainLightFactor = 0,
    dt = 1 / 60
  ): void {
    this.group.position.copy(physics.position);
    this.group.quaternion.copy(physics.quaternion);
    const safeDt = Math.max(0, dt);

    // 1. Articulated Wheels + Live Double-Wishbone Suspension & Coilover Compression
    for (let i = 0; i < 4; i++) {
      const w = physics.wheels[i];
      const pivot = this.wheelPivots[i];
      const spin = this.wheelSpinGroups[i];
      const side = i % 2 === 0 ? -1 : 1;

      pivot.position.y = -0.44 + w.compression * 0.28;
      pivot.rotation.y = w.isFront ? physics.steerAngle : 0;
      spin.rotation.x = -physics.wheelSpin;

      this.suspensionArms[i].rotation.z = side * (0.18 - w.compression * 0.34);
      this.coilSprings[i].scale.y = 1.15 - w.compression * 0.38;
    }

    // 2. Animated Cockpit Steering Wheel
    this.steeringWheelGroup.rotation.z = physics.steerAngle * 2.4;

    // 3. Active Aero GT3 Wing (frame-rate independent air brake under braking, low drag on boost)
    const targetWingPitch =
      physics.isBraking && physics.speedKmh > 45 ? 0.46 : physics.isBoosting ? 0.03 : 0.14;
    const wingLerp = safeDt > 0 ? 1 - Math.exp(-10.5 * safeDt) : 0;
    this.activeWingPitch += (targetWingPitch - this.activeWingPitch) * wingLerp;
    this.activeWingBladeGroup.rotation.x = this.activeWingPitch;

    // 4. Brake Rotor Thermal Glow (frame-rate independent heating/cooling)
    const heating = physics.isBraking && physics.speedKmh > 40;
    const heatDelta = (heating ? 2.7 : -0.9) * safeDt;
    this.brakeHeat = Math.max(0, Math.min(1, this.brakeHeat + heatDelta));
    this.rotorGlowMat.emissiveIntensity = this.brakeHeat * 2.4;

    // 5. Brake, Reverse & F1 Center Rain/Brake Strobe
    this.brakeLightMat.emissiveIntensity = physics.isBraking ? 3.6 : 0.8 + nightFactor * 0.55;
    const brakeStrobe = physics.isBraking && Math.sin(time * 28) > 0;
    const rainStrobe = rainLightFactor > 0.25 && Math.sin(time * 10) > 0;
    this.f1RainLightMat.emissiveIntensity = brakeStrobe
      ? 3.5
      : rainStrobe
        ? 2.2 * rainLightFactor
        : nightFactor * 0.4;
    this.reverseLightMat.emissiveIntensity = physics.gear === 'R' ? 3.0 : 0;

    // 6. Progressive Visual Damage
    const dmg = physics.damage / 100;
    this.paintMat.color.copy(this.baseBodyColor).lerp(this.scorchedColor, dmg * 0.52);
    this.paintMat.roughness = 0.16 + dmg * 0.62;
    this.paintMat.clearcoat = Math.max(0.08, 1.0 - dmg * 0.85);
    this.paintMat.metalness = Math.max(0.12, 0.55 - dmg * 0.38);

    const bend = Math.max(0, (dmg - 0.22) / 0.78);
    this.wingAssembly.rotation.z = bend * 0.18;
    this.wingAssembly.rotation.x = -bend * 0.1;
    this.frontSplitterGroup.rotation.z = -bend * 0.14;
    this.frontSplitterGroup.position.y = -0.11 - bend * 0.06;
    this.hoodVentMesh.rotation.x = 0.16 + bend * 0.3;
    this.hoodVentMesh.position.y = 0.43 + bend * 0.09;

    // 7. Auto Headlights & Underglow (decouple daytime low-visibility lens/DRL glow from night ground beams & neon underglow)
    const lensGlow = Math.min(1, Math.max(nightFactor, rainLightFactor * 0.75));
    const nightBeam = nightFactor > 0.22 ? ((nightFactor - 0.22) / 0.78) * 26 : 0;
    const stormMistBeam = rainLightFactor > 0.88 ? ((rainLightFactor - 0.88) / 0.12) * 2.2 : 0;
    const beamPower = Math.max(nightBeam, stormMistBeam);
    const rightFlicker = dmg > 0.55 && Math.sin(time * 34) > 0.35 ? 0.15 : 1;
    this.headSpotL.intensity = physics.isWrecked ? 0 : beamPower;
    this.headSpotR.intensity = physics.isWrecked ? 0 : beamPower * rightFlicker;
    this.headlightMat.emissiveIntensity = physics.isWrecked ? 0.1 : 1.2 + lensGlow * 2.4;
    this.drlMat.emissiveIntensity = physics.isWrecked ? 0.15 : 1.6 + lensGlow * 1.5;
    this.underglowLight.intensity = physics.isWrecked
      ? 0
      : nightFactor > 0.25
        ? ((nightFactor - 0.25) / 0.75) * 3.0 + (physics.isBoosting ? 2.0 : 0)
        : physics.isBoosting
          ? 2.2
          : 0;

    // 8. Multi-layered Boost Exhaust Flames
    for (let i = 0; i < this.boostFlames.length; i++) {
      const outer = this.boostFlames[i];
      const inner = this.boostInnerFlames[i];
      outer.visible = physics.isBoosting;
      inner.visible = physics.isBoosting;
      if (physics.isBoosting) {
        const flicker = 0.78 + Math.sin(time * 52 + i * 2.1) * 0.38;
        outer.scale.set(1, flicker, 1);
        inner.scale.set(1, flicker * 0.85, 1);
      }
    }
  }
}
