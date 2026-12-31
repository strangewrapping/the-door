import * as THREE from 'three';
import { CONFIG } from './config.js';

export const ITEM_DEFS = [
  { id: 'keycard', name: '权限门卡', short: '门卡', hint: '对应鼠标键刷卡开门' },
  { id: 'camcorder', name: '废土录像机', short: '录像机', hint: '对应鼠标键举起看花屏' },
  { id: 'map', name: '8×12 战术地图', short: '地图', hint: '对应鼠标键举起地图' },
];

/**
 * Dual-hand first-person 3D equipment viewmodel overlay:
 *  - Articulated human hands (skin fingers, fingerless tactical gloves, wrist cuff, sleeve)
 *    with item-specific natural edge grips that never obstruct the map or camcorder screen
 *  - Left-Click uses Left Hand item; Right-Click uses Right Hand item
 *  - F swaps hands with crossing animation; Scroll Wheel cycles Right Hand item
 */
export class HandheldMap {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 10);
    this.camera.position.set(0, 0, 0);

    const ambient = new THREE.AmbientLight(0xe0cbb0, 1.38);
    this.scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffe6c4, 1.25);
    keyLight.position.set(0.6, 1.2, 1.4);
    this.scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x9ab0c4, 0.35);
    fillLight.position.set(-0.8, 0.2, 0.8);
    this.scene.add(fillLight);

    // Shared human hand & sleeve materials
    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0xd5a482,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.nailMat = new THREE.MeshStandardMaterial({
      color: 0xe6c4ac,
      roughness: 0.55,
      metalness: 0.04,
    });
    this.gloveMat = new THREE.MeshStandardMaterial({
      color: 0x332d27,
      roughness: 0.9,
      metalness: 0.06,
    });
    this.cuffMat = new THREE.MeshStandardMaterial({
      color: 0x24201c,
      roughness: 0.85,
      metalness: 0.15,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x4c4639,
      roughness: 0.95,
      metalness: 0.02,
    });

    // Dynamic 2D canvas for 8x12 tactical map
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 768;
    this.ctx = this.canvas.getContext('2d');
    this.mapTexture = new THREE.CanvasTexture(this.canvas);
    this.mapTexture.colorSpace = THREE.SRGBColorSpace;
    this.mapTexture.anisotropy = 4;

    // Dynamic 2D canvas for Camcorder LCD screen
    this.camCanvas = document.createElement('canvas');
    this.camCanvas.width = 512;
    this.camCanvas.height = 320;
    this.camCtx = this.camCanvas.getContext('2d');
    this.camTexture = new THREE.CanvasTexture(this.camCanvas);
    this.camTexture.colorSpace = THREE.SRGBColorSpace;
    this.camTexture.anisotropy = 4;

    // Hand mount containers
    this.leftMount = new THREE.Group();
    this.rightMount = new THREE.Group();
    this.scene.add(this.leftMount);
    this.scene.add(this.rightMount);

    // Equipment state
    this.leftItem = 'map';
    this.rightItem = 'keycard';
    this.raisedHand = null; // null | 'left' | 'right'
    this.raiseProgressLeft = 0;
    this.raiseProgressRight = 0;
    this.revealAll = false;

    // Animations
    this.swapState = { active: false, progress: 0, swapped: false };
    this.rightSwitchState = { active: false, progress: 0, pendingItem: null };
    this.swipeAnim = 0;
    this.swipeFlashTimer = 0;
    this.cardLedMat = null;
    this.recLedMat = null;

    this.bobTime = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.lastCamScreenUpdate = 0;

    // Build all 3 item meshes
    this.models = {
      map: this._buildMapModel(),
      keycard: this._buildKeycardModel(),
      camcorder: this._buildCamcorderModel(),
    };

    this._attachModelsToHands();
  }

  /**
   * Builds an articulated human hand (palm in fingerless tactical glove,
   * 4 skin-toned segmented fingers, articulated thumb, wrist cuff & forearm)
   * positioned specifically to grip each item naturally without blocking its face.
   */
  _buildHumanHandForItem(itemId, side) {
    // side: -1 for left hand, +1 for right hand
    const root = new THREE.Group();

    const makeFinger = (len1, len2, radius, curl1, curl2) => {
      const f = new THREE.Group();
      const seg1 = new THREE.Mesh(
        new THREE.CapsuleGeometry(radius, len1, 5, 8),
        this.skinMat
      );
      seg1.position.y = len1 * 0.5;
      f.add(seg1);

      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.05, 8, 8), this.skinMat);
      knuckle.position.y = len1;
      f.add(knuckle);

      const joint2 = new THREE.Group();
      joint2.position.y = len1;
      joint2.rotation.x = curl2;
      const seg2 = new THREE.Mesh(
        new THREE.CapsuleGeometry(radius * 0.88, len2, 5, 8),
        this.skinMat
      );
      seg2.position.y = len2 * 0.5;
      joint2.add(seg2);
      f.add(joint2);

      f.rotation.x = curl1;
      return f;
    };

    // Build base human hand assembly (origin at center of palm)
    const hand = new THREE.Group();

    // Rounded palm core (fingerless glove body)
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.072, 0.026), this.gloveMat);
    hand.add(palm);

    // Knuckle pad across top of palm
    const knuckleBar = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.013, 0.052, 5, 8),
      this.gloveMat
    );
    knuckleBar.rotation.z = Math.PI / 2;
    knuckleBar.position.set(0, 0.036, 0.002);
    hand.add(knuckleBar);

    // 4 articulated fingers (index, middle, ring, pinky)
    const fingerSpecs = [
      { x: -side * 0.024, l1: 0.03, l2: 0.024, r: 0.0078, c1: 0.55, c2: 0.72 },
      { x: -side * 0.008, l1: 0.034, l2: 0.026, r: 0.008, c1: 0.58, c2: 0.76 },
      { x: side * 0.009, l1: 0.031, l2: 0.024, r: 0.0076, c1: 0.62, c2: 0.8 },
      { x: side * 0.025, l1: 0.024, l2: 0.02, r: 0.0068, c1: 0.68, c2: 0.85 },
    ];
    for (const fs of fingerSpecs) {
      const f = makeFinger(fs.l1, fs.l2, fs.r, fs.c1, fs.c2);
      f.position.set(fs.x, 0.036, 0);
      hand.add(f);
    }

    // Articulated human thumb (on inner side of hand, gripping forward)
    const thumbBase = new THREE.Group();
    thumbBase.position.set(-side * 0.034, -0.004, 0.008);
    thumbBase.rotation.set(0.32, side * 0.42, side * 0.55);

    const tSeg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.024, 5, 8), this.skinMat);
    tSeg1.position.y = 0.014;
    thumbBase.add(tSeg1);

    const tTipGroup = new THREE.Group();
    tTipGroup.position.y = 0.028;
    tTipGroup.rotation.x = 0.35;
    const tSeg2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.02, 5, 8), this.skinMat);
    tSeg2.position.y = 0.011;
    tTipGroup.add(tSeg2);

    const nail = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.011, 0.004), this.nailMat);
    nail.position.set(0, 0.016, 0.007);
    tTipGroup.add(nail);
    thumbBase.add(tTipGroup);
    hand.add(thumbBase);

    // Human wrist (skin peeking slightly) + tactical strap cuff + forearm sleeve
    const wrist = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.026, 0.034, 12),
      this.skinMat
    );
    wrist.position.set(0, -0.05, 0);
    hand.add(wrist);

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.029, 0.031, 0.028, 12),
      this.cuffMat
    );
    cuff.position.set(0, -0.072, 0);
    hand.add(cuff);

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.044, 0.32, 12),
      this.sleeveMat
    );
    forearm.position.set(side * 0.018, -0.24, -0.015);
    forearm.rotation.set(0.14, 0, -side * 0.1);
    hand.add(forearm);

    // Item-specific ergonomic grip placement so hand NEVER blocks map or camcorder screen
    if (itemId === 'map') {
      // Grip the outer-edge margin of the clipboard cleanly; thumb rests on outer bezel only
      hand.position.set(side * 0.222, -0.055, -0.012);
      hand.rotation.set(0.12, -side * 0.52, side * 0.22);
    } else if (itemId === 'camcorder') {
      // Wrap hand cleanly around the outer side grip of the camcorder (clear of LCD screen)
      hand.position.set(side * 0.095, -0.048, 0.012);
      hand.rotation.set(0.2, -side * 0.78, side * 0.16);
    } else {
      // Keycard: natural pinch at the lower-outer corner
      hand.position.set(side * 0.068, -0.058, -0.014);
      hand.rotation.set(0.18, -side * 0.38, side * 0.24);
    }

    root.add(hand);
    return root;
  }

  _buildMapModel() {
    const group = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.325, 0.012),
      new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.85, metalness: 0.45 })
    );
    group.add(board);

    const clipMat = new THREE.MeshStandardMaterial({
      color: 0x6f685f,
      roughness: 0.48,
      metalness: 0.82,
    });
    const clipBase = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.028, 0.018), clipMat);
    clipBase.position.set(0, 0.156, 0.008);
    const clipBar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 10), clipMat);
    clipBar.rotation.z = Math.PI / 2;
    clipBar.position.set(0, 0.165, 0.016);
    group.add(clipBase, clipBar);

    const paper = new THREE.Mesh(
      new THREE.PlaneGeometry(0.39, 0.292),
      new THREE.MeshStandardMaterial({ map: this.mapTexture, roughness: 0.92, metalness: 0.02 })
    );
    paper.position.set(0, -0.004, 0.0072);
    group.add(paper);

    return group;
  }

  _buildKeycardModel() {
    const group = new THREE.Group();
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#c89438';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#241e18';
    ctx.fillRect(0, 0, 256, 36);
    ctx.fillRect(0, 126, 256, 34);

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
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0x26201a,
      roughness: 0.6,
      metalness: 0.5,
    });

    const cardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.135, 0.085, 0.005),
      [edgeMat, edgeMat, edgeMat, edgeMat, cardMat, cardMat]
    );
    group.add(cardMesh);

    this.cardLedMat = new THREE.MeshStandardMaterial({
      color: 0xffa840,
      emissive: 0xff8c24,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.008, 0.007), this.cardLedMat);
    led.position.set(0.04, 0.03, 0.002);
    group.add(led);

    return group;
  }

  _buildCamcorderModel() {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2b2926,
      roughness: 0.72,
      metalness: 0.42,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x524d47,
      roughness: 0.52,
      metalness: 0.78,
    });
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x1d1b18,
      roughness: 0.92,
      metalness: 0.1,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.125, 0.22), bodyMat);
    group.add(body);

    const handleTop = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.022, 0.17), gripMat);
    handleTop.position.set(0, 0.095, -0.01);
    const handleFront = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.024), gripMat);
    handleFront.position.set(0, 0.075, -0.082);
    const handleRear = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.024), gripMat);
    handleRear.position.set(0, 0.075, 0.062);
    group.add(handleTop, handleFront, handleRear);

    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.07, 16), metalMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.005, -0.14);
    group.add(lens);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.158, 0.016), gripMat);
    bezel.position.set(0, 0.0, 0.114);
    group.add(bezel);

    const screenMat = new THREE.MeshBasicMaterial({ map: this.camTexture });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.224, 0.14), screenMat);
    screen.position.set(0, 0.0, 0.1235);
    group.add(screen);

    this.recLedMat = new THREE.MeshStandardMaterial({
      color: 0xff3b2f,
      emissive: 0xff2418,
      emissiveIntensity: 2.0,
      roughness: 0.3,
    });
    const recLed = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), this.recLedMat);
    recLed.position.set(0.105, 0.066, 0.123);
    group.add(recLed);

    return group;
  }

  _attachModelsToHands() {
    while (this.leftMount.children.length > 0) this.leftMount.remove(this.leftMount.children[0]);
    while (this.rightMount.children.length > 0) this.rightMount.remove(this.rightMount.children[0]);

    if (this.models[this.leftItem]) {
      this.leftMount.add(this.models[this.leftItem]);
      this.leftMount.add(this._buildHumanHandForItem(this.leftItem, -1));
    }
    if (this.models[this.rightItem]) {
      this.rightMount.add(this.models[this.rightItem]);
      this.rightMount.add(this._buildHumanHandForItem(this.rightItem, 1));
    }
  }

  getEquippedState() {
    return {
      leftItem: this.leftItem,
      rightItem: this.rightItem,
      raisedHand: this.raisedHand,
    };
  }

  hasItemInHands(itemId) {
    return this.leftItem === itemId || this.rightItem === itemId;
  }

  isCamcorderRaised() {
    return (
      (this.raisedHand === 'right' && this.rightItem === 'camcorder') ||
      (this.raisedHand === 'left' && this.leftItem === 'camcorder')
    );
  }

  swapHands(onSwapped) {
    if (this.swapState.active || this.rightSwitchState.active) return false;
    this.raisedHand = null;
    this.swapState = { active: true, progress: 0, swapped: false, onSwapped };
    return true;
  }

  cycleRightItem(dir = 1, onChanged) {
    if (this.swapState.active || this.rightSwitchState.active) return false;
    const pool = ITEM_DEFS.map((i) => i.id).filter((id) => id !== this.leftItem);
    if (pool.length <= 1) return false;
    const curIdx = pool.indexOf(this.rightItem);
    const nextIdx = (curIdx + (dir >= 0 ? 1 : -1) + pool.length) % pool.length;
    const nextItem = pool[nextIdx];
    return this.selectRightItem(nextItem, onChanged);
  }

  selectRightItem(itemId, onChanged) {
    if (this.swapState.active || this.rightSwitchState.active) return false;
    if (itemId === this.rightItem) return false;
    if (itemId === this.leftItem) {
      return this.swapHands(onChanged);
    }
    if (this.raisedHand === 'right') this.raisedHand = null;
    this.rightSwitchState = {
      active: true,
      progress: 0,
      pendingItem: itemId,
      swapped: false,
      onChanged,
    };
    return true;
  }

  /**
   * Raises/lowers a specific hand ('left' or 'right') when using its inspectable item (Map or Camcorder).
   */
  toggleRaiseHand(hand) {
    if (this.raisedHand === hand) {
      this.raisedHand = null;
    } else {
      this.raisedHand = hand;
    }
  }

  toggleRaiseMap() {
    if (this.leftItem === 'map') {
      this.toggleRaiseHand('left');
    } else if (this.rightItem === 'map') {
      this.toggleRaiseHand('right');
    }
  }

  toggleRevealAll() {
    this.revealAll = !this.revealAll;
    return this.revealAll;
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

  addMouseSway(dx, dy) {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00018, -0.022, 0.022);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00018, -0.018, 0.018);
  }

  onResize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  updateCamcorderScreen(elapsed, roomCode, radStatus) {
    if (elapsed - this.lastCamScreenUpdate < 0.042) return;
    this.lastCamScreenUpdate = elapsed;

    const ctx = this.camCtx;
    const W = this.camCanvas.width;
    const H = this.camCanvas.height;
    const radLevel = radStatus ? radStatus.level : 0;
    const raised = this.isCamcorderRaised();

    ctx.fillStyle = radLevel > 0 ? '#111812' : '#0f1610';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(130, 210, 145, 0.16)';
    ctx.lineWidth = 1;
    for (let y = 0; y < H; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    ctx.strokeStyle = radLevel > 0 ? 'rgba(235, 255, 130, 0.55)' : 'rgba(155, 235, 168, 0.55)';
    ctx.lineWidth = 2;
    const bx = W * 0.5;
    const by = H * 0.5;
    ctx.beginPath();
    ctx.moveTo(bx - 42, by - 24);
    ctx.lineTo(bx - 42, by - 36);
    ctx.lineTo(bx - 28, by - 36);
    ctx.moveTo(bx + 42, by - 24);
    ctx.lineTo(bx + 42, by - 36);
    ctx.lineTo(bx + 28, by - 36);
    ctx.moveTo(bx - 42, by + 24);
    ctx.lineTo(bx - 42, by + 36);
    ctx.lineTo(bx - 28, by + 36);
    ctx.moveTo(bx + 42, by + 24);
    ctx.lineTo(bx + 42, by + 36);
    ctx.lineTo(bx + 28, by + 36);
    ctx.stroke();

    const blink = Math.floor(elapsed * 2) % 2 === 0;
    if (blink) {
      ctx.fillStyle = '#ff3b2f';
      ctx.beginPath();
      ctx.arc(28, 28, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#d7f5dc';
    ctx.font = 'bold 20px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('REC  VHS-RAD', 44, 35);

    ctx.textAlign = 'right';
    const secs = Math.floor(elapsed);
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    ctx.fillText(`CELL ${roomCode}  ${mm}:${ss}`, W - 20, 35);

    ctx.strokeStyle = radLevel > 0 ? '#d8ff4d' : '#63db7c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = 20; x < W - 20; x += 6) {
      const baseNoise = Math.sin(x * 0.08 + elapsed * 10) * 3;
      const spike = radLevel > 0 ? (Math.random() - 0.5) * (36 + radLevel * 54) : 0;
      const y = H - 56 + baseNoise + spike;
      if (x === 20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.font = 'bold 18px Consolas, monospace';
    ctx.textAlign = 'left';
    if (radLevel === 0) {
      ctx.fillStyle = '#80e696';
      ctx.fillText('SIGNAL: CLEAR  |  0.11 uSv/h', 20, H - 18);
    } else if (radStatus.isSource) {
      ctx.fillStyle = '#ff5940';
      ctx.fillText('☢ CRITICAL RADIATION SOURCE!', 20, H - 18);
    } else {
      ctx.fillStyle = '#f5e15b';
      ctx.fillText('⚠ RAD INTERFERENCE DETECTED', 20, H - 18);
    }

    if (radLevel > 0) {
      const power = raised ? radLevel : radLevel * 0.72;
      const barCount = Math.floor(8 + power * 18);
      for (let i = 0; i < barCount; i++) {
        const y = Math.random() * H;
        const h = 3 + Math.random() * (14 * power);
        const roll = Math.random();
        if (roll < 0.32) ctx.fillStyle = `rgba(255, 40, 180, ${0.22 + Math.random() * 0.38})`;
        else if (roll < 0.64) ctx.fillStyle = `rgba(60, 255, 220, ${0.22 + Math.random() * 0.38})`;
        else if (roll < 0.85) ctx.fillStyle = `rgba(215, 255, 70, ${0.25 + Math.random() * 0.4})`;
        else ctx.fillStyle = `rgba(245, 245, 245, ${0.35 + Math.random() * 0.45})`;
        const x = (Math.random() - 0.2) * W * 0.5;
        const w = W * (0.35 + Math.random() * 0.75);
        ctx.fillRect(x, y, w, h);
      }

      const snowCount = Math.floor(140 + power * 360);
      for (let i = 0; i < snowCount; i++) {
        const sx = Math.random() * W;
        const sy = Math.random() * H;
        const sw = 2 + Math.random() * 10;
        const sh = 2 + Math.random() * 5;
        const bright = Math.floor(150 + Math.random() * 105);
        ctx.fillStyle = `rgba(${bright}, ${bright}, ${bright}, ${0.35 + Math.random() * 0.55})`;
        ctx.fillRect(sx, sy, sw, sh);
      }

      const bandY = ((elapsed * 140) % (H + 60)) - 30;
      ctx.fillStyle = 'rgba(220, 255, 210, 0.28)';
      ctx.fillRect(0, bandY, W, 18 + Math.random() * 18);

      if (Math.random() > 0.22) {
        const jitterX = (Math.random() - 0.5) * 14;
        const jitterY = (Math.random() - 0.5) * 10;
        ctx.font = 'bold 28px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255, 45, 90, 0.8)';
        ctx.fillText(
          radStatus.isSource ? '☢ RAD OVERLOAD ☢' : '⚠ RADIATION NEARBY ⚠',
          W * 0.5 + jitterX - 3,
          H * 0.5 + jitterY
        );
        ctx.fillStyle = 'rgba(90, 255, 230, 0.88)';
        ctx.fillText(
          radStatus.isSource ? '☢ RAD OVERLOAD ☢' : '⚠ RADIATION NEARBY ⚠',
          W * 0.5 + jitterX + 3,
          H * 0.5 + jitterY
        );
      }
    }

    if (this.recLedMat) {
      this.recLedMat.emissiveIntensity = blink ? 2.4 : 0.3;
    }

    this.camTexture.needsUpdate = true;
  }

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
        } else if (cell.hasRadiationSource) {
          ctx.fillStyle = 'rgba(130, 198, 48, 0.42)';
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

        const doorGap = cellSize * 0.34;
        const seg = (cellSize - doorGap) * 0.5;
        ctx.strokeStyle = '#251d15';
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
        } else if (cell.hasRadiationSource) {
          ctx.fillStyle = '#244d0a';
          ctx.font = 'bold 20px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('☢', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        }
      }
    }

    if (this.revealAll && layout.radiationSources) {
      ctx.save();
      ctx.strokeStyle = 'rgba(72, 138, 18, 0.58)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      for (const src of layout.radiationSources) {
        const c0 = Math.max(0, src.c - 1);
        const r0 = Math.max(0, src.r - 1);
        const c1 = Math.min(CONFIG.GRID_COLS - 1, src.c + 1);
        const r1 = Math.min(CONFIG.GRID_ROWS - 1, src.r + 1);
        ctx.strokeRect(
          originX + c0 * cellSize + 3,
          originY + r0 * cellSize + 3,
          (c1 - c0 + 1) * cellSize - 6,
          (r1 - r0 + 1) * cellSize - 6
        );
      }
      ctx.restore();
    }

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
    ctx.fillText('▲ 位置  |  ● 唯一开门  |  ☢ 辐射源(周围8格花屏)  |  EXIT 出口', 42, H - 46);
    ctx.textAlign = 'right';
    ctx.fillText('[G] 全图/迷雾', W - 42, H - 46);

    this.mapTexture.needsUpdate = true;
  }

  _getPoseForItem(itemId, side, raiseP) {
    if (itemId === 'map') {
      return {
        x: THREE.MathUtils.lerp(side * 0.27, 0.0, raiseP),
        y: THREE.MathUtils.lerp(-0.21, -0.025, raiseP),
        z: THREE.MathUtils.lerp(-0.56, -0.43, raiseP),
        rx: THREE.MathUtils.lerp(-0.36, -0.06, raiseP),
        ry: THREE.MathUtils.lerp(-side * 0.34, 0.02, raiseP),
        rz: THREE.MathUtils.lerp(side * 0.08, 0.0, raiseP),
      };
    }
    if (itemId === 'camcorder') {
      return {
        x: THREE.MathUtils.lerp(side * 0.26, 0.0, raiseP),
        y: THREE.MathUtils.lerp(-0.185, -0.015, raiseP),
        z: THREE.MathUtils.lerp(-0.46, -0.34, raiseP),
        rx: THREE.MathUtils.lerp(-0.12, 0.0, raiseP),
        ry: THREE.MathUtils.lerp(-side * 0.22, 0.0, raiseP),
        rz: THREE.MathUtils.lerp(side * 0.05, 0.0, raiseP),
      };
    }
    return {
      x: side * 0.24,
      y: -0.185,
      z: -0.44,
      rx: -0.25,
      ry: -side * 0.38,
      rz: side * 0.12,
    };
  }

  update(dt, moveSpeedRatio) {
    let swapDipY = 0;
    let swapCrossX = 0;
    let swapRoll = 0;
    if (this.swapState.active) {
      this.swapState.progress += dt * 3.1;
      if (this.swapState.progress >= 0.5 && !this.swapState.swapped) {
        this.swapState.swapped = true;
        const tmp = this.leftItem;
        this.leftItem = this.rightItem;
        this.rightItem = tmp;
        this._attachModelsToHands();
        if (this.swapState.onSwapped) this.swapState.onSwapped();
      }
      if (this.swapState.progress >= 1.0) {
        this.swapState.active = false;
        this.swapState.progress = 0;
      } else {
        const bell = Math.sin(this.swapState.progress * Math.PI);
        swapDipY = -bell * 0.24;
        swapCrossX = bell * 0.16;
        swapRoll = bell * 0.38;
      }
    }

    let rightSwitchDipY = 0;
    let rightSwitchRotX = 0;
    if (this.rightSwitchState.active) {
      this.rightSwitchState.progress += dt * 4.2;
      if (this.rightSwitchState.progress >= 0.5 && !this.rightSwitchState.swapped) {
        this.rightSwitchState.swapped = true;
        this.rightItem = this.rightSwitchState.pendingItem;
        this._attachModelsToHands();
        if (this.rightSwitchState.onChanged) this.rightSwitchState.onChanged();
      }
      if (this.rightSwitchState.progress >= 1.0) {
        this.rightSwitchState.active = false;
        this.rightSwitchState.progress = 0;
      } else {
        const bell = Math.sin(this.rightSwitchState.progress * Math.PI);
        rightSwitchDipY = -bell * 0.28;
        rightSwitchRotX = -bell * 0.55;
      }
    }

    const targetL = this.raisedHand === 'left' ? 1 : 0;
    const targetR = this.raisedHand === 'right' ? 1 : 0;
    this.raiseProgressLeft += (targetL - this.raiseProgressLeft) * Math.min(1, dt * 10);
    this.raiseProgressRight += (targetR - this.raiseProgressRight) * Math.min(1, dt * 10);

    this.swayX += (0 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 8);

    if (moveSpeedRatio > 0.05) {
      this.bobTime += dt * (6.5 + moveSpeedRatio * 4.2);
    }
    const anyRaised = this.raisedHand !== null;
    const bobAmp = moveSpeedRatio * (anyRaised ? 0.004 : 0.012);
    const bobX = Math.cos(this.bobTime * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobTime)) * bobAmp;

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
    const leftSwipe = this.leftItem === 'keycard' ? swipePulse : 0;
    const rightSwipe = this.rightItem === 'keycard' ? swipePulse : 0;

    const leftClearDip = this.raiseProgressRight * -0.18;
    const rightClearDip = this.raiseProgressLeft * -0.18;

    const poseL = this._getPoseForItem(this.leftItem, -1, this.raiseProgressLeft);
    this.leftMount.position.set(
      poseL.x + swapCrossX + leftSwipe * 0.13 + bobX + this.swayX,
      poseL.y + swapDipY + leftClearDip + leftSwipe * 0.095 - bobY + this.swayY,
      poseL.z - leftSwipe * 0.16
    );
    this.leftMount.rotation.set(
      poseL.rx + leftSwipe * 0.35,
      poseL.ry - leftSwipe * 0.25,
      poseL.rz - swapRoll + leftSwipe * 0.3
    );

    const poseR = this._getPoseForItem(this.rightItem, 1, this.raiseProgressRight);
    this.rightMount.position.set(
      poseR.x - swapCrossX - rightSwipe * 0.13 - bobX + this.swayX,
      poseR.y + swapDipY + rightSwitchDipY + rightClearDip + rightSwipe * 0.095 - bobY + this.swayY,
      poseR.z - rightSwipe * 0.16
    );
    this.rightMount.rotation.set(
      poseR.rx + rightSwitchRotX + rightSwipe * 0.35,
      poseR.ry + rightSwipe * 0.25,
      poseR.rz + swapRoll - rightSwipe * 0.3
    );
  }
}
