import * as THREE from 'three';

function makeBillboardCanvas(
  bgTop: string,
  bgBot: string,
  accent: string,
  title: string,
  subtitle: string
): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Diagonal futuristic accent stripe
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(310, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 256);
  ctx.lineTo(220, 256);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Glowing border
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);

  // Title text
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 66px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 106);

  // Subtitle pill
  ctx.fillStyle = accent;
  ctx.font = '800 28px Inter, system-ui, sans-serif';
  ctx.fillText(subtitle, 256, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.1,
  });
}

export function createBillboardMaterials(): THREE.MeshStandardMaterial[] {
  return [
    makeBillboardCanvas('#0c1b33', '#1e3a8a', '#38bdf8', 'HORIZON GT', 'NEO METRO CIRCUIT'),
    makeBillboardCanvas('#2b0b21', '#701a75', '#f43f5e', 'APEX TURBO', 'NEXT-GEN PERFORMANCE'),
    makeBillboardCanvas('#0f2922', '#065f46', '#34d399', 'SKYLINE 24/7', 'GOLDEN BAY DISTRICT'),
    makeBillboardCanvas('#2e1a06', '#78350f', '#facc15', 'DRIFT LAB', 'STREET • CANYON • ALPS'),
  ];
}

export function createHighwaySignMaterial(
  leftText: string,
  centerText: string,
  rightText: string
): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 1024, 192);

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 1004, 172);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillText(leftText, 40, 96);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.fillText(centerText, 512, 96);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(rightText, 984, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 0.45,
    roughness: 0.4,
  });
}

export function createHelipadMaterial(): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 94, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 120px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 128, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.75,
    metalness: 0.1,
  });
}
