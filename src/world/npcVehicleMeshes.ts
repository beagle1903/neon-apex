import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type TrafficVehicleKind = 'sedan' | 'taxi' | 'coupe' | 'van' | 'bus';

export const TRAFFIC_VEHICLE_KINDS: readonly TrafficVehicleKind[] = [
  'sedan',
  'taxi',
  'coupe',
  'van',
  'bus',
];

export interface TrafficKindGeometries {
  paint: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  headlight: THREE.BufferGeometry;
  taillight: THREE.BufferGeometry;
  accentLight: THREE.BufferGeometry | null;
  wheelOffsets: ReadonlyArray<readonly [number, number]>;
  wheelRadius: number;
  wheelWidth: number;
}

export interface TrafficWheelGeometries {
  tire: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
}

export interface PoliceInterceptorGeometries {
  blackBody: THREE.BufferGeometry;
  whiteBody: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  pushBarTrim: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  stripe: THREE.BufferGeometry;
  badge: THREE.BufferGeometry;
  headlight: THREE.BufferGeometry;
  taillight: THREE.BufferGeometry;
  redLightbar: THREE.BufferGeometry;
  blueLightbar: THREE.BufferGeometry;
  wheelTire: THREE.BufferGeometry;
  wheelRim: THREE.BufferGeometry;
  wheelRotor: THREE.BufferGeometry;
  wheelOffsets: ReadonlyArray<readonly [number, number]>;
  wheelRadius: number;
}

function normalizeAndMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    throw new Error('normalizeAndMerge requires at least one BufferGeometry');
  }

  const prepared: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal') {
        g.deleteAttribute(attrName);
      }
    }
    prepared.push(g);
    raw.dispose();
  }

  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge NPC vehicle geometries');
  }
  return merged;
}

function makeBox(
  w: number,
  h: number,
  l: number,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
  rotZ = 0
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, l);
  if (rotX !== 0) geo.rotateX(rotX);
  if (rotY !== 0) geo.rotateY(rotY);
  if (rotZ !== 0) geo.rotateZ(rotZ);
  geo.translate(x, y, z);
  return geo;
}

function makeCylinder(
  rTop: number,
  rBottom: number,
  height: number,
  radialSegments: number,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
  rotZ = 0
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, height, radialSegments);
  if (rotX !== 0) geo.rotateX(rotX);
  if (rotY !== 0) geo.rotateY(rotY);
  if (rotZ !== 0) geo.rotateZ(rotZ);
  geo.translate(x, y, z);
  return geo;
}

/**
 * Extrudes a 2D side profile defined in (z, y) coordinates (where -Z is forward, +Y is up)
 * symmetrically across width along the X axis.
 */
function makeSideProfile(
  points: ReadonlyArray<readonly [number, number]>,
  width: number,
  bevelThickness = 0.05,
  bevelSize = 0.04,
  bevelSegments = 1
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const coreDepth = Math.max(0.04, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreDepth,
    bevelEnabled: bevelThickness > 0 && bevelSize > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 1,
  });

  // Center extrusion on Z, then rotateY(-PI/2) so shape X -> local +Z and extrusion Z -> local -X
  geo.translate(0, 0, -coreDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function addSymmetricalBoxes(
  target: THREE.BufferGeometry[],
  w: number,
  h: number,
  l: number,
  absX: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
  rotZ = 0
): void {
  target.push(makeBox(w, h, l, -absX, y, z, rotX, -rotY, -rotZ));
  target.push(makeBox(w, h, l, absX, y, z, rotX, rotY, rotZ));
}

function addWheelArchFlares(
  target: THREE.BufferGeometry[],
  halfWidth: number,
  wheelOffsets: ReadonlyArray<readonly [number, number]>,
  radius: number,
  thickness = 0.06
): void {
  const frontZ = wheelOffsets[0][1];
  const rearZ = wheelOffsets[2][1];
  const archSpan = radius * 1.42;
  const archY = radius * 1.88;
  const sideLegH = radius * 0.82;
  const sideLegY = radius * 1.24;
  const legZOff = radius * 0.84;

  for (const wz of [frontZ, rearZ]) {
    addSymmetricalBoxes(target, thickness, 0.07, archSpan, halfWidth + thickness * 0.28, archY, wz);
    addSymmetricalBoxes(
      target,
      thickness,
      sideLegH,
      0.08,
      halfWidth + thickness * 0.25,
      sideLegY,
      wz - legZOff,
      0.24
    );
    addSymmetricalBoxes(
      target,
      thickness,
      sideLegH,
      0.08,
      halfWidth + thickness * 0.25,
      sideLegY,
      wz + legZOff,
      -0.24
    );
  }
}

function addSideMirrors(
  paintTarget: THREE.BufferGeometry[],
  trimTarget: THREE.BufferGeometry[],
  halfWidth: number,
  y: number,
  z: number,
  tall = false
): void {
  const stalkW = tall ? 0.14 : 0.12;
  const capW = tall ? 0.12 : 0.17;
  const capH = tall ? 0.26 : 0.11;
  const capL = tall ? 0.11 : 0.14;
  addSymmetricalBoxes(trimTarget, stalkW, 0.045, 0.06, halfWidth + stalkW * 0.35, y - 0.02, z);
  addSymmetricalBoxes(
    paintTarget,
    capW,
    capH,
    capL,
    halfWidth + stalkW * 0.82,
    y + (tall ? 0.05 : 0.01),
    z + 0.02
  );
}

/**
 * Builds a tire geometry along the X-axis with open annular sidewalls (radius rimR..outerR)
 * and a deeply recessed inner backing drum so 5-spoke rims and brake rotors remain unoccluded.
 */
function buildOpenTireGeometry(
  outerR: number,
  rimR: number,
  halfW: number,
  treadHalfW: number,
  radialSegments: number
): THREE.BufferGeometry {
  const sidewallR = outerR * 0.92;
  const shoulderW = halfW - treadHalfW;
  const shoulderMidX = treadHalfW + shoulderW * 0.5;

  // Open-ended tread barrel
  const tread = new THREE.CylinderGeometry(outerR, outerR, treadHalfW * 2, radialSegments, 1, true);
  tread.rotateZ(Math.PI / 2);

  // Open-ended chamfered shoulders (rotateZ(PI/2) maps +Y/rTop -> -X and -Y/rBottom -> +X)
  const shoulderRight = new THREE.CylinderGeometry(
    outerR,
    sidewallR,
    shoulderW,
    radialSegments,
    1,
    true
  );
  shoulderRight.rotateZ(Math.PI / 2);
  shoulderRight.translate(shoulderMidX, 0, 0);

  const shoulderLeft = new THREE.CylinderGeometry(
    sidewallR,
    outerR,
    shoulderW,
    radialSegments,
    1,
    true
  );
  shoulderLeft.rotateZ(Math.PI / 2);
  shoulderLeft.translate(-shoulderMidX, 0, 0);

  // Annular sidewall faces with a real center opening (rimR..sidewallR) so spokes are visible
  const ringRight = new THREE.RingGeometry(rimR, sidewallR, radialSegments);
  ringRight.rotateY(Math.PI / 2);
  ringRight.translate(halfW, 0, 0);

  const ringLeft = new THREE.RingGeometry(rimR, sidewallR, radialSegments);
  ringLeft.rotateY(-Math.PI / 2);
  ringLeft.translate(-halfW, 0, 0);

  // Deeply recessed dark inner backing drum behind the spokes/rotor
  const recessW = halfW * 1.24;
  const backingDrum = makeCylinder(
    rimR * 1.01,
    rimR * 1.01,
    recessW,
    radialSegments,
    0,
    0,
    0,
    0,
    0,
    Math.PI / 2
  );

  return normalizeAndMerge([tread, shoulderRight, shoulderLeft, ringRight, ringLeft, backingDrum]);
}

/**
 * Shared unit-radius traffic wheel geometries (radius = 1, width = 1, axle along X).
 * Scale each instance by (wheelWidth, wheelRadius, wheelRadius) and place at y = wheelRadius.
 */
export function buildTrafficWheelGeometries(): TrafficWheelGeometries {
  const rimR = 0.64;
  const tire = buildOpenTireGeometry(1.0, rimR, 0.5, 0.39, 12);

  const rimParts: THREE.BufferGeometry[] = [];
  // Bright outer rim lip rings framing the open sidewall cavity + center hubcap + 5 alloy spokes
  const lipLeft = new THREE.TorusGeometry(rimR, 0.05, 6, 14);
  lipLeft.rotateY(Math.PI / 2);
  lipLeft.translate(-0.47, 0, 0);
  const lipRight = new THREE.TorusGeometry(rimR, 0.05, 6, 14);
  lipRight.rotateY(Math.PI / 2);
  lipRight.translate(0.47, 0, 0);
  rimParts.push(lipLeft, lipRight);
  rimParts.push(makeCylinder(0.21, 0.21, 0.98, 10, 0, 0, 0, 0, 0, Math.PI / 2));
  for (let s = 0; s < 5; s++) {
    const angle = (s * Math.PI * 2) / 5;
    const spoke = new THREE.BoxGeometry(0.92, 0.61, 0.13);
    spoke.translate(0, 0.31, 0);
    spoke.rotateX(angle);
    rimParts.push(spoke);
  }

  return {
    tire,
    rim: normalizeAndMerge(rimParts),
  };
}

function buildSedanOrTaxiGeometries(isTaxi: boolean): TrafficKindGeometries {
  const paint: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const chrome: THREE.BufferGeometry[] = [];
  const headlight: THREE.BufferGeometry[] = [];
  const taillight: THREE.BufferGeometry[] = [];
  const accentLight: THREE.BufferGeometry[] = [];

  const bodyW = 1.88;
  const halfW = bodyW * 0.5;
  const roofH = isTaxi ? 1.44 : 1.4;
  const wheelRadius = 0.36;
  const wheelWidth = 0.26;
  const wheelOffsets: Array<[number, number]> = [
    [-halfW + 0.04, -1.26],
    [halfW - 0.04, -1.26],
    [-halfW + 0.04, 1.26],
    [halfW - 0.04, 1.26],
  ];

  // Sculpted lower body hull (sloped hood, crisp waist, tapered trunk)
  paint.push(
    makeSideProfile(
      [
        [-2.02, 0.3],
        [2.02, 0.32],
        [2.06, 0.68],
        [1.96, 0.92],
        [1.26, 0.96],
        [-1.02, 0.92],
        [-1.92, 0.78],
        [-2.06, 0.56],
      ],
      bodyW,
      0.06,
      0.04
    )
  );

  // Subtle hood power contour
  paint.push(makeBox(1.18, 0.06, 0.95, 0, 0.9, -1.46, -0.14));

  // Roof cap + A/B/C pillars framing the greenhouse
  paint.push(
    makeSideProfile(
      [
        [-0.56, roofH - 0.09],
        [0.82, roofH - 0.09],
        [0.74, roofH],
        [-0.48, roofH],
      ],
      1.48,
      0.05,
      0.03
    )
  );
  // A-pillars (lean rearward +Z going up)
  addSymmetricalBoxes(paint, 0.09, 0.64, 0.09, 0.71, 1.13, -0.76, 0.8);
  // B-pillars (dark trim for flush modern look)
  addSymmetricalBoxes(trim, 0.08, 0.44, 0.14, 0.73, 1.15, 0.12);
  // C-pillars (lean forward -Z going up)
  addSymmetricalBoxes(paint, 0.1, 0.6, 0.18, 0.72, 1.14, 1.0, -0.76);

  // Recessed tinted cabin glass core
  glass.push(
    makeSideProfile(
      [
        [-1.0, 0.9],
        [1.22, 0.92],
        [0.78, roofH - 0.06],
        [-0.52, roofH - 0.06],
      ],
      1.46,
      0.03,
      0.02
    )
  );

  // Front & rear bumpers, lower splitter, side skirts & wheel-well liners
  trim.push(makeBox(bodyW + 0.04, 0.24, 0.22, 0, 0.4, -2.02));
  trim.push(makeBox(bodyW + 0.04, 0.26, 0.22, 0, 0.42, 2.02));
  trim.push(makeBox(bodyW - 0.04, 0.12, 2.25, 0, 0.29, 0));
  // Recessed front radiator grille + lower intake
  trim.push(makeBox(0.96, 0.24, 0.08, 0, 0.64, -2.09));
  trim.push(makeBox(1.24, 0.12, 0.08, 0, 0.4, -2.12));
  // Rear lower diffuser valence
  trim.push(makeBox(1.36, 0.14, 0.08, 0, 0.36, 2.12));
  // Wheel arch cladding
  addWheelArchFlares(trim, halfW, wheelOffsets, wheelRadius, 0.055);
  // Side mirrors
  addSideMirrors(paint, trim, halfW, 0.97, -0.78, false);

  // Chrome accents: grille surround bar, beltline strips, door handles, plates, exhaust tips
  chrome.push(makeBox(1.02, 0.04, 0.06, 0, 0.76, -2.11));
  chrome.push(makeBox(0.94, 0.04, 0.05, 0, 0.64, -2.12));
  addSymmetricalBoxes(chrome, 0.03, 0.03, 2.05, halfW + 0.01, 0.92, 0.12);
  addSymmetricalBoxes(chrome, 0.04, 0.04, 0.16, halfW + 0.02, 0.82, -0.2);
  addSymmetricalBoxes(chrome, 0.04, 0.04, 0.16, halfW + 0.02, 0.82, 0.56);
  // Front & rear license plates
  chrome.push(makeBox(0.42, 0.12, 0.03, 0, 0.46, -2.13));
  chrome.push(makeBox(0.44, 0.13, 0.03, 0, 0.66, 2.12));
  // Dual exhaust tips
  chrome.push(makeCylinder(0.055, 0.055, 0.14, 8, -0.54, 0.34, 2.14, Math.PI / 2));
  chrome.push(makeCylinder(0.055, 0.055, 0.14, 8, 0.54, 0.34, 2.14, Math.PI / 2));

  // Wrap-around headlights + crisp DRL strips
  addSymmetricalBoxes(headlight, 0.38, 0.14, 0.12, 0.68, 0.7, -2.0);
  addSymmetricalBoxes(headlight, 0.1, 0.12, 0.24, 0.88, 0.71, -1.9);

  // Wrap-around taillights + high-mounted center 3rd brake light
  addSymmetricalBoxes(taillight, 0.42, 0.15, 0.1, 0.67, 0.78, 2.05);
  addSymmetricalBoxes(taillight, 0.1, 0.14, 0.22, 0.89, 0.78, 1.94);
  taillight.push(makeBox(0.46, 0.05, 0.06, 0, roofH - 0.12, 0.86));

  if (isTaxi) {
    // Iconic city cab checkered side band (segmented dark squares along both flanks)
    for (let k = 0; k < 7; k++) {
      const cz = -0.82 + k * 0.28;
      const cy = k % 2 === 0 ? 0.68 : 0.62;
      addSymmetricalBoxes(trim, 0.035, 0.065, 0.14, halfW + 0.015, cy, cz);
    }
    // Roof taxi beacon base + illuminated amber cab sign
    trim.push(makeBox(0.66, 0.06, 0.28, 0, roofH + 0.03, 0.04));
    accentLight.push(makeBox(0.58, 0.19, 0.22, 0, roofH + 0.15, 0.04));
  }

  return {
    paint: normalizeAndMerge(paint),
    trim: normalizeAndMerge(trim),
    glass: normalizeAndMerge(glass),
    chrome: normalizeAndMerge(chrome),
    headlight: normalizeAndMerge(headlight),
    taillight: normalizeAndMerge(taillight),
    accentLight: accentLight.length > 0 ? normalizeAndMerge(accentLight) : null,
    wheelOffsets,
    wheelRadius,
    wheelWidth,
  };
}

function buildCoupeGeometries(): TrafficKindGeometries {
  const paint: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const chrome: THREE.BufferGeometry[] = [];
  const headlight: THREE.BufferGeometry[] = [];
  const taillight: THREE.BufferGeometry[] = [];

  const bodyW = 1.94;
  const halfW = bodyW * 0.5;
  const wheelRadius = 0.36;
  const wheelWidth = 0.28;
  const wheelOffsets: Array<[number, number]> = [
    [-halfW + 0.04, -1.32],
    [halfW - 0.04, -1.32],
    [-halfW + 0.04, 1.3],
    [halfW - 0.04, 1.3],
  ];

  // Low-slung sporty fastback silhouette
  paint.push(
    makeSideProfile(
      [
        [-2.12, 0.26],
        [2.08, 0.28],
        [2.12, 0.66],
        [1.98, 0.88],
        [1.46, 0.91],
        [-0.92, 0.84],
        [-1.94, 0.68],
        [-2.14, 0.46],
      ],
      bodyW,
      0.06,
      0.04
    )
  );

  // Swept coupe roof + fastback C-pillars + integrated rear lip spoiler
  paint.push(
    makeSideProfile(
      [
        [-0.38, 1.18],
        [0.64, 1.18],
        [0.52, 1.26],
        [-0.28, 1.26],
      ],
      1.44,
      0.05,
      0.03
    )
  );
  addSymmetricalBoxes(paint, 0.08, 0.68, 0.09, 0.69, 1.02, -0.64, 0.98);
  addSymmetricalBoxes(paint, 0.1, 0.82, 0.14, 0.69, 1.04, 0.99, -1.12);
  // Subtle decklid spoiler + end uprights
  paint.push(makeBox(1.66, 0.06, 0.22, 0, 0.96, 1.98, -0.08));
  addSymmetricalBoxes(trim, 0.06, 0.1, 0.16, 0.62, 0.9, 1.97);

  // Sleek fastback glass
  glass.push(
    makeSideProfile(
      [
        [-0.94, 0.82],
        [1.38, 0.87],
        [0.6, 1.21],
        [-0.34, 1.21],
      ],
      1.42,
      0.03,
      0.02
    )
  );

  // Aggressive front splitter, wide intake grille, side skirts & rear diffuser
  trim.push(makeBox(bodyW + 0.04, 0.1, 0.34, 0, 0.27, -2.04));
  trim.push(makeBox(1.32, 0.22, 0.1, 0, 0.45, -2.14));
  addSymmetricalBoxes(trim, 0.09, 0.12, 2.38, halfW - 0.02, 0.26, 0);
  trim.push(makeBox(1.52, 0.2, 0.14, 0, 0.34, 2.12));
  // Diffuser vertical fins
  for (const fx of [-0.46, -0.16, 0.16, 0.46]) {
    trim.push(makeBox(0.04, 0.16, 0.16, fx, 0.34, 2.16));
  }
  addWheelArchFlares(trim, halfW, wheelOffsets, wheelRadius, 0.05);
  addSideMirrors(paint, trim, halfW, 0.89, -0.66, false);

  // Chrome accents: grille bar, door handles, quad exhaust tips, license plate
  chrome.push(makeBox(0.56, 0.04, 0.05, 0, 0.52, -2.17));
  addSymmetricalBoxes(chrome, 0.035, 0.035, 0.18, halfW + 0.02, 0.76, 0.08);
  chrome.push(makeBox(0.42, 0.12, 0.03, 0, 0.58, 2.15));
  for (const ex of [-0.64, -0.5, 0.5, 0.64]) {
    chrome.push(makeCylinder(0.048, 0.048, 0.14, 8, ex, 0.34, 2.19, Math.PI / 2));
  }

  // Razor-thin aggressive headlights + DRL blades
  addSymmetricalBoxes(headlight, 0.44, 0.1, 0.14, 0.68, 0.64, -2.02);
  addSymmetricalBoxes(headlight, 0.08, 0.09, 0.28, 0.9, 0.66, -1.92);

  // Full-width coupe LED taillight bar + bright outboard clusters + 3rd brake strip
  taillight.push(makeBox(1.66, 0.08, 0.08, 0, 0.74, 2.13));
  addSymmetricalBoxes(taillight, 0.36, 0.14, 0.1, 0.74, 0.75, 2.11);
  taillight.push(makeBox(0.42, 0.04, 0.06, 0, 1.18, 0.72));

  return {
    paint: normalizeAndMerge(paint),
    trim: normalizeAndMerge(trim),
    glass: normalizeAndMerge(glass),
    chrome: normalizeAndMerge(chrome),
    headlight: normalizeAndMerge(headlight),
    taillight: normalizeAndMerge(taillight),
    accentLight: null,
    wheelOffsets,
    wheelRadius,
    wheelWidth,
  };
}

function buildVanGeometries(): TrafficKindGeometries {
  const paint: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const chrome: THREE.BufferGeometry[] = [];
  const headlight: THREE.BufferGeometry[] = [];
  const taillight: THREE.BufferGeometry[] = [];
  const accentLight: THREE.BufferGeometry[] = [];

  const bodyW = 2.04;
  const halfW = bodyW * 0.5;
  const wheelRadius = 0.39;
  const wheelWidth = 0.28;
  const wheelOffsets: Array<[number, number]> = [
    [-halfW + 0.04, -1.58],
    [halfW - 0.04, -1.58],
    [-halfW + 0.04, 1.56],
    [halfW - 0.04, 1.56],
  ];

  // Commercial cargo van profile (stubby sloped hood, steep windshield, tall cargo box)
  paint.push(
    makeSideProfile(
      [
        [-2.46, 0.36],
        [2.48, 0.38],
        [2.48, 1.98],
        [2.32, 2.08],
        [-1.12, 2.06],
        [-1.34, 1.96],
        [-1.84, 1.24],
        [-2.38, 1.06],
        [-2.5, 0.68],
      ],
      bodyW,
      0.06,
      0.04
    )
  );

  // Sculpted side cargo panel ribs + sliding door track crease
  addSymmetricalBoxes(paint, 0.04, 0.12, 2.6, halfW + 0.01, 0.88, 0.84);
  addSymmetricalBoxes(trim, 0.04, 0.04, 1.4, halfW + 0.02, 1.24, 1.04);
  // Rear twin cargo door center seam
  trim.push(makeBox(0.05, 1.46, 0.06, 0, 1.26, 2.52));

  // Front windshield + front cab side windows only (solid paneled cargo rear)
  glass.push(makeBox(1.82, 0.78, 0.08, 0, 1.6, -1.635, 0.605));
  addSymmetricalBoxes(glass, 0.06, 0.56, 0.92, halfW + 0.005, 1.56, -1.02);
  // Rear upper cargo window pair
  addSymmetricalBoxes(glass, 0.68, 0.44, 0.06, 0.46, 1.68, 2.51);

  // Heavy utility front/rear step bumpers, lower cladding, slatted grille, roof rack rails
  trim.push(makeBox(bodyW + 0.08, 0.32, 0.28, 0, 0.46, -2.48));
  trim.push(makeBox(bodyW + 0.08, 0.3, 0.32, 0, 0.46, 2.5));
  addSymmetricalBoxes(trim, 0.07, 0.26, 4.7, halfW + 0.01, 0.46, 0);
  trim.push(makeBox(1.28, 0.34, 0.08, 0, 0.82, -2.53));
  // Roof utility rack rails + crossbars
  addSymmetricalBoxes(trim, 0.07, 0.09, 3.1, 0.8, 2.15, 0.62);
  for (const rz of [-0.62, 0.55, 1.72]) {
    trim.push(makeBox(1.62, 0.05, 0.08, 0, 2.17, rz));
  }
  addWheelArchFlares(trim, halfW, wheelOffsets, wheelRadius, 0.065);
  addSideMirrors(paint, trim, halfW, 1.38, -1.48, true);

  // Chrome accents: grille bars, door handles, license plates, exhaust
  chrome.push(makeBox(1.22, 0.04, 0.05, 0, 0.9, -2.56));
  chrome.push(makeBox(1.22, 0.04, 0.05, 0, 0.76, -2.56));
  addSymmetricalBoxes(chrome, 0.04, 0.06, 0.16, halfW + 0.03, 1.12, -0.74);
  chrome.push(makeBox(0.44, 0.13, 0.03, 0, 0.5, -2.63));
  chrome.push(makeBox(0.44, 0.13, 0.03, 0, 0.96, 2.53));
  chrome.push(makeCylinder(0.06, 0.06, 0.18, 8, -0.68, 0.34, 2.6, Math.PI / 2));

  // Commercial quad headlights
  addSymmetricalBoxes(headlight, 0.36, 0.22, 0.1, 0.78, 0.84, -2.48);

  // Tall vertical rear taillight columns + high-mounted 3rd brake light
  addSymmetricalBoxes(taillight, 0.18, 0.54, 0.1, 0.88, 1.12, 2.52);
  taillight.push(makeBox(0.46, 0.08, 0.08, 0, 2.02, 2.52));

  // Subtle amber front cab roof clearance markers
  for (const mx of [-0.55, 0, 0.55]) {
    accentLight.push(makeBox(0.14, 0.06, 0.08, mx, 2.08, -1.24));
  }

  return {
    paint: normalizeAndMerge(paint),
    trim: normalizeAndMerge(trim),
    glass: normalizeAndMerge(glass),
    chrome: normalizeAndMerge(chrome),
    headlight: normalizeAndMerge(headlight),
    taillight: normalizeAndMerge(taillight),
    accentLight: normalizeAndMerge(accentLight),
    wheelOffsets,
    wheelRadius,
    wheelWidth,
  };
}

function buildBusGeometries(): TrafficKindGeometries {
  const paint: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const chrome: THREE.BufferGeometry[] = [];
  const headlight: THREE.BufferGeometry[] = [];
  const taillight: THREE.BufferGeometry[] = [];
  const accentLight: THREE.BufferGeometry[] = [];

  const bodyW = 2.38;
  const halfW = bodyW * 0.5;
  const wheelRadius = 0.48;
  const wheelWidth = 0.34;
  const wheelOffsets: Array<[number, number]> = [
    [-halfW + 0.05, -2.55],
    [halfW - 0.05, -2.55],
    [-halfW + 0.05, 2.52],
    [halfW - 0.05, 2.52],
  ];

  // Modern low-floor metropolitan transit bus body
  paint.push(
    makeSideProfile(
      [
        [-4.16, 0.38],
        [4.18, 0.4],
        [4.2, 2.86],
        [4.02, 2.98],
        [-3.94, 2.98],
        [-4.16, 2.74],
        [-4.24, 1.32],
        [-4.22, 0.56],
      ],
      bodyW,
      0.06,
      0.04
    )
  );

  // Full panoramic dark window strip on both sides + tall front windscreen + rear upper window
  glass.push(makeBox(bodyW + 0.04, 1.06, 7.26, 0, 2.02, 0.12));
  glass.push(makeBox(2.14, 1.34, 0.1, 0, 1.88, -4.22, 0.07));
  glass.push(makeBox(1.94, 0.72, 0.08, 0, 2.16, 4.22));
  // Lower glazed entry door panels on curb side (+X)
  glass.push(makeBox(0.06, 1.56, 0.86, halfW + 0.02, 1.38, -3.28));
  glass.push(makeBox(0.06, 1.56, 0.94, halfW + 0.02, 1.38, 0.46));

  // Crisp vertical window mullions / body pillars separating passenger bays
  for (const pz of [-2.6, -1.45, -0.3, 1.25, 2.45, 3.65]) {
    addSymmetricalBoxes(paint, 0.08, 1.12, 0.18, halfW + 0.01, 2.02, pz);
  }
  // Rear engine bay louvered vents
  for (let v = 0; v < 4; v++) {
    trim.push(makeBox(1.56, 0.08, 0.06, 0, 0.84 + v * 0.18, 4.25));
  }

  // Heavy wrap-around transit bumpers, lower side skirts, twin rooftop HVAC pods
  trim.push(makeBox(bodyW + 0.08, 0.34, 0.28, 0, 0.52, -4.22));
  trim.push(makeBox(bodyW + 0.08, 0.34, 0.28, 0, 0.52, 4.22));
  addSymmetricalBoxes(trim, 0.06, 0.26, 8.12, halfW + 0.01, 0.5, 0);
  // Twin rooftop HVAC units
  trim.push(makeBox(1.66, 0.28, 2.1, 0, 3.12, -1.2));
  trim.push(makeBox(1.66, 0.28, 1.9, 0, 3.12, 1.55));
  // Front windshield destination header recess
  trim.push(makeBox(1.88, 0.38, 0.12, 0, 2.74, -4.18));
  addWheelArchFlares(trim, halfW, wheelOffsets, wheelRadius, 0.075);

  // Extended forward transit bus side mirrors
  addSymmetricalBoxes(trim, 0.12, 0.06, 0.38, halfW + 0.08, 2.15, -4.14);
  addSymmetricalBoxes(paint, 0.14, 0.42, 0.12, halfW + 0.16, 1.92, -4.32);

  // Chrome transit accent stripe + front badge bar + plates
  addSymmetricalBoxes(chrome, 0.04, 0.09, 8.05, halfW + 0.02, 1.32, 0);
  chrome.push(makeBox(0.96, 0.07, 0.06, 0, 1.04, -4.26));
  chrome.push(makeBox(0.48, 0.14, 0.04, 0, 0.56, -4.36));
  chrome.push(makeBox(0.48, 0.14, 0.04, 0, 0.56, 4.36));

  // Dual bus headlights + lower fog lamps
  addSymmetricalBoxes(headlight, 0.44, 0.18, 0.1, 0.86, 0.92, -4.25);
  addSymmetricalBoxes(headlight, 0.22, 0.11, 0.1, 0.88, 0.62, -4.28);

  // Vertical rear taillight pods + upper rear brake lamps
  addSymmetricalBoxes(taillight, 0.22, 0.52, 0.1, 0.98, 1.08, 4.24);
  addSymmetricalBoxes(taillight, 0.24, 0.14, 0.1, 0.96, 2.76, 4.22);

  // Glowing amber front LED destination display + roof clearance markers + side markers
  accentLight.push(makeBox(1.66, 0.26, 0.1, 0, 2.74, -4.23));
  for (const mx of [-0.72, 0, 0.72]) {
    accentLight.push(makeBox(0.16, 0.07, 0.08, mx, 2.98, -4.08));
  }
  for (const sz of [-3.4, -1.1, 1.2, 3.4]) {
    addSymmetricalBoxes(accentLight, 0.04, 0.07, 0.18, halfW + 0.03, 0.76, sz);
  }

  return {
    paint: normalizeAndMerge(paint),
    trim: normalizeAndMerge(trim),
    glass: normalizeAndMerge(glass),
    chrome: normalizeAndMerge(chrome),
    headlight: normalizeAndMerge(headlight),
    taillight: normalizeAndMerge(taillight),
    accentLight: normalizeAndMerge(accentLight),
    wheelOffsets,
    wheelRadius,
    wheelWidth,
  };
}

export function buildAllTrafficKindGeometries(): Record<TrafficVehicleKind, TrafficKindGeometries> {
  return {
    sedan: buildSedanOrTaxiGeometries(false),
    taxi: buildSedanOrTaxiGeometries(true),
    coupe: buildCoupeGeometries(),
    van: buildVanGeometries(),
    bus: buildBusGeometries(),
  };
}

/**
 * Shared procedural geometries for the 4 pooled Police Interceptor Cruisers.
 * All static parts are pre-merged per material so cruisers share GPU vertex buffers.
 */
export function buildPoliceInterceptorGeometries(): PoliceInterceptorGeometries {
  const blackBody: THREE.BufferGeometry[] = [];
  const whiteBody: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const pushBarTrim: THREE.BufferGeometry[] = [];
  const chrome: THREE.BufferGeometry[] = [];
  const stripe: THREE.BufferGeometry[] = [];
  const badge: THREE.BufferGeometry[] = [];
  const headlight: THREE.BufferGeometry[] = [];
  const taillight: THREE.BufferGeometry[] = [];
  const redLightbar: THREE.BufferGeometry[] = [];
  const blueLightbar: THREE.BufferGeometry[] = [];

  const bodyW = 1.98;
  const halfW = bodyW * 0.5;
  const wheelRadius = 0.37;
  const wheelOffsets: Array<[number, number]> = [
    [-0.95, -1.38],
    [0.95, -1.38],
    [-0.95, 1.38],
    [0.95, 1.38],
  ];

  // 1. Classic black-and-white interceptor sculpted body clips
  // Front muscular black hood & fender clip
  blackBody.push(
    makeSideProfile(
      [
        [-2.24, 0.28],
        [-0.78, 0.28],
        [-0.78, 0.94],
        [-1.08, 0.93],
        [-2.06, 0.78],
        [-2.28, 0.54],
      ],
      bodyW,
      0.06,
      0.04
    )
  );
  // Sculpted hood power bulge
  blackBody.push(makeBox(1.12, 0.08, 1.08, 0, 0.9, -1.52, -0.14));

  // Center crisp white cruiser doors section
  whiteBody.push(
    makeSideProfile(
      [
        [-0.82, 0.3],
        [0.92, 0.3],
        [0.92, 0.96],
        [-0.82, 0.94],
      ],
      bodyW + 0.02,
      0.05,
      0.03
    )
  );

  // Rear black haunches & sculpted trunk deck
  blackBody.push(
    makeSideProfile(
      [
        [0.88, 0.3],
        [2.22, 0.32],
        [2.28, 0.72],
        [2.16, 0.96],
        [1.36, 0.98],
        [0.88, 0.96],
      ],
      bodyW,
      0.06,
      0.04
    )
  );

  // 2. Greenhouse, white interceptor roof, black A/B/C pillars & pursuit rear spoiler
  whiteBody.push(
    makeSideProfile(
      [
        [-0.58, 1.34],
        [0.86, 1.34],
        [0.76, 1.43],
        [-0.48, 1.43],
      ],
      1.54,
      0.05,
      0.03
    )
  );
  // Center white lightbar pod housing
  whiteBody.push(makeBox(0.24, 0.14, 0.24, 0, 1.56, 0.02));
  // Front & rear white license plates
  whiteBody.push(makeBox(0.42, 0.12, 0.03, 0, 0.44, -2.31));
  whiteBody.push(makeBox(0.44, 0.13, 0.03, 0, 0.64, 2.31));

  // Raked tinted cabin glass
  glass.push(
    makeSideProfile(
      [
        [-1.08, 0.91],
        [1.36, 0.95],
        [0.82, 1.37],
        [-0.54, 1.37],
      ],
      1.52,
      0.03,
      0.02
    )
  );

  // A/B/C pillars
  addSymmetricalBoxes(blackBody, 0.09, 0.68, 0.1, 0.74, 1.14, -0.81, 0.86);
  addSymmetricalBoxes(blackBody, 0.08, 0.46, 0.14, 0.76, 1.16, 0.1);
  addSymmetricalBoxes(blackBody, 0.11, 0.68, 0.2, 0.74, 1.16, 1.09, -0.9);

  // Side mirrors + sculpted wheel-arch flares + low pursuit trunk spoiler
  addSideMirrors(blackBody, pushBarTrim, halfW, 0.98, -0.82, false);
  addWheelArchFlares(blackBody, halfW, wheelOffsets, wheelRadius, 0.06);
  blackBody.push(makeBox(1.82, 0.07, 0.24, 0, 1.04, 2.12, -0.06));
  addSymmetricalBoxes(blackBody, 0.08, 0.12, 0.18, 0.72, 0.98, 2.12);

  // 3. Heavy-duty tactical push-bar / PIT bumper, grille, spotlights, diffuser & twin antennas
  // Vertical heavy ram uprights + angled lower skid braces
  addSymmetricalBoxes(pushBarTrim, 0.11, 0.58, 0.16, 0.46, 0.58, -2.35);
  addSymmetricalBoxes(pushBarTrim, 0.08, 0.26, 0.24, 0.46, 0.34, -2.26, -0.42);
  // Twin horizontal ram bars + wrap-around headlight guard wings
  pushBarTrim.push(makeBox(1.16, 0.09, 0.11, 0, 0.75, -2.4));
  pushBarTrim.push(makeBox(1.16, 0.09, 0.11, 0, 0.45, -2.4));
  addSymmetricalBoxes(pushBarTrim, 0.34, 0.06, 0.08, 0.74, 0.74, -2.36, 0, 0.18);
  addSymmetricalBoxes(pushBarTrim, 0.34, 0.06, 0.08, 0.74, 0.48, -2.36, 0, 0.18);
  // Recessed black honeycomb front grille + lower bumper air dam
  pushBarTrim.push(makeBox(1.06, 0.26, 0.08, 0, 0.63, -2.29));
  pushBarTrim.push(makeBox(1.56, 0.15, 0.1, 0, 0.35, -2.28));
  // Lower rocker side skirts & rear aggressive diffuser with vertical strakes
  addSymmetricalBoxes(pushBarTrim, 0.08, 0.13, 2.48, halfW - 0.01, 0.29, 0.02);
  pushBarTrim.push(makeBox(1.62, 0.22, 0.14, 0, 0.36, 2.28));
  for (const fx of [-0.42, -0.14, 0.14, 0.42]) {
    pushBarTrim.push(makeBox(0.04, 0.18, 0.16, fx, 0.36, 2.32));
  }
  // Aerodynamic roof lightbar mounting rail + dark end caps
  pushBarTrim.push(makeBox(1.26, 0.07, 0.28, 0, 1.46, 0.02));
  addSymmetricalBoxes(pushBarTrim, 0.08, 0.15, 0.26, 0.62, 1.56, 0.02);
  // A-pillar police pursuit spotlights (housing)
  addSymmetricalBoxes(pushBarTrim, 0.14, 0.14, 0.16, 0.92, 1.07, -0.94);
  // Twin flexible whip radio antennas on rear deck (leaning slightly rearward)
  pushBarTrim.push(makeCylinder(0.012, 0.022, 0.62, 6, -0.56, 1.28, 1.72, 0.14));
  pushBarTrim.push(makeCylinder(0.01, 0.018, 0.46, 6, 0.56, 1.2, 1.76, 0.1));

  // 4. Chrome accents: grille surround, door handles, spotlight bezels, quad exhaust tips
  chrome.push(makeBox(1.12, 0.04, 0.06, 0, 0.77, -2.31));
  chrome.push(makeBox(1.04, 0.035, 0.06, 0, 0.63, -2.32));
  addSymmetricalBoxes(chrome, 0.04, 0.04, 0.18, halfW + 0.025, 0.82, -0.22);
  addSymmetricalBoxes(chrome, 0.04, 0.04, 0.18, halfW + 0.025, 0.82, 0.54);
  addSymmetricalBoxes(chrome, 0.11, 0.11, 0.04, 0.92, 1.07, -1.03);
  for (const ex of [-0.66, -0.52, 0.52, 0.66]) {
    chrome.push(makeCylinder(0.052, 0.052, 0.16, 8, ex, 0.35, 2.34, Math.PI / 2));
  }

  // 5. Cyan interceptor pursuit stripes & gold police door shield badges
  addSymmetricalBoxes(stripe, 0.035, 0.09, 1.72, halfW + 0.02, 0.56, 0.05);
  addSymmetricalBoxes(stripe, 0.035, 0.045, 0.52, halfW + 0.015, 0.66, -1.52);
  stripe.push(makeBox(1.24, 0.05, 0.04, 0, 0.86, 2.28));

  // Layered police door shield emblem + front/rear crest
  addSymmetricalBoxes(badge, 0.04, 0.22, 0.2, halfW + 0.025, 0.71, -0.06);
  addSymmetricalBoxes(badge, 0.045, 0.14, 0.14, halfW + 0.03, 0.71, -0.06, Math.PI / 4);
  badge.push(makeBox(0.14, 0.1, 0.04, 0, 0.64, -2.33));

  // 6. Aggressive LED headlights + DRL eyebrows + rear full-width interceptor taillights
  addSymmetricalBoxes(headlight, 0.42, 0.13, 0.1, 0.72, 0.66, -2.26);
  addSymmetricalBoxes(headlight, 0.46, 0.04, 0.12, 0.72, 0.75, -2.24);
  addSymmetricalBoxes(headlight, 0.1, 0.12, 0.24, 0.94, 0.67, -2.14);

  addSymmetricalBoxes(taillight, 0.48, 0.16, 0.1, 0.7, 0.76, 2.28);
  taillight.push(makeBox(1.64, 0.05, 0.08, 0, 0.76, 2.29));
  taillight.push(makeBox(0.46, 0.05, 0.06, 0, 1.32, 0.92));

  // 7. Dynamic flashing red & blue lightbar lenses + front grille wig-wag strobes
  redLightbar.push(makeBox(0.45, 0.14, 0.22, -0.35, 1.56, 0.02));
  redLightbar.push(makeBox(0.22, 0.07, 0.06, -0.24, 0.68, -2.33));
  redLightbar.push(makeBox(0.18, 0.06, 0.06, -0.34, 1.3, 1.02));

  blueLightbar.push(makeBox(0.45, 0.14, 0.22, 0.35, 1.56, 0.02));
  blueLightbar.push(makeBox(0.22, 0.07, 0.06, 0.24, 0.68, -2.33));
  blueLightbar.push(makeBox(0.18, 0.06, 0.06, 0.34, 1.3, 1.02));

  // 8. Pursuit interceptor wheels (open-sidewall tire + deep-dish 5-spoke rim + visible brake rotor)
  const rimR = wheelRadius * 0.65;
  const wheelTire = buildOpenTireGeometry(wheelRadius, rimR, 0.145, 0.11, 14);
  const rimLipL = new THREE.TorusGeometry(rimR, 0.02, 6, 14);
  rimLipL.rotateY(Math.PI / 2);
  rimLipL.translate(-0.136, 0, 0);
  const rimLipR = new THREE.TorusGeometry(rimR, 0.02, 6, 14);
  rimLipR.rotateY(Math.PI / 2);
  rimLipR.translate(0.136, 0, 0);
  const rimParts: THREE.BufferGeometry[] = [
    rimLipL,
    rimLipR,
    makeCylinder(rimR * 0.4, rimR * 0.4, 0.288, 10, 0, 0, 0, 0, 0, Math.PI / 2),
  ];
  for (let s = 0; s < 5; s++) {
    const angle = (s * Math.PI * 2) / 5;
    const spoke = new THREE.BoxGeometry(0.272, rimR * 0.94, 0.052);
    spoke.translate(0, rimR * 0.48, 0);
    spoke.rotateX(angle);
    rimParts.push(spoke);
  }
  const rotorParts: THREE.BufferGeometry[] = [
    makeCylinder(rimR * 0.82, rimR * 0.82, 0.216, 12, 0, 0, 0, 0, 0, Math.PI / 2),
  ];

  return {
    blackBody: normalizeAndMerge(blackBody),
    whiteBody: normalizeAndMerge(whiteBody),
    glass: normalizeAndMerge(glass),
    pushBarTrim: normalizeAndMerge(pushBarTrim),
    chrome: normalizeAndMerge(chrome),
    stripe: normalizeAndMerge(stripe),
    badge: normalizeAndMerge(badge),
    headlight: normalizeAndMerge(headlight),
    taillight: normalizeAndMerge(taillight),
    redLightbar: normalizeAndMerge(redLightbar),
    blueLightbar: normalizeAndMerge(blueLightbar),
    wheelTire,
    wheelRim: normalizeAndMerge(rimParts),
    wheelRotor: normalizeAndMerge(rotorParts),
    wheelOffsets,
    wheelRadius,
  };
}

export function disposeTrafficKindGeometries(
  map: Record<TrafficVehicleKind, TrafficKindGeometries>
): void {
  for (const kind of TRAFFIC_VEHICLE_KINDS) {
    const g = map[kind];
    g.paint.dispose();
    g.trim.dispose();
    g.glass.dispose();
    g.chrome.dispose();
    g.headlight.dispose();
    g.taillight.dispose();
    g.accentLight?.dispose();
  }
}

export function disposePoliceInterceptorGeometries(g: PoliceInterceptorGeometries): void {
  g.blackBody.dispose();
  g.whiteBody.dispose();
  g.glass.dispose();
  g.pushBarTrim.dispose();
  g.chrome.dispose();
  g.stripe.dispose();
  g.badge.dispose();
  g.headlight.dispose();
  g.taillight.dispose();
  g.redLightbar.dispose();
  g.blueLightbar.dispose();
  g.wheelTire.dispose();
  g.wheelRim.dispose();
  g.wheelRotor.dispose();
}
