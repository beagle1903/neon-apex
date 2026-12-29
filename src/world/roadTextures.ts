import * as THREE from 'three';
import { createRng } from './noise';

export interface RoadTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface RoadTextureSet {
  cityAvenue: RoadTextureBundle;
  cityIntersection: RoadTextureBundle;
  highway: RoadTextureBundle;
  bridgeDeck: RoadTextureBundle;
}

function makeCanvas(size: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeBundle(
  albedoCanvas: HTMLCanvasElement,
  bumpCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number
): RoadTextureBundle {
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.anisotropy = 4;

  return { map, bumpMap, roughnessMap };
}

function paintAsphaltBase(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  baseHex: string
): void {
  const rng = createRng(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  // Subtle tonal patches so the asphalt feels organic, never uniform flat color
  for (let i = 0; i < 48; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 18 + rng() * 58;
    const h = 18 + rng() * 64;
    const shade = rng() > 0.5 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.055)';
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, w, h);

    rCtx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(90,90,90,0.08)';
    rCtx.fillRect(x, y, w, h);
  }

  // Fine mineral aggregate flecks across albedo, bump, and roughness
  const flecks = 4200;
  for (let i = 0; i < flecks; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const w = rng() < 0.72 ? 2 : 3;
    const h = rng() < 0.72 ? 2 : 3;
    const roll = rng();

    if (roll < 0.36) {
      ctx.fillStyle = '#1b2028';
      bCtx.fillStyle = '#5e5e5e';
      rCtx.fillStyle = '#e0e0e0';
    } else if (roll < 0.74) {
      ctx.fillStyle = '#323a47';
      bCtx.fillStyle = '#9a9a9a';
      rCtx.fillStyle = '#cccccc';
    } else {
      ctx.fillStyle = '#485263';
      bCtx.fillStyle = '#bdbdbd';
      rCtx.fillStyle = '#bababa';
    }
    ctx.fillRect(x, y, w, h);
    bCtx.fillRect(x, y, w, h);
    rCtx.fillRect(x, y, w, h);
  }
}

function paintTireTrack(
  ctx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  xCenter: number,
  width: number,
  size: number,
  alpha = 0.14
): void {
  const grad = ctx.createLinearGradient(xCenter - width * 0.5, 0, xCenter + width * 0.5, 0);
  grad.addColorStop(0, 'rgba(12, 16, 22, 0)');
  grad.addColorStop(0.5, `rgba(12, 16, 22, ${alpha})`);
  grad.addColorStop(1, 'rgba(12, 16, 22, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(xCenter - width * 0.5, 0, width, size);

  // Worn rubber tracks are slightly smoother (lower roughness -> subtle sheen)
  const rGrad = rCtx.createLinearGradient(xCenter - width * 0.5, 0, xCenter + width * 0.5, 0);
  rGrad.addColorStop(0, 'rgba(110, 110, 110, 0)');
  rGrad.addColorStop(0.5, 'rgba(105, 105, 105, 0.34)');
  rGrad.addColorStop(1, 'rgba(110, 110, 110, 0)');
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(xCenter - width * 0.5, 0, width, size);
}

function paintTarCracks(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  size: number,
  seed: number,
  count: number
): void {
  const rng = createRng(seed);
  ctx.lineWidth = 1.6;
  bCtx.lineWidth = 1.8;
  rCtx.lineWidth = 2.4;

  for (let c = 0; c < count; c++) {
    let x = size * (0.1 + rng() * 0.8);
    let y = rng() * size;
    const steps = 6 + Math.floor(rng() * 8);
    const horizontal = rng() > 0.45;

    ctx.strokeStyle = 'rgba(13, 16, 22, 0.58)';
    bCtx.strokeStyle = '#383838';
    rCtx.strokeStyle = '#686868'; // Tar sealer is glossier than surrounding aggregate

    ctx.beginPath();
    bCtx.beginPath();
    rCtx.beginPath();
    ctx.moveTo(x, y);
    bCtx.moveTo(x, y);
    rCtx.moveTo(x, y);

    for (let s = 0; s < steps; s++) {
      if (horizontal) {
        x += (rng() - 0.35) * 28;
        y += (rng() - 0.5) * 14;
      } else {
        x += (rng() - 0.5) * 16;
        y += (rng() - 0.3) * 32;
      }
      ctx.lineTo(x, y);
      bCtx.lineTo(x, y);
      rCtx.lineTo(x, y);
    }

    ctx.stroke();
    bCtx.stroke();
    rCtx.stroke();
  }
}

function paintStormDrain(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.fillStyle = '#1f252e';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);

  bCtx.fillStyle = '#2a2a2a';
  bCtx.fillRect(x, y, w, h);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(x, y, w, h);

  ctx.fillStyle = '#0c1017';
  bCtx.fillStyle = '#121212';
  const slots = 5;
  const gap = h / (slots + 1);
  for (let i = 1; i <= slots; i++) {
    ctx.fillRect(x + 2, y + i * gap - 1.5, w - 4, 2.5);
    bCtx.fillRect(x + 2, y + i * gap - 1.5, w - 4, 2.5);
  }
}

function createCityAvenueBundle(): RoadTextureBundle {
  const size = 512;
  const { canvas: c, ctx } = makeCanvas(size);
  const { canvas: b, ctx: bCtx } = makeCanvas(size);
  const { canvas: r, ctx: rCtx } = makeCanvas(size);

  paintAsphaltBase(ctx, bCtx, rCtx, size, 3701, '#262d37');

  // Concrete gutter channels along both curbs (left & right 4.2%)
  const gutterW = Math.round(size * 0.044);
  for (const gx of [0, size - gutterW]) {
    ctx.fillStyle = '#475160';
    ctx.fillRect(gx, 0, gutterW, size);
    bCtx.fillStyle = '#9e9e9e';
    bCtx.fillRect(gx, 0, gutterW, size);
    rCtx.fillStyle = '#c4c4c4';
    rCtx.fillRect(gx, 0, gutterW, size);

    // Subtle gutter concrete joint seams
    ctx.fillStyle = '#2b3340';
    for (let y = 0; y < size; y += 64) {
      ctx.fillRect(gx, y, gutterW, 2);
      bCtx.fillStyle = '#4a4a4a';
      bCtx.fillRect(gx, y, gutterW, 2);
    }
  }

  // Dark gutter-to-asphalt joint seam
  ctx.fillStyle = '#161b22';
  ctx.fillRect(gutterW, 0, 3, size);
  ctx.fillRect(size - gutterW - 3, 0, 3, size);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(gutterW, 0, 3, size);
  bCtx.fillRect(size - gutterW - 3, 0, 3, size);

  // Storm drain grates tucked against the curbs
  paintStormDrain(ctx, bCtx, rCtx, gutterW - 14, 118, 13, 30);
  paintStormDrain(ctx, bCtx, rCtx, size - gutterW + 1, 356, 13, 30);

  // 4-lane dual wheel-wear tracks (centers of lanes at u = 0.16, 0.38, 0.62, 0.84)
  const laneCenters = [0.165, 0.385, 0.615, 0.835];
  for (const lc of laneCenters) {
    paintTireTrack(ctx, rCtx, (lc - 0.042) * size, size * 0.055, size, 0.15);
    paintTireTrack(ctx, rCtx, (lc + 0.042) * size, size * 0.055, size, 0.15);
  }

  // Subtle longitudinal asphalt paving seam along center & lanes
  ctx.fillStyle = 'rgba(15, 19, 25, 0.38)';
  ctx.fillRect(size * 0.5 - 1, 0, 2, size);
  ctx.fillRect(size * 0.275 - 1, 0, 2, size);
  ctx.fillRect(size * 0.725 - 1, 0, 2, size);

  paintTarCracks(ctx, bCtx, rCtx, size, 3709, 9);

  // Painted solid white edge lines
  ctx.fillStyle = '#dfe6ef';
  rCtx.fillStyle = '#b0b0b0';
  const edgeOffset = gutterW + 7;
  ctx.fillRect(edgeOffset, 0, 4, size);
  ctx.fillRect(size - edgeOffset - 4, 0, 4, size);
  rCtx.fillRect(edgeOffset, 0, 4, size);
  rCtx.fillRect(size - edgeOffset - 4, 0, 4, size);

  // Painted dashed white lane dividers (2 dashes per tile -> 6 per 58m avenue segment)
  for (const lx of [Math.round(size * 0.275) - 2, Math.round(size * 0.725) - 2]) {
    for (const dy of [28, 284]) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(lx, dy, 5, 118);
      rCtx.fillStyle = '#b0b0b0';
      rCtx.fillRect(lx, dy, 5, 118);
    }
  }

  // Crisp double-yellow center divider
  ctx.fillStyle = '#f5c518';
  rCtx.fillStyle = '#a8a8a8';
  const mid = size * 0.5;
  ctx.fillRect(mid - 7, 0, 5, size);
  ctx.fillRect(mid + 2, 0, 5, size);
  rCtx.fillRect(mid - 7, 0, 5, size);
  rCtx.fillRect(mid + 2, 0, 5, size);

  return finalizeBundle(c, b, r, 1, 3);
}

function createCityIntersectionBundle(): RoadTextureBundle {
  const size = 512;
  const { canvas: c, ctx } = makeCanvas(size);
  const { canvas: b, ctx: bCtx } = makeCanvas(size);
  const { canvas: r, ctx: rCtx } = makeCanvas(size);

  paintAsphaltBase(ctx, bCtx, rCtx, size, 3719, '#242b35');

  // Subtle criss-crossing wheel tracks across both N-S and E-W lanes
  const lanes = [0.165, 0.385, 0.615, 0.835];
  for (const lc of lanes) {
    paintTireTrack(ctx, rCtx, lc * size, size * 0.08, size, 0.11);

    // Horizontal (E-W) lane wear
    const yCenter = lc * size;
    const h = size * 0.08;
    const grad = ctx.createLinearGradient(0, yCenter - h * 0.5, 0, yCenter + h * 0.5);
    grad.addColorStop(0, 'rgba(12, 16, 22, 0)');
    grad.addColorStop(0.5, 'rgba(12, 16, 22, 0.1)');
    grad.addColorStop(1, 'rgba(12, 16, 22, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, yCenter - h * 0.5, size, h);
  }

  // Subtle corner curb-gutter aprons so intersection corners match straight avenue gutters
  const corner = Math.round(size * 0.044);
  ctx.fillStyle = '#475160';
  ctx.fillRect(0, 0, corner, corner);
  ctx.fillRect(size - corner, 0, corner, corner);
  ctx.fillRect(0, size - corner, corner, corner);
  ctx.fillRect(size - corner, size - corner, corner, corner);

  // Subtle asphalt patch seam + tar cracks
  ctx.strokeStyle = 'rgba(13, 16, 22, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(110, 290, 96, 68);
  paintTarCracks(ctx, bCtx, rCtx, size, 3727, 7);

  // Cast-iron utility manhole cover offset slightly from center
  const mhX = Math.round(size * 0.62);
  const mhY = Math.round(size * 0.38);
  const mhR = 17;

  ctx.fillStyle = '#181e27';
  ctx.beginPath();
  ctx.arc(mhX, mhY, mhR + 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#3b4453';
  ctx.beginPath();
  ctx.arc(mhX, mhY, mhR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1e2530';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(mhX, mhY, mhR * 0.62, 0, Math.PI * 2);
  ctx.stroke();

  bCtx.fillStyle = '#444444';
  bCtx.beginPath();
  bCtx.arc(mhX, mhY, mhR + 2, 0, Math.PI * 2);
  bCtx.fill();
  bCtx.fillStyle = '#a8a8a8';
  bCtx.beginPath();
  bCtx.arc(mhX, mhY, mhR - 1, 0, Math.PI * 2);
  bCtx.fill();

  rCtx.fillStyle = '#707070';
  rCtx.beginPath();
  rCtx.arc(mhX, mhY, mhR, 0, Math.PI * 2);
  rCtx.fill();

  return finalizeBundle(c, b, r, 1, 1);
}

function createWildernessHighwayBundle(): RoadTextureBundle {
  const size = 512;
  const { canvas: c, ctx } = makeCanvas(size);
  const { canvas: b, ctx: bCtx } = makeCanvas(size);
  const { canvas: r, ctx: rCtx } = makeCanvas(size);

  paintAsphaltBase(ctx, bCtx, rCtx, size, 3733, '#29303a');

  // Gravel/dirt shoulder margins at outer edges (u in 0..0.095 and 0.905..1.0)
  const shoulderW = Math.round(size * 0.098);
  const rng = createRng(3739);

  const leftGrad = ctx.createLinearGradient(0, 0, shoulderW + 10, 0);
  leftGrad.addColorStop(0, '#8d8c7a');
  leftGrad.addColorStop(0.72, '#6f7268');
  leftGrad.addColorStop(1, 'rgba(41, 48, 58, 0)');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, shoulderW + 10, size);

  const rightGrad = ctx.createLinearGradient(size, 0, size - shoulderW - 10, 0);
  rightGrad.addColorStop(0, '#8d8c7a');
  rightGrad.addColorStop(0.72, '#6f7268');
  rightGrad.addColorStop(1, 'rgba(41, 48, 58, 0)');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(size - shoulderW - 10, 0, shoulderW + 10, size);

  // Pebble grain on shoulders
  for (let i = 0; i < 650; i++) {
    const onRight = rng() > 0.5;
    const x = onRight ? size - rng() * shoulderW : rng() * shoulderW;
    const y = rng() * size;
    ctx.fillStyle = rng() > 0.5 ? '#a29f8d' : '#585c54';
    ctx.fillRect(x, y, 2, 2);
    bCtx.fillStyle = rng() > 0.5 ? '#c8c8c8' : '#505050';
    bCtx.fillRect(x, y, 2, 2);
    rCtx.fillStyle = '#f0f0f0';
    rCtx.fillRect(x, y, 3, 3);
  }

  // Two wide highway lanes with realistic dual wheel tracks
  for (const lc of [0.31, 0.69]) {
    paintTireTrack(ctx, rCtx, (lc - 0.065) * size, size * 0.085, size, 0.16);
    paintTireTrack(ctx, rCtx, (lc + 0.065) * size, size * 0.085, size, 0.16);
  }

  paintTarCracks(ctx, bCtx, rCtx, size, 3747, 10);

  // Crisp solid white edge fog lines
  const edgeX = Math.round(size * 0.125);
  ctx.fillStyle = '#e5ecf4';
  rCtx.fillStyle = '#b4b4b4';
  ctx.fillRect(edgeX, 0, 7, size);
  ctx.fillRect(size - edgeX - 7, 0, 7, size);
  rCtx.fillRect(edgeX, 0, 7, size);
  rCtx.fillRect(size - edgeX - 7, 0, 7, size);

  // Crisp dashed yellow centerline (2 dashes per 16m tile -> 4.5m dash / 3.5m gap)
  const mid = Math.round(size * 0.5) - 4;
  ctx.fillStyle = '#facc15';
  rCtx.fillStyle = '#aaaaaa';
  ctx.fillRect(mid, 24, 8, 146);
  ctx.fillRect(mid, 280, 8, 146);
  rCtx.fillRect(mid, 24, 8, 146);
  rCtx.fillRect(mid, 280, 8, 146);

  return finalizeBundle(c, b, r, 1, 1);
}

function createBridgeDeckBundle(): RoadTextureBundle {
  const size = 512;
  const { canvas: c, ctx } = makeCanvas(size);
  const { canvas: b, ctx: bCtx } = makeCanvas(size);
  const { canvas: r, ctx: rCtx } = makeCanvas(size);

  paintAsphaltBase(ctx, bCtx, rCtx, size, 3761, '#262d37');

  // Steel-bordered drainage channels flanking the bridge railings
  const marginW = Math.round(size * 0.048);
  for (const mx of [0, size - marginW]) {
    ctx.fillStyle = '#3b4452';
    ctx.fillRect(mx, 0, marginW, size);
    bCtx.fillStyle = '#a4a4a4';
    bCtx.fillRect(mx, 0, marginW, size);
    rCtx.fillStyle = '#9c9c9c';
    rCtx.fillRect(mx, 0, marginW, size);
  }

  // Subtle transverse bridge deck expansion micro-seams
  ctx.fillStyle = 'rgba(14, 18, 24, 0.36)';
  bCtx.fillStyle = '#484848';
  for (const jy of [0, 256]) {
    ctx.fillRect(marginW, jy, size - marginW * 2, 3);
    bCtx.fillRect(marginW, jy, size - marginW * 2, 3);
  }

  // 4-lane bridge wheel tracks
  for (const lc of [0.165, 0.385, 0.615, 0.835]) {
    paintTireTrack(ctx, rCtx, (lc - 0.04) * size, size * 0.055, size, 0.14);
    paintTireTrack(ctx, rCtx, (lc + 0.04) * size, size * 0.055, size, 0.14);
  }

  // Crisp solid white edge lines
  ctx.fillStyle = '#e2e8f0';
  rCtx.fillStyle = '#b0b0b0';
  const edgeX = marginW + 6;
  ctx.fillRect(edgeX, 0, 5, size);
  ctx.fillRect(size - edgeX - 5, 0, 5, size);
  rCtx.fillRect(edgeX, 0, 5, size);
  rCtx.fillRect(size - edgeX - 5, 0, 5, size);

  // Dashed white lane dividers
  for (const lx of [Math.round(size * 0.275) - 2, Math.round(size * 0.725) - 2]) {
    for (const dy of [28, 284]) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(lx, dy, 5, 118);
      rCtx.fillStyle = '#b0b0b0';
      rCtx.fillRect(lx, dy, 5, 118);
    }
  }

  // Double-yellow center divider
  const mid = size * 0.5;
  ctx.fillStyle = '#facc15';
  rCtx.fillStyle = '#a8a8a8';
  ctx.fillRect(mid - 7, 0, 5, size);
  ctx.fillRect(mid + 2, 0, 5, size);
  rCtx.fillRect(mid - 7, 0, 5, size);
  rCtx.fillRect(mid + 2, 0, 5, size);

  return finalizeBundle(c, b, r, 1, 1);
}

let cachedRoadTextures: RoadTextureSet | null = null;

export function getRoadTextureSet(): RoadTextureSet | null {
  if (typeof document === 'undefined') return null;
  if (!cachedRoadTextures) {
    cachedRoadTextures = {
      cityAvenue: createCityAvenueBundle(),
      cityIntersection: createCityIntersectionBundle(),
      highway: createWildernessHighwayBundle(),
      bridgeDeck: createBridgeDeckBundle(),
    };
  }
  return cachedRoadTextures;
}

/**
 * Dynamically modulates an asphalt road or bridge material based on weather wetness & snow.
 */
export function applyRoadWeatherResponse(
  mat: THREE.MeshStandardMaterial,
  wetness: number,
  snowFactor: number,
  baseColor: THREE.Color,
  tmpColor: THREE.Color
): void {
  const w = Math.max(0, Math.min(1, wetness));
  const s = Math.max(0, Math.min(1, snowFactor));
  // Suppress glossy wetness when surface is blanketed by snow
  const effWet = w * (1 - s * 0.85);

  // Wet asphalt darkens visibly; snow frosts the surface lightly toward cool white
  tmpColor.copy(baseColor);
  if (effWet > 0.001) {
    const darkScale = 1 - effWet * 0.36;
    tmpColor.multiplyScalar(darkScale);
  }
  if (s > 0.001) {
    // Blend toward crisp snow-dusted pale blue-white
    tmpColor.r += (0.86 - tmpColor.r) * s * 0.42;
    tmpColor.g += (0.91 - tmpColor.g) * s * 0.42;
    tmpColor.b += (0.97 - tmpColor.b) * s * 0.42;
  }
  mat.color.copy(tmpColor);

  // Specular reflection response: matte dry (0.86) -> glossy wet (0.15) -> crystalline snow (0.76)
  const wetRough = 0.86 - effWet * 0.71;
  mat.roughness = wetRough + (0.76 - wetRough) * s * 0.85;
  mat.metalness = 0.04 + effWet * 0.24 * (1 - s * 0.8);
  mat.envMapIntensity = 0.65 + effWet * 1.55 + s * 0.25;
  mat.bumpScale = 0.055 * (1 - effWet * 0.55) * (1 - s * 0.45);
}
