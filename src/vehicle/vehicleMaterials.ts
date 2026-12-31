import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type CarTextureSet, createCarTextures } from './carTextures';

export interface PaintLivery {
  name: string;
  body: number;
  stripe: number;
  caliper: number;
  underglow: number;
}

export const LIVERIES: readonly PaintLivery[] = [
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

export interface VehicleMaterialPalette {
  textures: CarTextureSet;
  paintMat: THREE.MeshPhysicalMaterial;
  stripeMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  carbonMat: THREE.MeshStandardMaterial;
  grilleMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  titaniumTipMat: THREE.MeshStandardMaterial;
  darkMetalMat: THREE.MeshStandardMaterial;
  claddingMat: THREE.MeshStandardMaterial;
  goldFoilMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  privacyGlassMat: THREE.MeshStandardMaterial;
  interiorMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  drlMat: THREE.MeshStandardMaterial;
  amberLedMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  f1RainLightMat: THREE.MeshStandardMaterial;
  reverseLightMat: THREE.MeshStandardMaterial;
  rotorGlowMat: THREE.MeshStandardMaterial;
  towHookMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
  dashMat: THREE.MeshBasicMaterial;
  busDestMat: THREE.MeshStandardMaterial;
  outerFlameMat: THREE.MeshBasicMaterial;
  innerFlameMat: THREE.MeshBasicMaterial;
  tireTreadMat: THREE.MeshStandardMaterial;
  tireSideMat: THREE.MeshStandardMaterial;
  forgedAlloyMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createVehicleMaterialPalette(initialLivery: PaintLivery): VehicleMaterialPalette {
  const textures = createCarTextures();

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: initialLivery.body,
    roughness: 0.16,
    metalness: 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const stripeMat = new THREE.MeshStandardMaterial({
    color: initialLivery.stripe,
    roughness: 0.22,
    metalness: 0.25,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: initialLivery.caliper,
    roughness: 0.28,
    metalness: 0.55,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    map: textures.carbonMap,
    bumpMap: textures.carbonBump,
    bumpScale: 0.015,
    roughness: 0.34,
    metalness: 0.42,
  });

  const grilleMat = new THREE.MeshStandardMaterial({
    map: textures.grilleMap,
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

  const claddingMat = new THREE.MeshStandardMaterial({
    color: 0x1f242c,
    roughness: 0.78,
    metalness: 0.14,
  });

  const goldFoilMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.25,
    metalness: 0.88,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0c1c30,
    roughness: 0.06,
    metalness: 0.88,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
  });

  const privacyGlassMat = new THREE.MeshStandardMaterial({
    color: 0x091322,
    roughness: 0.08,
    metalness: 0.9,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x191d24,
    roughness: 0.88,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.4,
    roughness: 0.1,
  });

  const drlMat = new THREE.MeshStandardMaterial({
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

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff2233,
    emissiveIntensity: 0.8,
    roughness: 0.18,
  });

  const f1RainLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff1122,
    emissiveIntensity: 0.2,
    roughness: 0.2,
  });

  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.2,
  });

  const rotorGlowMat = new THREE.MeshStandardMaterial({
    map: textures.rotorMap,
    color: 0xdbe4ee,
    emissive: 0xff4500,
    emissiveIntensity: 0,
    roughness: 0.3,
    metalness: 0.88,
  });

  const towHookMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.3,
    metalness: 0.6,
  });

  const plateMat = new THREE.MeshStandardMaterial({
    map: textures.plateMap,
    roughness: 0.35,
  });

  const dashMat = new THREE.MeshBasicMaterial({ map: textures.dashMap });

  const busDestMat = new THREE.MeshStandardMaterial({
    map: textures.busDestMap,
    emissiveMap: textures.busDestMap,
    emissive: 0xffd27d,
    emissiveIntensity: 1.65,
    roughness: 0.22,
  });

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

  const tireTreadMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    bumpMap: textures.tireTreadBump,
    bumpScale: 0.02,
    roughness: 0.9,
    metalness: 0.04,
  });

  const tireSideMat = new THREE.MeshStandardMaterial({
    map: textures.tireSidewallMap,
    roughness: 0.85,
    metalness: 0.05,
  });

  const forgedAlloyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.9,
    side: THREE.DoubleSide,
  });

  const allMaterials: THREE.Material[] = [
    paintMat,
    stripeMat,
    accentMat,
    carbonMat,
    grilleMat,
    chromeMat,
    titaniumTipMat,
    darkMetalMat,
    claddingMat,
    goldFoilMat,
    glassMat,
    privacyGlassMat,
    interiorMat,
    headlightMat,
    drlMat,
    amberLedMat,
    brakeLightMat,
    f1RainLightMat,
    reverseLightMat,
    rotorGlowMat,
    towHookMat,
    plateMat,
    dashMat,
    busDestMat,
    outerFlameMat,
    innerFlameMat,
    tireTreadMat,
    tireSideMat,
    forgedAlloyMat,
  ];

  const allTextures: THREE.Texture[] = [
    textures.carbonMap,
    textures.carbonBump,
    textures.grilleMap,
    textures.rotorMap,
    textures.tireSidewallMap,
    textures.tireTreadBump,
    textures.plateMap,
    textures.dashMap,
    textures.busDestMap,
  ];

  return {
    textures,
    paintMat,
    stripeMat,
    accentMat,
    carbonMat,
    grilleMat,
    chromeMat,
    titaniumTipMat,
    darkMetalMat,
    claddingMat,
    goldFoilMat,
    glassMat,
    privacyGlassMat,
    interiorMat,
    headlightMat,
    drlMat,
    amberLedMat,
    brakeLightMat,
    f1RainLightMat,
    reverseLightMat,
    rotorGlowMat,
    towHookMat,
    plateMat,
    dashMat,
    busDestMat,
    outerFlameMat,
    innerFlameMat,
    tireTreadMat,
    tireSideMat,
    forgedAlloyMat,
    dispose() {
      for (const m of allMaterials) m.dispose();
      for (const t of allTextures) t.dispose();
    },
  };
}

export function mergeStaticMeshesInGroup(
  group: THREE.Group,
  exclude: ReadonlySet<THREE.Object3D>
): void {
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

export function disposeGroupGeometries(root: THREE.Object3D): void {
  const seen = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry && !seen.has(obj.geometry)) {
      seen.add(obj.geometry);
      obj.geometry.dispose();
    }
  });
}
