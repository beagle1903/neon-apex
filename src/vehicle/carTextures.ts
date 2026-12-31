import * as THREE from 'three';

export interface CarTextureSet {
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  grilleMap: THREE.CanvasTexture;
  rotorMap: THREE.CanvasTexture;
  tireSidewallMap: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  plateMap: THREE.CanvasTexture;
  dashMap: THREE.CanvasTexture;
  busDestMap: THREE.CanvasTexture;
}

function createCarbonTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d')!;

  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = (x / cell + y / cell) % 2 === 0;
      const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (diag) {
        grad.addColorStop(0, '#2a303b');
        grad.addColorStop(0.5, '#1a1f28');
        grad.addColorStop(1, '#101319');
      } else {
        grad.addColorStop(0, '#101319');
        grad.addColorStop(0.5, '#252b36');
        grad.addColorStop(1, '#161b23');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cell - 0.5, cell - 0.5);

      bCtx.fillStyle = diag ? '#c8c8c8' : '#707070';
      bCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(5, 5);

  return { map, bump };
}

function createGrilleTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090c10';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.2;
  const step = 12;
  for (let y = -step; y < size + step; y += step) {
    for (let x = -step; x < size + step; x += step) {
      const ox = (Math.floor(y / step) % 2) * (step * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + ox, y);
      ctx.lineTo(x + ox + step * 0.5, y + step * 0.5);
      ctx.lineTo(x + ox, y + step);
      ctx.lineTo(x + ox - step * 0.5, y + step * 0.5);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRotorTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  ctx.fillStyle = '#64748b';
  ctx.fillRect(0, 0, size, size);

  // Brushed metallic concentric grooves
  for (let r = 34; r < 124; r += 3) {
    ctx.strokeStyle = r % 6 === 0 ? '#94a3b8' : '#7c8798';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark inner bell hat
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(half, half, 48, 0, Math.PI * 2);
  ctx.fill();

  // Cross-drilled ventilation holes & cooling slots
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(a) * 58, half + Math.sin(a) * 58);
    ctx.lineTo(half + Math.cos(a + 0.16) * 114, half + Math.sin(a + 0.16) * 114);
    ctx.stroke();

    for (const dr of [66, 84, 102]) {
      const ha = a + 0.28 + (dr - 66) * 0.0025;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(half + Math.cos(ha) * dr, half + Math.sin(ha) * dr, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTireSidewallTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  ctx.fillStyle = '#15181e';
  ctx.fillRect(0, 0, size, size);

  // Subtle sidewall bead rings
  ctx.strokeStyle = '#242933';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(half, half, 114, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(half, half, 94, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp motorsport white tire sidewall lettering arcs
  const drawArcText = (text: string, startAngle: number) => {
    ctx.save();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '900 15px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      const a = startAngle + i * 0.11;
      ctx.save();
      ctx.translate(half + Math.cos(a) * 105, half + Math.sin(a) * 105);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  drawArcText('HORIZON GT', -0.55);
  drawArcText('APEX SPEC', Math.PI - 0.5);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTireTreadBump(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#a0a0a0';
  ctx.fillRect(0, 0, w, h);

  // Circumferential rain channels
  ctx.fillStyle = '#252525';
  ctx.fillRect(34, 0, 10, h);
  ctx.fillRect(84, 0, 10, h);

  // Directional V-chevron tread sipes
  ctx.strokeStyle = '#303030';
  ctx.lineWidth = 5;
  for (let y = 0; y < h + 24; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y - 14);
    ctx.lineTo(128, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  return tex;
}

function createPlateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 96);

  // Top blue racing header bar
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 256, 24);
  ctx.fillStyle = '#fef08a';
  ctx.font = '800 13px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NEO METRO • GT3', 128, 17);

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, 250, 90);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 46px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HRZN-01', 128, 60);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createDashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#050b14';
  ctx.fillRect(0, 0, 256, 96);

  // Glowing digital RPM arc & telemetry bars
  const grad = ctx.createLinearGradient(16, 0, 240, 0);
  grad.addColorStop(0, '#22c55e');
  grad.addColorStop(0.65, '#38bdf8');
  grad.addColorStop(0.85, '#f59e0b');
  grad.addColorStop(1, '#ef4444');
  ctx.fillStyle = grad;
  ctx.fillRect(16, 16, 224, 16);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '900 32px ui-monospace, monospace';
  ctx.fillText('GT3', 20, 74);

  ctx.fillStyle = '#facc15';
  ctx.font = '800 22px ui-monospace, monospace';
  ctx.fillText('BOOST OK', 112, 72);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBusDestinationTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#070b12';
  ctx.fillRect(0, 0, 512, 96);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 88);

  // Route number amber block
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(14, 14, 88, 68);
  ctx.fillStyle = '#090d16';
  ctx.font = '900 44px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('01', 58, 50);

  // Glowing amber LED destination text
  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 34px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('NEO METRO EXP', 118, 49);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCarTextures(): CarTextureSet {
  const carbon = createCarbonTextures();
  return {
    carbonMap: carbon.map,
    carbonBump: carbon.bump,
    grilleMap: createGrilleTexture(),
    rotorMap: createRotorTexture(),
    tireSidewallMap: createTireSidewallTexture(),
    tireTreadBump: createTireTreadBump(),
    plateMap: createPlateTexture(),
    dashMap: createDashTexture(),
    busDestMap: createBusDestinationTexture(),
  };
}
