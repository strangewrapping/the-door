import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * First-person 3D handheld tactical map rendered in a dedicated viewmodel scene
 * so it never clips through concrete walls or blast doors.
 */
export class HandheldMap {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 10);
    this.camera.position.set(0, 0, 0);

    // Warm bunker rim-lighting specifically for the held clipboard & hand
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

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.isRaised = false;
    this.revealAll = false;
    this.raiseProgress = 0; // 0 = lower-left carry, 1 = raised close to eye
    this.bobTime = 0;
    this.swayX = 0;
    this.swayY = 0;

    this._buildViewmodel();
  }

  _buildViewmodel() {
    // Rusted clipboard backing plate
    const boardGeo = new THREE.BoxGeometry(0.42, 0.325, 0.012);
    const boardMat = new THREE.MeshStandardMaterial({
      color: 0x3b2f26,
      roughness: 0.85,
      metalness: 0.45,
    });
    const board = new THREE.Mesh(boardGeo, boardMat);
    this.root.add(board);

    // Metal clip at top center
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

    // Paper sheet with dynamic 8x12 map texture
    const paperGeo = new THREE.PlaneGeometry(0.39, 0.292);
    const paperMat = new THREE.MeshStandardMaterial({
      map: this.mapTexture,
      roughness: 0.92,
      metalness: 0.02,
    });
    const paper = new THREE.Mesh(paperGeo, paperMat);
    paper.position.set(0, -0.004, 0.0072);
    this.root.add(paper);

    // Gloved wasteland hand & forearm gripping the left/bottom edge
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

    // Left thumb resting on edge of clipboard
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.042, 6, 10), gloveMat);
    thumb.position.set(-0.2, -0.03, 0.018);
    thumb.rotation.set(0.2, 0.1, -0.45);
    this.root.add(thumb);

    // Palm / side of left hand
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.095, 0.048), gloveMat);
    palm.position.set(-0.228, -0.075, -0.005);
    palm.rotation.set(0.15, 0.1, 0.18);
    this.root.add(palm);

    // Left forearm extending down-left
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.34, 10), sleeveMat);
    forearm.position.set(-0.285, -0.25, -0.045);
    forearm.rotation.set(0.32, 0.1, -0.35);
    this.root.add(forearm);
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
  redraw(layout, playerR, playerC, playerYaw) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;

    // 1. Aged parchment / bunker paper background
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#cfc1a4');
    bg.addColorStop(0.5, '#c2b291');
    bg.addColorStop(1, '#b09e7d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle paper creases & coffee/oil stains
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

    // Outer technical border
    ctx.strokeStyle = '#33291f';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, W - 40, H - 40);

    // Header strip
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

    // 2. Compute 8x12 grid layout bounds
    const padLeft = 82;
    const padTop = 122;
    const gridW = W - padLeft - 48;
    const gridH = H - padTop - 90;
    const cellSize = Math.min(gridW / CONFIG.GRID_COLS, gridH / CONFIG.GRID_ROWS);
    const totalW = cellSize * CONFIG.GRID_COLS;
    const totalH = cellSize * CONFIG.GRID_ROWS;
    const originX = padLeft + (gridW - totalW) * 0.5;
    const originY = padTop + (gridH - totalH) * 0.5;

    // Column labels 01..12
    ctx.fillStyle = '#3c3024';
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.textAlign = 'center';
    for (let c = 0; c < CONFIG.GRID_COLS; c++) {
      const cx = originX + (c + 0.5) * cellSize;
      ctx.fillText(String(c + 1).padStart(2, '0'), cx, originY - 16);
    }

    // Row labels A..H
    ctx.textAlign = 'right';
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      const cy = originY + (r + 0.5) * cellSize;
      ctx.fillText(String.fromCharCode(65 + r), originX - 16, cy);
    }

    // 3. Draw all 96 cells
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cell = layout.cells[r][c];
        const x = originX + c * cellSize;
        const y = originY + r * cellSize;
        const known = this.revealAll || cell.visited;

        // Cell fill
        if (!known) {
          ctx.fillStyle = 'rgba(78, 67, 52, 0.22)';
          ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);

          // Faint dashed grid outline for unexplored rooms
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

        // Walls & doorways
        const wallColor = '#251d15';
        const doorGap = cellSize * 0.34;
        const seg = (cellSize - doorGap) * 0.5;
        ctx.strokeStyle = wallColor;
        ctx.lineWidth = 3.5;

        // North wall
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
        // South wall
        if (cell.doors.S) {
          ctx.moveTo(x, y + cellSize);
          ctx.lineTo(x + seg, y + cellSize);
          ctx.moveTo(x + cellSize - seg, y + cellSize);
          ctx.lineTo(x + cellSize, y + cellSize);
        } else {
          ctx.moveTo(x, y + cellSize);
          ctx.lineTo(x + cellSize, y + cellSize);
        }
        // West wall
        if (cell.doors.W) {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + seg);
          ctx.moveTo(x, y + cellSize - seg);
          ctx.lineTo(x, y + cellSize);
        } else {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + cellSize);
        }
        // East wall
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

        // Special room tags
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

    // Always draw faint EXIT beacon hint if full reveal is off (optional tactical marker)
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

    // 4. Draw player directional arrow in current cell
    const px = originX + (playerC + 0.5) * cellSize;
    const py = originY + (playerR + 0.5) * cellSize;
    ctx.save();
    ctx.translate(px, py);
    // In Three.js, yaw=0 faces -Z (North = up on map), yaw>0 turns left (-X = West)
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

    // 5. Footer legend
    ctx.fillStyle = '#33281d';
    ctx.font = 'bold 16px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('▲ 当前位置/朝向   |   IN 入口   |   EXIT 地表出口气闸', 42, H - 46);
    ctx.textAlign = 'right';
    ctx.fillText('[M / 右键] 举起/放下   [G] 全图/迷雾', W - 42, H - 46);

    this.mapTexture.needsUpdate = true;
  }

  update(dt, moveSpeedRatio) {
    const target = this.isRaised ? 1 : 0;
    this.raiseProgress += (target - this.raiseProgress) * Math.min(1, dt * 10);

    // Smooth sway decay
    this.swayX += (0 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 8);

    // Walking hand bob
    if (moveSpeedRatio > 0.05) {
      this.bobTime += dt * (6.5 + moveSpeedRatio * 3.5);
    }
    const bobAmp = moveSpeedRatio * (this.isRaised ? 0.004 : 0.011);
    const bobX = Math.cos(this.bobTime * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobTime)) * bobAmp;

    // Interpolate between lower-left carry pose and raised reading pose
    const p = this.raiseProgress;
    const posX = THREE.MathUtils.lerp(-0.27, 0.0, p) + bobX + this.swayX;
    const posY = THREE.MathUtils.lerp(-0.21, -0.025, p) - bobY + this.swayY;
    const posZ = THREE.MathUtils.lerp(-0.56, -0.43, p);

    const rotX = THREE.MathUtils.lerp(-0.36, -0.06, p);
    const rotY = THREE.MathUtils.lerp(0.34, 0.02, p);
    const rotZ = THREE.MathUtils.lerp(-0.08, 0.0, p);

    this.root.position.set(posX, posY, posZ);
    this.root.rotation.set(rotX, rotY, rotZ);
  }
}
