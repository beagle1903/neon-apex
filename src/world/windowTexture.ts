import * as THREE from 'three';
import type { BuildingBox } from './cityData';

export interface FacadeMaterialSet {
  materials: Record<BuildingBox['style'], THREE.MeshStandardMaterial>;
  updateNightGlow: (nightFactor: number) => void;
}

function createFacadeTextures(
  wallBase: string,
  frameColor: string,
  windowDark: string,
  windowLitPalette: string[],
  cols: number,
  rows: number,
  seed: number
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const w = 256;
  const h = 512;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const dCtx = diffCanvas.getContext('2d')!;

  const emisCanvas = document.createElement('canvas');
  emisCanvas.width = w;
  emisCanvas.height = h;
  const eCtx = emisCanvas.getContext('2d')!;

  dCtx.fillStyle = wallBase;
  dCtx.fillRect(0, 0, w, h);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const cellW = w / cols;
  const cellH = h / rows;
  const padX = Math.max(2, Math.floor(cellW * 0.16));
  const padY = Math.max(2, Math.floor(cellH * 0.22));

  // Simple deterministic PRNG
  let s = seed | 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let r = 0; r < rows; r++) {
    // Occasional mechanical floor band without lit windows
    const isMechFloor = r > 2 && r % 11 === 0;
    const floorLitBias = rand() * 0.45 + 0.25;

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + padX;
      const y = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      // Subtle architectural mullion frame
      dCtx.fillStyle = frameColor;
      dCtx.fillRect(x - 1, y - 1, ww + 2, wh + 2);

      const isLit = !isMechFloor && rand() < floorLitBias;
      if (isLit) {
        const litColor = windowLitPalette[Math.floor(rand() * windowLitPalette.length)];
        dCtx.fillStyle = litColor;
        dCtx.fillRect(x, y, ww, wh);

        eCtx.fillStyle = litColor;
        eCtx.fillRect(x, y, ww, wh);
      } else {
        dCtx.fillStyle = windowDark;
        dCtx.fillRect(x, y, ww, wh);
      }
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emisCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, emissiveMap };
}

export function createBuildingFacadeMaterials(): FacadeMaterialSet {
  const glassTex = createFacadeTextures(
    '#2a4359',
    '#1b2d3d',
    '#436e91',
    ['#d8f3ff', '#fef3c7', '#bae6fd', '#fde68a'],
    8,
    24,
    101
  );

  const darkGlassTex = createFacadeTextures(
    '#151c28',
    '#0e141d',
    '#243347',
    ['#e0f2fe', '#fef08a', '#93c5fd', '#fed7aa'],
    10,
    28,
    202
  );

  const concreteTex = createFacadeTextures(
    '#7c8594',
    '#5c6470',
    '#2f3b4c',
    ['#fef3c7', '#fde68a', '#e2e8f0'],
    6,
    20,
    303
  );

  const neonTex = createFacadeTextures(
    '#181829',
    '#262642',
    '#222a40',
    ['#38bdf8', '#f472b6', '#c084fc', '#fde047', '#2dd4bf'],
    8,
    26,
    404
  );

  const artDecoTex = createFacadeTextures(
    '#a89782',
    '#7a6b58',
    '#323944',
    ['#fef08a', '#fed7aa', '#fffbeb'],
    6,
    22,
    505
  );

  const materials: Record<BuildingBox['style'], THREE.MeshStandardMaterial> = {
    glass: new THREE.MeshStandardMaterial({
      map: glassTex.map,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: glassTex.emissiveMap,
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.55,
    }),
    dark_glass: new THREE.MeshStandardMaterial({
      map: darkGlassTex.map,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: darkGlassTex.emissiveMap,
      emissiveIntensity: 0.3,
      roughness: 0.22,
      metalness: 0.68,
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: concreteTex.emissiveMap,
      emissiveIntensity: 0.2,
      roughness: 0.82,
      metalness: 0.1,
    }),
    neon: new THREE.MeshStandardMaterial({
      map: neonTex.map,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: neonTex.emissiveMap,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.5,
    }),
    artdeco: new THREE.MeshStandardMaterial({
      map: artDecoTex.map,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: artDecoTex.emissiveMap,
      emissiveIntensity: 0.22,
      roughness: 0.68,
      metalness: 0.18,
    }),
  };

  return {
    materials,
    updateNightGlow(nightFactor: number) {
      const boost = 0.22 + nightFactor * 1.45;
      materials.glass.emissiveIntensity = boost;
      materials.dark_glass.emissiveIntensity = boost * 1.15;
      materials.concrete.emissiveIntensity = boost * 0.9;
      materials.neon.emissiveIntensity = 0.45 + nightFactor * 1.75;
      materials.artdeco.emissiveIntensity = boost * 0.95;
    },
  };
}
