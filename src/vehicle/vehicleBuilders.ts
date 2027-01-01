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
// 1. SPORTS COUPE (Original GT3 Apex preserved intact)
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
  const steeringWheelGroup = new THREE.Group();
  const frontSplitterGroup = new THREE.Group();

  // Lower GT3 chassis tub
  const lowerShape = new THREE.Shape();
  lowerShape.moveTo(-2.06, -0.05);
  lowerShape.lineTo(-2.04, 0.24);
  lowerShape.quadraticCurveTo(-1.5, 0.42, -0.78, 0.47);
  lowerShape.lineTo(0.68, 0.47);
  lowerShape.lineTo(0.84, 0.32);
  lowerShape.lineTo(1.56, 0.32);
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
    bevelSegments: 3,
  });
  lowerGeo.translate(0, 0, -0.83);
  lowerGeo.rotateY(-Math.PI / 2);

  const lowerBody = new THREE.Mesh(lowerGeo, mats.paintMat);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyGroup.add(lowerBody);

  for (const side of [-1, 1]) {
    const doorUpper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 2.58), mats.paintMat);
    doorUpper.position.set(side * 0.83, 0.38, 0.56);
    doorUpper.castShadow = true;
    bodyGroup.add(doorUpper);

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
    const buttress = new THREE.Mesh(buttressGeo, mats.paintMat);
    buttress.position.set(side * 0.72, 0, 0);
    buttress.castShadow = true;
    bodyGroup.add(buttress);
  }

  // Widebody fender haunches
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
    const haunch = new THREE.Mesh(fenderGeo, mats.paintMat);
    haunch.position.set(hx, 0.02, hz);
    haunch.scale.set(1, scaleY, scaleZ);
    haunch.castShadow = true;
    bodyGroup.add(haunch);

    const lip = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.045, 8, 20, Math.PI),
      mats.carbonMat
    );
    lip.rotation.y = Math.PI / 2;
    lip.position.set(hx + Math.sign(hx) * 0.09, -0.09, hz);
    bodyGroup.add(lip);
  }

  for (const side of [-1, 1]) {
    for (let g = 0; g < 3; g++) {
      const gill = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.022, 0.065), mats.carbonMat);
      gill.position.set(side * 0.86, 0.45, -1.52 + g * 0.12);
      gill.rotation.x = 0.16;
      bodyGroup.add(gill);
    }
  }

  // Greenhouse, glass, cockpit & steering wheel
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.055, 0.98), mats.carbonMat);
  roofCap.position.set(0, 0.985, 0.14);
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);

  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.66, 0.075), mats.darkMetalMat);
    aPillar.position.set(side * 0.72, 0.74, -0.56);
    aPillar.rotation.x = 0.78;
    aPillar.rotation.z = side * 0.15;
    bodyGroup.add(aPillar);

    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.07), mats.darkMetalMat);
    bPillar.position.set(side * 0.75, 0.73, 0.44);
    bPillar.rotation.z = side * 0.18;
    bodyGroup.add(bPillar);

    const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 1.0), mats.paintMat);
    roofRail.position.set(side * 0.68, 0.985, 0.14);
    bodyGroup.add(roofRail);

    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.46), mats.glassMat);
    sideGlass.position.set(side * 0.77, 0.72, -0.02);
    sideGlass.rotation.y = side * (Math.PI / 2);
    sideGlass.rotation.order = 'YXZ';
    sideGlass.rotation.x = -0.18;
    bodyGroup.add(sideGlass);
  }

  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.68), mats.glassMat);
  windshield.position.set(0, 0.74, -0.57);
  windshield.rotation.x = -0.82;
  bodyGroup.add(windshield);

  const sunStrip = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.09, 0.02), mats.darkMetalMat);
  sunStrip.position.set(0, 0.94, -0.37);
  sunStrip.rotation.x = -0.82;
  bodyGroup.add(sunStrip);

  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 1.18), mats.glassMat);
  rearGlass.position.set(0, 0.74, 1.14);
  rearGlass.rotation.x = 1.14;
  bodyGroup.add(rearGlass);

  const roofScoop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.46), mats.paintMat);
  roofScoop.position.set(0, 1.05, -0.04);
  const roofScoopMouth = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.04), mats.grilleMat);
  roofScoopMouth.position.set(0, 1.05, -0.27);
  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 4), mats.carbonMat);
  sharkFin.position.set(0, 1.07, 0.52);
  sharkFin.rotation.x = -0.35;
  const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6), mats.chromeMat);
  pitot.position.set(0.28, 1.09, -0.2);
  bodyGroup.add(roofScoop, roofScoopMouth, sharkFin, pitot);

  for (const wx of [-0.26, 0.22]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.022, 0.025), mats.darkMetalMat);
    wiper.position.set(wx, 0.52, -0.8);
    wiper.rotation.y = 0.2;
    bodyGroup.add(wiper);
  }

  const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 1.24), mats.interiorMat);
  cockpitFloor.position.set(0, 0.22, -0.02);
  bodyGroup.add(cockpitFloor);

  for (const side of [-1, 1]) {
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.44), mats.interiorMat);
    seatBase.position.set(side * 0.34, 0.3, 0.08);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.1), mats.interiorMat);
    seatBack.position.set(side * 0.34, 0.58, 0.28);
    seatBack.rotation.x = -0.2;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), mats.interiorMat);
    headrest.position.set(side * 0.34, 0.84, 0.34);
    bodyGroup.add(seatBase, seatBack, headrest);

    for (const ho of [-0.09, 0.09]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.03), mats.accentMat);
      strap.position.set(side * 0.34 + ho, 0.62, 0.22);
      strap.rotation.x = -0.2;
      bodyGroup.add(strap);
    }

    const cageMain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.68, 8),
      mats.accentMat
    );
    cageMain.position.set(side * 0.58, 0.64, 0.46);
    cageMain.rotation.x = 0.18;
    const cageDiag = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.72, 6),
      mats.accentMat
    );
    cageDiag.position.set(side * 0.58, 0.66, 0.8);
    cageDiag.rotation.x = -0.78;
    bodyGroup.add(cageMain, cageDiag);
  }
  const cageCross = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 1.18, 8),
    mats.accentMat
  );
  cageCross.rotation.z = Math.PI / 2;
  cageCross.position.set(0, 0.86, 0.5);
  bodyGroup.add(cageCross);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 0.38), mats.interiorMat);
  dash.position.set(0, 0.5, -0.52);
  const dashScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.14), mats.dashMat);
  dashScreen.position.set(-0.34, 0.58, -0.32);
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.82), mats.carbonMat);
  consoleBox.position.set(0, 0.34, -0.08);
  const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), mats.chromeMat);
  shifter.position.set(0, 0.52, -0.16);
  bodyGroup.add(dash, dashScreen, consoleBox, shifter);

  steeringWheelGroup.position.set(-0.34, 0.58, -0.24);
  steeringWheelGroup.rotation.x = -0.26;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 8, 18), mats.carbonMat);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.025), mats.darkMetalMat);
  const swTopMark = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.045, 0.03), mats.accentMat);
  swTopMark.position.y = 0.14;
  steeringWheelGroup.add(swRim, swSpoke, swTopMark);
  bodyGroup.add(steeringWheelGroup);

  // Mid-rear twin-turbo V8 engine bay
  const engineGroup = new THREE.Group();
  engineGroup.position.set(0, 0.38, 1.15);
  engineGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.2, 0.72), mats.darkMetalMat));

  for (const side of [-1, 1]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, 0.68), mats.paintMat);
    bank.position.set(side * 0.28, 0.14, 0);
    bank.rotation.z = -side * 0.34;
    engineGroup.add(bank);

    const plenum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.62, 10),
      mats.chromeMat
    );
    plenum.rotation.x = Math.PI / 2;
    plenum.position.set(side * 0.14, 0.23, 0);
    engineGroup.add(plenum);

    const turbo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.032, 8, 12), mats.chromeMat);
    turbo.position.set(side * 0.26, 0.18, 0.38);
    engineGroup.add(turbo);
  }
  const heatShield = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.3, 0.04), mats.goldFoilMat);
  heatShield.position.set(0, 0.14, -0.4);
  engineGroup.add(heatShield);

  for (const dir of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.98, 6), mats.carbonMat);
    brace.rotation.z = Math.PI / 2;
    brace.rotation.y = dir * 0.62;
    brace.position.set(0, 0.32, 0);
    engineGroup.add(brace);
  }
  for (let lv = 0; lv < 4; lv++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.022, 0.09), mats.carbonMat);
    louver.position.set(0, 0.45 - lv * 0.08, -0.3 + lv * 0.22);
    louver.rotation.x = -0.35;
    engineGroup.add(louver);
  }
  bodyGroup.add(engineGroup);

  // Hood stripes, extractor vent, skirts & mirrors
  for (const sx of [-0.2, 0.2]) {
    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 1.12), mats.stripeMat);
    hoodStripe.position.set(sx, 0.425, -1.42);
    hoodStripe.rotation.x = 0.16;
    bodyGroup.add(hoodStripe);

    const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 0.94), mats.stripeMat);
    roofStripe.position.set(sx, 1.018, 0.14);
    bodyGroup.add(roofStripe);
  }

  const hoodVentMesh = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.04, 0.36), mats.carbonMat);
  hoodVentMesh.position.set(0, 0.43, -1.38);
  hoodVentMesh.rotation.x = 0.16;
  const hoodMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.26), mats.grilleMat);
  hoodMesh.rotation.x = -Math.PI / 2;
  hoodMesh.position.y = 0.022;
  hoodVentMesh.add(hoodMesh);
  bodyGroup.add(hoodVentMesh);

  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 1.94), mats.carbonMat);
    skirt.position.set(side * 0.96, -0.11, 0);
    bodyGroup.add(skirt);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.26), mats.carbonMat);
    fin.position.set(side * 1.03, -0.02, 0.72);
    bodyGroup.add(fin);

    const sideScoop = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.26, 0.48), mats.carbonMat);
    sideScoop.position.set(side * 0.92, 0.22, 0.58);
    const sideGrille = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.36), mats.grilleMat);
    sideGrille.position.set(side * 0.96, 0.22, 0.58);
    bodyGroup.add(sideScoop, sideGrille);

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.2), mats.darkMetalMat);
    handle.position.set(side * 0.92, 0.43, 0.12);
    bodyGroup.add(handle);

    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.06), mats.carbonMat);
    stalk.position.set(side * 0.92, 0.56, -0.58);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.095, 0.16), mats.carbonMat);
    housing.position.set(side * 1.04, 0.6, -0.56);
    const turnStrip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.02), mats.amberLedMat);
    turnStrip.position.set(side * 1.04, 0.6, -0.645);
    bodyGroup.add(stalk, housing, turnStrip);

    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.14), mats.amberLedMat);
    marker.position.set(side * 0.98, 0.12, -1.78);
    bodyGroup.add(marker);
  }

  const fuelCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.022, 12),
    mats.chromeMat
  );
  fuelCap.position.set(0.84, 0.515, 1.08);
  bodyGroup.add(fuelCap);

  // Front splitter, grille & projector headlights
  frontSplitterGroup.position.set(0, -0.11, -2.02);
  frontSplitterGroup.add(new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.065, 0.52), mats.carbonMat));

  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 6), mats.chromeMat);
    rod.position.set(side * 0.44, 0.12, -0.14);
    rod.rotation.x = -0.35;
    frontSplitterGroup.add(rod);

    for (const cy of [0.12, 0.23]) {
      const canard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.26), mats.carbonMat);
      canard.position.set(side * 0.96, cy, 0.12);
      canard.rotation.z = side * 0.25;
      frontSplitterGroup.add(canard);
    }
  }
  bodyGroup.add(frontSplitterGroup);

  const intercooler = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 0.05), mats.chromeMat);
  intercooler.position.set(0, 0.06, -2.09);
  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.22, 0.04), mats.grilleMat);
  frontGrille.position.set(0, 0.06, -2.125);
  const towHook = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 6, 14), mats.towHookMat);
  towHook.rotation.x = Math.PI / 2;
  towHook.position.set(0.48, -0.04, -2.24);
  const frontEmblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), mats.chromeMat);
  frontEmblem.scale.set(1.4, 0.7, 0.4);
  frontEmblem.position.set(0, 0.25, -2.12);
  bodyGroup.add(intercooler, frontGrille, towHook, frontEmblem);

  for (const side of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(side * 0.65, 0.24, -2.08);
    hlGroup.rotation.y = side * -0.14;
    hlGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.15, 0.14), mats.darkMetalMat));

    for (const lx of [-0.11, 0.11]) {
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mats.headlightMat);
      lens.scale.set(1, 0.85, 0.55);
      lens.position.set(lx, 0.015, -0.065);
      hlGroup.add(lens);
    }

    const drlH = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.028, 0.04), mats.drlMat);
    drlH.position.set(0, -0.065, -0.065);
    const drlV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.12, 0.04), mats.drlMat);
    drlV.position.set(side * 0.215, 0, -0.065);
    hlGroup.add(drlH, drlV);
    bodyGroup.add(hlGroup);
  }

  // Rear diffuser, tail blades, plate & active GT3 wing
  const rearFascia = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.28, 0.06), mats.grilleMat);
  rearFascia.position.set(0, 0.3, 2.1);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.22, 0.4), mats.carbonMat);
  diffuser.position.set(0, -0.06, 2.0);
  bodyGroup.add(rearFascia, diffuser);

  for (const fx of [-0.74, -0.46, -0.18, 0.18, 0.46, 0.74]) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.22, 0.42), mats.carbonMat);
    strake.position.set(fx, -0.07, 2.04);
    bodyGroup.add(strake);
  }

  const f1Lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.06), mats.f1RainLightMat);
  f1Lamp.position.set(0, -0.05, 2.22);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.05, 0.06), mats.brakeLightMat);
  tailBar.position.set(0, 0.37, 2.135);
  bodyGroup.add(f1Lamp, tailBar);

  for (const side of [-1, 1]) {
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.07), mats.brakeLightMat);
      blade.position.set(side * (0.55 + b * 0.14), 0.34, 2.135);
      bodyGroup.add(blade);
    }
    const revLight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.07), mats.reverseLightMat);
    revLight.position.set(side * 0.36, 0.24, 2.14);
    bodyGroup.add(revLight);
  }

  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.03), mats.plateMat);
  plate.position.set(0, 0.16, 2.155);
  bodyGroup.add(plate);

  wingAssembly.position.set(0, 0.52, 1.9);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.22), mats.darkMetalMat);
    strut.position.set(side * 0.56, 0.14, -0.04);
    strut.rotation.x = -0.14;
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, 0.24), mats.chromeMat);
    clasp.position.set(side * 0.56, 0.37, 0.02);
    wingAssembly.add(strut, clasp);
  }

  activeWingBladeGroup.position.set(0, 0.34, 0.02);
  const wingMain = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.055, 0.36), mats.carbonMat);
  wingMain.castShadow = true;
  const gurneyFlap = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.045, 0.03), mats.accentMat);
  gurneyFlap.position.set(0, 0.035, 0.17);
  activeWingBladeGroup.add(wingMain, gurneyFlap);

  for (const side of [-1, 1]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.48), mats.paintMat);
    endplate.position.set(side * 1.02, 0, 0);
    const endTrim = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.04, 0.46), mats.stripeMat);
    endTrim.position.set(side * 1.02, -0.1, 0);
    activeWingBladeGroup.add(endplate, endTrim);
  }
  wingAssembly.add(activeWingBladeGroup);
  bodyGroup.add(wingAssembly);

  for (const sx of [-0.58, -0.36, 0.36, 0.58]) {
    const outerPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.065, 0.26, 12),
      mats.titaniumTipMat
    );
    outerPipe.rotation.x = Math.PI / 2;
    outerPipe.position.set(sx, -0.06, 2.16);
    const bore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.046, 0.046, 0.06, 10),
      mats.interiorMat
    );
    bore.rotation.x = Math.PI / 2;
    bore.position.set(sx, -0.06, 2.28);
    bodyGroup.add(outerPipe, bore);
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
      splitSpokes: true,
      showCalipers: true,
      suspensionY: -0.24,
      armLength: 0.46,
      springHeight: 0.34,
    },
    0.98,
    1.0
  );

  const animatedExclusions = new Set<THREE.Object3D>([
    hoodVentMesh,
    ...suspensionArms,
    ...coilSprings,
    ...boostFlames,
    ...boostInnerFlames,
  ]);
  mergeStaticMeshesInGroup(bodyGroup, animatedExclusions);
  mergeStaticMeshesInGroup(wingAssembly, animatedExclusions);
  mergeStaticMeshesInGroup(activeWingBladeGroup, animatedExclusions);
  mergeStaticMeshesInGroup(frontSplitterGroup, animatedExclusions);
  mergeStaticMeshesInGroup(steeringWheelGroup, animatedExclusions);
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
    steeringWheelGroup,
    wingAssembly,
    activeWingBladeGroup,
    frontSplitterGroup,
    frontSplitterRestY: -0.11,
    hoodVentMesh,
    hoodVentRestY: 0.43,
    hoodVentRestRotX: 0.16,
    rearDamageGroup: null,
    rearDamageRestY: 0,
  };
}

// ============================================================================
// 2. CURVED SUV (Sculpted organic curves, rounded roofline, wide curved arches)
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

  // Twin flush livery stripes gliding over the sculpted curved hood (top of bevel sits at y ≈ 0.75)
  for (const sx of [-0.22, 0.22]) {
    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 1.02), mats.stripeMat);
    hoodStripe.position.set(sx, 0.758, -1.42);
    hoodStripe.rotation.x = 0.13;
    bodyGroup.add(hoodStripe);
  }

  // 2. Curved sculpted upper greenhouse arch (fastback-inspired coupe-SUV roofline)
  const cabinProfile = new THREE.Shape();
  cabinProfile.moveTo(-0.88, 0.56);
  cabinProfile.bezierCurveTo(-0.56, 1.05, -0.18, 1.24, 0.32, 1.24); // Sweeping curved windshield + arched crown
  cabinProfile.bezierCurveTo(1.06, 1.24, 1.56, 1.14, 1.98, 0.6); // Flowing curved tailgate hatch
  cabinProfile.lineTo(1.66, 0.56);
  cabinProfile.lineTo(-0.88, 0.56);
  cabinProfile.closePath();

  const cabinGeo = new THREE.ExtrudeGeometry(cabinProfile, {
    depth: 1.44,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 6,
  });
  cabinGeo.translate(0, 0, -0.72);
  cabinGeo.rotateY(-Math.PI / 2);

  const cabinMesh = new THREE.Mesh(cabinGeo, mats.paintMat);
  cabinMesh.castShadow = true;
  bodyGroup.add(cabinMesh);

  // Dark wrap-around glass canopy band overlaying cabin sides, front windshield & curved rear hatch
  const glassCanopyShape = new THREE.Shape();
  glassCanopyShape.moveTo(-0.78, 0.66);
  glassCanopyShape.bezierCurveTo(-0.5, 1.04, -0.14, 1.16, 0.34, 1.16);
  glassCanopyShape.bezierCurveTo(1.02, 1.16, 1.46, 1.08, 1.82, 0.66);
  glassCanopyShape.closePath();

  const sideGlassBandGeo = new THREE.ExtrudeGeometry(glassCanopyShape, {
    depth: 1.68,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 3,
  });
  sideGlassBandGeo.translate(0, 0, -0.84);
  sideGlassBandGeo.rotateY(-Math.PI / 2);
  const sideGlassBand = new THREE.Mesh(sideGlassBandGeo, mats.privacyGlassMat);
  bodyGroup.add(sideGlassBand);

  // Sleek wrap-around front windshield & curved rear hatch glass proud of the beveled cabin
  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.62), mats.privacyGlassMat);
  frontGlass.position.set(0, 0.99, -0.71);
  frontGlass.rotation.x = -0.82;
  bodyGroup.add(frontGlass);

  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.58), mats.privacyGlassMat);
  rearGlass.position.set(0, 1.0, 1.82);
  rearGlass.rotation.x = 0.88;
  bodyGroup.add(rearGlass);

  // Panoramic curved sunroof panel on top
  const sunroof = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.03, 1.38), mats.privacyGlassMat);
  sunroof.position.set(0, 1.345, 0.48);
  bodyGroup.add(sunroof);

  // Sleek curved brushed-aluminum roof rails hugging the arched roofline + shark fin antenna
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
    rail.position.set(side * 0.6, 1.36, 0);
    bodyGroup.add(rail);
    for (const footZ of [-0.14, 1.08]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.09), mats.darkMetalMat);
      foot.position.set(side * 0.6, 1.27, footZ);
      bodyGroup.add(foot);
    }

    // Sculpted side mirror pods
    const mirrorStalk = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.07), mats.claddingMat);
    mirrorStalk.position.set(side * 0.98, 0.76, -0.64);
    const mirrorCap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), mats.paintMat);
    mirrorCap.scale.set(1.1, 0.72, 1.05);
    mirrorCap.position.set(side * 1.11, 0.8, -0.62);
    const mirrorLed = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 0.02), mats.amberLedMat);
    mirrorLed.position.set(side * 1.11, 0.8, -0.73);
    bodyGroup.add(mirrorStalk, mirrorCap, mirrorLed);

    // Flush chrome door handles + lower rocker trim
    for (const dz of [-0.22, 0.64]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.036, 0.2), mats.chromeMat);
      handle.position.set(side * 1.03, 0.48, dz);
      bodyGroup.add(handle);
    }

    const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.2), mats.claddingMat);
    rocker.position.set(side * 0.98, -0.34, 0);
    const rockerAccent = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 2.05), mats.stripeMat);
    rockerAccent.position.set(side * 1.045, -0.31, 0);
    bodyGroup.add(rocker, rockerAccent);
  }

  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 4), mats.paintMat);
  sharkFin.position.set(0, 1.38, 1.16);
  sharkFin.rotation.x = -0.38;
  bodyGroup.add(sharkFin);

  // Sculpted curved rear roof spoiler (deforms slightly on damage)
  rearSpoilerGroup.position.set(0, 1.2, 1.44);
  const spoilerWing = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.07, 0.26), mats.paintMat);
  spoilerWing.rotation.x = -0.22;
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.03, 0.04), mats.brakeLightMat);
  thirdBrake.position.set(0, 0.01, 0.13);
  rearSpoilerGroup.add(spoilerWing, thirdBrake);
  bodyGroup.add(rearSpoilerGroup);

  // Curved widebody wheel arch flares framing the 0.48m SUV wheels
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
        new THREE.TorusGeometry(0.55, 0.055, 10, 24, Math.PI),
        mats.claddingMat
      );
      archTrim.rotation.y = Math.PI / 2;
      archTrim.position.set(side * 1.07, -0.34, az);
      bodyGroup.add(archTrim);
    }
  }

  // Interior steering wheel (visible through front windshield)
  steeringWheelGroup.position.set(-0.38, 0.72, -0.28);
  steeringWheelGroup.rotation.x = -0.3;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 8, 16), mats.darkMetalMat);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.025), mats.chromeMat);
  steeringWheelGroup.add(swRim, swSpoke);
  bodyGroup.add(steeringWheelGroup);

  // 3. SUV Front Bumper, Curved Twin-Bar Grille, Skid Plate & Swept Headlights
  frontBumperGroup.position.set(0, -0.22, -2.26);
  const lowerBumper = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.26, 0.32), mats.claddingMat);
  const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.14, 0.22), mats.chromeMat);
  frontSkid.position.set(0, -0.11, -0.09);
  frontSkid.rotation.x = 0.28;
  frontBumperGroup.add(lowerBumper, frontSkid);
  bodyGroup.add(frontBumperGroup);

  const grilleBacking = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.36, 0.08), mats.grilleMat);
  grilleBacking.position.set(0, 0.16, -2.35);
  const grilleBorderTop = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 0.1), mats.chromeMat);
  grilleBorderTop.position.set(0, 0.35, -2.36);
  const grilleBarMid = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.036, 0.09), mats.chromeMat);
  grilleBarMid.position.set(0, 0.18, -2.37);
  const grilleBadge = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mats.chromeMat);
  grilleBadge.scale.set(1.3, 0.9, 0.45);
  grilleBadge.position.set(0, 0.22, -2.41);
  bodyGroup.add(grilleBacking, grilleBorderTop, grilleBarMid, grilleBadge);

  for (const side of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(side * 0.68, 0.31, -2.28);
    hlGroup.rotation.y = side * -0.18;

    const hlHousing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.16), mats.darkMetalMat);
    const hlLens = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mats.headlightMat);
    hlLens.scale.set(1.5, 0.8, 0.55);
    hlLens.position.set(0, -0.01, -0.07);
    const drlBrow = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.032, 0.05), mats.drlMat);
    drlBrow.position.set(0, 0.075, -0.075);
    hlGroup.add(hlHousing, hlLens, drlBrow);
    bodyGroup.add(hlGroup);

    const fogLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12), mats.drlMat);
    fogLamp.rotation.x = Math.PI / 2;
    fogLamp.position.set(side * 0.78, -0.06, -2.39);
    bodyGroup.add(fogLamp);
  }

  // 4. Curved SUV Rear Fascia, Full-Width Wrap-Around Tail Bar & Dual Oval Exhausts
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.28, 0.3), mats.claddingMat);
  rearBumper.position.set(0, -0.22, 2.26);
  const rearSkid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.12), mats.chromeMat);
  rearSkid.position.set(0, -0.29, 2.4);
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.08, 0.09), mats.brakeLightMat);
  tailBar.position.set(0, 0.44, 2.38);
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.03), mats.plateMat);
  rearPlate.position.set(0, 0.14, 2.41);
  bodyGroup.add(rearBumper, rearSkid, tailBar, rearPlate);

  for (const side of [-1, 1]) {
    const cornerTail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.12), mats.brakeLightMat);
    cornerTail.position.set(side * 0.8, 0.42, 2.37);
    const revLamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.07), mats.reverseLightMat);
    revLamp.position.set(side * 0.48, 0.34, 2.39);
    const exhaust = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.07, 0.24, 12),
      mats.chromeMat
    );
    exhaust.rotation.x = Math.PI / 2;
    exhaust.scale.set(1.35, 1, 0.85);
    exhaust.position.set(side * 0.66, -0.26, 2.38);
    bodyGroup.add(cornerTail, revLamp, exhaust);
  }

  const { boostFlames, boostInnerFlames } = addBoostFlames(
    bodyGroup,
    mats,
    [
      [-0.66, -0.26, 2.42],
      [0.66, -0.26, 2.42],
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
      rimRatio: 0.62,
      spokeCount: 6,
      splitSpokes: false,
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
    rearDamageRestY: 1.2,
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
