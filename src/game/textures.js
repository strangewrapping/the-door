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
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a seamless tangent-space NormalMap via 3x3 Sobel filter.
 */
function heightCanvasToNormalTexture(heightCanvas, strength = 2.4, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d');
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = makeCanvas(w, h);
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return finalizeTexture(outCanvas, repeatX, repeatY, false);
}

/**
 * Bakes a lightweight procedural Cold-Brutalist Industrial IBL environment map once at startup
 * via PMREMGenerator (zero per-frame cost). Gives gunmetal doors, copper pipes, stainless frames,
 * glass doors and turret armor realistic cold-cyan and phosphor-amber metallic reflections.
 */
export function createIndustrialEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x090d11);

  const disposables = [];
  const addBox = (w, h, d, color, x, y, z, backSide = false) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: backSide ? THREE.BackSide : THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Enclosing dark graphite concrete chamber
  addBox(16, 6, 16, 0x13191f, 0, 0, 0, true);
  // Subtle darker floor bounce
  addBox(15.6, 0.1, 15.6, 0x0a0d10, 0, -2.9, 0);
  // Primary overhead cool-industrial fluorescent light strips (gives crisp specular rim on metals)
  addBox(9.5, 0.14, 0.75, 0xcbeeff, 0, 2.86, -2.6);
  addBox(9.5, 0.14, 0.75, 0xcbeeff, 0, 2.86, 2.6);
  // Secondary phosphor-amber accent wall strips (warm metallic contrast)
  addBox(0.14, 0.45, 8.0, 0xe8a848, -7.85, 0.65, 0);
  addBox(0.14, 0.45, 8.0, 0xe8a848, 7.85, 0.65, 0);
  // Faint clinical ice-teal bulkhead bounce along N/S horizon
  addBox(8.5, 0.35, 0.14, 0x4ca8ba, 0, -0.35, -7.85);
  addBox(8.5, 0.35, 0.14, 0x4ca8ba, 0, -0.35, 7.85);

  const envRT = pmrem.fromScene(envScene, 0.038);
  for (const d of disposables) d.dispose();
  pmrem.dispose();
  return envRT.texture;
}

function addNoise(ctx, w, h, amount = 14, tint = [0, 0, 0], seedInit = 1337) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let seed = seedInit;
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
 * Generates unified Cold Brutalist Sci-Fi Facility PBR textures & shared materials.
 * Palette: slate-graphite poured concrete, weathered gunmetal, phosphor amber-gold, clinical ice-teal.
 */
export function createWastelandMaterials() {
  // ============================================================
  // 1. ARCHITECTURAL BRUTALIST CONCRETE WALL (Albedo + Normal + Roughness)
  // ============================================================
  const wallCanvas = makeCanvas(512, 512);
  const wCtx = wallCanvas.getContext('2d');
  const wallBumpCanvas = makeCanvas(512, 512);
  const wbCtx = wallBumpCanvas.getContext('2d');
  const wallRoughCanvas = makeCanvas(512, 512);
  const wrCtx = wallRoughCanvas.getContext('2d');

  // Upper poured architectural concrete (cool slate-ash with subtle vertical AO)
  const upperGrad = wCtx.createLinearGradient(0, 0, 0, 344);
  upperGrad.addColorStop(0, '#2a3035');
  upperGrad.addColorStop(0.18, '#3b4248');
  upperGrad.addColorStop(0.82, '#353c41');
  upperGrad.addColorStop(1, '#292f34');
  wCtx.fillStyle = upperGrad;
  wCtx.fillRect(0, 0, 512, 344);

  // Lower industrial enamel wainscoting / dado (deep olive-slate armor paneling)
  const lowerGrad = wCtx.createLinearGradient(0, 344, 0, 512);
  lowerGrad.addColorStop(0, '#232a2e');
  lowerGrad.addColorStop(0.6, '#1e2428');
  lowerGrad.addColorStop(1, '#14181b');
  wCtx.fillStyle = lowerGrad;
  wCtx.fillRect(0, 344, 512, 168);

  // Base bump neutral gray & roughness (matte poured concrete upper, semi-matte enamel dado lower)
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 512, 512);
  wrCtx.fillStyle = '#e8e8e8';
  wrCtx.fillRect(0, 0, 512, 344);
  wrCtx.fillStyle = '#9a9a9a';
  wrCtx.fillRect(0, 344, 512, 168);

  // Recessed chamfered concrete panel seams (2x2 upper, 4 lower)
  const drawSeamH = (y, w = 4) => {
    wCtx.fillStyle = 'rgba(10, 12, 14, 0.72)';
    wCtx.fillRect(0, y, 512, w);
    wCtx.fillStyle = 'rgba(130, 148, 162, 0.14)';
    wCtx.fillRect(0, y + w, 512, 2);
    wbCtx.fillStyle = '#202020';
    wbCtx.fillRect(0, y, 512, w);
    wrCtx.fillStyle = '#f6f6f6';
    wrCtx.fillRect(0, y, 512, w);
  };
  const drawSeamV = (x, y0, y1, w = 4) => {
    wCtx.fillStyle = 'rgba(10, 12, 14, 0.68)';
    wCtx.fillRect(x, y0, w, y1 - y0);
    wCtx.fillStyle = 'rgba(130, 148, 162, 0.12)';
    wCtx.fillRect(x + w, y0, 2, y1 - y0);
    wbCtx.fillStyle = '#262626';
    wbCtx.fillRect(x, y0, w, y1 - y0);
    wrCtx.fillStyle = '#f6f6f6';
    wrCtx.fillRect(x, y0, w, y1 - y0);
  };

  drawSeamH(0, 4);
  drawSeamH(172, 3);
  drawSeamH(338, 6);
  drawSeamH(496, 16);
  drawSeamV(0, 0, 512, 4);
  drawSeamV(256, 0, 338, 4);
  drawSeamV(128, 344, 512, 3);
  drawSeamV(256, 344, 512, 3);
  drawSeamV(384, 344, 512, 3);

  // Precision steel dado trim band + muted phosphor-amber architectural stripe
  wCtx.fillStyle = '#2e363c';
  wCtx.fillRect(0, 344, 512, 18);
  wCtx.fillStyle = 'rgba(229, 164, 69, 0.36)';
  wCtx.fillRect(0, 350, 512, 5);
  wbCtx.fillStyle = '#c8c8c8';
  wbCtx.fillRect(0, 344, 512, 18);
  wrCtx.fillStyle = '#5c5c5c';
  wrCtx.fillRect(0, 344, 512, 18);

  // Brutalist formwork tie-rod bolt holes (signature architectural detail)
  const tieXs = [48, 208, 304, 464];
  const tieYs = [52, 134, 220, 302];
  for (const tx of tieXs) {
    for (const ty of tieYs) {
      wCtx.fillStyle = 'rgba(12, 15, 18, 0.72)';
      wCtx.beginPath();
      wCtx.arc(tx, ty, 4.2, 0, Math.PI * 2);
      wCtx.fill();
      wCtx.strokeStyle = 'rgba(130, 144, 154, 0.22)';
      wCtx.lineWidth = 1.2;
      wCtx.stroke();
      wbCtx.fillStyle = '#181818';
      wbCtx.beginPath();
      wbCtx.arc(tx, ty, 4.5, 0, Math.PI * 2);
      wbCtx.fill();
      wrCtx.fillStyle = '#f8f8f8';
      wrCtx.beginPath();
      wrCtx.arc(tx, ty, 4.5, 0, Math.PI * 2);
      wrCtx.fill();
    }
  }

  // Subtle architectural weathering & condensation streaks (slightly glossier damp trails)
  for (let i = 0; i < 18; i++) {
    const x = (i * 29 + 14) % 500;
    const len = 36 + ((i * 41) % 120);
    const g = wCtx.createLinearGradient(x, 4, x, 4 + len);
    g.addColorStop(0, 'rgba(18, 22, 24, 0.35)');
    g.addColorStop(1, 'rgba(18, 22, 24, 0)');
    wCtx.fillStyle = g;
    wCtx.fillRect(x, 4, 3 + (i % 4), len);

    const rg = wrCtx.createLinearGradient(x, 4, x, 4 + len);
    rg.addColorStop(0, 'rgba(110, 110, 110, 0.52)');
    rg.addColorStop(1, 'rgba(110, 110, 110, 0)');
    wrCtx.fillStyle = rg;
    wrCtx.fillRect(x, 4, 4 + (i % 4), len);
  }

  // Subtle stenciled technical grid mark
  wCtx.fillStyle = 'rgba(205, 218, 226, 0.14)';
  wCtx.font = 'bold 11px Consolas, monospace';
  wCtx.fillText('SEC-08 // STRUCTURAL BULKHEAD', 24, 326);

  addNoise(wCtx, 512, 512, 9, [0, 0, 0], 1337);
  addNoise(wbCtx, 512, 512, 12, [0, 0, 0], 2029);
  addNoise(wrCtx, 512, 512, 10, [0, 0, 0], 2053);
  const wallTex = finalizeTexture(wallCanvas, 2, 1, true);
  const wallNormal = heightCanvasToNormalTexture(wallBumpCanvas, 2.3, 2, 1);
  const wallRough = finalizeTexture(wallRoughCanvas, 2, 1, false);

  // ============================================================
  // 2. INDUSTRIAL BASALT-CONCRETE FLOOR (Albedo + Normal + Roughness)
  // ============================================================
  const floorCanvas = makeCanvas(512, 512);
  const fCtx = floorCanvas.getContext('2d');
  const floorBumpCanvas = makeCanvas(512, 512);
  const fbCtx = floorBumpCanvas.getContext('2d');
  const floorRoughCanvas = makeCanvas(512, 512);
  const frCtx = floorRoughCanvas.getContext('2d');

  fCtx.fillStyle = '#262b2f';
  fCtx.fillRect(0, 0, 512, 512);
  fbCtx.fillStyle = '#888888';
  fbCtx.fillRect(0, 0, 512, 512);
  frCtx.fillStyle = '#dedede';
  frCtx.fillRect(0, 0, 512, 512);

  // Subtle checkerboard slab tone variation
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const shade = (r + c) % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      fCtx.fillStyle = shade;
      fCtx.fillRect(c * 128 + 4, r * 128 + 4, 120, 120);
      frCtx.fillStyle = (r + c) % 2 === 0 ? '#d8d8d8' : '#e6e6e6';
      frCtx.fillRect(c * 128 + 4, r * 128 + 4, 120, 120);
      // Corner slab bolts
      fCtx.fillStyle = 'rgba(12, 15, 18, 0.55)';
      fCtx.fillRect(c * 128 + 10, r * 128 + 10, 4, 4);
      fCtx.fillRect(c * 128 + 114, r * 128 + 10, 4, 4);
      fCtx.fillRect(c * 128 + 10, r * 128 + 114, 4, 4);
      fCtx.fillRect(c * 128 + 114, r * 128 + 114, 4, 4);
    }
  }

  // Heavy recessed steel expansion joints
  for (let i = 0; i <= 512; i += 128) {
    fCtx.fillStyle = '#111417';
    fCtx.fillRect(i - 2, 0, 4, 512);
    fCtx.fillRect(0, i - 2, 512, 4);
    fCtx.fillStyle = 'rgba(120, 138, 152, 0.14)';
    fCtx.fillRect(i + 2, 0, 1, 512);
    fCtx.fillRect(0, i + 2, 512, 1);
    fbCtx.fillStyle = '#1a1a1a';
    fbCtx.fillRect(i - 2, 0, 4, 512);
    fbCtx.fillRect(0, i - 2, 512, 4);
    frCtx.fillStyle = '#f5f5f5';
    frCtx.fillRect(i - 2, 0, 4, 512);
    frCtx.fillRect(0, i - 2, 512, 4);
  }

  // Subtle recessed drainage grate in center tile
  fCtx.fillStyle = '#171b1e';
  fCtx.fillRect(216, 216, 80, 80);
  frCtx.fillStyle = '#f2f2f2';
  frCtx.fillRect(216, 216, 80, 80);
  fCtx.fillStyle = '#2d3439';
  for (let gx = 222; gx < 292; gx += 10) {
    fCtx.fillRect(gx, 222, 5, 68);
    fbCtx.fillStyle = '#404040';
    fbCtx.fillRect(gx + 5, 222, 5, 68);
    frCtx.fillStyle = '#626262';
    frCtx.fillRect(gx, 222, 5, 68);
  }

  // Subtle industrial scuff / oil wear patches (smoother specular response under flashlight & IBL)
  for (let i = 0; i < 12; i++) {
    const cx = (i * 83 + 35) % 480;
    const cy = (i * 127 + 25) % 480;
    const rad = 32 + (i % 3) * 20;
    const rg = fCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    rg.addColorStop(0, i % 2 === 0 ? 'rgba(12, 15, 17, 0.32)' : 'rgba(65, 76, 82, 0.14)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    fCtx.fillStyle = rg;
    fCtx.beginPath();
    fCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    fCtx.fill();

    // Oil patches (even) get glossy ~0.28 roughness; worn boot paths (odd) get semi-smooth ~0.48
    const rrg = frCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    rrg.addColorStop(0, i % 2 === 0 ? 'rgba(68, 68, 68, 0.92)' : 'rgba(124, 124, 124, 0.65)');
    rrg.addColorStop(1, 'rgba(222, 222, 222, 0)');
    frCtx.fillStyle = rrg;
    frCtx.beginPath();
    frCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    frCtx.fill();
  }
  addNoise(fCtx, 512, 512, 10, [0, 0, 0], 4111);
  addNoise(fbCtx, 512, 512, 14, [0, 0, 0], 4119);
  addNoise(frCtx, 512, 512, 12, [0, 0, 0], 4133);
  const floorTex = finalizeTexture(floorCanvas, 2, 2, true);
  const floorNormal = heightCanvasToNormalTexture(floorBumpCanvas, 2.2, 2, 2);
  const floorRough = finalizeTexture(floorRoughCanvas, 2, 2, false);

  // ============================================================
  // 3. COFFERED WAFFLE-SLAB CEILING
  // ============================================================
  const ceilCanvas = makeCanvas(256, 256);
  const cCtx = ceilCanvas.getContext('2d');
  cCtx.fillStyle = '#1b2024';
  cCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      cCtx.fillStyle = '#111518';
      cCtx.fillRect(c * 64 + 6, r * 64 + 6, 52, 52);
      cCtx.strokeStyle = 'rgba(110, 126, 138, 0.14)';
      cCtx.lineWidth = 2;
      cCtx.strokeRect(c * 64 + 6, r * 64 + 6, 52, 52);
    }
  }
  addNoise(cCtx, 256, 256, 8, [0, 0, 0], 5101);
  const ceilTex = finalizeTexture(ceilCanvas, 2, 2, true);

  // ============================================================
  // 4. ARMORED BULKHEAD BLAST DOOR (Gunmetal + Precision Amber Hazard + Normal + Roughness)
  // ============================================================
  const doorCanvas = makeCanvas(256, 512);
  const dCtx = doorCanvas.getContext('2d');
  const doorBumpCanvas = makeCanvas(256, 512);
  const dbCtx = doorBumpCanvas.getContext('2d');
  const doorRoughCanvas = makeCanvas(256, 512);
  const drCtx = doorRoughCanvas.getContext('2d');

  const dGrad = dCtx.createLinearGradient(0, 0, 256, 0);
  dGrad.addColorStop(0, '#23282c');
  dGrad.addColorStop(0.5, '#343b40');
  dGrad.addColorStop(1, '#202529');
  dCtx.fillStyle = dGrad;
  dCtx.fillRect(0, 0, 256, 512);
  dbCtx.fillStyle = '#808080';
  dbCtx.fillRect(0, 0, 256, 512);
  drCtx.fillStyle = '#787878';
  drCtx.fillRect(0, 0, 256, 512);

  // Heavy chamfered perimeter frame (matte dark weld)
  dCtx.strokeStyle = '#14181b';
  dCtx.lineWidth = 14;
  dCtx.strokeRect(7, 7, 242, 498);
  dCtx.strokeStyle = 'rgba(155, 174, 188, 0.18)';
  dCtx.lineWidth = 2;
  dCtx.strokeRect(15, 15, 226, 482);
  drCtx.strokeStyle = '#c8c8c8';
  drCtx.lineWidth = 14;
  drCtx.strokeRect(7, 7, 242, 498);

  // Upper & lower armored recessed panels
  dCtx.fillStyle = '#252c31';
  dCtx.fillRect(24, 34, 208, 176);
  dCtx.strokeStyle = '#14181b';
  dCtx.lineWidth = 4;
  dCtx.strokeRect(24, 34, 208, 176);

  dCtx.fillStyle = '#22282d';
  dCtx.fillRect(24, 296, 208, 182);
  dCtx.strokeRect(24, 296, 208, 182);

  drCtx.fillStyle = '#6c6c6c';
  drCtx.fillRect(24, 34, 208, 176);
  drCtx.fillRect(24, 296, 208, 182);
  drCtx.strokeStyle = '#d4d4d4';
  drCtx.lineWidth = 4;
  drCtx.strokeRect(24, 34, 208, 176);
  drCtx.strokeRect(24, 296, 208, 182);

  // Horizontal reinforcement ribs (brushed semi-gloss steel edges)
  for (let y = 54; y < 198; y += 28) {
    dCtx.fillStyle = 'rgba(10, 12, 14, 0.42)';
    dCtx.fillRect(32, y, 192, 5);
    dCtx.fillStyle = 'rgba(148, 165, 178, 0.14)';
    dCtx.fillRect(32, y + 5, 192, 2);
    dbCtx.fillStyle = '#c0c0c0';
    dbCtx.fillRect(32, y, 192, 7);
    drCtx.fillStyle = '#4e4e4e';
    drCtx.fillRect(32, y, 192, 7);
  }
  for (let y = 316; y < 466; y += 28) {
    dCtx.fillStyle = 'rgba(10, 12, 14, 0.42)';
    dCtx.fillRect(32, y, 192, 5);
    dCtx.fillStyle = 'rgba(148, 165, 178, 0.14)';
    dCtx.fillRect(32, y + 5, 192, 2);
    dbCtx.fillStyle = '#c0c0c0';
    dbCtx.fillRect(32, y, 192, 7);
    drCtx.fillStyle = '#4e4e4e';
    drCtx.fillRect(32, y, 192, 7);
  }

  // Crisp precision phosphor-amber / obsidian hazard bar (matte industrial paint)
  dCtx.fillStyle = '#d99a38';
  dCtx.fillRect(16, 232, 224, 38);
  dCtx.fillStyle = '#15191c';
  for (let x = -40; x < 280; x += 32) {
    dCtx.beginPath();
    dCtx.moveTo(x, 232);
    dCtx.lineTo(x + 16, 232);
    dCtx.lineTo(x - 2, 270);
    dCtx.lineTo(x - 18, 270);
    dCtx.closePath();
    dCtx.fill();
  }
  dCtx.strokeStyle = '#121619';
  dCtx.lineWidth = 3;
  dCtx.strokeRect(16, 232, 224, 38);
  drCtx.fillStyle = '#a8a8a8';
  drCtx.fillRect(16, 232, 224, 38);

  // Stenciled industrial code
  dCtx.fillStyle = 'rgba(220, 230, 236, 0.42)';
  dCtx.font = 'bold 13px Consolas, monospace';
  dCtx.fillText('AIRLOCK // SEAL-04', 52, 286);

  // Corner bolts
  for (const bx of [24, 232]) {
    for (const by of [24, 220, 286, 488]) {
      dCtx.fillStyle = '#121518';
      dCtx.beginPath();
      dCtx.arc(bx, by, 4, 0, Math.PI * 2);
      dCtx.fill();
    }
  }

  addNoise(dCtx, 256, 512, 9, [0, 0, 0], 6101);
  addNoise(drCtx, 256, 512, 10, [0, 0, 0], 6113);
  const doorTex = finalizeTexture(doorCanvas, 1, 1, true);
  const doorNormal = heightCanvasToNormalTexture(doorBumpCanvas, 2.5, 1, 1);
  const doorRough = finalizeTexture(doorRoughCanvas, 1, 1, false);

  // ============================================================
  // 5. TACTICAL SUPPLY CRATE
  // ============================================================
  const crateCanvas = makeCanvas(256, 256);
  const crCtx = crateCanvas.getContext('2d');
  crCtx.fillStyle = '#333b3f';
  crCtx.fillRect(0, 0, 256, 256);
  crCtx.strokeStyle = '#191e21';
  crCtx.lineWidth = 14;
  crCtx.strokeRect(7, 7, 242, 242);
  crCtx.fillStyle = '#e5a445';
  crCtx.fillRect(24, 24, 48, 8);
  crCtx.strokeStyle = '#20262a';
  crCtx.lineWidth = 8;
  crCtx.beginPath();
  crCtx.moveTo(18, 18);
  crCtx.lineTo(238, 238);
  crCtx.moveTo(238, 18);
  crCtx.lineTo(18, 238);
  crCtx.stroke();
  addNoise(crCtx, 256, 256, 10, [0, 0, 0], 7101);
  const crateTex = finalizeTexture(crateCanvas, 1, 1, true);

  // ============================================================
  // 6. INDUSTRIAL HAZARD STRIPE (Floor Bay Borders & Bulkheads)
  // ============================================================
  const hazCanvas = makeCanvas(256, 64);
  const hCtx = hazCanvas.getContext('2d');
  hCtx.fillStyle = '#c88d2c';
  hCtx.fillRect(0, 0, 256, 64);
  hCtx.fillStyle = '#181c1f';
  for (let x = -64; x < 320; x += 48) {
    hCtx.beginPath();
    hCtx.moveTo(x, 0);
    hCtx.lineTo(x + 24, 0);
    hCtx.lineTo(x - 8, 64);
    hCtx.lineTo(x - 32, 64);
    hCtx.closePath();
    hCtx.fill();
  }
  addNoise(hCtx, 256, 64, 12, [0, 0, 0], 7201);
  const hazardTex = finalizeTexture(hazCanvas, 3, 1, true);

  // ============================================================
  // 7. INDUSTRIAL VENTILATION LOUVER & STEEL FLOOR GRATE
  // ============================================================
  const grateCanvas = makeCanvas(256, 256);
  const gCtx = grateCanvas.getContext('2d');
  gCtx.fillStyle = '#0e1114';
  gCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    gCtx.fillStyle = '#2d353b';
    gCtx.fillRect(0, y, 256, 7);
    gCtx.fillStyle = 'rgba(175, 195, 210, 0.22)';
    gCtx.fillRect(0, y, 256, 2);
  }
  for (let x = 0; x < 256; x += 32) {
    gCtx.fillStyle = '#23292e';
    gCtx.fillRect(x, 0, 5, 256);
  }
  gCtx.strokeStyle = '#3a434a';
  gCtx.lineWidth = 10;
  gCtx.strokeRect(5, 5, 246, 246);
  addNoise(gCtx, 256, 256, 8, [0, 0, 0], 7301);
  const grateTex = finalizeTexture(grateCanvas, 1, 1, true);

  // ============================================================
  // 8. SERVER / DATA CABINET FRONT PANEL
  // ============================================================
  const srvCanvas = makeCanvas(256, 512);
  const sCtx = srvCanvas.getContext('2d');
  sCtx.fillStyle = '#14191d';
  sCtx.fillRect(0, 0, 256, 512);
  sCtx.strokeStyle = '#2b333a';
  sCtx.lineWidth = 10;
  sCtx.strokeRect(5, 5, 246, 502);
  for (let row = 0; row < 10; row++) {
    const y = 20 + row * 47;
    sCtx.fillStyle = row % 3 === 0 ? '#1d242a' : '#181e23';
    sCtx.fillRect(18, y, 220, 38);
    sCtx.strokeStyle = '#0c0f12';
    sCtx.lineWidth = 2;
    sCtx.strokeRect(18, y, 220, 38);
    // Vent perforations
    sCtx.fillStyle = '#0b0e11';
    for (let vx = 28; vx < 156; vx += 10) {
      sCtx.fillRect(vx, y + 10, 6, 18);
    }
    // Status LEDs
    const colors = ['#59c4d4', '#e5a445', '#5ce08e', '#e04a3a'];
    for (let l = 0; l < 4; l++) {
      sCtx.fillStyle = (row + l) % 5 === 0 ? '#2b3136' : colors[(row * 3 + l) % colors.length];
      sCtx.fillRect(172 + l * 14, y + 14, 8, 8);
    }
  }
  addNoise(sCtx, 256, 512, 6, [0, 0, 0], 7401);
  const serverTex = finalizeTexture(srvCanvas, 1, 1, true);

  // ============================================================
  // 9. FACILITY TELEMETRY TERMINAL SCREEN
  // ============================================================
  const termCanvas = makeCanvas(256, 160);
  const tCtx = termCanvas.getContext('2d');
  tCtx.fillStyle = '#0a1419';
  tCtx.fillRect(0, 0, 256, 160);
  tCtx.strokeStyle = '#2e6d7a';
  tCtx.lineWidth = 3;
  tCtx.strokeRect(4, 4, 248, 152);
  tCtx.fillStyle = '#59c4d4';
  tCtx.font = 'bold 13px Consolas, monospace';
  tCtx.fillText('SECTOR TELEMETRY // ONLINE', 14, 24);
  tCtx.fillStyle = '#e5a445';
  tCtx.fillRect(14, 34, 228, 2);
  // Waveform graph
  tCtx.strokeStyle = '#5ce08e';
  tCtx.lineWidth = 2;
  tCtx.beginPath();
  for (let x = 16; x < 240; x += 6) {
    const wy = 72 + Math.sin(x * 0.11) * 16 + Math.cos(x * 0.27) * 7;
    if (x === 16) tCtx.moveTo(x, wy);
    else tCtx.lineTo(x, wy);
  }
  tCtx.stroke();
  // Status bars
  for (let b = 0; b < 4; b++) {
    const by = 104 + b * 12;
    tCtx.fillStyle = '#182b33';
    tCtx.fillRect(16, by, 140, 7);
    tCtx.fillStyle = b === 2 ? '#e5a445' : '#59c4d4';
    tCtx.fillRect(16, by, 45 + ((b * 37) % 88), 7);
    tCtx.fillStyle = '#8fa8b2';
    tCtx.font = '10px Consolas, monospace';
    tCtx.fillText(`CH-0${b + 1} OK`, 166, by + 7);
  }
  const termTex = finalizeTexture(termCanvas, 1, 1, true);

  // ============================================================
  // 10. SOFT CONTACT SHADOW TEXTURE (Zero-cost grounded furniture shadows)
  // ============================================================
  const csCanvas = makeCanvas(128, 128);
  const csCtx = csCanvas.getContext('2d');
  csCtx.clearRect(0, 0, 128, 128);
  const csGrad = csCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(3, 5, 8, 0.72)');
  csGrad.addColorStop(0.55, 'rgba(3, 5, 8, 0.42)');
  csGrad.addColorStop(0.82, 'rgba(3, 5, 8, 0.14)');
  csGrad.addColorStop(1, 'rgba(3, 5, 8, 0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadowTex = new THREE.CanvasTexture(csCanvas);
  contactShadowTex.needsUpdate = true;

  // ============================================================
  // 11. SOFT VAPOR STEAM & CHERENKOV RADIATION MOTE SPRITES
  // ============================================================
  const steamCanvas = makeCanvas(64, 64);
  const stCtx = steamCanvas.getContext('2d');
  const stGrad = stCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  stGrad.addColorStop(0, 'rgba(226, 238, 245, 0.85)');
  stGrad.addColorStop(0.45, 'rgba(195, 214, 224, 0.42)');
  stGrad.addColorStop(1, 'rgba(180, 200, 212, 0)');
  stCtx.fillStyle = stGrad;
  stCtx.fillRect(0, 0, 64, 64);
  const doorSteamTex = new THREE.CanvasTexture(steamCanvas);
  doorSteamTex.colorSpace = THREE.SRGBColorSpace;
  doorSteamTex.needsUpdate = true;

  const radCanvas = makeCanvas(64, 64);
  const rdCtx = radCanvas.getContext('2d');
  const rdGrad = rdCtx.createRadialGradient(32, 32, 1, 32, 32, 28);
  rdGrad.addColorStop(0, 'rgba(215, 255, 190, 1.0)');
  rdGrad.addColorStop(0.32, 'rgba(123, 224, 74, 0.78)');
  rdGrad.addColorStop(0.7, 'rgba(72, 180, 42, 0.22)');
  rdGrad.addColorStop(1, 'rgba(40, 120, 20, 0)');
  rdCtx.fillStyle = rdGrad;
  rdCtx.fillRect(0, 0, 64, 64);
  const radDustTex = new THREE.CanvasTexture(radCanvas);
  radDustTex.colorSpace = THREE.SRGBColorSpace;
  radDustTex.needsUpdate = true;

  // ============================================================
  // 12. ENVIRONMENTAL STORYTELLING DECALS (Floor stains, scuffs, survivor chalk)
  // ============================================================
  const makeDecalMat = (drawFn, w = 256, h = 256, opacity = 0.75) => {
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawFn(ctx, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      opacity,
      roughness: 0.9,
      metalness: 0.08,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  };

  const floorDecals = [
    // 0: Dried dark hydraulic oil spill
    makeDecalMat((ctx) => {
      const blobs = [
        [124, 128, 72],
        [168, 108, 42],
        [86, 152, 36],
        [148, 166, 28],
        [98, 96, 24],
      ];
      for (const [bx, by, br] of blobs) {
        const g = ctx.createRadialGradient(bx, by, br * 0.15, bx, by, br);
        g.addColorStop(0, 'rgba(8, 11, 13, 0.82)');
        g.addColorStop(0.7, 'rgba(14, 18, 20, 0.56)');
        g.addColorStop(1, 'rgba(14, 18, 20, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle iridescent oily sheen ring
      ctx.strokeStyle = 'rgba(72, 118, 128, 0.18)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(124, 128, 46, 0.4, 2.6);
      ctx.stroke();
    }, 256, 256, 0.72),

    // 1: Heavy crate drag marks & boot scuffs
    makeDecalMat((ctx) => {
      ctx.strokeStyle = 'rgba(14, 17, 20, 0.58)';
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        ctx.lineWidth = 4 + (i % 3) * 3;
        ctx.beginPath();
        ctx.moveTo(28 + i * 16, 48 + (i % 2) * 18);
        ctx.quadraticCurveTo(128, 120 + i * 9, 218 - i * 8, 198 + (i % 3) * 10);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(170, 178, 182, 0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(42 + i * 24, 62);
        ctx.lineTo(192 + i * 10, 190);
        ctx.stroke();
      }
    }, 256, 256, 0.65),

    // 2: Faded chalk warning & directional arrow ("EXIT?")
    makeDecalMat((ctx) => {
      ctx.strokeStyle = 'rgba(224, 218, 195, 0.62)';
      ctx.fillStyle = 'rgba(224, 218, 195, 0.62)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Arrow shaft & head
      ctx.beginPath();
      ctx.moveTo(48, 148);
      ctx.lineTo(192, 118);
      ctx.moveTo(164, 96);
      ctx.lineTo(198, 117);
      ctx.lineTo(172, 148);
      ctx.stroke();
      ctx.font = 'bold 28px Consolas, monospace';
      ctx.fillText('EXIT ?', 62, 96);
      // Crossed radiation scratch
      ctx.strokeStyle = 'rgba(224, 92, 74, 0.56)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(82, 188, 18, 0, Math.PI * 2);
      ctx.moveTo(68, 174);
      ctx.lineTo(96, 202);
      ctx.moveTo(96, 174);
      ctx.lineTo(68, 202);
      ctx.stroke();
    }, 256, 256, 0.68),

    // 3: Worn industrial floor stencil ("BIO-SEAL // 08")
    makeDecalMat((ctx) => {
      ctx.strokeStyle = 'rgba(229, 164, 69, 0.42)';
      ctx.lineWidth = 4;
      ctx.strokeRect(26, 72, 204, 112);
      ctx.fillStyle = 'rgba(229, 164, 69, 0.44)';
      ctx.font = 'bold 24px Consolas, monospace';
      ctx.fillText('BIO-SEAL 08', 46, 116);
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.fillText('SINGLE DOOR LOCKOUT', 46, 152);
    }, 256, 256, 0.58),
  ];

  const wallDecals = [
    // 0: Survivor spray-paint warning
    makeDecalMat((ctx) => {
      ctx.fillStyle = 'rgba(218, 224, 216, 0.54)';
      ctx.font = 'bold 26px Consolas, monospace';
      ctx.fillText('CHECK CAM FIRST', 14, 72);
      ctx.fillStyle = 'rgba(224, 74, 58, 0.58)';
      ctx.font = 'bold 22px Consolas, monospace';
      ctx.fillText('GREEN = DEATH', 28, 114);
      // Paint drips
      ctx.fillRect(54, 116, 3, 28);
      ctx.fillRect(142, 116, 2, 22);
      ctx.fillRect(198, 74, 2, 19);
    }, 256, 160, 0.72),

    // 1: Chalk tally marks + "KEEP SHUT"
    makeDecalMat((ctx) => {
      ctx.strokeStyle = 'rgba(226, 222, 206, 0.58)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      for (let g = 0; g < 3; g++) {
        const ox = 28 + g * 68;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.moveTo(ox + k * 11, 36);
          ctx.lineTo(ox + k * 11 - 2, 82);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(ox - 5, 74);
        ctx.lineTo(ox + 40, 44);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(226, 222, 206, 0.52)';
      ctx.font = 'bold 20px Consolas, monospace';
      ctx.fillText('KEEP AIRLOCK SHUT', 26, 128);
    }, 256, 160, 0.68),

    // 2: Scorch & weathered rust streak
    makeDecalMat((ctx) => {
      const g = ctx.createRadialGradient(128, 68, 10, 128, 76, 98);
      g.addColorStop(0, 'rgba(12, 10, 9, 0.72)');
      g.addColorStop(0.55, 'rgba(42, 28, 18, 0.42)');
      g.addColorStop(1, 'rgba(30, 20, 14, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 160);
      for (let i = 0; i < 7; i++) {
        const sx = 64 + i * 20;
        const lg = ctx.createLinearGradient(sx, 55, sx, 152);
        lg.addColorStop(0, 'rgba(58, 30, 16, 0.46)');
        lg.addColorStop(1, 'rgba(58, 30, 16, 0)');
        ctx.fillStyle = lg;
        ctx.fillRect(sx, 55, 5 + (i % 3), 95);
      }
    }, 256, 160, 0.65),
  ];

  // 14. Cleanroom seamless epoxy floor (SAFE & STERILIZE)
  const epoxyC = makeCanvas(256, 256);
  const ep = epoxyC.getContext('2d');
  ep.fillStyle = '#aeb9bd';
  ep.fillRect(0, 0, 256, 256);
  ep.strokeStyle = 'rgba(72, 88, 96, 0.34)';
  ep.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ep.beginPath();
    ep.moveTo(i, 0);
    ep.lineTo(i, 256);
    ep.moveTo(0, i);
    ep.lineTo(256, i);
    ep.stroke();
  }
  ep.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      if (((x + y) / 64) % 2 === 0) ep.fillRect(x + 2, y + 2, 60, 60);
    }
  }
  addNoise(ep, 256, 256, 5, [0, 4, 6], 4101);
  const cleanEpoxyTex = finalizeTexture(epoxyC, 6, 6, true);

  // 15. Cleanroom composite wall panel (SAFE & STERILIZE)
  const cleanWallC = makeCanvas(256, 256);
  const cw = cleanWallC.getContext('2d');
  cw.fillStyle = '#b9c4c8';
  cw.fillRect(0, 0, 256, 256);
  cw.fillStyle = '#9aa8ae';
  cw.fillRect(0, 0, 256, 14);
  cw.fillRect(0, 240, 256, 16);
  cw.strokeStyle = 'rgba(54, 68, 76, 0.42)';
  cw.lineWidth = 2;
  for (let x = 0; x <= 256; x += 64) {
    cw.beginPath();
    cw.moveTo(x, 0);
    cw.lineTo(x, 256);
    cw.stroke();
  }
  cw.fillStyle = 'rgba(65, 180, 198, 0.25)';
  cw.fillRect(0, 118, 256, 8);
  addNoise(cw, 256, 256, 4, [0, 0, 0], 4102);
  const cleanWallTex = finalizeTexture(cleanWallC, 3, 1, true);

  // 16. Anti-static raised server floor (CCTV & VAULT)
  const raisedC = makeCanvas(256, 256);
  const rf = raisedC.getContext('2d');
  rf.fillStyle = '#242a30';
  rf.fillRect(0, 0, 256, 256);
  rf.strokeStyle = '#12161a';
  rf.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    rf.beginPath();
    rf.moveTo(i, 0);
    rf.lineTo(i, 256);
    rf.moveTo(0, i);
    rf.lineTo(256, i);
    rf.stroke();
  }
  rf.fillStyle = '#404b54';
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      rf.fillRect(x + 6, y + 6, 4, 4);
      rf.fillRect(x + 54, y + 6, 4, 4);
      rf.fillRect(x + 6, y + 54, 4, 4);
      rf.fillRect(x + 54, y + 54, 4, 4);
      // Subtle perforated airflow vent in alternating tiles
      if (((x + y) / 64) % 2 === 1) {
        rf.fillStyle = '#161b20';
        for (let py = 18; py < 48; py += 6) {
          rf.fillRect(x + 14, y + py, 36, 3);
        }
        rf.fillStyle = '#404b54';
      }
    }
  }
  addNoise(rf, 256, 256, 6, [0, 0, 0], 4103);
  const raisedFloorTex = finalizeTexture(raisedC, 7, 7, true);

  // 17. Acoustic / armored ribbed wall panel (CCTV, VAULT, POWER)
  const armorWallC = makeCanvas(256, 256);
  const aw = armorWallC.getContext('2d');
  aw.fillStyle = '#20262b';
  aw.fillRect(0, 0, 256, 256);
  for (let y = 8; y < 256; y += 16) {
    aw.fillStyle = '#161b1f';
    aw.fillRect(0, y, 256, 6);
    aw.fillStyle = 'rgba(255, 255, 255, 0.05)';
    aw.fillRect(0, y + 6, 256, 2);
  }
  aw.strokeStyle = '#39434b';
  aw.lineWidth = 3;
  aw.strokeRect(4, 4, 248, 248);
  addNoise(aw, 256, 256, 5, [0, 0, 0], 4104);
  const armorWallTex = finalizeTexture(armorWallC, 3, 1, true);

  // 18. Perforated industrial steel catwalk grating (POWER & UTILITY)
  const grateFloorC = makeCanvas(256, 256);
  const gf = grateFloorC.getContext('2d');
  gf.fillStyle = '#131618';
  gf.fillRect(0, 0, 256, 256);
  gf.fillStyle = '#4a535a';
  for (let y = 0; y < 256; y += 16) {
    gf.fillRect(0, y, 256, 5);
  }
  for (let x = 0; x < 256; x += 32) {
    gf.fillRect(x, 0, 6, 256);
  }
  gf.strokeStyle = 'rgba(210, 224, 232, 0.16)';
  gf.lineWidth = 1;
  for (let y = 1; y < 256; y += 16) {
    gf.beginPath();
    gf.moveTo(0, y);
    gf.lineTo(256, y);
    gf.stroke();
  }
  addNoise(gf, 256, 256, 7, [0, 0, 0], 4105);
  const industrialGrateTex = finalizeTexture(grateFloorC, 6, 6, true);

  // 19. Corrugated industrial warehouse steel wall (STORAGE)
  const corrC = makeCanvas(256, 256);
  const co = corrC.getContext('2d');
  co.fillStyle = '#32393e';
  co.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    co.fillStyle = '#23292d';
    co.fillRect(x, 0, 7, 256);
    co.fillStyle = '#444d54';
    co.fillRect(x + 7, 0, 4, 256);
  }
  co.fillStyle = '#c88c32';
  co.fillRect(0, 226, 256, 12);
  addNoise(co, 256, 256, 7, [0, 0, 0], 4106);
  const corrugatedWallTex = finalizeTexture(corrC, 4, 1, true);

  // 20. Glossy reflective water/oil puddle decal (BLACKOUT & UTILITY)
  const puddleC = makeCanvas(256, 256);
  const pd = puddleC.getContext('2d');
  pd.clearRect(0, 0, 256, 256);
  const pg = pd.createRadialGradient(128, 128, 18, 128, 128, 118);
  pg.addColorStop(0, 'rgba(10, 16, 20, 0.92)');
  pg.addColorStop(0.62, 'rgba(14, 22, 26, 0.78)');
  pg.addColorStop(0.84, 'rgba(20, 28, 32, 0.32)');
  pg.addColorStop(1, 'rgba(20, 28, 32, 0)');
  pd.fillStyle = pg;
  pd.beginPath();
  pd.ellipse(128, 128, 112, 86, 0.28, 0, Math.PI * 2);
  pd.fill();
  const pg2 = pd.createRadialGradient(168, 150, 8, 168, 150, 68);
  pg2.addColorStop(0, 'rgba(12, 20, 24, 0.84)');
  pg2.addColorStop(0.7, 'rgba(16, 24, 28, 0.36)');
  pg2.addColorStop(1, 'rgba(16, 24, 28, 0)');
  pd.fillStyle = pg2;
  pd.beginPath();
  pd.ellipse(168, 150, 62, 48, -0.45, 0, Math.PI * 2);
  pd.fill();
  const puddleTex = finalizeTexture(puddleC, 1, 1, true);

  // 21. Semi-transparent industrial chain-link wire mesh (STORAGE cages & partitions)
  const wireC = makeCanvas(128, 128);
  const wm = wireC.getContext('2d');
  wm.clearRect(0, 0, 128, 128);
  wm.strokeStyle = '#7c8890';
  wm.lineWidth = 3;
  for (let i = -128; i < 256; i += 22) {
    wm.beginPath();
    wm.moveTo(i, 0);
    wm.lineTo(i + 128, 128);
    wm.moveTo(i + 128, 0);
    wm.lineTo(i, 128);
    wm.stroke();
  }
  const wireMeshTex = finalizeTexture(wireC, 4, 3, true);

  // 22. Facility sector dado stripe materials (4 wings)
  const makeSectorStripeMat = (hexColor, seed) => {
    const sc = makeCanvas(128, 32);
    const sctx = sc.getContext('2d');
    sctx.fillStyle = hexColor;
    sctx.fillRect(0, 0, 128, 32);
    sctx.fillStyle = 'rgba(14, 18, 22, 0.72)';
    sctx.fillRect(0, 0, 128, 4);
    sctx.fillRect(0, 28, 128, 4);
    addNoise(sctx, 128, 32, 12, [0, 0, 0], seed);
    const stex = finalizeTexture(sc, 6, 1, true);
    return new THREE.MeshStandardMaterial({
      map: stex,
      roughness: 0.74,
      metalness: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  };
  const sectorStripeMats = {
    'SEC-A': makeSectorStripeMat('#3c8a98', 4201),
    'SEC-B': makeSectorStripeMat('#a8742b', 4202),
    'SEC-C': makeSectorStripeMat('#3e6496', 4203),
    'SEC-D': makeSectorStripeMat('#8e3b2c', 4204),
  };

  return {
    wall: new THREE.MeshStandardMaterial({
      map: wallTex,
      normalMap: wallNormal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: wallRough,
      roughness: 1.0,
      metalness: 0.16,
      envMapIntensity: 0.72,
    }),
    floor: new THREE.MeshStandardMaterial({
      map: floorTex,
      normalMap: floorNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: floorRough,
      roughness: 1.0,
      metalness: 0.2,
      envMapIntensity: 0.88,
    }),
    ceiling: new THREE.MeshStandardMaterial({
      map: ceilTex,
      roughness: 0.86,
      metalness: 0.24,
      envMapIntensity: 0.65,
    }),
    doorLeaf: new THREE.MeshStandardMaterial({
      map: doorTex,
      normalMap: doorNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: doorRough,
      roughness: 1.0,
      metalness: 0.68,
      envMapIntensity: 1.05,
    }),
    doorFrame: new THREE.MeshStandardMaterial({
      color: 0x1c2125,
      roughness: 0.5,
      metalness: 0.78,
      envMapIntensity: 1.0,
    }),
    rustMetal: new THREE.MeshStandardMaterial({
      color: 0x2e353b,
      roughness: 0.62,
      metalness: 0.68,
      envMapIntensity: 0.95,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x1a1f23,
      roughness: 0.48,
      metalness: 0.8,
      envMapIntensity: 1.0,
    }),
    crate: new THREE.MeshStandardMaterial({
      map: crateTex,
      roughness: 0.76,
      metalness: 0.28,
    }),
    barrel: new THREE.MeshStandardMaterial({
      color: 0x3b4449,
      roughness: 0.62,
      metalness: 0.54,
    }),
    rubble: new THREE.MeshStandardMaterial({
      color: 0x383e42,
      roughness: 0.94,
      metalness: 0.06,
    }),
    exitDoor: new THREE.MeshStandardMaterial({
      color: 0x244232,
      roughness: 0.52,
      metalness: 0.66,
    }),
    ledAmber: new THREE.MeshStandardMaterial({
      color: 0xe5a445,
      emissive: 0xe5962c,
      emissiveIntensity: 1.9,
      roughness: 0.25,
    }),
    ledGreen: new THREE.MeshStandardMaterial({
      color: 0x5ce08e,
      emissive: 0x34cc6c,
      emissiveIntensity: 2.2,
      roughness: 0.25,
    }),
    ledRed: new THREE.MeshStandardMaterial({
      color: 0xe04a3a,
      emissive: 0xc22c1e,
      emissiveIntensity: 1.6,
      roughness: 0.25,
    }),
    ledCyan: new THREE.MeshStandardMaterial({
      color: 0x59c4d4,
      emissive: 0x2da6bc,
      emissiveIntensity: 2.1,
      roughness: 0.22,
    }),
    glassDoor: new THREE.MeshStandardMaterial({
      color: 0x7fdcf0,
      emissive: 0x124d5e,
      emissiveIntensity: 0.48,
      roughness: 0.08,
      metalness: 0.28,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
    glassFrame: new THREE.MeshStandardMaterial({
      color: 0x1e333c,
      roughness: 0.42,
      metalness: 0.78,
    }),
    hazardStripe: new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.76,
      metalness: 0.18,
    }),
    ventGrate: new THREE.MeshStandardMaterial({
      map: grateTex,
      roughness: 0.56,
      metalness: 0.68,
    }),
    serverRack: new THREE.MeshStandardMaterial({
      map: serverTex,
      emissive: 0x13262e,
      emissiveMap: serverTex,
      emissiveIntensity: 0.55,
      roughness: 0.48,
      metalness: 0.58,
    }),
    terminalScreen: new THREE.MeshStandardMaterial({
      map: termTex,
      emissive: 0x3da8b8,
      emissiveMap: termTex,
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.15,
    }),
    galvanizedDuct: new THREE.MeshStandardMaterial({
      color: 0x525c63,
      roughness: 0.48,
      metalness: 0.72,
    }),
    copperPipe: new THREE.MeshStandardMaterial({
      color: 0x7c543c,
      roughness: 0.46,
      metalness: 0.74,
    }),
    concreteBarrier: new THREE.MeshStandardMaterial({
      color: 0x454c50,
      roughness: 0.92,
      metalness: 0.08,
    }),
    hazardDrum: new THREE.MeshStandardMaterial({
      color: 0x7a5c28,
      roughness: 0.58,
      metalness: 0.48,
    }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    cleanEpoxyFloor: new THREE.MeshStandardMaterial({
      map: cleanEpoxyTex,
      roughness: 0.34,
      metalness: 0.1,
      envMapIntensity: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    cleanWallPanel: new THREE.MeshStandardMaterial({
      map: cleanWallTex,
      roughness: 0.46,
      metalness: 0.16,
      envMapIntensity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    raisedServerFloor: new THREE.MeshStandardMaterial({
      map: raisedFloorTex,
      roughness: 0.42,
      metalness: 0.28,
      envMapIntensity: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    armorWallPanel: new THREE.MeshStandardMaterial({
      map: armorWallTex,
      roughness: 0.56,
      metalness: 0.44,
      envMapIntensity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    industrialGrateFloor: new THREE.MeshStandardMaterial({
      map: industrialGrateTex,
      roughness: 0.46,
      metalness: 0.72,
      envMapIntensity: 1.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    corrugatedWall: new THREE.MeshStandardMaterial({
      map: corrugatedWallTex,
      roughness: 0.58,
      metalness: 0.56,
      envMapIntensity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    puddleOverlay: new THREE.MeshStandardMaterial({
      map: puddleTex,
      roughness: 0.06,
      metalness: 0.22,
      envMapIntensity: 1.9,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    wireMeshCage: new THREE.MeshStandardMaterial({
      map: wireMeshTex,
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
      roughness: 0.44,
      metalness: 0.74,
      envMapIntensity: 1.0,
    }),
    sectorStripeMats,
    doorSteamTex,
    radDustTex,
    floorDecals,
    wallDecals,
  };
}

/**
 * Creates a crisp brutalist stenciled wall plaque for room coordinates, sector & archetype.
 */
export function createRoomPlaqueMaterial(roomCode, archetype, sector = null) {
  const canvas = makeCanvas(256, 96);
  const ctx = canvas.getContext('2d');

  const accentMap = {
    EXIT: { bg: '#13241a', border: '#5ce08e', fg: '#b8f7cd', sub: 'SURFACE EXIT' },
    SAFE: { bg: '#112329', border: '#59c4d4', fg: '#c4f2fa', sub: 'SAFE ROOM // SHIELDED' },
    CCTV: { bg: '#111e2b', border: '#59c4d4', fg: '#c4e6ff', sub: 'CCTV CONTROL' },
    POWER: { bg: '#221d12', border: '#e5a445', fg: '#fae0a8', sub: 'POWER SUBSTATION' },
    STERILIZE: { bg: '#112529', border: '#6ae0eb', fg: '#cef8fc', sub: 'STERILIZATION' },
    VAULT: { bg: '#261813', border: '#e06c3a', fg: '#ffd0ba', sub: 'SECURE VAULT' },
    TOYROOM: { bg: '#241a22', border: '#d988b4', fg: '#f7d6e8', sub: 'PLAYROOM' },
  };
  const sectorPrefix = sector ? sector.id : 'SECTOR';
  const theme = accentMap[archetype] || {
    bg: '#161b1f',
    border: sector ? sector.cssColor : '#e5a445',
    fg: '#e4eaee',
    sub: `${sectorPrefix} // ${archetype}`,
  };

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, 256, 96);

  // Left vertical architectural accent bar
  ctx.fillStyle = theme.border;
  ctx.fillRect(0, 0, 8, 96);

  // Crisp hairline frame + corner ticks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 94);

  ctx.fillStyle = theme.fg;
  ctx.font = 'bold 44px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(roomCode, 132, 41);

  ctx.fillStyle = theme.border;
  ctx.font = 'bold 12px Consolas, monospace';
  ctx.fillText(theme.sub, 132, 75);

  addNoise(ctx, 256, 96, 6, [0, 0, 0], 8101);
  const tex = finalizeTexture(canvas, 1, 1, true);
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.68,
    metalness: 0.28,
  });
}
