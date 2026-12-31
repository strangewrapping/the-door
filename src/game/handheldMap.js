import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * First-person 3D viewmodel overlay scene containing:
 *  - Left hand: weathered 8x12 tactical blueprint map on a rusted clipboard
 *  - Right hand: wasteland RFID access keycard (single-door swipe item)
 */
export class HandheldMap {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 10);
    this.camera.position.set(0, 0, 0);

    // Warm rim lighting specifically for held items
    const ambient = new THREE.AmbientLight(0xd9c3a3, 1.35);
    this.scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffe0b2, 1.15);
    keyLight.position.set(0.6, 1.1, 1.2);
    this.scene.add(keyLight);

    // Dynamic 2D canvas for the 8x12 wasteland tactical blueprint
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 768;
    this.ctx = this.canvas.getContext('2d');

    this.mapTexture = new THREE.CanvasTexture(this.canvas);
    this.mapTexture.colorSpace = THREE.SRGBColorSpace;
    this.mapTexture.anisotropy = 4;

    // Left-hand map root
    this.root = new THREE.Group();
    this.scene.add(this.root);

    // Right-hand keycard root
    this.cardRoot = new THREE.Group();
    this.scene.add(this.cardRoot);
    this.cardLedMat = null;
    this.swipeAnim = 0; // > 0 while playing swipe animation
    this.swipeFlashTimer = 0;

    this.isRaised = false;
    this.revealAll = false;
    this.raiseProgress = 0; // 0 = lower-left carry, 1 = raised close to eye
    this.bobTime = 0;
    this.swayX = 0;
    this.swayY = 0;

    this._buildMapViewmodel();
    this._buildKeycardViewmodel();
  }

  _buildMapViewmodel() {
    const boardGeo = new THREE.BoxGeometry(0.42, 0.325, 0.012);
    const boardMat = new THREE.MeshStandardMaterial({
      color: 0x3b2f26,
      roughness: 0.85,
      metalness: 0.45,
    });
    const board = new THREE.Mesh(boardGeo, boardMat);
    this.root.add(board);

    const clipMat = new THREE.MeshStandardMaterial({
      color: 0x6f685f,
      roughness: 0.48,
      metalness: 0.82,
    });
    const clipBase = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.028, 0.018), clipMat);
    clipBase.position.set(0, 0.156, 0.008);
    this.root.add(clipBase);

    const clipBar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 10), clipMat);
    clipBar.rotation.z = Math.PI / 2;
    clipBar.position.set(0, 0.165, 0.016);
    this.root.add(clipBar);

    const paperGeo = new THREE.PlaneGeometry(0.39, 0.292);
    const paperMat = new THREE.MeshStandardMaterial({
      map: this.mapTexture,
      roughness: 0.92,
      metalness: 0.02,
    });
    const paper = new THREE.Mesh(paperGeo, paperMat);
    paper.position.set(0, -0.004, 0.0072);
    this.root.add(paper);

    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x3a322b,
      roughness: 0.94,
      metalness: 0.05,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x4b4338,
      roughness: 0.96,
      metalness: 0.02,
    });

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.042, 6, 10), gloveMat);
    thumb.position.set(-0.2, -0.03, 0.018);
    thumb.rotation.set(0.2, 0.1, -0.45);
    this.root.add(thumb);

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.095, 0.048), gloveMat);
    palm.position.set(-0.228, -0.075, -0.005);
    palm.rotation.set(0.15, 0.1, 0.18);
    this.root.add(palm);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.34, 10), sleeveMat);
    forearm.position.set(-0.285, -0.25, -0.045);
    forearm.rotation.set(0.32, 0.1, -0.35);
    this.root.add(forearm);
  }

  _buildKeycardViewmodel() {
    // Procedural weathered access keycard texture
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#c89438';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#241e18';
    ctx.fillRect(0, 0, 256, 36);
    ctx.fillRect(0, 126, 256, 34);

    // Hazard stripe accent
    ctx.fillStyle = '#e6ad42';
    for (let x = -20; x < 276; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 126);
      ctx.lineTo(x + 12, 126);
      ctx.lineTo(x, 160);
      ctx.lineTo(x - 12, 160);
      ctx.closePath();
      ctx.fill();
    }

    // Gold RFID chip
    ctx.fillStyle = '#e6cb7a';
    ctx.fillRect(22, 54, 42, 32);
    ctx.strokeStyle = '#6b5320';
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 54, 42, 32);

    ctx.fillStyle = '#f2e0be';
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.fillText('SECTOR 8x12 PASS', 14, 23);

    ctx.fillStyle = '#1f1812';
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.fillText('KEYCARD // 01', 78, 68);
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.fillText('SINGLE-DOOR LINK', 78, 92);

    const cardTex = new THREE.CanvasTexture(c);
    cardTex.colorSpace = THREE.SRGBColorSpace;

    const cardMat = new THREE.MeshStandardMaterial({
      map: cardTex,
      roughness: 0.45,
      metalness: 0.3,
    });
    const cardEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x26201a,
      roughness: 0.6,
      metalness: 0.5,
    });

    const cardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.115, 0.072, 0.004),
      [cardEdgeMat, cardEdgeMat, cardEdgeMat, cardEdgeMat, cardMat, cardMat]
    );
    this.cardRoot.add(cardMesh);

    // Status LED strip on top edge of keycard
    this.cardLedMat = new THREE.MeshStandardMaterial({
      color: 0xffa840,
      emissive: 0xff8c24,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.007, 0.006), this.cardLedMat);
    led.position.set(0.034, 0.026, 0.002);
    this.cardRoot.add(led);

    // Gloved right hand & forearm holding the keycard
    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x3a322b,
      roughness: 0.94,
      metalness: 0.05,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x4b4338,
      roughness: 0.96,
      metalness: 0.02,
    });

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.036, 6, 10), gloveMat);
    thumb.position.set(0.042, -0.026, 0.014);
    thumb.rotation.set(0.2, -0.1, 0.48);
    this.cardRoot.add(thumb);

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.084, 0.044), gloveMat);
    palm.position.set(0.072, -0.064, -0.008);
    palm.rotation.set(0.15, -0.12, -0.2);
    this.cardRoot.add(palm);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 0.32, 10), sleeveMat);
    forearm.position.set(0.135, -0.23, -0.05);
    forearm.rotation.set(0.32, -0.12, 0.34);
    this.cardRoot.add(forearm);
  }

  triggerKeycardSwipe(opened = true) {
    this.swipeAnim = 1.0;
    this.swipeFlashTimer = 0.55;
    if (this.cardLedMat) {
      if (opened) {
        this.cardLedMat.color.setHex(0x62f28e);
        this.cardLedMat.emissive.setHex(0x3ad96c);
      } else {
        this.cardLedMat.color.setHex(0xef5b40);
        this.cardLedMat.emissive.setHex(0xd4381e);
      }
      this.cardLedMat.emissiveIntensity = 3.0;
    }
  }

  toggleRaise() {
    this.isRaised = !this.isRaised;
  }

  setRaised(val) {
    this.isRaised = val;
  }

  toggleRevealAll() {
    this.revealAll = !this.revealAll;
    return this.revealAll;
  }

  addMouseSway(dx, dy) {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00018, -0.022, 0.022);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00018, -0.018, 0.018);
  }

  onResize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Redraws the 8x12 wasteland tactical map onto the handheld clipboard canvas.
   */
  redraw(layout, playerR, playerC, playerYaw, activeDoor = null) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#cfc1a4');
    bg.addColorStop(0.5, '#c2b291');
    bg.addColorStop(1, '#b09e7d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(72, 54, 34, 0.14)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.5, 0);
    ctx.lineTo(W * 0.5, H);
    ctx.moveTo(0, H * 0.52);
    ctx.lineTo(W, H * 0.52);
    ctx.stroke();

    const stain = ctx.createRadialGradient(840, 140, 12, 840, 140, 95);
    stain.addColorStop(0, 'rgba(92, 62, 32, 0.16)');
    stain.addColorStop(0.75, 'rgba(92, 62, 32, 0.08)');
    stain.addColorStop(1, 'rgba(92, 62, 32, 0)');
    ctx.fillStyle = stain;
    ctx.beginPath();
    ctx.arc(840, 140, 95, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#33291f';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, W - 40, H - 40);

    ctx.fillStyle = '#2b2219';
    ctx.font = 'bold 28px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('SECTOR 8×12 // TACTICAL GRID MAP', 42, 56);

    const currentCell = layout.cells[playerR][playerC];
    ctx.font = 'bold 22px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7a2b1a';
    ctx.fillText(
      `POS: ${currentCell.code}  |  SEED #${layout.seed}${this.revealAll ? ' [FULL]' : ''}`,
      W - 42,
      56
    );

    ctx.strokeStyle = 'rgba(43, 34, 25, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(36, 82);
    ctx.lineTo(W - 36, 82);
    ctx.stroke();

    const padLeft = 82;
    const padTop = 122;
    const gridW = W - padLeft - 48;
    const gridH = H - padTop - 90;
    const cellSize = Math.min(gridW / CONFIG.GRID_COLS, gridH / CONFIG.GRID_ROWS);
    const totalW = cellSize * CONFIG.GRID_COLS;
    const totalH = cellSize * CONFIG.GRID_ROWS;
    const originX = padLeft + (gridW - totalW) * 0.5;
    const originY = padTop + (gridH - totalH) * 0.5;

    ctx.fillStyle = '#3c3024';
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.textAlign = 'center';
    for (let c = 0; c < CONFIG.GRID_COLS; c++) {
      const cx = originX + (c + 0.5) * cellSize;
      ctx.fillText(String(c + 1).padStart(2, '0'), cx, originY - 16);
    }

    ctx.textAlign = 'right';
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      const cy = originY + (r + 0.5) * cellSize;
      ctx.fillText(String.fromCharCode(65 + r), originX - 16, cy);
    }

    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cell = layout.cells[r][c];
        const x = originX + c * cellSize;
        const y = originY + r * cellSize;
        const known = this.revealAll || cell.visited;

        if (!known) {
          ctx.fillStyle = 'rgba(78, 67, 52, 0.22)';
          ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          ctx.strokeStyle = 'rgba(78, 67, 52, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          continue;
        }

        if (r === playerR && c === playerC) {
          ctx.fillStyle = 'rgba(206, 126, 44, 0.48)';
        } else if (cell.archetype === 'EXIT') {
          ctx.fillStyle = 'rgba(54, 158, 86, 0.45)';
        } else if (cell.archetype === 'ENTRY') {
          ctx.fillStyle = 'rgba(130, 112, 74, 0.42)';
        } else if (cell.archetype === 'BLACKOUT') {
          ctx.fillStyle = 'rgba(58, 46, 38, 0.42)';
        } else {
          ctx.fillStyle = 'rgba(235, 224, 199, 0.72)';
        }
        ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);

        const wallColor = '#251d15';
        const doorGap = cellSize * 0.34;
        const seg = (cellSize - doorGap) * 0.5;
        ctx.strokeStyle = wallColor;
        ctx.lineWidth = 3.5;

        ctx.beginPath();
        if (cell.doors.N) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + seg, y);
          ctx.moveTo(x + cellSize - seg, y);
          ctx.lineTo(x + cellSize, y);
        } else {
          ctx.moveTo(x, y);
          ctx.lineTo(x + cellSize, y);
        }
        if (cell.doors.S) {
          ctx.moveTo(x, y + cellSize);
          ctx.lineTo(x + seg, y + cellSize);
          ctx.moveTo(x + cellSize - seg, y + cellSize);
          ctx.lineTo(x + cellSize, y + cellSize);
        } else {
          ctx.moveTo(x, y + cellSize);
          ctx.lineTo(x + cellSize, y + cellSize);
        }
        if (cell.doors.W) {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + seg);
          ctx.moveTo(x, y + cellSize - seg);
          ctx.lineTo(x, y + cellSize);
        } else {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + cellSize);
        }
        if (cell.doors.E) {
          ctx.moveTo(x + cellSize, y);
          ctx.lineTo(x + cellSize, y + seg);
          ctx.moveTo(x + cellSize, y + cellSize - seg);
          ctx.lineTo(x + cellSize, y + cellSize);
        } else {
          ctx.moveTo(x + cellSize, y);
          ctx.lineTo(x + cellSize, y + cellSize);
        }
        ctx.stroke();

        if (cell.archetype === 'ENTRY') {
          ctx.fillStyle = '#332619';
          ctx.font = 'bold 14px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('IN', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'EXIT') {
          ctx.fillStyle = '#114d23';
          ctx.font = 'bold 14px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('EXIT', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        }
      }
    }

    // Highlight the single currently open blast door in bright green on the map
    if (activeDoor) {
      const dx = originX + (activeDoor.cx / CONFIG.ROOM_SIZE) * cellSize;
      const dy = originY + (activeDoor.cz / CONFIG.ROOM_SIZE) * cellSize;
      ctx.fillStyle = '#1ab54c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(dx, dy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (!this.revealAll) {
      const ex = originX + (layout.exit.c + 0.5) * cellSize;
      const ey = originY + (layout.exit.r + 0.5) * cellSize;
      ctx.strokeStyle = 'rgba(34, 128, 62, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ex, ey, cellSize * 0.28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(22, 108, 48, 0.85)';
      ctx.font = 'bold 12px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('EXIT', ex, ey + 1);
    }

    const px = originX + (playerC + 0.5) * cellSize;
    const py = originY + (playerR + 0.5) * cellSize;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#b62417';
    ctx.strokeStyle = '#fff5e4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -cellSize * 0.29);
    ctx.lineTo(cellSize * 0.2, cellSize * 0.22);
    ctx.lineTo(0, cellSize * 0.1);
    ctx.lineTo(-cellSize * 0.2, cellSize * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#33281d';
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('▲ 当前位置   |   ● 当前刷卡开启的唯一防爆门   |   EXIT 地表出口', 42, H - 46);
    ctx.textAlign = 'right';
    ctx.fillText('[M / 右键] 举起地图   [G] 全图/迷雾', W - 42, H - 46);

    this.mapTexture.needsUpdate = true;
  }

  update(dt, moveSpeedRatio) {
    const target = this.isRaised ? 1 : 0;
    this.raiseProgress += (target - this.raiseProgress) * Math.min(1, dt * 10);

    this.swayX += (0 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 8);

    if (moveSpeedRatio > 0.05) {
      this.bobTime += dt * (6.5 + moveSpeedRatio * 4.2);
    }
    const bobAmp = moveSpeedRatio * (this.isRaised ? 0.004 : 0.012);
    const bobX = Math.cos(this.bobTime * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobTime)) * bobAmp;

    // 1. Left-hand map animation
    const p = this.raiseProgress;
    const posX = THREE.MathUtils.lerp(-0.27, 0.0, p) + bobX + this.swayX;
    const posY = THREE.MathUtils.lerp(-0.21, -0.025, p) - bobY + this.swayY;
    const posZ = THREE.MathUtils.lerp(-0.56, -0.43, p);

    const rotX = THREE.MathUtils.lerp(-0.36, -0.06, p);
    const rotY = THREE.MathUtils.lerp(0.34, 0.02, p);
    const rotZ = THREE.MathUtils.lerp(-0.08, 0.0, p);

    this.root.position.set(posX, posY, posZ);
    this.root.rotation.set(rotX, rotY, rotZ);

    // 2. Right-hand keycard animation (dips slightly when map is raised, thrusts forward on swipe)
    if (this.swipeAnim > 0) {
      this.swipeAnim = Math.max(0, this.swipeAnim - dt * 3.4);
    }
    if (this.swipeFlashTimer > 0) {
      this.swipeFlashTimer -= dt;
      if (this.swipeFlashTimer <= 0 && this.cardLedMat) {
        this.cardLedMat.color.setHex(0xffa840);
        this.cardLedMat.emissive.setHex(0xff8c24);
        this.cardLedMat.emissiveIntensity = 1.5;
      }
    }

    const swipePulse = Math.sin(this.swipeAnim * Math.PI);
    const cX = THREE.MathUtils.lerp(0.24, 0.34, p) - swipePulse * 0.13 - bobX + this.swayX;
    const cY = THREE.MathUtils.lerp(-0.185, -0.28, p) + swipePulse * 0.095 - bobY + this.swayY;
    const cZ = -0.44 - swipePulse * 0.16;

    this.cardRoot.position.set(cX, cY, cZ);
    this.cardRoot.rotation.set(
      -0.25 + swipePulse * 0.35,
      -0.38 + swipePulse * 0.28,
      0.12 - swipePulse * 0.32
    );
  }
}
