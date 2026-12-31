import * as THREE from 'three';
import { CONFIG } from './config.js';

export const ITEM_DEFS = [
  { id: 'keycard', name: '权限门卡', short: '门卡', hint: '对应鼠标键刷卡开门' },
  { id: 'camcorder', name: '废土录像机', short: '录像机', hint: '举起对准舱门靠花屏探测辐射', chargeable: true },
  { id: 'map', name: '8×12 战术地图', short: '地图', hint: '对应鼠标键举起地图' },
  { id: 'crowbar', name: '撬棍', short: '撬棍', hint: '挥击破坏炮塔 / 极速撬开保险箱' },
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

    // Shared tactical-glove & sleeve materials (matte dark charcoal gloves + wasteland jacket)
    this.gloveMat = new THREE.MeshStandardMaterial({
      color: 0x262320,
      roughness: 0.88,
      metalness: 0.06,
    });
    this.glovePadMat = new THREE.MeshStandardMaterial({
      color: 0x35302a,
      roughness: 0.78,
      metalness: 0.12,
    });
    this.cuffMat = new THREE.MeshStandardMaterial({
      color: 0x1d1a17,
      roughness: 0.85,
      metalness: 0.15,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x484236,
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
    this.ownedItems = new Set(['keycard', 'camcorder', 'map']);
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
    this.crowbarSwingAnim = 0;
    this.useAnimLeft = 0;
    this.useAnimRight = 0;
    this.swipeFlashTimer = 0;
    this.cardLedMat = null;
    this.recLedMat = null;

    this.bobTime = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayRotY = 0;
    this.swayRotX = 0;
    this.strafeTilt = 0;
    this.sprintCarry = 0;
    this.lastCamScreenUpdate = -1;

    // Camcorder battery state (0..100 float, drains smoothly at 1%/s only while raised)
    this.camBattery = CONFIG.CAMCORDER_BATTERY_START ?? CONFIG.CAMCORDER_BATTERY_MAX;
    this.camPoweredOn = false;

    // Build all handheld tool & consumable 3D models
    this.models = {
      map: this._buildMapModel(),
      keycard: this._buildKeycardModel(),
      camcorder: this._buildCamcorderModel(),
      crowbar: this._buildCrowbarModel(),
      battery: this._buildBatteryModel(),
      antirad: this._buildAntiradModel(),
      bandage: this._buildBandageModel(),
      adrenaline: this._buildAdrenalineModel(),
      ball: this._buildBallModel(),
      decon_canister: this._buildDeconCanisterModel(),
    };

    this._attachModelsToHands();
  }

  /**
   * Builds a clean, natural dark tactical-gloved hand & forearm.
   * The palm and curled fingers tuck behind the item (-Z) to support it naturally,
   * while only the contoured gloved thumb rests along the outer edge bezel —
   * never obstructing the map, keycard text, or camcorder LCD.
   */
  _buildHumanHandForItem(itemId, side) {
    // side: -1 for left hand, +1 for right hand
    const root = new THREE.Group();
    const hand = new THREE.Group();

    // Sculpted palm (flattened ellipsoid, no blocky cube edges)
    const palmGeo = new THREE.SphereGeometry(0.038, 12, 10);
    palmGeo.scale(0.95, 1.12, 0.42);
    const palm = new THREE.Mesh(palmGeo, this.gloveMat);
    hand.add(palm);

    // Subtle leather knuckle reinforcement across upper palm
    const knuckleGeo = new THREE.CapsuleGeometry(0.01, 0.046, 5, 8);
    const knuckle = new THREE.Mesh(knuckleGeo, this.glovePadMat);
    knuckle.rotation.z = Math.PI / 2;
    knuckle.position.set(0, 0.032, -0.004);
    hand.add(knuckle);

    // 4 compact gloved fingers curled BEHIND the item (-Z) to support the back
    const fingerSpecs = [
      { x: -side * 0.021, len: 0.028, r: 0.0068 },
      { x: -side * 0.007, len: 0.032, r: 0.007 },
      { x: side * 0.008, len: 0.029, r: 0.0068 },
      { x: side * 0.022, len: 0.022, r: 0.006 },
    ];
    for (const fs of fingerSpecs) {
      const f = new THREE.Mesh(
        new THREE.CapsuleGeometry(fs.r, fs.len, 4, 8),
        this.gloveMat
      );
      f.position.set(fs.x, 0.044, -0.012);
      f.rotation.x = -0.55; // curled backward behind the item
      hand.add(f);
    }

    // Natural contoured gloved thumb resting along the outer bezel edge
    const thumbGroup = new THREE.Group();
    thumbGroup.position.set(-side * 0.028, 0.004, 0.012);
    thumbGroup.rotation.set(0.18, side * 0.28, side * 0.36);

    const tBase = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0088, 0.024, 5, 8),
      this.gloveMat
    );
    tBase.position.y = 0.014;
    thumbGroup.add(tBase);

    const tTip = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0078, 0.018, 5, 8),
      this.glovePadMat
    );
    tTip.position.set(0, 0.034, 0.003);
    tTip.rotation.x = 0.22;
    thumbGroup.add(tTip);
    hand.add(thumbGroup);

    // Hierarchical wrist joint anchored directly at palm base so palm, cuff, and forearm NEVER detach
    const wristJoint = new THREE.Group();
    wristJoint.position.set(0, -0.036, -0.003);
    wristJoint.rotation.set(-0.22, 0, side * 0.14);

    // Rounded wrist bridge sphere to seamlessly connect palm and cuff at all viewing angles
    const wristBridge = new THREE.Mesh(
      new THREE.SphereGeometry(0.027, 10, 8),
      this.gloveMat
    );
    wristBridge.scale.set(1.0, 0.85, 0.72);
    wristJoint.add(wristBridge);

    // Tactical wrist cuff + tapered olive wasteland sleeve angled down-outward and back
    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.03, 0.044, 12),
      this.cuffMat
    );
    cuff.position.set(0, -0.02, 0);
    wristJoint.add(cuff);

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.029, 0.043, 0.34, 12),
      this.sleeveMat
    );
    forearm.position.set(0, -0.185, 0);
    wristJoint.add(forearm);

    hand.add(wristJoint);

    // Item-specific ergonomic positioning (palm behind item, thumb on outer edge only)
    if (itemId === 'map') {
      hand.position.set(side * 0.215, -0.068, -0.018);
      hand.rotation.set(0.06, -side * 0.24, side * 0.16);
    } else if (itemId === 'camcorder') {
      hand.position.set(side * 0.095, -0.055, -0.008);
      hand.rotation.set(0.15, -side * 0.62, side * 0.12);
    } else if (itemId === 'crowbar') {
      hand.position.set(side * 0.02, -0.09, 0.01);
      hand.rotation.set(0.28, -side * 0.25, side * 0.15);
    } else if (itemId === 'ball') {
      hand.position.set(side * 0.02, -0.055, -0.01);
      hand.rotation.set(0.2, -side * 0.18, side * 0.12);
    } else if (itemId === 'antirad' || itemId === 'adrenaline' || itemId === 'bandage' || itemId === 'battery') {
      hand.position.set(side * 0.032, -0.065, -0.01);
      hand.rotation.set(0.18, -side * 0.24, side * 0.14);
    } else {
      // Keycard: neat pinch at the lower-outer edge
      hand.position.set(side * 0.068, -0.058, -0.016);
      hand.rotation.set(0.1, -side * 0.22, side * 0.2);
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

    // Matte obsidian-graphite industrial keycard with phosphor-amber header & metallic chip
    ctx.fillStyle = '#181e22';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#0e1215';
    ctx.fillRect(0, 0, 256, 36);
    ctx.fillStyle = '#e5a445';
    ctx.fillRect(0, 36, 256, 4);

    // Subtle brushed steel band + hazard footer
    ctx.fillStyle = '#11161a';
    ctx.fillRect(0, 128, 256, 32);
    ctx.fillStyle = 'rgba(229, 164, 69, 0.78)';
    for (let x = -20; x < 276; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x, 128);
      ctx.lineTo(x + 10, 128);
      ctx.lineTo(x - 2, 160);
      ctx.lineTo(x - 12, 160);
      ctx.closePath();
      ctx.fill();
    }

    // Gold contact chip
    ctx.fillStyle = '#d4a34c';
    ctx.fillRect(20, 56, 40, 30);
    ctx.strokeStyle = '#3b2c12';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(20, 56, 40, 30);
    ctx.beginPath();
    ctx.moveTo(33, 56); ctx.lineTo(33, 86);
    ctx.moveTo(47, 56); ctx.lineTo(47, 86);
    ctx.moveTo(20, 71); ctx.lineTo(60, 71);
    ctx.stroke();

    ctx.fillStyle = '#e4ecef';
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.fillText('SECTOR 8x12 // ACCESS', 14, 23);

    ctx.fillStyle = '#e5a445';
    ctx.font = 'bold 17px Consolas, monospace';
    ctx.fillText('KEYCARD // 01', 74, 70);
    ctx.fillStyle = '#8fa3ad';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillText('SINGLE-DOOR AUTH', 74, 92);

    // Micro barcode
    ctx.fillStyle = 'rgba(210, 224, 232, 0.55)';
    for (let bx = 74; bx < 230; bx += 6) {
      ctx.fillRect(bx, 104, (bx % 12 === 0) ? 3 : 1.5, 14);
    }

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

  _buildCrowbarModel() {
    const group = new THREE.Group();
    const redMat = new THREE.MeshStandardMaterial({
      color: 0xb82820,
      roughness: 0.45,
      metalness: 0.55,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x9aa2a8,
      roughness: 0.35,
      metalness: 0.85,
    });

    // Main forged hexagonal-like shaft
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.44, 6), redMat);
    shaft.position.set(0, 0.06, 0);
    group.add(shaft);

    // Upper curved pry hook (metallic polished tip)
    const hook1 = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.075, 0.016), steelMat);
    hook1.position.set(0, 0.295, -0.022);
    hook1.rotation.x = -0.62;
    group.add(hook1);

    const hook2 = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.055, 0.012), steelMat);
    hook2.position.set(0, 0.305, -0.068);
    hook2.rotation.x = -1.65;
    group.add(hook2);

    // Lower chisel end
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.06, 0.01), steelMat);
    tip.position.set(0, -0.175, 0.01);
    tip.rotation.x = 0.28;
    group.add(tip);

    return group;
  }

  _attachModelsToHands() {
    while (this.leftMount.children.length > 0) this.leftMount.remove(this.leftMount.children[0]);
    while (this.rightMount.children.length > 0) this.rightMount.remove(this.rightMount.children[0]);

    if (this.leftItem && this.models[this.leftItem]) {
      this.leftMount.add(this.models[this.leftItem]);
      this.leftMount.add(this._buildHumanHandForItem(this.leftItem, -1));
    }
    if (this.rightItem && this.models[this.rightItem]) {
      const rightModel =
        this.rightItem === this.leftItem
          ? this.models[this.rightItem].clone()
          : this.models[this.rightItem];
      this.rightMount.add(rightModel);
      this.rightMount.add(this._buildHumanHandForItem(this.rightItem, 1));
    }
  }

  _buildBatteryModel() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.105, 14),
      new THREE.MeshStandardMaterial({ color: 0x2d3a2c, roughness: 0.55, metalness: 0.35 })
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0335, 0.0335, 0.026, 14),
      new THREE.MeshStandardMaterial({ color: 0xd99b2a, emissive: 0x4a2f08, emissiveIntensity: 0.45, roughness: 0.4 })
    );
    band.position.y = 0.018;
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.014, 10),
      new THREE.MeshStandardMaterial({ color: 0xb8bec2, roughness: 0.3, metalness: 0.85 })
    );
    cap.position.y = 0.058;
    g.add(body, band, cap);
    return g;
  }

  _buildAntiradModel() {
    const g = new THREE.Group();
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.12, 12),
      new THREE.MeshStandardMaterial({ color: 0x243330, roughness: 0.45, metalness: 0.4 })
    );
    const fluid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.065, 10),
      new THREE.MeshStandardMaterial({ color: 0x58f0b8, emissive: 0x229968, emissiveIntensity: 0.85, roughness: 0.25 })
    );
    fluid.position.y = 0.008;
    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.003, 0.006, 0.045, 8),
      new THREE.MeshStandardMaterial({ color: 0xd8dfe3, roughness: 0.2, metalness: 0.9 })
    );
    tip.position.y = 0.082;
    const plunger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.012, 10),
      new THREE.MeshStandardMaterial({ color: 0xc2352c, roughness: 0.5 })
    );
    plunger.position.y = -0.068;
    g.add(barrel, fluid, tip, plunger);
    g.rotation.z = -0.22;
    return g;
  }

  _buildBandageModel() {
    const g = new THREE.Group();
    const roll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.075, 16),
      new THREE.MeshStandardMaterial({ color: 0xdcd5c5, roughness: 0.92, metalness: 0.02 })
    );
    roll.rotation.z = Math.PI / 2;
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.078, 0.018, 0.086),
      new THREE.MeshStandardMaterial({ color: 0xb83028, roughness: 0.7 })
    );
    g.add(roll, strip);
    return g;
  }

  _buildAdrenalineModel() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.019, 0.13, 12),
      new THREE.MeshStandardMaterial({ color: 0xd9a124, roughness: 0.4, metalness: 0.35 })
    );
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, 0.055, 12),
      new THREE.MeshStandardMaterial({ color: 0x22201d, roughness: 0.75 })
    );
    grip.position.y = -0.018;
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.019, 0.026, 10),
      new THREE.MeshStandardMaterial({ color: 0xffe46b, emissive: 0x8f6c10, emissiveIntensity: 0.6, roughness: 0.3 })
    );
    cap.position.y = 0.072;
    g.add(body, grip, cap);
    g.rotation.z = -0.18;
    return g;
  }

  _buildBallModel() {
    const g = new THREE.Group();
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0xff5a36,
        emissive: 0x551808,
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.08,
      })
    );
    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(0.049, 0.005, 8, 20),
      new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.4 })
    );
    g.add(sphere, stripe);
    return g;
  }

  _buildDeconCanisterModel() {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x263138,
      roughness: 0.42,
      metalness: 0.68,
    });
    const cyanBandMat = new THREE.MeshStandardMaterial({
      color: 0x59c4d4,
      emissive: 0x1d7585,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.3,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a448,
      roughness: 0.38,
      metalness: 0.78,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.145, 16), bodyMat);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      bodyMat
    );
    dome.position.y = 0.072;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0375, 0.0375, 0.032, 16), cyanBandMat);
    band.position.y = 0.015;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.02, 12), brassMat);
    collar.position.y = 0.105;
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.042), brassMat);
    nozzle.position.set(0, 0.118, -0.012);
    const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0022, 8, 16), brassMat);
    pinRing.position.set(0.022, 0.108, 0.006);
    g.add(body, dome, band, collar, nozzle, pinRing);
    return g;
  }

  /**
   * Synchronizes both hands directly with InventoryManager's active left/right slots.
   */
  setEquippedHands(leftItemId, rightItemId) {
    const nextL = leftItemId || null;
    const nextR = rightItemId || null;
    if (nextL === this.leftItem && nextR === this.rightItem) return;
    if (this.raisedHand === 'left' && nextL !== this.leftItem) this.raisedHand = null;
    if (this.raisedHand === 'right' && nextR !== this.rightItem) this.raisedHand = null;
    this.leftItem = nextL;
    this.rightItem = nextR;
    this._attachModelsToHands();
  }

  triggerItemUseAnim(hand) {
    if (hand === 'left') this.useAnimLeft = 1.0;
    else this.useAnimRight = 1.0;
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

  resetOwnedItems() {
    this.ownedItems = new Set(['keycard', 'camcorder', 'map']);
    if (!this.ownedItems.has(this.leftItem)) this.leftItem = 'map';
    if (!this.ownedItems.has(this.rightItem)) this.rightItem = 'keycard';
    this.raisedHand = null;
    this._attachModelsToHands();
  }

  getChargeableItemInHands() {
    const chargeableIds = new Set(ITEM_DEFS.filter((d) => d.chargeable).map((d) => d.id));
    if (chargeableIds.has(this.rightItem)) return this.rightItem;
    if (chargeableIds.has(this.leftItem)) return this.leftItem;
    return null;
  }

  rechargeEquippedItem(amount) {
    const itemId = this.getChargeableItemInHands();
    if (!itemId) return null;
    if (itemId === 'camcorder') {
      const res = this.rechargeCamcorderBattery(amount);
      return { itemId, itemName: '废土录像机', ...res };
    }
    return null;
  }

  triggerCrowbarSwing() {
    this.crowbarSwingAnim = 1.0;
  }

  isCamcorderRaised() {
    return (
      (this.raisedHand === 'right' && this.rightItem === 'camcorder') ||
      (this.raisedHand === 'left' && this.leftItem === 'camcorder')
    );
  }

  getCamcorderBattery() {
    return this.camBattery;
  }

  resetCamcorderBattery() {
    this.camBattery = CONFIG.CAMCORDER_BATTERY_START ?? CONFIG.CAMCORDER_BATTERY_MAX;
    this.camPoweredOn = false;
    this.lastCamScreenUpdate = -1;
  }

  rechargeCamcorderBattery(amount) {
    const before = this.camBattery;
    this.camBattery = Math.min(CONFIG.CAMCORDER_BATTERY_MAX, this.camBattery + amount);
    this.lastCamScreenUpdate = -1;
    return { before, after: this.camBattery, gained: this.camBattery - before };
  }

  swapHands(onSwapped) {
    if (this.swapState.active || this.rightSwitchState.active) return false;
    this.raisedHand = null;
    this.swapState = { active: true, progress: 0, swapped: false, onSwapped };
    return true;
  }

  /**
   * Raises/lowers a specific hand ('left' or 'right') when using its inspectable item (Map or Camcorder).
   * Blocks raising the camcorder if its battery is depleted.
   */
  toggleRaiseHand(hand) {
    if (this.raisedHand === hand) {
      this.raisedHand = null;
      this.lastCamScreenUpdate = -1;
      return { raised: false, reason: null };
    }
    const itemId = hand === 'left' ? this.leftItem : this.rightItem;
    if (itemId === 'camcorder') {
      if (this.camBattery <= 0) {
        this.lastCamScreenUpdate = -1;
        return { raised: false, reason: 'battery_empty' };
      }
      const startupCost = CONFIG.CAMCORDER_STARTUP_COST || 0;
      if (startupCost > 0) {
        this.camBattery = Math.max(0.1, this.camBattery - startupCost);
      }
    }
    this.raisedHand = hand;
    this.lastCamScreenUpdate = -1;
    return { raised: true, reason: null };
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
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00022, -0.028, 0.028);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.0002, -0.022, 0.022);
    this.swayRotY = THREE.MathUtils.clamp(this.swayRotY - dx * 0.0014, -0.14, 0.14);
    this.swayRotX = THREE.MathUtils.clamp(this.swayRotX - dy * 0.0011, -0.11, 0.11);
  }

  onResize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  _drawCamcorderBatteryGauge(ctx, x, y, w, h, elapsed, dimmed = false) {
    const pct = Math.max(0, Math.min(100, this.camBattery));
    const ratio = pct / 100;
    const isCritical = pct <= 10;
    const isLow = pct <= 25;
    const blinkOff = isCritical && Math.floor(elapsed * 4) % 2 === 1;

    let fillColor = '#63db7c';
    if (pct <= 0) fillColor = '#ef4444';
    else if (isCritical) fillColor = '#ff4b3e';
    else if (isLow) fillColor = '#f5b841';

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.55;

    // Battery body outline + terminal nub
    ctx.strokeStyle = isCritical && !dimmed ? '#ff6b60' : 'rgba(180, 235, 190, 0.72)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillRect(x + w, y + h * 0.28, 4, h * 0.44);

    // Smooth continuous inner fill bar (driven directly by float ratio)
    const innerPad = 3;
    const maxFillW = Math.max(0, w - innerPad * 2);
    const fillW = maxFillW * ratio;
    if (fillW > 0.2 && !blinkOff) {
      ctx.fillStyle = fillColor;
      ctx.fillRect(x + innerPad, y + innerPad, fillW, h - innerPad * 2);
    }

    // Percentage text to the left of the battery icon
    ctx.font = 'bold 17px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = isCritical && !dimmed ? '#ff6b60' : isLow ? '#f5cf6e' : '#cfead4';
    ctx.fillText(`${pct.toFixed(1)}%`, x - 8, y + h - 2);
    ctx.restore();
  }

  updateCamcorderScreen(elapsed, roomCode, radStatus) {
    if (this.lastCamScreenUpdate >= 0 && elapsed - this.lastCamScreenUpdate < 0.042) return;
    this.lastCamScreenUpdate = elapsed;

    const ctx = this.camCtx;
    const W = this.camCanvas.width;
    const H = this.camCanvas.height;
    const radLevel = radStatus ? radStatus.level : 0;
    const raised = this.isCamcorderRaised();
    const battery = this.camBattery;

    // 1. Battery Depleted: Dead screen
    if (battery <= 0) {
      ctx.fillStyle = '#080908';
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(255, 80, 70, 0.08)';
      ctx.lineWidth = 1;
      for (let y = 0; y < H; y += 6) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      this._drawCamcorderBatteryGauge(ctx, W - 76, 18, 52, 18, elapsed, false);

      ctx.textAlign = 'center';
      ctx.fillStyle = Math.floor(elapsed * 2.5) % 2 === 0 ? '#ef4444' : '#992828';
      ctx.font = 'bold 30px Consolas, monospace';
      ctx.fillText('NO BATTERY', W * 0.5, H * 0.48);
      ctx.fillStyle = '#7a4444';
      ctx.font = 'bold 17px Consolas, monospace';
      ctx.fillText('VHS-RAD POWER OFF // 0.0%', W * 0.5, H * 0.62);

      if (this.recLedMat) {
        this.recLedMat.emissiveIntensity = 0.0;
      }
      this.camTexture.needsUpdate = true;
      return;
    }

    // 2. Lowered (not raised): Standby mode — does NOT scan or consume battery
    if (!raised) {
      ctx.fillStyle = '#0b100c';
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(120, 175, 130, 0.09)';
      ctx.lineWidth = 1;
      for (let y = 0; y < H; y += 6) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(155, 200, 165, 0.55)';
      ctx.font = 'bold 19px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('STBY  VHS-RAD', 22, 34);

      this._drawCamcorderBatteryGauge(ctx, W - 76, 18, 52, 18, elapsed, true);

      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(165, 215, 175, 0.62)';
      ctx.font = 'bold 24px Consolas, monospace';
      ctx.fillText('STANDBY // 待机节电', W * 0.5, H * 0.48);
      ctx.fillStyle = 'rgba(130, 175, 140, 0.52)';
      ctx.font = 'bold 16px Consolas, monospace';
      ctx.fillText(`举起对准舱门探测 (开机 -${(CONFIG.CAMCORDER_STARTUP_COST || 0).toFixed(0)}% · -${CONFIG.CAMCORDER_DRAIN_PER_SEC.toFixed(1)}%/s)`, W * 0.5, H * 0.62);

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(135, 185, 145, 0.48)';
      ctx.font = 'bold 16px Consolas, monospace';
      ctx.fillText(`CELL ${roomCode}  |  SENSOR: IDLE`, 20, H - 18);

      if (this.recLedMat) {
        this.recLedMat.emissiveIntensity = 0.14;
      }
      this.camTexture.needsUpdate = true;
      return;
    }

    // 3. Raised & Powered: Active radiation scanning mode (smoothly draining battery)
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

    // Smooth battery gauge on top-right
    this._drawCamcorderBatteryGauge(ctx, W - 76, 18, 52, 18, elapsed, false);

    // Room code & timer on second top-right line
    ctx.fillStyle = '#b9e3c2';
    ctx.font = 'bold 15px Consolas, monospace';
    ctx.textAlign = 'right';
    const secs = Math.floor(elapsed);
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    ctx.fillText(`CELL ${roomCode}  ${mm}:${ss}`, W - 20, 56);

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

    const mode = radStatus ? radStatus.mode : 'NO_DOOR';
    const targetCode = radStatus && radStatus.targetCode ? radStatus.targetCode : '';

    ctx.font = 'bold 18px Consolas, monospace';
    ctx.textAlign = 'left';
    if (radStatus && radStatus.isSource) {
      ctx.fillStyle = '#ff5940';
      ctx.fillText('☢ CRITICAL RADIATION SOURCE!', 20, H - 18);
    } else if (mode === 'INSIDE_CONTAM') {
      ctx.fillStyle = '#c8e65a';
      ctx.fillText('⚠ CONTAMINATED ZONE // SLOW DOSE', 20, H - 18);
    } else if (mode === 'DOOR_RAD' && radLevel > 0) {
      ctx.fillStyle = '#f5e15b';
      ctx.fillText(`⚠ DOOR ${targetCode} // RAD INTERFERENCE`, 20, H - 18);
    } else if (mode === 'DOOR_CONTAM' && radLevel > 0) {
      ctx.fillStyle = '#c8e65a';
      ctx.fillText(`⚠ DOOR ${targetCode} // MILD CONTAMINATION`, 20, H - 18);
    } else if (mode === 'DOOR_CLEAR') {
      ctx.fillStyle = '#80e696';
      ctx.fillText(`DOOR ${targetCode} // SIGNAL CLEAR`, 20, H - 18);
    } else {
      ctx.fillStyle = '#80c898';
      ctx.fillText('AIM AT DOOR // 对准舱门探测', 20, H - 18);
    }

    if (mode === 'NO_DOOR' && radLevel === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(160, 225, 175, 0.52)';
      ctx.font = 'bold 16px Consolas, monospace';
      ctx.fillText('NO DOOR LOCKED', W * 0.5, H * 0.5 + 56);
    } else if (mode === 'DOOR_CLEAR' && radLevel === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(128, 240, 155, 0.82)';
      ctx.font = 'bold 18px Consolas, monospace';
      ctx.fillText(`LOCK: ${targetCode} [SAFE]`, W * 0.5, H * 0.5 + 56);
    }

    if (battery <= 15 && Math.floor(elapsed * 3) % 2 === 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ff5b4d';
      ctx.font = 'bold 16px Consolas, monospace';
      ctx.fillText('LOW BATT', W - 20, H - 18);
    }

    if (radLevel > 0) {
      const power = radLevel;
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
        ctx.font = 'bold 26px Consolas, monospace';
        ctx.textAlign = 'center';
        const warnText = radStatus.isSource
          ? '☢ RAD OVERLOAD ☢'
          : `⚠ ${targetCode || 'DOOR'} RADIATION ⚠`;
        ctx.fillStyle = 'rgba(255, 45, 90, 0.82)';
        ctx.fillText(warnText, W * 0.5 + jitterX - 3, H * 0.5 + jitterY);
        ctx.fillStyle = 'rgba(90, 255, 230, 0.88)';
        ctx.fillText(warnText, W * 0.5 + jitterX + 3, H * 0.5 + jitterY);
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

    // Dark slate-blueprint tactical folio (cohesive with Cold Brutalist UI)
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#161d21');
    bg.addColorStop(0.5, '#12181c');
    bg.addColorStop(1, '#0d1215');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle technical crosshairs
    ctx.strokeStyle = 'rgba(89, 196, 212, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(W * 0.5, 0);
    ctx.lineTo(W * 0.5, H);
    ctx.moveTo(0, H * 0.52);
    ctx.lineTo(W, H * 0.52);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(229, 164, 69, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(20, 20, W - 40, H - 40);

    ctx.fillStyle = '#e5a445';
    ctx.fillRect(20, 20, 8, 58);

    ctx.fillStyle = '#e4ecef';
    ctx.font = 'bold 26px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('SECTOR 8×12 // TACTICAL BLUEPRINT', 42, 52);

    const currentCell = layout.cells[playerR][playerC];
    ctx.font = 'bold 20px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#59c4d4';
    ctx.fillText(
      `POS ${currentCell.code}  |  SEED #${layout.seed}${this.revealAll ? ' [FULL]' : ''}`,
      W - 42,
      52
    );

    ctx.strokeStyle = 'rgba(229, 164, 69, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(36, 80);
    ctx.lineTo(W - 36, 80);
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

    ctx.fillStyle = '#7e939e';
    ctx.font = 'bold 17px Consolas, monospace';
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
        const fullyKnown = this.revealAll || cell.visited;
        const cctvKnown = !fullyKnown && cell.cctvRevealed;
        const intelOnly = !fullyKnown && !cctvKnown && cell.intelRevealed;
        const radKnown = (fullyKnown && cell.hasRadiationSource) || (cctvKnown && cell.cctvRadKnown);
        const contamKnown = fullyKnown && !cell.hasRadiationSource && Boolean(cell.radiationContaminated);
        const sealKnown = fullyKnown && Boolean(cell.radiationSealed);

        if (!fullyKnown && !cctvKnown && !intelOnly) {
          ctx.fillStyle = 'rgba(30, 39, 44, 0.52)';
          ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          ctx.strokeStyle = 'rgba(84, 104, 114, 0.24)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          continue;
        }

        if (r === playerR && c === playerC) {
          ctx.fillStyle = 'rgba(229, 164, 69, 0.36)';
        } else if (radKnown) {
          ctx.fillStyle = 'rgba(123, 224, 74, 0.32)';
        } else if (contamKnown) {
          ctx.fillStyle = 'rgba(186, 214, 72, 0.25)';
        } else if (sealKnown) {
          ctx.fillStyle = 'rgba(64, 178, 198, 0.28)';
        } else if (cell.isSafeRoom || cell.archetype === 'SAFE') {
          ctx.fillStyle = 'rgba(89, 196, 212, 0.34)';
        } else if (cell.archetype === 'POWER') {
          ctx.fillStyle = 'rgba(229, 164, 69, 0.34)';
        } else if (cell.archetype === 'STERILIZE') {
          ctx.fillStyle = 'rgba(106, 224, 235, 0.34)';
        } else if (cell.archetype === 'VAULT') {
          ctx.fillStyle = 'rgba(224, 108, 58, 0.36)';
        } else if (cell.archetype === 'TOYROOM') {
          ctx.fillStyle = 'rgba(217, 136, 180, 0.34)';
        } else if (cell.archetype === 'CCTV') {
          ctx.fillStyle = 'rgba(89, 172, 232, 0.36)';
        } else if (cell.archetype === 'EXIT') {
          ctx.fillStyle = 'rgba(92, 224, 142, 0.34)';
        } else if (cell.archetype === 'FALSE_EXIT' || cell.isFalseExit) {
          ctx.fillStyle = 'rgba(224, 74, 58, 0.34)';
        } else if (cell.archetype === 'ENTRY') {
          ctx.fillStyle = 'rgba(155, 168, 176, 0.28)';
        } else if (cell.archetype === 'BLACKOUT') {
          ctx.fillStyle = 'rgba(38, 44, 48, 0.72)';
        } else {
          ctx.fillStyle = intelOnly || cctvKnown ? 'rgba(66, 82, 92, 0.44)' : 'rgba(54, 66, 74, 0.65)';
        }
        ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);

        if (contamKnown) {
          ctx.strokeStyle = 'rgba(196, 226, 78, 0.78)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(x + 5, y + 5, cellSize - 10, cellSize - 10);
          ctx.setLineDash([]);
        } else if (sealKnown) {
          ctx.strokeStyle = 'rgba(89, 196, 212, 0.92)';
          ctx.lineWidth = 2.2;
          ctx.strokeRect(x + 4, y + 4, cellSize - 8, cellSize - 8);
          ctx.fillStyle = '#59c4d4';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.textAlign = 'right';
          ctx.fillText('◆', x + cellSize - 5, y + 13);
        }

        if (intelOnly || cctvKnown) {
          ctx.strokeStyle = cctvKnown ? 'rgba(89, 196, 212, 0.85)' : 'rgba(229, 164, 69, 0.68)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(x + 3, y + 3, cellSize - 6, cellSize - 6);
          ctx.setLineDash([]);
        } else {
          const doorGap = cellSize * 0.34;
          const seg = (cellSize - doorGap) * 0.5;
          ctx.strokeStyle = '#9bb0bc';
          ctx.lineWidth = 3.0;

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
        }

        ctx.textAlign = 'center';
        if (cell.archetype === 'ENTRY') {
          ctx.fillStyle = '#dce6ec';
          ctx.font = 'bold 14px Consolas, monospace';
          ctx.fillText('IN', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'EXIT') {
          ctx.fillStyle = '#7ef5a8';
          ctx.font = 'bold 14px Consolas, monospace';
          ctx.fillText('EXIT', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'FALSE_EXIT' || cell.isFalseExit) {
          ctx.fillStyle = '#ff8c7a';
          ctx.font = 'bold 13px Consolas, monospace';
          ctx.fillText('FAKE', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.isSafeRoom || cell.archetype === 'SAFE') {
          ctx.fillStyle = '#8ef0ff';
          ctx.font = 'bold 12px Consolas, monospace';
          ctx.fillText('SAFE', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'POWER') {
          ctx.fillStyle = '#ffd57a';
          ctx.font = 'bold 12px Consolas, monospace';
          ctx.fillText(radKnown ? 'PWR☢' : 'PWR', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'STERILIZE') {
          ctx.fillStyle = '#a0f6ff';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.fillText(radKnown ? 'DEC☢' : 'DECON', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'VAULT') {
          ctx.fillStyle = '#ffb48a';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.fillText(radKnown ? 'VLT☢' : 'VAULT', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'TOYROOM') {
          ctx.fillStyle = '#f5b8da';
          ctx.font = 'bold 12px Consolas, monospace';
          ctx.fillText(radKnown ? 'TOY☢' : 'TOY', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cell.archetype === 'CCTV') {
          ctx.fillStyle = '#92d8ff';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.fillText(radKnown ? 'CAM☢' : 'CCTV', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (radKnown) {
          ctx.fillStyle = '#98ff5e';
          ctx.font = 'bold 20px Consolas, monospace';
          ctx.fillText('☢', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (cctvKnown) {
          ctx.fillStyle = '#82e4f5';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.fillText('CAM✓', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        } else if (intelOnly) {
          ctx.fillStyle = '#d4c8b0';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.fillText('INFO', x + cellSize * 0.5, y + cellSize * 0.5 + 1);
        }
      }
    }

    if (this.revealAll && layout.mainPath && layout.mainPath.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(196, 114, 24, 0.72)';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      for (let i = 0; i < layout.mainPath.length; i++) {
        const pt = layout.mainPath[i];
        const mx = originX + (pt.c + 0.5) * cellSize;
        const my = originY + (pt.r + 0.5) * cellSize;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.stroke();
      ctx.restore();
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

    if (!this.revealAll && layout.exitCandidates) {
      for (const cand of layout.exitCandidates) {
        const candCell = layout.cells[cand.r][cand.c];
        const ex = originX + (cand.c + 0.5) * cellSize;
        const ey = originY + (cand.r + 0.5) * cellSize;
        if ((candCell.visited && !cand.isReal) || cand.intelKnown === 'FAKE') {
          // Ruled-out false exit marker
          ctx.strokeStyle = 'rgba(165, 48, 34, 0.85)';
          ctx.lineWidth = 2.6;
          const r = cellSize * 0.24;
          ctx.beginPath();
          ctx.moveTo(ex - r, ey - r);
          ctx.lineTo(ex + r, ey + r);
          ctx.moveTo(ex + r, ey - r);
          ctx.lineTo(ex - r, ey + r);
          ctx.stroke();
        } else if (cand.intelKnown === 'REAL') {
          ctx.strokeStyle = 'rgba(22, 168, 72, 0.95)';
          ctx.lineWidth = 3.0;
          ctx.beginPath();
          ctx.arc(ex, ey, cellSize * 0.31, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#0e6b2e';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('REAL!', ex, ey + 1);
        } else {
          ctx.strokeStyle = 'rgba(34, 128, 62, 0.76)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(ex, ey, cellSize * 0.29, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(22, 108, 48, 0.9)';
          ctx.font = 'bold 11px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('EXIT?', ex, ey + 1);
        }
      }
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
    ctx.font = 'bold 15px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('▲ 位置 | ● 唯一开门 | SAFE 安全屋(双层透明门) | ☢ 辐射源 | EXIT 单门出口', 42, H - 46);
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
    if (itemId === 'crowbar') {
      return {
        x: side * 0.26,
        y: -0.17,
        z: -0.45,
        rx: -0.32,
        ry: -side * 0.22,
        rz: side * 0.24,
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

  update(
    dt,
    moveSpeedRatio,
    onCamBatteryEmpty = null,
    drainActive = true,
    strafeInput = 0,
    isSprinting = false
  ) {
    // Smooth frame-rate-independent battery drain ONLY while camcorder is raised during active play
    if (drainActive && this.isCamcorderRaised() && this.camBattery > 0) {
      this.camPoweredOn = true;
      this.camBattery = Math.max(0, this.camBattery - CONFIG.CAMCORDER_DRAIN_PER_SEC * dt);
      if (this.camBattery <= 0) {
        this.camBattery = 0;
        this.camPoweredOn = false;
        this.raisedHand = null;
        this.lastCamScreenUpdate = -1;
        if (onCamBatteryEmpty) onCamBatteryEmpty();
      }
    } else {
      this.camPoweredOn = false;
    }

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

    this.swayX += (0 - this.swayX) * Math.min(1, dt * 7.5);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 7.5);
    this.swayRotY += (0 - this.swayRotY) * Math.min(1, dt * 8.0);
    this.swayRotX += (0 - this.swayRotX) * Math.min(1, dt * 8.0);
    const targetStrafeTilt = -strafeInput * 0.055;
    this.strafeTilt += (targetStrafeTilt - this.strafeTilt) * Math.min(1, dt * 8.5);
    const targetSprintCarry = isSprinting && this.raisedHand === null ? 1 : 0;
    this.sprintCarry += (targetSprintCarry - this.sprintCarry) * Math.min(1, dt * 7.0);

    if (moveSpeedRatio > 0.05) {
      this.bobTime += dt * (6.5 + moveSpeedRatio * 4.4);
    }
    const anyRaised = this.raisedHand !== null;
    const bobAmp = moveSpeedRatio * (anyRaised ? 0.0045 : 0.015);
    const bobX = Math.cos(this.bobTime * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobTime)) * bobAmp;
    const swayScaleL = this.raiseProgressLeft > 0.5 ? 0.42 : 1.0;
    const swayScaleR = this.raiseProgressRight > 0.5 ? 0.42 : 1.0;

    if (this.swipeAnim > 0) {
      this.swipeAnim = Math.max(0, this.swipeAnim - dt * 3.4);
    }
    if (this.crowbarSwingAnim > 0) {
      this.crowbarSwingAnim = Math.max(0, this.crowbarSwingAnim - dt * 4.2);
    }
    if (this.useAnimLeft > 0) {
      this.useAnimLeft = Math.max(0, this.useAnimLeft - dt * 3.8);
    }
    if (this.useAnimRight > 0) {
      this.useAnimRight = Math.max(0, this.useAnimRight - dt * 3.8);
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
    const swingPulse = Math.sin(this.crowbarSwingAnim * Math.PI);
    const usePulseL = Math.sin(this.useAnimLeft * Math.PI);
    const usePulseR = Math.sin(this.useAnimRight * Math.PI);
    const leftSwipe = this.leftItem === 'keycard' ? swipePulse : 0;
    const rightSwipe = this.rightItem === 'keycard' ? swipePulse : 0;
    const leftSwing = this.leftItem === 'crowbar' ? swingPulse : 0;
    const rightSwing = this.rightItem === 'crowbar' ? swingPulse : 0;

    const leftClearDip = this.raiseProgressRight * -0.18;
    const rightClearDip = this.raiseProgressLeft * -0.18;

    const poseL = this._getPoseForItem(this.leftItem, -1, this.raiseProgressLeft);
    this.leftMount.position.set(
      poseL.x + swapCrossX + leftSwipe * 0.13 + leftSwing * 0.18 + usePulseL * 0.08 + bobX + this.swayX * swayScaleL + this.sprintCarry * 0.018,
      poseL.y + swapDipY + leftClearDip + leftSwipe * 0.095 - leftSwing * 0.04 + usePulseL * 0.08 - bobY + this.swayY * swayScaleL - this.sprintCarry * 0.022,
      poseL.z - leftSwipe * 0.16 - leftSwing * 0.22 - usePulseL * 0.12
    );
    this.leftMount.rotation.set(
      poseL.rx + leftSwipe * 0.35 - leftSwing * 1.15 + usePulseL * 0.45 + this.swayRotX * swayScaleL - this.sprintCarry * 0.1,
      poseL.ry - leftSwipe * 0.25 - leftSwing * 0.5 + this.swayRotY * swayScaleL - this.sprintCarry * 0.12,
      poseL.rz - swapRoll + leftSwipe * 0.3 - leftSwing * 0.4 + this.strafeTilt * swayScaleL
    );

    const poseR = this._getPoseForItem(this.rightItem, 1, this.raiseProgressRight);
    this.rightMount.position.set(
      poseR.x - swapCrossX - rightSwipe * 0.13 - rightSwing * 0.18 - usePulseR * 0.08 - bobX + this.swayX * swayScaleR - this.sprintCarry * 0.018,
      poseR.y + swapDipY + rightSwitchDipY + rightClearDip + rightSwipe * 0.095 - rightSwing * 0.04 + usePulseR * 0.08 - bobY + this.swayY * swayScaleR - this.sprintCarry * 0.022,
      poseR.z - rightSwipe * 0.16 - rightSwing * 0.22 - usePulseR * 0.12
    );
    this.rightMount.rotation.set(
      poseR.rx + rightSwitchRotX + rightSwipe * 0.35 - rightSwing * 1.15 + usePulseR * 0.45 + this.swayRotX * swayScaleR - this.sprintCarry * 0.1,
      poseR.ry + rightSwipe * 0.25 + rightSwing * 0.5 + this.swayRotY * swayScaleR + this.sprintCarry * 0.12,
      poseR.rz + swapRoll - rightSwipe * 0.3 + rightSwing * 0.4 + this.strafeTilt * swayScaleR
    );
  }
}
