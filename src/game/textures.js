import * as THREE from 'three';

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function finalizeTexture(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function addNoise(ctx, w, h, amount = 18, tint = [0, 0, 0]) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount * 2;
    d[i] = Math.max(0, Math.min(255, d[i] + n + tint[0]));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n + tint[1]));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n + tint[2]));
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Generates all procedural post-apocalyptic wasteland textures & shared materials.
 */
export function createWastelandMaterials() {
  // 1. Concrete Bunker Wall (cracked, water-stained, bolted seams, lower grime)
  const wallCanvas = makeCanvas(512, 512);
  const wCtx = wallCanvas.getContext('2d');
  const wallGrad = wCtx.createLinearGradient(0, 0, 0, 512);
  wallGrad.addColorStop(0, '#46413b');
  wallGrad.addColorStop(0.55, '#595248');
  wallGrad.addColorStop(0.84, '#473e34');
  wallGrad.addColorStop(1, '#2b241d');
  wCtx.fillStyle = wallGrad;
  wCtx.fillRect(0, 0, 512, 512);

  // Panel seams
  wCtx.strokeStyle = 'rgba(20, 17, 14, 0.55)';
  wCtx.lineWidth = 4;
  wCtx.strokeRect(2, 2, 508, 508);
  wCtx.beginPath();
  wCtx.moveTo(256, 0);
  wCtx.lineTo(256, 512);
  wCtx.moveTo(0, 340);
  wCtx.lineTo(512, 340);
  wCtx.stroke();

  // Rust drips from top & seams
  for (let i = 0; i < 24; i++) {
    const x = (i * 23 + 11) % 500;
    const len = 45 + ((i * 37) % 170);
    const g = wCtx.createLinearGradient(x, 0, x, len);
    g.addColorStop(0, 'rgba(92, 48, 24, 0.42)');
    g.addColorStop(1, 'rgba(92, 48, 24, 0)');
    wCtx.fillStyle = g;
    wCtx.fillRect(x, 0, 4 + (i % 5), len);
  }

  // Subtle faded wasteland warning stripe along lower dado
  wCtx.fillStyle = 'rgba(155, 108, 42, 0.22)';
  wCtx.fillRect(0, 344, 512, 22);
  wCtx.fillStyle = 'rgba(24, 20, 16, 0.28)';
  for (let x = -32; x < 544; x += 36) {
    wCtx.beginPath();
    wCtx.moveTo(x, 344);
    wCtx.lineTo(x + 16, 344);
    wCtx.lineTo(x + 4, 366);
    wCtx.lineTo(x - 12, 366);
    wCtx.closePath();
    wCtx.fill();
  }

  // Cracks
  wCtx.strokeStyle = 'rgba(22, 18, 15, 0.6)';
  wCtx.lineWidth = 1.6;
  const cracks = [
    [
      [74, 82],
      [96, 128],
      [88, 174],
      [115, 220],
    ],
    [
      [390, 210],
      [365, 255],
      [382, 298],
      [350, 336],
    ],
    [
      [210, 410],
      [240, 448],
      [228, 492],
    ],
  ];
  for (const c of cracks) {
    wCtx.beginPath();
    wCtx.moveTo(c[0][0], c[0][1]);
    for (let i = 1; i < c.length; i++) wCtx.lineTo(c[i][0], c[i][1]);
    wCtx.stroke();
  }
  addNoise(wCtx, 512, 512, 14);
  const wallTex = finalizeTexture(wallCanvas, 2, 1, true);

  // 2. Floor Texture (cracked concrete slabs + rusted grate border)
  const floorCanvas = makeCanvas(512, 512);
  const fCtx = floorCanvas.getContext('2d');
  fCtx.fillStyle = '#38332d';
  fCtx.fillRect(0, 0, 512, 512);

  // Tile grid
  fCtx.strokeStyle = 'rgba(15, 13, 11, 0.72)';
  fCtx.lineWidth = 5;
  for (let i = 0; i <= 512; i += 128) {
    fCtx.beginPath();
    fCtx.moveTo(i, 0);
    fCtx.lineTo(i, 512);
    fCtx.moveTo(0, i);
    fCtx.lineTo(512, i);
    fCtx.stroke();
  }

  // Oil/dust stains
  for (let i = 0; i < 16; i++) {
    const cx = (i * 73 + 40) % 480;
    const cy = (i * 119 + 30) % 480;
    const rad = 28 + (i % 4) * 18;
    const rg = fCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    rg.addColorStop(0, i % 2 === 0 ? 'rgba(20, 16, 12, 0.45)' : 'rgba(95, 58, 30, 0.25)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    fCtx.fillStyle = rg;
    fCtx.beginPath();
    fCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    fCtx.fill();
  }
  addNoise(fCtx, 512, 512, 16);
  const floorTex = finalizeTexture(floorCanvas, 2, 2, true);

  // 3. Ceiling Texture (ribbed dark industrial plates)
  const ceilCanvas = makeCanvas(256, 256);
  const cCtx = ceilCanvas.getContext('2d');
  cCtx.fillStyle = '#292622';
  cCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    cCtx.fillStyle = 'rgba(12, 10, 8, 0.55)';
    cCtx.fillRect(0, y, 256, 6);
    cCtx.fillStyle = 'rgba(90, 78, 66, 0.14)';
    cCtx.fillRect(0, y + 6, 256, 3);
  }
  addNoise(cCtx, 256, 256, 12);
  const ceilTex = finalizeTexture(ceilCanvas, 2, 2, true);

  // 4. Blast Door Texture (rusted corrugated steel + diagonal hazard bar)
  const doorCanvas = makeCanvas(256, 512);
  const dCtx = doorCanvas.getContext('2d');
  dCtx.fillStyle = '#4e4236';
  dCtx.fillRect(0, 0, 256, 512);

  // Heavy metal bevels
  dCtx.strokeStyle = '#241e18';
  dCtx.lineWidth = 10;
  dCtx.strokeRect(5, 5, 246, 502);

  // Corrugated horizontal ribs
  for (let y = 36; y < 480; y += 26) {
    dCtx.fillStyle = 'rgba(20, 16, 13, 0.38)';
    dCtx.fillRect(16, y, 224, 6);
    dCtx.fillStyle = 'rgba(165, 132, 96, 0.14)';
    dCtx.fillRect(16, y + 6, 224, 3);
  }

  // Rust patches
  for (let i = 0; i < 18; i++) {
    const rx = (i * 53 + 20) % 220;
    const ry = (i * 89 + 30) % 460;
    const rg = dCtx.createRadialGradient(rx, ry, 2, rx, ry, 26);
    rg.addColorStop(0, 'rgba(128, 56, 24, 0.45)');
    rg.addColorStop(1, 'rgba(128, 56, 24, 0)');
    dCtx.fillStyle = rg;
    dCtx.beginPath();
    dCtx.arc(rx, ry, 26, 0, Math.PI * 2);
    dCtx.fill();
  }

  // Caution stripe band
  dCtx.fillStyle = '#c48a2b';
  dCtx.fillRect(12, 232, 232, 42);
  dCtx.fillStyle = '#1e1914';
  for (let x = -40; x < 290; x += 34) {
    dCtx.beginPath();
    dCtx.moveTo(x, 232);
    dCtx.lineTo(x + 17, 232);
    dCtx.lineTo(x - 2, 274);
    dCtx.lineTo(x - 19, 274);
    dCtx.closePath();
    dCtx.fill();
  }
  addNoise(dCtx, 256, 512, 14);
  const doorTex = finalizeTexture(doorCanvas, 1, 1, true);

  // 5. Rusty Metal Crate Texture
  const crateCanvas = makeCanvas(256, 256);
  const crCtx = crateCanvas.getContext('2d');
  crCtx.fillStyle = '#5a4a38';
  crCtx.fillRect(0, 0, 256, 256);
  crCtx.strokeStyle = '#2d231a';
  crCtx.lineWidth = 14;
  crCtx.strokeRect(7, 7, 242, 242);
  crCtx.lineWidth = 10;
  crCtx.beginPath();
  crCtx.moveTo(14, 14);
  crCtx.lineTo(242, 242);
  crCtx.moveTo(242, 14);
  crCtx.lineTo(14, 242);
  crCtx.stroke();
  addNoise(crCtx, 256, 256, 15);
  const crateTex = finalizeTexture(crateCanvas, 1, 1, true);

  return {
    wall: new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.92,
      metalness: 0.08,
    }),
    floor: new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.95,
      metalness: 0.1,
    }),
    ceiling: new THREE.MeshStandardMaterial({
      map: ceilTex,
      roughness: 0.88,
      metalness: 0.22,
    }),
    doorLeaf: new THREE.MeshStandardMaterial({
      map: doorTex,
      roughness: 0.72,
      metalness: 0.55,
    }),
    doorFrame: new THREE.MeshStandardMaterial({
      color: 0x2f2924,
      roughness: 0.7,
      metalness: 0.65,
    }),
    rustMetal: new THREE.MeshStandardMaterial({
      color: 0x4c372a,
      roughness: 0.82,
      metalness: 0.55,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x282522,
      roughness: 0.65,
      metalness: 0.7,
    }),
    crate: new THREE.MeshStandardMaterial({
      map: crateTex,
      roughness: 0.88,
      metalness: 0.22,
    }),
    barrel: new THREE.MeshStandardMaterial({
      color: 0x5c3626,
      roughness: 0.76,
      metalness: 0.45,
    }),
    rubble: new THREE.MeshStandardMaterial({
      color: 0x4b453e,
      roughness: 0.96,
      metalness: 0.04,
    }),
    exitDoor: new THREE.MeshStandardMaterial({
      color: 0x2b4a33,
      roughness: 0.58,
      metalness: 0.62,
    }),
    ledAmber: new THREE.MeshStandardMaterial({
      color: 0xffa840,
      emissive: 0xff8c24,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    }),
    ledGreen: new THREE.MeshStandardMaterial({
      color: 0x62f28e,
      emissive: 0x3ad96c,
      emissiveIntensity: 2.2,
      roughness: 0.3,
    }),
    ledRed: new THREE.MeshStandardMaterial({
      color: 0xd94b34,
      emissive: 0xb82b18,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    }),
    ledCyan: new THREE.MeshStandardMaterial({
      color: 0x62e5f5,
      emissive: 0x2ec7db,
      emissiveIntensity: 2.1,
      roughness: 0.25,
    }),
    glassDoor: new THREE.MeshStandardMaterial({
      color: 0x8beeff,
      emissive: 0x165563,
      emissiveIntensity: 0.42,
      roughness: 0.12,
      metalness: 0.22,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
    glassFrame: new THREE.MeshStandardMaterial({
      color: 0x284048,
      roughness: 0.48,
      metalness: 0.72,
    }),
  };
}

/**
 * Creates a weathered stenciled wall plaque texture for room coordinates (e.g. A-01).
 */
export function createRoomPlaqueMaterial(roomCode, archetype) {
  const canvas = makeCanvas(256, 96);
  const ctx = canvas.getContext('2d');

  const isExit = archetype === 'EXIT';
  const isSafe = archetype === 'SAFE';

  ctx.fillStyle = isExit ? '#1f3324' : isSafe ? '#182f36' : '#2a251f';
  ctx.fillRect(0, 0, 256, 96);

  ctx.strokeStyle = isExit ? '#5ed17d' : isSafe ? '#5bd8e8' : '#b88240';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 248, 88);

  ctx.fillStyle = isExit ? '#95f5ad' : isSafe ? '#b8f5ff' : '#ead9bd';
  ctx.font = 'bold 46px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(roomCode, 128, 42);

  ctx.fillStyle = isExit ? '#6be088' : isSafe ? '#66dce8' : '#c98e46';
  ctx.font = 'bold 14px Consolas, monospace';
  ctx.fillText(
    isExit ? 'SURFACE EXIT' : isSafe ? 'SAFE ROOM // SHIELDED' : `CELL // ${archetype}`,
    128,
    76
  );

  addNoise(ctx, 256, 96, 10);
  const tex = finalizeTexture(canvas, 1, 1, true);
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.78,
    metalness: 0.25,
  });
}
