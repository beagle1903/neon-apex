import * as THREE from 'three';
import type { VehicleId, VehicleSpec } from './vehicleSpecs';
import { type VehicleMaterialPalette, mergeStaticMeshesInGroup } from './vehicleMaterials';

export interface VehicleRig {
  id: VehicleId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelPivots: THREE.Group[];
  wheelSpinGroups: THREE.Group[];
  suspensionArms: THREE.Mesh[];
  coilSprings: THREE.Mesh[];
  boostFlames: THREE.Mesh[];
  boostInnerFlames: THREE.Mesh[];
  headSpotL: THREE.SpotLight;
  headSpotR: THREE.SpotLight;
  underglowLight: THREE.PointLight;
  steeringWheelGroup: THREE.Group | null;
  wingAssembly: THREE.Group | null;
  activeWingBladeGroup: THREE.Group | null;
  frontSplitterGroup: THREE.Group | null;
  frontSplitterRestY: number;
  hoodVentMesh: THREE.Mesh | null;
  hoodVentRestY: number;
  hoodVentRestRotX: number;
  rearDamageGroup: THREE.Group | null;
  rearDamageRestY: number;
}

function createHeadlightSpot(
  parent: THREE.Group,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
  targetY = -0.3
): THREE.SpotLight {
  const light = new THREE.SpotLight(0xfff4d9, 0, 95, Math.PI / 3.4, 0.85, 1.0);
  light.position.set(offsetX, offsetY, offsetZ);
  const target = new THREE.Object3D();
  target.position.set(offsetX * 1.15, targetY, offsetZ - 34);
  parent.add(target);
  light.target = target;
  parent.add(light);
  return light;
}

interface WheelStyleOptions {
  radius: number;
  width: number;
  rimRatio: number;
  spokeCount: number;
  splitSpokes: boolean;
  showCalipers: boolean;
  suspensionY: number;
  armLength: number;
  springHeight: number;
}

function buildWheelsAndSuspension(
  root: THREE.Group,
  bodyGroup: THREE.Group,
  spec: VehicleSpec,
  mats: VehicleMaterialPalette,
  opts: WheelStyleOptions,
  frontTrackOverride?: number,
  rearTrackOverride?: number
): {
  wheelPivots: THREE.Group[];
  wheelSpinGroups: THREE.Group[];
  suspensionArms: THREE.Mesh[];
  coilSprings: THREE.Mesh[];
} {
  const wheelPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];
  const suspensionArms: THREE.Mesh[] = [];
  const coilSprings: THREE.Mesh[] = [];

  const r = opts.radius;
  const w = opts.width;
  const rimR = r * opts.rimRatio;
  const halfW = w * 0.5;
  const frontX = frontTrackOverride ?? spec.wheelTrackHalf;
  const rearX = rearTrackOverride ?? spec.wheelTrackHalf;
  const restComp = Math.min(1, 0.3 / spec.suspensionTravel);
  const initialWheelY = spec.wheelBaseY + restComp * spec.wheelTravelY;

  const wheelCoords: Array<[number, number, number, number]> = [
    [-frontX, initialWheelY, spec.frontAxleZ, -1],
    [frontX, initialWheelY, spec.frontAxleZ, 1],
    [-rearX, initialWheelY, spec.rearAxleZ, -1],
    [rearX, initialWheelY, spec.rearAxleZ, 1],
  ];

  const sidewallRingGeo = new THREE.RingGeometry(rimR, r, 24);
  const lipRingGeo = new THREE.TorusGeometry(rimR, r * 0.048, 8, 24);
  lipRingGeo.rotateY(Math.PI / 2);

  for (const [wx, wy, wz, side] of wheelCoords) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(opts.armLength, 0.055, 0.15),
      mats.darkMetalMat
    );
    arm.position.set(side * (Math.abs(wx) - opts.armLength * 0.62), opts.suspensionY, wz);
    bodyGroup.add(arm);
    suspensionArms.push(arm);

    const spring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, opts.springHeight, 8),
      mats.accentMat
    );
    spring.position.set(
      side * (Math.abs(wx) - opts.armLength * 0.48),
      opts.suspensionY + opts.springHeight * 0.36,
      wz
    );
    spring.rotation.z = side * 0.22;
    bodyGroup.add(spring);
    coilSprings.push(spring);

    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);

    if (opts.showCalipers) {
      const caliper = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, r * 0.54, r * 0.32),
        mats.accentMat
      );
      caliper.position.set(side * 0.02, r * 0.17, r * 0.34);
      const caliperPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.095, r * 0.14, r * 0.12),
        mats.chromeMat
      );
      caliperPlate.position.set(side * 0.02, r * 0.17, r * 0.34);
      pivot.add(caliper, caliperPlate);
    }

    const spinGroup = new THREE.Group();

    const tireBandGeo = new THREE.CylinderGeometry(r, r, w, 24, 1, true);
    tireBandGeo.rotateZ(Math.PI / 2);
    const tireBand = new THREE.Mesh(tireBandGeo, mats.tireTreadMat);
    tireBand.castShadow = true;
    spinGroup.add(tireBand);

    const outerSidewall = new THREE.Mesh(sidewallRingGeo, mats.tireSideMat);
    outerSidewall.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    outerSidewall.position.x = side * halfW;
    spinGroup.add(outerSidewall);

    const innerSidewall = new THREE.Mesh(sidewallRingGeo, mats.tireTreadMat);
    innerSidewall.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;
    innerSidewall.position.x = -side * halfW;
    spinGroup.add(innerSidewall);

    const barrelGeo = new THREE.CylinderGeometry(rimR, rimR, w * 0.97, 22, 1, true);
    barrelGeo.rotateZ(Math.PI / 2);
    const barrel = new THREE.Mesh(barrelGeo, mats.forgedAlloyMat);
    spinGroup.add(barrel);

    const outerLip = new THREE.Mesh(lipRingGeo, mats.chromeMat);
    outerLip.position.x = side * (halfW - 0.012);
    spinGroup.add(outerLip);

    const innerBack = new THREE.Mesh(new THREE.CircleGeometry(rimR * 0.93, 16), mats.darkMetalMat);
    innerBack.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    innerBack.position.x = -side * (halfW * 0.58);
    spinGroup.add(innerBack);

    const rotorGeo = new THREE.CylinderGeometry(rimR * 0.8, rimR * 0.8, 0.032, 20);
    rotorGeo.rotateZ(Math.PI / 2);
    const rotor = new THREE.Mesh(rotorGeo, mats.rotorGlowMat);
    spinGroup.add(rotor);

    const spokeLen = rimR * 0.86;
    const spokeDist = rimR * 0.5;
    if (opts.splitSpokes) {
      for (let pair = 0; pair < opts.spokeCount; pair++) {
        const baseA = (pair / opts.spokeCount) * Math.PI * 2;
        for (const spread of [-0.16, 0.16]) {
          const a = baseA + spread;
          const spoke = new THREE.Mesh(
            new THREE.BoxGeometry(0.036, spokeLen, 0.028),
            mats.forgedAlloyMat
          );
          spoke.position.set(
            side * (halfW * 0.79),
            Math.cos(a) * spokeDist,
            Math.sin(a) * spokeDist
          );
          spoke.rotation.x = a;
          spinGroup.add(spoke);
        }
      }
    } else {
      for (let s = 0; s < opts.spokeCount; s++) {
        const a = (s / opts.spokeCount) * Math.PI * 2;
        const spoke = new THREE.Mesh(
          new THREE.BoxGeometry(0.044, spokeLen, 0.046),
          mats.forgedAlloyMat
        );
        spoke.position.set(side * (halfW * 0.78), Math.cos(a) * spokeDist, Math.sin(a) * spokeDist);
        spoke.rotation.x = a;
        spinGroup.add(spoke);
      }
    }

    const hubBase = new THREE.Mesh(
      new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.28, 0.07, 12),
      mats.forgedAlloyMat
    );
    hubBase.rotation.z = Math.PI / 2;
    hubBase.position.x = side * (halfW * 0.74);

    const centerLock = new THREE.Mesh(
      new THREE.CylinderGeometry(rimR * 0.18, rimR * 0.21, 0.055, 6),
      mats.accentMat
    );
    centerLock.rotation.z = Math.PI / 2;
    centerLock.position.x = side * (halfW * 0.96);
    spinGroup.add(hubBase, centerLock);

    pivot.add(spinGroup);
    root.add(pivot);
    wheelPivots.push(pivot);
    wheelSpinGroups.push(spinGroup);
  }

  return { wheelPivots, wheelSpinGroups, suspensionArms, coilSprings };
}

function addBoostFlames(
  bodyGroup: THREE.Group,
  mats: VehicleMaterialPalette,
  positions: Array<[number, number, number]>,
  scale = 1
): { boostFlames: THREE.Mesh[]; boostInnerFlames: THREE.Mesh[] } {
  const boostFlames: THREE.Mesh[] = [];
  const boostInnerFlames: THREE.Mesh[] = [];
  for (const [fx, fy, fz] of positions) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.14 * scale, 1.15 * scale, 9),
      mats.outerFlameMat
    );
    flame.rotation.x = Math.PI / 2;
    flame.position.set(fx, fy, fz + 0.56 * scale);
    flame.visible = false;
    bodyGroup.add(flame);
    boostFlames.push(flame);

    const core = new THREE.Mesh(
      new THREE.ConeGeometry(0.07 * scale, 0.6 * scale, 8),
      mats.innerFlameMat
    );
    core.rotation.x = Math.PI / 2;
    core.position.set(fx, fy, fz + 0.32 * scale);
    core.visible = false;
    bodyGroup.add(core);
    boostInnerFlames.push(core);
  }
  return { boostFlames, boostInnerFlames };
}

// ============================================================================
// 1. SPORTS COUPE (Streamlined, clean GT silhouette with reduced micro-clutter)
// ============================================================================
function buildSportsRig(
  spec: VehicleSpec,
  mats: VehicleMaterialPalette,
  underglowColor: number
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const wingAssembly = new THREE.Group();
  const activeWingBladeGroup = new THREE.Group();
  const frontSplitterGroup = new THREE.Group();

  // Lower streamlined coupe chassis tub
  const lowerShape = new THREE.Shape();
  lowerShape.moveTo(-2.06, -0.05);
  lowerShape.lineTo(-2.04, 0.24);
  lowerShape.quadraticCurveTo(-1.5, 0.42, -0.78, 0.47);
  lowerShape.lineTo(0.68, 0.47);
  lowerShape.lineTo(0.84, 0.34);
  lowerShape.lineTo(1.56, 0.34);
  lowerShape.lineTo(1.72, 0.47);
  lowerShape.lineTo(2.04, 0.46);
  lowerShape.lineTo(2.06, 0.12);
  lowerShape.lineTo(1.9, -0.1);
  lowerShape.lineTo(-1.9, -0.1);
  lowerShape.closePath();

  const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
    depth: 1.66,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  lowerGeo.translate(0, 0, -0.83);
  lowerGeo.rotateY(-Math.PI / 2);

  const lowerBody = new THREE.Mesh(lowerGeo, mats.paintMat);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyGroup.add(lowerBody);

  // Clean smooth side panels & rear deck
  for (const side of [-1, 1]) {
    const doorUpper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 2.58), mats.paintMat);
    doorUpper.position.set(side * 0.83, 0.38, 0.56);
    doorUpper.castShadow = true;
    bodyGroup.add(doorUpper);
  }

  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 1.38), mats.paintMat);
  rearDeck.position.set(0, 0.44, 1.34);
  rearDeck.castShadow = true;
  bodyGroup.add(rearDeck);

  // Clean fender flares
  const fenderShape = new THREE.Shape();
  fenderShape.moveTo(-0.56, -0.08);
  fenderShape.quadraticCurveTo(-0.46, 0.38, 0.0, 0.43);
  fenderShape.quadraticCurveTo(0.46, 0.38, 0.56, -0.08);
  fenderShape.closePath();

  const fenderGeo = new THREE.ExtrudeGeometry(fenderShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.025,
    bevelSegments: 2,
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
    const haunch = new THREE.Mesh(fenderGeo, mats.paintMat);
    haunch.position.set(hx, 0.02, hz);
    haunch.scale.set(1, scaleY, scaleZ);
    haunch.castShadow = true;
    bodyGroup.add(haunch);
  }

  // Sleek streamlined tinted greenhouse (no cluttered micro-interior or exposed engine bay)
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-0.82, 0.46);
  cabinShape.lineTo(-0.34, 0.98);
  cabinShape.lineTo(0.58, 0.98);
  cabinShape.lineTo(1.56, 0.5);
  cabinShape.closePath();

  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: 1.36,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  cabinGeo.translate(0, 0, -0.68);
  cabinGeo.rotateY(-Math.PI / 2);
  const cabinCore = new THREE.Mesh(cabinGeo, mats.privacyGlassMat);
  cabinCore.castShadow = true;
  bodyGroup.add(cabinCore);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.055, 0.94), mats.paintMat);
  roofCap.position.set(0, 0.985, 0.12);
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);

  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.64, 0.07), mats.paintMat);
    aPillar.position.set(side * 0.7, 0.74, -0.55);
    aPillar.rotation.x = 0.78;
    aPillar.rotation.z = side * 0.12;
    bodyGroup.add(aPillar);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 1.9), mats.darkMetalMat);
    skirt.position.set(side * 0.95, -0.11, 0);
    bodyGroup.add(skirt);

    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.05), mats.darkMetalMat);
    stalk.position.set(side * 0.9, 0.56, -0.56);
    const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.085, 0.14), mats.paintMat);
    mirrorHousing.position.set(side * 1.01, 0.59, -0.54);
    bodyGroup.add(stalk, mirrorHousing);
  }

  // Twin livery stripes across hood and roof (sloped down toward -Z nose)
  for (const sx of [-0.2, 0.2]) {
    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 1.06), mats.stripeMat);
    hoodStripe.position.set(sx, 0.435, -1.4);
    hoodStripe.rotation.x = -0.15;
    bodyGroup.add(hoodStripe);

    const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 0.9), mats.stripeMat);
    roofStripe.position.set(sx, 1.018, 0.12);
    bodyGroup.add(roofStripe);
  }

  // Clean front lip splitter, intake grille & headlights
  frontSplitterGroup.position.set(0, -0.11, -2.02);
  frontSplitterGroup.add(
    new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.06, 0.42), mats.darkMetalMat)
  );
  bodyGroup.add(frontSplitterGroup);

  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.2, 0.04), mats.grilleMat);
  frontGrille.position.set(0, 0.06, -2.11);
  bodyGroup.add(frontGrille);

  for (const side of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(side * 0.65, 0.24, -2.07);
    hlGroup.rotation.y = side * -0.14;
    hlGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.13, 0.12), mats.darkMetalMat));

    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.065, 0.04), mats.headlightMat);
    lens.position.set(0, 0.015, -0.055);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.026, 0.04), mats.drlMat);
    drl.position.set(0, -0.045, -0.055);
    hlGroup.add(lens, drl);
    bodyGroup.add(hlGroup);
  }

  // Clean rear fascia, full-width LED tail bar, dual exhausts & active rear wing
  const rearFascia = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.24, 0.06), mats.darkMetalMat);
  rearFascia.position.set(0, 0.3, 2.1);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.18, 0.32), mats.darkMetalMat);
  diffuser.position.set(0, -0.06, 1.98);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.085, 0.06), mats.brakeLightMat);
  tailBar.position.set(0, 0.35, 2.135);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.18, 0.03), mats.plateMat);
  plate.position.set(0, 0.15, 2.15);
  bodyGroup.add(rearFascia, diffuser, tailBar, plate);

  for (const side of [-1, 1]) {
    const revLight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.06), mats.reverseLightMat);
    revLight.position.set(side * 0.38, 0.25, 2.14);
    bodyGroup.add(revLight);
  }

  wingAssembly.position.set(0, 0.52, 1.9);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.38, 0.18), mats.darkMetalMat);
    strut.position.set(side * 0.56, 0.14, -0.03);
    strut.rotation.x = -0.14;
    wingAssembly.add(strut);
  }

  activeWingBladeGroup.position.set(0, 0.32, 0.02);
  const wingMain = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.05, 0.3), mats.darkMetalMat);
  wingMain.castShadow = true;
  activeWingBladeGroup.add(wingMain);
  for (const side of [-1, 1]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.22, 0.38), mats.paintMat);
    endplate.position.set(side * 0.98, 0, 0);
    activeWingBladeGroup.add(endplate);
  }
  wingAssembly.add(activeWingBladeGroup);
  bodyGroup.add(wingAssembly);

  for (const sx of [-0.47, 0.47]) {
    const exhaustPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.07, 0.22, 10),
      mats.chromeMat
    );
    exhaustPipe.rotation.x = Math.PI / 2;
    exhaustPipe.position.set(sx, -0.06, 2.14);
    bodyGroup.add(exhaustPipe);
  }

  const { boostFlames, boostInnerFlames } = addBoostFlames(bodyGroup, mats, [
    [-0.47, -0.06, 2.16],
    [0.47, -0.06, 2.16],
  ]);

  const headSpotL = createHeadlightSpot(bodyGroup, -0.65, 0.36, -2.14);
  const headSpotR = createHeadlightSpot(bodyGroup, 0.65, 0.36, -2.14);
  const underglowLight = new THREE.PointLight(underglowColor, 0, 9.5, 1.8);
  underglowLight.position.set(0, -0.18, 0);
  bodyGroup.add(underglowLight);

  const { wheelPivots, wheelSpinGroups, suspensionArms, coilSprings } = buildWheelsAndSuspension(
    root,
    bodyGroup,
    spec,
    mats,
    {
      radius: spec.wheelRadius,
      width: spec.wheelWidth,
      rimRatio: 0.67,
      spokeCount: 5,
      splitSpokes: false,
      showCalipers: true,
      suspensionY: -0.24,
      armLength: 0.46,
      springHeight: 0.34,
    },
    0.98,
    1.0
  );

  const animatedExclusions = new Set<THREE.Object3D>([
    ...suspensionArms,
    ...coilSprings,
    ...boostFlames,
    ...boostInnerFlames,
  ]);
  mergeStaticMeshesInGroup(bodyGroup, animatedExclusions);
  mergeStaticMeshesInGroup(wingAssembly, animatedExclusions);
  mergeStaticMeshesInGroup(activeWingBladeGroup, animatedExclusions);
  mergeStaticMeshesInGroup(frontSplitterGroup, animatedExclusions);
  for (const spinGroup of wheelSpinGroups) {
    mergeStaticMeshesInGroup(spinGroup, animatedExclusions);
  }

  return {
    id: 'sports',
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinGroups,
    suspensionArms,
    coilSprings,
    boostFlames,
    boostInnerFlames,
    headSpotL,
    headSpotR,
    underglowLight,
    steeringWheelGroup: null,
    wingAssembly,
    activeWingBladeGroup,
    frontSplitterGroup,
    frontSplitterRestY: -0.11,
    hoodVentMesh: null,
    hoodVentRestY: 0,
    hoodVentRestRotX: 0,
    rearDamageGroup: null,
    rearDamageRestY: 0,
  };
}

// ============================================================================
// 2. CURVED SUV (Sculpted organic curves with rich exterior & cabin detailing)
// ============================================================================
function buildCurvedSuvRig(
  spec: VehicleSpec,
  mats: VehicleMaterialPalette,
  underglowColor: number
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const frontBumperGroup = new THREE.Group();
  const rearSpoilerGroup = new THREE.Group();
  const steeringWheelGroup = new THREE.Group();

  // 1. Sculpted curvy lower SUV fuselage (deeply beveled smooth bezier profile)
  const suvHull = new THREE.Shape();
  suvHull.moveTo(-2.22, -0.22);
  suvHull.quadraticCurveTo(-2.34, 0.08, -2.18, 0.36); // Rounded SUV nose
  suvHull.bezierCurveTo(-1.82, 0.56, -1.22, 0.62, -0.78, 0.64); // Smooth curving hood
  suvHull.lineTo(1.74, 0.66); // Slightly rising beltline
  suvHull.quadraticCurveTo(2.18, 0.64, 2.28, 0.34); // Curved rear shoulder
  suvHull.quadraticCurveTo(2.34, 0.02, 2.16, -0.24); // Rounded rear valance
  suvHull.lineTo(1.88, -0.34);
  suvHull.lineTo(-1.92, -0.34);
  suvHull.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(suvHull, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.13,
    bevelSegments: 6,
  });
  hullGeo.translate(0, 0, -0.86);
  hullGeo.rotateY(-Math.PI / 2);

  const hullMesh = new THREE.Mesh(hullGeo, mats.paintMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // Sculpted hood power dome, recessed dual hood extractors & flush livery stripes (sloped down toward -Z nose)
  const hoodDomeShape = new THREE.Shape();
  hoodDomeShape.moveTo(-0.56, 0);
  hoodDomeShape.quadraticCurveTo(-0.46, 0.055, 0, 0.065);
  hoodDomeShape.quadraticCurveTo(0.46, 0.055, 0.56, 0);
  hoodDomeShape.closePath();
  const hoodDomeGeo = new THREE.ExtrudeGeometry(hoodDomeShape, {
    depth: 0.98,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.025,
    bevelSegments: 3,
  });
  hoodDomeGeo.translate(0, 0, -0.49);
  const hoodDome = new THREE.Mesh(hoodDomeGeo, mats.paintMat);
  hoodDome.position.set(0, 0.715, -1.42);
  hoodDome.rotation.x = -0.11;
  hoodDome.castShadow = true;
  bodyGroup.add(hoodDome);

  for (const sx of [-0.22, 0.22]) {
    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.014, 0.98), mats.stripeMat);
    hoodStripe.position.set(sx, 0.79, -1.42);
    hoodStripe.rotation.x = -0.11;
    bodyGroup.add(hoodStripe);

    // Subtle sculpted side hood heat vents
    const hoodVentFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.02, 0.32),
      mats.darkMetalMat
    );
    hoodVentFrame.position.set(sx * 2.55, 0.735, -1.3);
    hoodVentFrame.rotation.x = -0.11;
    const hoodVentGrille = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.024, 0.24), mats.grilleMat);
    hoodVentGrille.position.set(sx * 2.55, 0.739, -1.3);
    hoodVentGrille.rotation.x = -0.11;
    bodyGroup.add(hoodVentFrame, hoodVentGrille);
  }

  // 2. Detailed Framed Curved Greenhouse & Visible SUV Interior Cabin
  // Roof shell arching smoothly over the cabin from A-pillar top to D-pillar top
  const roofArchShape = new THREE.Shape();
  roofArchShape.moveTo(-0.4, 1.21);
  roofArchShape.bezierCurveTo(0.12, 1.37, 0.86, 1.37, 1.4, 1.21);
  roofArchShape.lineTo(1.32, 1.15);
  roofArchShape.bezierCurveTo(0.84, 1.28, 0.16, 1.28, -0.32, 1.15);
  roofArchShape.closePath();
  const roofArchGeo = new THREE.ExtrudeGeometry(roofArchShape, {
    depth: 1.44,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.04,
    bevelSegments: 4,
  });
  roofArchGeo.translate(0, 0, -0.72);
  roofArchGeo.rotateY(-Math.PI / 2);
  const roofArch = new THREE.Mesh(roofArchGeo, mats.paintMat);
  roofArch.castShadow = true;
  bodyGroup.add(roofArch);

  // Panoramic curved glass sunroof + dark trim surround
  const sunroofFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.032, 1.36), mats.darkMetalMat);
  sunroofFrame.position.set(0, 1.345, 0.48);
  const sunroof = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.038, 1.26), mats.privacyGlassMat);
  sunroof.position.set(0, 1.352, 0.48);
  bodyGroup.add(sunroofFrame, sunroof);

  // Framed A / B / C / D pillars & curved side windows with chrome beltline trim
  for (const side of [-1, 1]) {
    // Swept A-pillar
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.72, 0.095), mats.paintMat);
    aPillar.position.set(side * 0.74, 0.96, -0.62);
    aPillar.rotation.x = 0.72;
    aPillar.rotation.z = side * 0.18;
    bodyGroup.add(aPillar);

    // Gloss-black flush B-pillar
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.6, 0.13), mats.darkMetalMat);
    bPillar.position.set(side * 0.79, 0.98, 0.2);
    bPillar.rotation.z = side * 0.18;
    bodyGroup.add(bPillar);

    // Gloss-black C-pillar
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.56, 0.14), mats.darkMetalMat);
    cPillar.position.set(side * 0.79, 0.97, 1.04);
    cPillar.rotation.z = side * 0.18;
    bodyGroup.add(cPillar);

    // Sculpted painted D-pillar curving into rear haunch
    const dPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.7, 0.22), mats.paintMat);
    dPillar.position.set(side * 0.75, 0.95, 1.58);
    dPillar.rotation.x = -0.68;
    dPillar.rotation.z = side * 0.18;
    bodyGroup.add(dPillar);

    // Tinted front door glass, rear door glass & rear quarter glass
    const frontSideGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.5), mats.glassMat);
    frontSideGlass.position.set(side * 0.81, 0.96, -0.18);
    frontSideGlass.rotation.y = side * (Math.PI / 2);
    frontSideGlass.rotation.order = 'YXZ';
    frontSideGlass.rotation.x = -0.18;
    bodyGroup.add(frontSideGlass);

    const rearSideGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.48), mats.privacyGlassMat);
    rearSideGlass.position.set(side * 0.81, 0.96, 0.62);
    rearSideGlass.rotation.y = side * (Math.PI / 2);
    rearSideGlass.rotation.order = 'YXZ';
    rearSideGlass.rotation.x = -0.18;
    bodyGroup.add(rearSideGlass);

    const quarterGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.36), mats.privacyGlassMat);
    quarterGlass.position.set(side * 0.8, 0.94, 1.28);
    quarterGlass.rotation.y = side * (Math.PI / 2);
    quarterGlass.rotation.order = 'YXZ';
    quarterGlass.rotation.x = -0.18;
    bodyGroup.add(quarterGlass);

    // Chrome window beltline & upper arch trim
    const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.035, 2.34), mats.chromeMat);
    beltTrim.position.set(side * 0.9, 0.72, 0.36);
    const upperArchTrim = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.03, 1.66), mats.chromeMat);
    upperArchTrim.position.set(side * 0.73, 1.23, 0.48);
    bodyGroup.add(beltTrim, upperArchTrim);

    // Sculpted side mirror pods with indicator strip and lower black housing
    const mirrorStalk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.08), mats.claddingMat);
    mirrorStalk.position.set(side * 0.98, 0.78, -0.62);
    const mirrorCap = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), mats.paintMat);
    mirrorCap.scale.set(1.15, 0.76, 1.05);
    mirrorCap.position.set(side * 1.12, 0.82, -0.6);
    const mirrorBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.14), mats.claddingMat);
    mirrorBase.position.set(side * 1.11, 0.76, -0.6);
    const mirrorLed = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.022, 0.022), mats.amberLedMat);
    mirrorLed.position.set(side * 1.12, 0.82, -0.715);
    bodyGroup.add(mirrorStalk, mirrorCap, mirrorBase, mirrorLed);

    // Recessed flush chrome door handles + sculpted body-side crease molding
    for (const dz of [-0.18, 0.68]) {
      const handleRecess = new THREE.Mesh(
        new THREE.BoxGeometry(0.024, 0.075, 0.24),
        mats.claddingMat
      );
      handleRecess.position.set(side * 1.015, 0.5, dz);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.036, 0.21), mats.chromeMat);
      handle.position.set(side * 1.032, 0.5, dz);
      bodyGroup.add(handleRecess, handle);
    }

    // Side front fender chrome vent garnish behind front wheel arch
    const fenderVent = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.16, 0.14), mats.claddingMat);
    fenderVent.position.set(side * 1.02, 0.44, -0.84);
    const fenderFin = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.03, 0.16), mats.chromeMat);
    fenderFin.position.set(side * 1.025, 0.45, -0.84);
    bodyGroup.add(fenderVent, fenderFin);

    // Heavy lower door cladding + sculpted side running board / step bar with chrome edge
    const lowerDoorTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.18, 1.98),
      mats.claddingMat
    );
    lowerDoorTrim.position.set(side * 1.015, -0.14, 0.02);
    const lowerTrimAccent = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.038, 1.92),
      mats.chromeMat
    );
    lowerTrimAccent.position.set(side * 1.035, -0.06, 0.02);
    const runningBoard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 1.96), mats.claddingMat);
    runningBoard.position.set(side * 1.04, -0.35, 0.02);
    const boardChrome = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.05, 1.92), mats.chromeMat);
    boardChrome.position.set(side * 1.155, -0.35, 0.02);
    const boardStripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1.88), mats.stripeMat);
    boardStripe.position.set(side * 1.04, -0.25, 0.02);
    bodyGroup.add(lowerDoorTrim, lowerTrimAccent, runningBoard, boardChrome, boardStripe);
  }

  // Fuel filler cap recess on right rear quarter
  const fuelDoor = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.17, 0.2), mats.darkMetalMat);
  fuelDoor.position.set(1.01, 0.42, 1.24);
  bodyGroup.add(fuelDoor);

  // Curved front windshield (lightly tinted so interior is visible, matching A-pillar rake) + twin wipers
  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.72), mats.glassMat);
  frontGlass.position.set(0, 0.96, -0.62);
  frontGlass.rotation.x = 0.72;
  bodyGroup.add(frontGlass);

  const windshieldCowl = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, 0.18), mats.claddingMat);
  windshieldCowl.position.set(0, 0.72, -0.94);
  bodyGroup.add(windshieldCowl);

  for (const wx of [-0.3, 0.24]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.022, 0.026), mats.darkMetalMat);
    wiper.position.set(wx, 0.76, -0.91);
    wiper.rotation.y = 0.18;
    bodyGroup.add(wiper);
  }

  // Rear hatch glass (matching D-pillar rake so glass sits flush inside frame) + rear wiper assembly
  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.68), mats.privacyGlassMat);
  rearGlass.position.set(0, 0.96, 1.59);
  rearGlass.rotation.x = -0.68;
  const rearWiperPivot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.04, 8),
    mats.darkMetalMat
  );
  rearWiperPivot.rotation.x = Math.PI / 2;
  rearWiperPivot.position.set(0, 0.76, 1.84);
  const rearWiperBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.024, 0.024),
    mats.darkMetalMat
  );
  rearWiperBlade.position.set(0.16, 0.8, 1.83);
  rearWiperBlade.rotation.z = 0.22;
  bodyGroup.add(rearGlass, rearWiperPivot, rearWiperBlade);

  // Visible SUV Interior Cabin (floor, front seats, rear bench, dashboard, infotainment & console)
  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.08, 1.9), mats.interiorMat);
  cabinFloor.position.set(0, 0.34, 0.32);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.26, 0.42), mats.interiorMat);
  dash.position.set(0, 0.68, -0.58);
  const gaugeCluster = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.12), mats.dashMat);
  gaugeCluster.position.set(-0.38, 0.76, -0.36);
  const infotainmentScreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.18, 0.03),
    mats.darkMetalMat
  );
  infotainmentScreen.position.set(0, 0.82, -0.44);
  const infotainmentFace = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.14), mats.dashMat);
  infotainmentFace.position.set(0, 0.82, -0.42);
  const centerConsole = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.96), mats.interiorMat);
  centerConsole.position.set(0, 0.52, -0.02);
  const gearKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.14, 8), mats.chromeMat);
  gearKnob.position.set(0, 0.7, -0.22);
  bodyGroup.add(
    cabinFloor,
    dash,
    gaugeCluster,
    infotainmentScreen,
    infotainmentFace,
    centerConsole,
    gearKnob
  );

  for (const side of [-1, 1]) {
    // Front bucket seats
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.48), mats.interiorMat);
    seatBase.position.set(side * 0.38, 0.46, 0.02);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.12), mats.interiorMat);
    seatBack.position.set(side * 0.38, 0.76, 0.24);
    seatBack.rotation.x = -0.16;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.17, 0.1), mats.interiorMat);
    headrest.position.set(side * 0.38, 1.07, 0.29);
    bodyGroup.add(seatBase, seatBack, headrest);

    // Rear bench headrests
    const rearHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), mats.interiorMat);
    rearHeadrest.position.set(side * 0.42, 1.04, 1.04);
    bodyGroup.add(rearHeadrest);
  }
  const rearBench = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.46, 0.22), mats.interiorMat);
  rearBench.position.set(0, 0.72, 1.0);
  rearBench.rotation.x = -0.14;
  bodyGroup.add(rearBench);

  // Animated 3-spoke SUV steering wheel (visible through curved windshield)
  steeringWheelGroup.position.set(-0.38, 0.78, -0.28);
  steeringWheelGroup.rotation.x = -0.32;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.024, 8, 18), mats.darkMetalMat);
  const swSpokeH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.038, 0.025), mats.chromeMat);
  const swSpokeV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.025), mats.chromeMat);
  swSpokeV.position.y = -0.07;
  const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 10), mats.interiorMat);
  swHub.rotation.x = Math.PI / 2;
  steeringWheelGroup.add(swRim, swSpokeH, swSpokeV, swHub);
  bodyGroup.add(steeringWheelGroup);

  // Sleek curved brushed-aluminum roof rails + twin aero crossbars + shark fin antenna
  const railShape = new THREE.Shape();
  railShape.moveTo(-0.22, -0.09);
  railShape.quadraticCurveTo(0.45, 0.06, 1.18, -0.07);
  railShape.lineTo(1.14, -0.12);
  railShape.quadraticCurveTo(0.45, 0.0, -0.18, -0.14);
  railShape.closePath();
  const railGeo = new THREE.ExtrudeGeometry(railShape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  railGeo.translate(0, 0, -0.025);
  railGeo.rotateY(-Math.PI / 2);

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, mats.chromeMat);
    rail.position.set(side * 0.62, 1.38, 0);
    bodyGroup.add(rail);
    for (const footZ of [-0.14, 0.48, 1.08]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.09), mats.darkMetalMat);
      foot.position.set(side * 0.62, 1.3, footZ);
      bodyGroup.add(foot);
    }
  }
  // Twin aerodynamic roof rack crossbars
  for (const barZ of [0.06, 0.88]) {
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.036, 0.085), mats.darkMetalMat);
    crossbar.position.set(0, 1.4, barZ);
    const barTrim = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.016, 0.04), mats.chromeMat);
    barTrim.position.set(0, 1.42, barZ);
    bodyGroup.add(crossbar, barTrim);
  }

  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 4), mats.paintMat);
  sharkFin.position.set(0, 1.4, 1.18);
  sharkFin.rotation.x = -0.38;
  bodyGroup.add(sharkFin);

  // Sculpted curved rear roof spoiler with integrated side lips & LED 3rd brake light
  rearSpoilerGroup.position.set(0, 1.21, 1.42);
  const spoilerWing = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.068, 0.26), mats.paintMat);
  spoilerWing.rotation.x = 0.14;
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.03, 0.045), mats.brakeLightMat);
  thirdBrake.position.set(0, -0.015, 0.13);
  rearSpoilerGroup.add(spoilerWing, thirdBrake);
  for (const side of [-1, 1]) {
    const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.18), mats.darkMetalMat);
    winglet.position.set(side * 0.71, -0.05, 0.06);
    rearSpoilerGroup.add(winglet);
  }
  bodyGroup.add(rearSpoilerGroup);

  // Curved widebody wheel arch flares + wheel-well mudguards framing the 0.48m SUV wheels
  const archShape = new THREE.Shape();
  archShape.moveTo(-0.68, -0.16);
  archShape.quadraticCurveTo(-0.56, 0.48, 0, 0.56);
  archShape.quadraticCurveTo(0.56, 0.48, 0.68, -0.16);
  archShape.closePath();

  const archGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.045,
    bevelSegments: 5,
  });
  archGeo.translate(0, 0, -0.08);
  archGeo.rotateY(-Math.PI / 2);

  for (const side of [-1, 1]) {
    for (const az of [spec.frontAxleZ, spec.rearAxleZ]) {
      const blister = new THREE.Mesh(archGeo, mats.paintMat);
      blister.position.set(side * 0.96, -0.18, az);
      blister.castShadow = true;
      bodyGroup.add(blister);

      const archTrim = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.058, 10, 24, Math.PI),
        mats.claddingMat
      );
      archTrim.rotation.y = Math.PI / 2;
      archTrim.position.set(side * 1.075, -0.34, az);
      bodyGroup.add(archTrim);

      // Subtle sculpted mudguard behind each wheel arch
      const mudguard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.045), mats.claddingMat);
      mudguard.position.set(side * 0.98, -0.42, az + 0.56);
      bodyGroup.add(mudguard);
    }
  }

  // 3. Detailed SUV Front Bumper, Hex-Sculpted Grille, Corner Air Curtains & Multi-Element LED Headlights
  frontBumperGroup.position.set(0, -0.22, -2.26);
  const lowerBumper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.28, 0.34), mats.claddingMat);
  const lowerAirDam = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.16, 0.08), mats.grilleMat);
  lowerAirDam.position.set(0, -0.02, -0.15);
  const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.15, 0.24), mats.chromeMat);
  frontSkid.position.set(0, -0.12, -0.1);
  frontSkid.rotation.x = 0.28;
  frontBumperGroup.add(lowerBumper, lowerAirDam, frontSkid);
  for (const rx of [-0.36, -0.12, 0.12, 0.36]) {
    const skidRib = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.06), mats.darkMetalMat);
    skidRib.position.set(rx, -0.12, -0.18);
    skidRib.rotation.x = 0.28;
    frontBumperGroup.add(skidRib);
  }
  bodyGroup.add(frontBumperGroup);

  // Sculpted hex-inspired SUV chrome-framed grille with dual slats & central emblem
  const grilleBacking = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.38, 0.08), mats.grilleMat);
  grilleBacking.position.set(0, 0.16, -2.35);
  const grilleBorderTop = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.042, 0.11), mats.chromeMat);
  grilleBorderTop.position.set(0, 0.36, -2.36);
  const grilleBorderBot = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.036, 0.1), mats.chromeMat);
  grilleBorderBot.position.set(0, -0.02, -2.36);
  const grilleBarUpper = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.032, 0.09), mats.chromeMat);
  grilleBarUpper.position.set(0, 0.24, -2.375);
  const grilleBarLower = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.028, 0.09), mats.chromeMat);
  grilleBarLower.position.set(0, 0.1, -2.375);
  const grilleBadgeRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.072, 0.015, 8, 16),
    mats.chromeMat
  );
  grilleBadgeRing.position.set(0, 0.2, -2.415);
  const grilleBadgeCore = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mats.darkMetalMat);
  grilleBadgeCore.scale.set(1.1, 1.0, 0.45);
  grilleBadgeCore.position.set(0, 0.2, -2.41);
  bodyGroup.add(
    grilleBacking,
    grilleBorderTop,
    grilleBorderBot,
    grilleBarUpper,
    grilleBarLower,
    grilleBadgeRing,
    grilleBadgeCore
  );

  for (const side of [-1, 1]) {
    // Angled side chrome grille frames
    const grilleSide = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.39, 0.1), mats.chromeMat);
    grilleSide.position.set(side * 0.62, 0.17, -2.36);
    grilleSide.rotation.z = side * 0.2;
    bodyGroup.add(grilleSide);

    // Multi-element swept LED projector headlights with upper DRL & amber turn strip
    const hlGroup = new THREE.Group();
    hlGroup.position.set(side * 0.7, 0.32, -2.28);
    hlGroup.rotation.y = side * -0.2;

    const hlHousing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.18), mats.darkMetalMat);
    const hlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.024, 0.16), mats.chromeMat);
    hlBezel.position.set(0, -0.095, -0.01);
    hlGroup.add(hlHousing, hlBezel);

    for (const lx of [-0.11, 0.11]) {
      const projRing = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.01, 6, 12), mats.chromeMat);
      projRing.position.set(lx, 0, -0.088);
      const hlLens = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), mats.headlightMat);
      hlLens.scale.set(1.05, 0.9, 0.55);
      hlLens.position.set(lx, 0, -0.082);
      hlGroup.add(projRing, hlLens);
    }

    const drlBrow = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.032, 0.05), mats.drlMat);
    drlBrow.position.set(0, 0.085, -0.08);
    const turnBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.026, 0.045), mats.amberLedMat);
    turnBar.position.set(side * 0.16, -0.065, -0.082);
    hlGroup.add(drlBrow, turnBar);
    bodyGroup.add(hlGroup);

    // Sculpted corner air-curtain intake bezel + chrome-ringed LED fog lamp
    const intakeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.1), mats.claddingMat);
    intakeHousing.position.set(side * 0.78, -0.04, -2.35);
    intakeHousing.rotation.y = side * -0.18;
    const intakeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.05), mats.grilleMat);
    intakeMesh.position.set(side * 0.78, -0.04, -2.385);
    intakeMesh.rotation.y = side * -0.18;
    const fogBezel = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 14), mats.chromeMat);
    fogBezel.position.set(side * 0.79, -0.04, -2.41);
    fogBezel.rotation.y = side * -0.18;
    const fogLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12), mats.drlMat);
    fogLamp.rotation.x = Math.PI / 2;
    fogLamp.position.set(side * 0.79, -0.04, -2.4);
    bodyGroup.add(intakeHousing, intakeMesh, fogBezel, fogLamp);
  }

  // 4. Detailed Curved SUV Rear Fascia, 3D Tail Light Clusters, Diffuser & Dual Exhaust Tips
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.3, 0.32), mats.claddingMat);
  rearBumper.position.set(0, -0.22, 2.26);
  const rearSkid = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.14), mats.chromeMat);
  rearSkid.position.set(0, -0.29, 2.41);
  for (const fx of [-0.42, -0.14, 0.14, 0.42]) {
    const rearStrake = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.15, 0.08), mats.darkMetalMat);
    rearStrake.position.set(fx, -0.29, 2.47);
    bodyGroup.add(rearStrake);
  }

  // Full-width lightbar + chrome tailgate trim bar + recessed license plate pocket
  const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 0.09), mats.darkMetalMat);
  tailHousing.position.set(0, 0.44, 2.35);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.068, 0.07), mats.brakeLightMat);
  tailBar.position.set(0, 0.45, 2.39);
  const tailgateChrome = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.03, 0.06), mats.chromeMat);
  tailgateChrome.position.set(0, 0.36, 2.39);
  const plateRecess = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.24, 0.04), mats.claddingMat);
  plateRecess.position.set(0, 0.14, 2.395);
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.03), mats.plateMat);
  rearPlate.position.set(0, 0.14, 2.42);
  bodyGroup.add(rearBumper, rearSkid, tailHousing, tailBar, tailgateChrome, plateRecess, rearPlate);

  for (const side of [-1, 1]) {
    // Sculpted 3D wrap-around corner tail light blades
    const cornerTailUpper = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.075, 0.14),
      mats.brakeLightMat
    );
    cornerTailUpper.position.set(side * 0.8, 0.49, 2.36);
    const cornerTailLower = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.065, 0.14),
      mats.brakeLightMat
    );
    cornerTailLower.position.set(side * 0.8, 0.36, 2.36);
    const cornerTailSide = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.2, 0.2),
      mats.brakeLightMat
    );
    cornerTailSide.position.set(side * 0.94, 0.42, 2.28);

    const revLamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.07), mats.reverseLightMat);
    revLamp.position.set(side * 0.46, 0.41, 2.395);

    // Lower bumper rear reflectors
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.042, 0.05), mats.brakeLightMat);
    reflector.position.set(side * 0.78, -0.14, 2.41);

    // Twin-wall chrome oval exhaust finishers with dark inner bores
    const exhaustOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.075, 0.24, 14),
      mats.chromeMat
    );
    exhaustOuter.rotation.x = Math.PI / 2;
    exhaustOuter.scale.set(1.4, 1, 0.85);
    exhaustOuter.position.set(side * 0.66, -0.26, 2.39);
    const exhaustBore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.052, 0.06, 12),
      mats.interiorMat
    );
    exhaustBore.rotation.x = Math.PI / 2;
    exhaustBore.scale.set(1.38, 1, 0.82);
    exhaustBore.position.set(side * 0.66, -0.26, 2.5);

    bodyGroup.add(
      cornerTailUpper,
      cornerTailLower,
      cornerTailSide,
      revLamp,
      reflector,
      exhaustOuter,
      exhaustBore
    );
  }

  const { boostFlames, boostInnerFlames } = addBoostFlames(
    bodyGroup,
    mats,
    [
      [-0.66, -0.26, 2.44],
      [0.66, -0.26, 2.44],
    ],
    1.05
  );

  const headSpotL = createHeadlightSpot(bodyGroup, -0.72, 0.4, -2.4, -0.35);
  const headSpotR = createHeadlightSpot(bodyGroup, 0.72, 0.4, -2.4, -0.35);
  const underglowLight = new THREE.PointLight(underglowColor, 0, 10.5, 1.8);
  underglowLight.position.set(0, -0.36, 0);
  bodyGroup.add(underglowLight);

  const { wheelPivots, wheelSpinGroups, suspensionArms, coilSprings } = buildWheelsAndSuspension(
    root,
    bodyGroup,
    spec,
    mats,
    {
      radius: spec.wheelRadius,
      width: spec.wheelWidth,
      rimRatio: 0.64,
      spokeCount: 5,
      splitSpokes: true,
      showCalipers: true,
      suspensionY: -0.36,
      armLength: 0.52,
      springHeight: 0.42,
    }
  );

  const animatedExclusions = new Set<THREE.Object3D>([
    ...suspensionArms,
    ...coilSprings,
    ...boostFlames,
    ...boostInnerFlames,
  ]);
  mergeStaticMeshesInGroup(bodyGroup, animatedExclusions);
  mergeStaticMeshesInGroup(frontBumperGroup, animatedExclusions);
  mergeStaticMeshesInGroup(rearSpoilerGroup, animatedExclusions);
  mergeStaticMeshesInGroup(steeringWheelGroup, animatedExclusions);
  for (const spinGroup of wheelSpinGroups) {
    mergeStaticMeshesInGroup(spinGroup, animatedExclusions);
  }

  return {
    id: 'suv',
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinGroups,
    suspensionArms,
    coilSprings,
    boostFlames,
    boostInnerFlames,
    headSpotL,
    headSpotR,
    underglowLight,
    steeringWheelGroup,
    wingAssembly: null,
    activeWingBladeGroup: null,
    frontSplitterGroup: frontBumperGroup,
    frontSplitterRestY: -0.22,
    hoodVentMesh: null,
    hoodVentRestY: 0,
    hoodVentRestRotX: 0,
    rearDamageGroup: rearSpoilerGroup,
    rearDamageRestY: 1.21,
  };
}

// ============================================================================
// 3. HEAVY UTILITY TRUCK (Two-volume crew cab + open cargo bed, chunky tires)
// ============================================================================
function buildTruckRig(
  spec: VehicleSpec,
  mats: VehicleMaterialPalette,
  underglowColor: number
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const frontBumperGroup = new THREE.Group();
  const chaseRackGroup = new THREE.Group();
  const steeringWheelGroup = new THREE.Group();

  // Heavy steel ladder chassis frame rails underneath
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 5.15), mats.darkMetalMat);
    rail.position.set(side * 0.58, -0.34, 0.05);
    bodyGroup.add(rail);
  }

  // VOLUME 1: Front Hood + High Crew Cab (z = -2.66 .. +0.36)
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.86, 2.98), mats.paintMat);
  cabBody.position.set(0, 0.16, -1.16);
  cabBody.castShadow = true;
  cabBody.receiveShadow = true;
  bodyGroup.add(cabBody);

  // Raised hood power dome + livery racing stripes
  const hoodBulge = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.12, 1.38), mats.paintMat);
  hoodBulge.position.set(0, 0.64, -1.86);
  hoodBulge.castShadow = true;
  bodyGroup.add(hoodBulge);

  for (const sx of [-0.26, 0.26]) {
    const hStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 1.32), mats.stripeMat);
    hStripe.position.set(sx, 0.71, -1.86);
    bodyGroup.add(hStripe);
  }

  // Crew Cab Roof, Pillars & Open Glass Greenhouse (z = -1.05 .. +0.36)
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.12, 1.46), mats.paintMat);
  cabRoof.position.set(0, 1.38, -0.34);
  cabRoof.castShadow = true;
  bodyGroup.add(cabRoof);

  const cabBackWall = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.76, 0.1), mats.paintMat);
  cabBackWall.position.set(0, 0.96, 0.34);
  bodyGroup.add(cabBackWall);

  // Rear cab window
  const rearCabWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.48), mats.privacyGlassMat);
  rearCabWindow.position.set(0, 1.0, 0.4);
  bodyGroup.add(rearCabWindow);

  // Raked front windshield + wipers
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.84, 0.84), mats.glassMat);
  windshield.position.set(0, 0.98, -1.1);
  windshield.rotation.x = -0.36;
  bodyGroup.add(windshield);

  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.86, 0.12), mats.paintMat);
    aPillar.position.set(side * 0.94, 0.98, -1.08);
    aPillar.rotation.x = 0.34;
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.78, 0.14), mats.darkMetalMat);
    bPillar.position.set(side * 0.95, 0.98, -0.36);
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.18), mats.paintMat);
    cPillar.position.set(side * 0.94, 0.98, 0.28);
    const sideWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.66), mats.glassMat);
    sideWindow.position.set(side * 0.97, 0.98, -0.36);
    sideWindow.rotation.y = side * (Math.PI / 2);
    bodyGroup.add(aPillar, bPillar, cPillar, sideWindow);

    // Rugged side running boards / step bars
    const stepBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 1.98), mats.darkMetalMat);
    stepBar.position.set(side * 1.12, -0.36, -0.22);
    const stepGrip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 1.75), mats.chromeMat);
    stepGrip.position.set(side * 1.14, -0.31, -0.22);
    bodyGroup.add(stepBar, stepGrip);

    // Large heavy-duty towing mirrors + amber indicator
    const mArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.06), mats.darkMetalMat);
    mArm.position.set(side * 1.12, 0.84, -0.92);
    const mHead = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.18), mats.claddingMat);
    mHead.position.set(side * 1.28, 0.86, -0.92);
    const mLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.03), mats.amberLedMat);
    mLed.position.set(side * 1.31, 0.86, -1.015);
    bodyGroup.add(mArm, mHead, mLed);

    // Door handles + side stripe
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 2.86), mats.stripeMat);
    sideStripe.position.set(side * 1.055, 0.18, -1.16);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.22), mats.chromeMat);
    handle.position.set(side * 1.06, 0.44, -0.52);
    bodyGroup.add(sideStripe, handle);
  }

  // 5 Glowing Amber Roof Cab Clearance Marker Lights
  for (const mx of [-0.66, -0.33, 0, 0.33, 0.66]) {
    const cabMarker = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.07), mats.amberLedMat);
    cabMarker.position.set(mx, 1.46, -1.02);
    bodyGroup.add(cabMarker);
  }

  // Interior Crew Cab (seats, dash, animated steering wheel)
  const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.1, 1.36), mats.interiorMat);
  cabFloor.position.set(0, 0.34, -0.36);
  const cabDash = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.28, 0.38), mats.interiorMat);
  cabDash.position.set(0, 0.68, -0.88);
  bodyGroup.add(cabFloor, cabDash);

  for (const side of [-1, 1]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.64, 0.14), mats.interiorMat);
    seatBack.position.set(side * 0.44, 0.84, -0.14);
    seatBack.rotation.x = -0.12;
    bodyGroup.add(seatBack);
  }

  steeringWheelGroup.position.set(-0.44, 0.82, -0.62);
  steeringWheelGroup.rotation.x = -0.38;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.026, 8, 16), mats.darkMetalMat);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.042, 0.026), mats.chromeMat);
  steeringWheelGroup.add(swRim, swSpoke);
  bodyGroup.add(steeringWheelGroup);

  // VOLUME 2: Open Cargo Bed (z = +0.46 .. +2.74 — distinct two-volume break behind cab!)
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.14, 2.24), mats.claddingMat);
  bedFloor.position.set(0, -0.12, 1.6);
  bedFloor.receiveShadow = true;
  bodyGroup.add(bedFloor);

  // Ribbed bed-liner slats inside open cargo bed
  for (let rx = -0.76; rx <= 0.76; rx += 0.19) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 2.12), mats.darkMetalMat);
    rib.position.set(rx, -0.04, 1.6);
    bodyGroup.add(rib);
  }

  // Front bed bulkhead
  const bedFront = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.78, 0.1), mats.paintMat);
  bedFront.position.set(0, 0.22, 0.51);
  bodyGroup.add(bedFront);

  // Painted outer cargo bed side walls + matte black top rail caps + inner wheelhouses
  for (const side of [-1, 1]) {
    const bedWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.84, 2.28), mats.paintMat);
    bedWall.position.set(side * 0.96, 0.18, 1.6);
    bedWall.castShadow = true;
    bedWall.receiveShadow = true;
    const bedCap = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.055, 2.3), mats.claddingMat);
    bedCap.position.set(side * 0.96, 0.62, 1.6);
    const bedStripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 2.22), mats.stripeMat);
    bedStripe.position.set(side * 1.055, 0.18, 1.6);
    const wheelHouse = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.92), mats.claddingMat);
    wheelHouse.position.set(side * 0.76, 0.08, spec.rearAxleZ);
    bodyGroup.add(bedWall, bedCap, bedStripe, wheelHouse);
  }

  // Tailgate + stripe accent + license plate + vertical rear LED taillight columns
  const tailgate = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.82, 0.14), mats.paintMat);
  tailgate.position.set(0, 0.19, 2.68);
  tailgate.castShadow = true;
  const tailStripe = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 0.04), mats.stripeMat);
  tailStripe.position.set(0, 0.24, 2.76);
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.03), mats.plateMat);
  rearPlate.position.set(0, -0.02, 2.765);
  bodyGroup.add(tailgate, tailStripe, rearPlate);

  for (const side of [-1, 1]) {
    const tailCol = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.1), mats.brakeLightMat);
    tailCol.position.set(side * 0.96, 0.24, 2.74);
    const revLight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), mats.reverseLightMat);
    revLight.position.set(side * 0.96, -0.08, 2.75);
    bodyGroup.add(tailCol, revLight);
  }

  // Rugged Bed Roll-Bar / Chase Rack with Auxiliary LED Light Pods (deforms slightly on damage)
  chaseRackGroup.position.set(0, 0.64, 0.66);
  const rackTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1.88, 10),
    mats.darkMetalMat
  );
  rackTop.rotation.z = Math.PI / 2;
  rackTop.position.set(0, 0.8, 0);
  chaseRackGroup.add(rackTop);

  for (const side of [-1, 1]) {
    const upright = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.84, 10),
      mats.darkMetalMat
    );
    upright.position.set(side * 0.88, 0.4, 0);
    const rearBrace = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 1.15, 8),
      mats.darkMetalMat
    );
    rearBrace.position.set(side * 0.88, 0.4, 0.42);
    rearBrace.rotation.x = -0.78;
    chaseRackGroup.add(upright, rearBrace);
  }
  for (const lx of [-0.54, -0.18, 0.18, 0.54]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.09, 10), mats.darkMetalMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(lx, 0.9, -0.02);
    const podLens = new THREE.Mesh(new THREE.CircleGeometry(0.068, 10), mats.drlMat);
    podLens.rotation.y = Math.PI;
    podLens.position.set(lx, 0.9, -0.068);
    chaseRackGroup.add(pod, podLens);
  }
  bodyGroup.add(chaseRackGroup);

  // Rugged Matte-Black Bolted Fender Flares over all 4 chunky off-road tires
  for (const side of [-1, 1]) {
    for (const az of [spec.frontAxleZ, spec.rearAxleZ]) {
      const flare = new THREE.Mesh(
        new THREE.TorusGeometry(0.64, 0.085, 8, 18, Math.PI),
        mats.claddingMat
      );
      flare.rotation.y = Math.PI / 2;
      flare.position.set(side * 1.07, -0.34, az);
      bodyGroup.add(flare);
    }
  }

  // Heavy Steel Front Bumper, Bull-Bar, Tow Shackles & Bold Truck Grille
  frontBumperGroup.position.set(0, -0.22, -2.72);
  const steelBumper = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.34, 0.34), mats.darkMetalMat);
  const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.24, 0.24), mats.chromeMat);
  frontSkid.position.set(0, -0.2, -0.06);
  frontSkid.rotation.x = 0.42;
  const bullBarTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 1.38, 10),
    mats.darkMetalMat
  );
  bullBarTop.rotation.z = Math.PI / 2;
  bullBarTop.position.set(0, 0.48, -0.2);
  frontBumperGroup.add(steelBumper, frontSkid, bullBarTop);

  for (const side of [-1, 1]) {
    const bullPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.56, 8),
      mats.darkMetalMat
    );
    bullPost.position.set(side * 0.64, 0.22, -0.18);
    bullPost.rotation.x = -0.18;
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.022, 6, 12), mats.towHookMat);
    shackle.position.set(side * 0.46, -0.04, -0.21);
    frontBumperGroup.add(bullPost, shackle);
  }
  bodyGroup.add(frontBumperGroup);

  // Tall bold slatted truck grille + stacked LED headlights
  const truckGrille = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.54, 0.08), mats.grilleMat);
  truckGrille.position.set(0, 0.28, -2.66);
  bodyGroup.add(truckGrille);
  for (const gy of [0.1, 0.28, 0.46]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.045, 0.1), mats.chromeMat);
    slat.position.set(0, gy, -2.67);
    bodyGroup.add(slat);
  }

  for (const side of [-1, 1]) {
    const hlBox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.1), mats.darkMetalMat);
    hlBox.position.set(side * 0.84, 0.3, -2.65);
    const hlUpper = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.06), mats.headlightMat);
    hlUpper.position.set(side * 0.84, 0.39, -2.69);
    const hlLower = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.06), mats.headlightMat);
    hlLower.position.set(side * 0.84, 0.2, -2.69);
    const drlBracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.06), mats.amberLedMat);
    drlBracket.position.set(side * 1.01, 0.3, -2.69);
    bodyGroup.add(hlBox, hlUpper, hlLower, drlBracket);
  }

  // Heavy Rear Steel Step Bumper, Hitch & Dual Exhaust Tips
  const rearSteelBumper = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.3, 0.3), mats.darkMetalMat);
  rearSteelBumper.position.set(0, -0.24, 2.78);
  const towHitch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.22), mats.chromeMat);
  towHitch.position.set(0, -0.34, 2.92);
  bodyGroup.add(rearSteelBumper, towHitch);

  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.34, 12), mats.chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.72, -0.38, 2.86);
    bodyGroup.add(pipe);
  }

  const { boostFlames, boostInnerFlames } = addBoostFlames(
    bodyGroup,
    mats,
    [
      [-0.72, -0.38, 2.92],
      [0.72, -0.38, 2.92],
    ],
    1.15
  );

  const headSpotL = createHeadlightSpot(bodyGroup, -0.84, 0.38, -2.72, -0.45);
  const headSpotR = createHeadlightSpot(bodyGroup, 0.84, 0.38, -2.72, -0.45);
  const underglowLight = new THREE.PointLight(underglowColor, 0, 11.5, 1.8);
  underglowLight.position.set(0, -0.42, 0);
  bodyGroup.add(underglowLight);

  const { wheelPivots, wheelSpinGroups, suspensionArms, coilSprings } = buildWheelsAndSuspension(
    root,
    bodyGroup,
    spec,
    mats,
    {
      radius: spec.wheelRadius,
      width: spec.wheelWidth,
      rimRatio: 0.56,
      spokeCount: 6,
      splitSpokes: false,
      showCalipers: true,
      suspensionY: -0.42,
      armLength: 0.58,
      springHeight: 0.5,
    }
  );

  const animatedExclusions = new Set<THREE.Object3D>([
    ...suspensionArms,
    ...coilSprings,
    ...boostFlames,
    ...boostInnerFlames,
  ]);
  mergeStaticMeshesInGroup(bodyGroup, animatedExclusions);
  mergeStaticMeshesInGroup(frontBumperGroup, animatedExclusions);
  mergeStaticMeshesInGroup(chaseRackGroup, animatedExclusions);
  mergeStaticMeshesInGroup(steeringWheelGroup, animatedExclusions);
  for (const spinGroup of wheelSpinGroups) {
    mergeStaticMeshesInGroup(spinGroup, animatedExclusions);
  }

  return {
    id: 'truck',
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinGroups,
    suspensionArms,
    coilSprings,
    boostFlames,
    boostInnerFlames,
    headSpotL,
    headSpotR,
    underglowLight,
    steeringWheelGroup,
    wingAssembly: null,
    activeWingBladeGroup: null,
    frontSplitterGroup: frontBumperGroup,
    frontSplitterRestY: -0.22,
    hoodVentMesh: null,
    hoodVentRestY: 0,
    hoodVentRestRotX: 0,
    rearDamageGroup: chaseRackGroup,
    rearDamageRestY: 0.64,
  };
}

// ============================================================================
// 4. METRO TRANSIT BUS (Long-wheelbase, panoramic windows, destination board, HVAC)
// ============================================================================
function buildBusRig(
  spec: VehicleSpec,
  mats: VehicleMaterialPalette,
  underglowColor: number
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const frontBumperGroup = new THREE.Group();
  const hvacGroup = new THREE.Group();
  const steeringWheelGroup = new THREE.Group();

  // 1. Long-wheelbase lower transit body hull (z = -4.52 .. +4.62)
  const busLowerShape = new THREE.Shape();
  busLowerShape.moveTo(-4.48, -0.56);
  busLowerShape.quadraticCurveTo(-4.58, -0.1, -4.46, 0.56);
  busLowerShape.lineTo(4.56, 0.56);
  busLowerShape.quadraticCurveTo(4.64, 0.1, 4.56, -0.56);
  busLowerShape.closePath();

  const busLowerGeo = new THREE.ExtrudeGeometry(busLowerShape, {
    depth: 2.34,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 4,
  });
  busLowerGeo.translate(0, 0, -1.17);
  busLowerGeo.rotateY(-Math.PI / 2);

  const lowerHull = new THREE.Mesh(busLowerGeo, mats.paintMat);
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  bodyGroup.add(lowerHull);

  // Dark lower transit bumper skirt & full-length livery accent ribbon
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 9.0), mats.claddingMat);
    skirt.position.set(side * 1.22, -0.52, 0.04);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 8.95), mats.stripeMat);
    ribbon.position.set(side * 1.245, 0.18, 0.04);
    const accentTrim = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 8.95), mats.accentMat);
    accentTrim.position.set(side * 1.25, 0.02, 0.04);
    bodyGroup.add(skirt, ribbon, accentTrim);

    // Wheel arch dark rubber fenders
    for (const az of [spec.frontAxleZ, spec.rearAxleZ]) {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(0.61, 0.065, 8, 22, Math.PI),
        mats.claddingMat
      );
      arch.rotation.y = Math.PI / 2;
      arch.position.set(side * 1.24, -0.38, az);
      bodyGroup.add(arch);
    }
  }

  // 2. Sculpted Bus Roof Cap & Upper Window Frame (total height ~3.10m above ground!)
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-4.38, 1.84);
  roofShape.quadraticCurveTo(-4.24, 2.16, -3.76, 2.18);
  roofShape.lineTo(4.36, 2.18);
  roofShape.quadraticCurveTo(4.6, 2.14, 4.58, 1.84);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: 2.3,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 4,
  });
  roofGeo.translate(0, 0, -1.15);
  roofGeo.rotateY(-Math.PI / 2);
  const roofMesh = new THREE.Mesh(roofGeo, mats.paintMat);
  roofMesh.castShadow = true;
  bodyGroup.add(roofMesh);

  // Rear solid engine wall
  const rearWall = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.38, 0.24), mats.paintMat);
  rearWall.position.set(0, 1.22, 4.5);
  rearWall.castShadow = true;
  bodyGroup.add(rearWall);

  // Panoramic Side Windows + Mullion Pillars + Right-Side Transit Doors
  for (const side of [-1, 1]) {
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(8.56, 1.24), mats.privacyGlassMat);
    sideGlass.position.set(side * 1.23, 1.24, -0.02);
    sideGlass.rotation.y = side * (Math.PI / 2);
    bodyGroup.add(sideGlass);

    // Sleek vertical window mullions along the bus flanks
    for (const pz of [-4.22, -2.9, -1.55, -0.2, 1.15, 2.5, 3.85, 4.44]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.34, 0.14), mats.darkMetalMat);
      pillar.position.set(side * 1.2, 1.24, pz);
      bodyGroup.add(pillar);
    }

    // Sweeping articulated transit side mirrors
    const mBoom = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.44), mats.darkMetalMat);
    mBoom.position.set(side * 1.28, 1.72, -4.46);
    const mGlass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.16), mats.claddingMat);
    mGlass.position.set(side * 1.34, 1.48, -4.64);
    bodyGroup.add(mBoom, mGlass);
  }

  // Right-side twin folding passenger doors (front entry + mid exit)
  for (const dz of [-3.56, 0.48]) {
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.02, 1.14), mats.darkMetalMat);
    doorFrame.position.set(1.24, 0.56, dz);
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.65, 0.98), mats.glassMat);
    doorGlass.position.set(1.25, 0.62, dz);
    const doorSeam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.98, 0.04), mats.accentMat);
    doorSeam.position.set(1.255, 0.56, dz);
    bodyGroup.add(doorFrame, doorGlass, doorSeam);
  }

  // Massive Panoramic Front Windshield + Twin Transit Wipers
  const frontWindshield = new THREE.Mesh(new THREE.PlaneGeometry(2.28, 1.38), mats.glassMat);
  frontWindshield.position.set(0, 1.2, -4.5);
  frontWindshield.rotation.x = -0.09;
  bodyGroup.add(frontWindshield);

  for (const wx of [-0.48, 0.48]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.035, 0.04), mats.darkMetalMat);
    wiper.position.set(wx, 0.62, -4.58);
    wiper.rotation.z = 0.14;
    bodyGroup.add(wiper);
  }

  // Illuminated Front LED Destination Board ("01 NEO METRO EXP")
  const destHousing = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.34, 0.12), mats.darkMetalMat);
  destHousing.position.set(0, 1.94, -4.46);
  const destBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 0.28), mats.busDestMat);
  destBoard.position.set(0, 1.94, -4.53);
  destBoard.rotation.y = Math.PI;
  bodyGroup.add(destHousing, destBoard);

  // Interior Cabin: floor, driver cockpit + animated bus steering wheel + passenger seat rows
  const busFloor = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.1, 8.6), mats.interiorMat);
  busFloor.position.set(0, 0.1, 0.02);
  const driverDash = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.42, 0.56), mats.interiorMat);
  driverDash.position.set(-0.52, 0.58, -4.08);
  bodyGroup.add(busFloor, driverDash);

  for (let row = 0; row < 6; row++) {
    const rz = -2.2 + row * 1.1;
    for (const side of [-1, 1]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.68, 0.42), mats.interiorMat);
      seat.position.set(side * 0.68, 0.62, rz);
      const seatTop = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.14), mats.accentMat);
      seatTop.position.set(side * 0.68, 0.98, rz + 0.14);
      bodyGroup.add(seat, seatTop);
    }
  }

  steeringWheelGroup.position.set(-0.66, 0.92, -3.72);
  steeringWheelGroup.rotation.x = -0.62;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 8, 18), mats.darkMetalMat);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.028), mats.chromeMat);
  steeringWheelGroup.add(swRim, swSpoke);
  bodyGroup.add(steeringWheelGroup);

  // 3. Rooftop HVAC Air-Conditioning Pods, Escape Hatches & Clearance Marker LEDs
  hvacGroup.position.set(0, 2.24, 0);
  for (const hz of [-1.25, 1.85]) {
    const hvacPod = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.28, 2.15), mats.stripeMat);
    hvacPod.position.set(0, 0.14, hz);
    hvacPod.castShadow = true;
    const hvacVent = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.06, 1.56), mats.grilleMat);
    hvacVent.position.set(0, 0.29, hz);
    hvacGroup.add(hvacPod, hvacVent);
  }
  for (const ez of [-3.1, 0.3]) {
    const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 0.72), mats.claddingMat);
    hatch.position.set(0, 0.04, ez);
    hvacGroup.add(hatch);
  }
  bodyGroup.add(hvacGroup);

  // Front Amber & Rear Red High-Mount Clearance Markers
  for (const mx of [-0.96, -0.48, 0, 0.48, 0.96]) {
    const frontMarker = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.06), mats.amberLedMat);
    frontMarker.position.set(mx, 2.2, -4.34);
    const rearMarker = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.06), mats.brakeLightMat);
    rearMarker.position.set(mx, 2.16, 4.64);
    bodyGroup.add(frontMarker, rearMarker);
  }

  // 4. Transit Front Bumper, Headlights, DRLs & Rear Engine Deck + Taillights
  frontBumperGroup.position.set(0, -0.34, -4.56);
  const busBumper = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.38, 0.28), mats.claddingMat);
  const busGrille = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.22, 0.08), mats.grilleMat);
  busGrille.position.set(0, 0.04, -0.14);
  frontBumperGroup.add(busBumper, busGrille);
  bodyGroup.add(frontBumperGroup);

  for (const side of [-1, 1]) {
    const hlBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.1), mats.darkMetalMat);
    hlBack.position.set(side * 0.88, -0.02, -4.58);
    const hlLens = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.06), mats.headlightMat);
    hlLens.position.set(side * 0.88, 0.0, -4.62);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.036, 0.05), mats.drlMat);
    drl.position.set(side * 0.88, -0.095, -4.63);
    bodyGroup.add(hlBack, hlLens, drl);
  }

  // Rear engine vent grille, license plate, vertical taillight clusters & high brake strip
  const rearEngineVent = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 0.08), mats.grilleMat);
  rearEngineVent.position.set(0, 0.12, 4.66);
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.04), mats.plateMat);
  rearPlate.position.set(0, -0.34, 4.68);
  const highBrake = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.07, 0.06), mats.brakeLightMat);
  highBrake.position.set(0, 1.98, 4.65);
  const rearWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 0.78), mats.privacyGlassMat);
  rearWindow.position.set(0, 1.38, 4.64);
  bodyGroup.add(rearEngineVent, rearPlate, highBrake, rearWindow);

  for (const side of [-1, 1]) {
    const tailStack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.68, 0.09), mats.brakeLightMat);
    tailStack.position.set(side * 1.06, 0.34, 4.66);
    const revLamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.08), mats.reverseLightMat);
    revLamp.position.set(side * 1.06, -0.08, 4.67);
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.085, 0.34, 12),
      mats.darkMetalMat
    );
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.76, -0.5, 4.68);
    bodyGroup.add(tailStack, revLamp, pipe);
  }

  const { boostFlames, boostInnerFlames } = addBoostFlames(
    bodyGroup,
    mats,
    [
      [-0.76, -0.5, 4.74],
      [0.76, -0.5, 4.74],
    ],
    1.2
  );

  const headSpotL = createHeadlightSpot(bodyGroup, -0.88, 0.1, -4.64, -0.4);
  const headSpotR = createHeadlightSpot(bodyGroup, 0.88, 0.1, -4.64, -0.4);
  const underglowLight = new THREE.PointLight(underglowColor, 0, 14.5, 1.7);
  underglowLight.position.set(0, -0.54, 0);
  bodyGroup.add(underglowLight);

  const { wheelPivots, wheelSpinGroups, suspensionArms, coilSprings } = buildWheelsAndSuspension(
    root,
    bodyGroup,
    spec,
    mats,
    {
      radius: spec.wheelRadius,
      width: spec.wheelWidth,
      rimRatio: 0.58,
      spokeCount: 8,
      splitSpokes: false,
      showCalipers: false,
      suspensionY: -0.36,
      armLength: 0.54,
      springHeight: 0.38,
    }
  );

  const animatedExclusions = new Set<THREE.Object3D>([
    ...suspensionArms,
    ...coilSprings,
    ...boostFlames,
    ...boostInnerFlames,
  ]);
  mergeStaticMeshesInGroup(bodyGroup, animatedExclusions);
  mergeStaticMeshesInGroup(frontBumperGroup, animatedExclusions);
  mergeStaticMeshesInGroup(hvacGroup, animatedExclusions);
  mergeStaticMeshesInGroup(steeringWheelGroup, animatedExclusions);
  for (const spinGroup of wheelSpinGroups) {
    mergeStaticMeshesInGroup(spinGroup, animatedExclusions);
  }

  return {
    id: 'bus',
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinGroups,
    suspensionArms,
    coilSprings,
    boostFlames,
    boostInnerFlames,
    headSpotL,
    headSpotR,
    underglowLight,
    steeringWheelGroup,
    wingAssembly: null,
    activeWingBladeGroup: null,
    frontSplitterGroup: frontBumperGroup,
    frontSplitterRestY: -0.34,
    hoodVentMesh: null,
    hoodVentRestY: 0,
    hoodVentRestRotX: 0,
    rearDamageGroup: hvacGroup,
    rearDamageRestY: 2.24,
  };
}

export function buildVehicleRig(
  spec: VehicleSpec,
  mats: VehicleMaterialPalette,
  underglowColor: number
): VehicleRig {
  switch (spec.id) {
    case 'suv':
      return buildCurvedSuvRig(spec, mats, underglowColor);
    case 'truck':
      return buildTruckRig(spec, mats, underglowColor);
    case 'bus':
      return buildBusRig(spec, mats, underglowColor);
    default:
      return buildSportsRig(spec, mats, underglowColor);
  }
}
