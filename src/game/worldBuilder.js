import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES, formatRoomCode } from './config.js';
import { createRng } from './layoutGenerator.js';
import { createRoomPlaqueMaterial } from './textures.js';

/**
 * Builds the 3D 8x12 enclosed wasteland grid world (16m x 16m x 5.4m per chamber,
 * open interiors with no columns), keycard-controlled single-active sliding blast doors,
 * wall card readers, and massive glowing green ceiling rifts in radiation rooms
 * (illuminating the room ONLY when its door is open so zero green light bleeds through walls).
 */
export class WastelandWorld {
  constructor(scene, materials, layout) {
    this.scene = scene;
    this.materials = materials;
    this.layout = layout;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.staticColliders = [];
    this.doors = [];
    this.activeDoor = null; // ONLY ONE door can be open at any time
    this.roomFixtures = [];
    this.lightPool = [];
    this.radRifts = [];
    this.exitBeaconLight = null;
    this.exitBeaconMesh = null;

    this.wallMatFull = this.materials.wall.clone();
    this.wallMatFull.map = this.materials.wall.map.clone();
    this.wallMatFull.map.repeat.set(4, 1.5);
    this.wallMatFull.map.needsUpdate = true;

    this.wallMatSide = this.materials.wall.clone();
    this.wallMatSide.map = this.materials.wall.map.clone();
    this.wallMatSide.map.repeat.set(1.7, 1.5);
    this.wallMatSide.map.needsUpdate = true;

    // Glowing ceiling rift texture & volumetric shaft material
    this.riftMat = this._createCeilingRiftMaterial();
    this.radBeamMat = new THREE.MeshBasicMaterial({
      color: 0x5eff47,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this._buildFloorAndCeiling();
    this._buildWallsAndDoors();
    this._buildCornerPillars();
    this._buildRoomInteriors();
    this._initLightPool();
  }

  _createCeilingRiftMaterial() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 512, 512);

    // Jagged glowing green fracture tearing diagonally across the ceiling
    const drawCrackPath = () => {
      ctx.beginPath();
      ctx.moveTo(45, 75);
      ctx.lineTo(135, 130);
      ctx.lineTo(175, 195);
      ctx.lineTo(255, 225);
      ctx.lineTo(310, 290);
      ctx.lineTo(410, 345);
      ctx.lineTo(470, 435);
      ctx.lineTo(425, 455);
      ctx.lineTo(340, 365);
      ctx.lineTo(265, 315);
      ctx.lineTo(225, 275);
      ctx.lineTo(135, 225);
      ctx.lineTo(95, 155);
      ctx.lineTo(28, 108);
      ctx.closePath();
    };

    // Outer green radiation halo
    ctx.save();
    ctx.shadowColor = '#55ff3b';
    ctx.shadowBlur = 42;
    drawCrackPath();
    ctx.fillStyle = 'rgba(70, 255, 60, 0.72)';
    ctx.fill();
    ctx.restore();

    // Jagged dark concrete fracture rim
    drawCrackPath();
    ctx.strokeStyle = '#141712';
    ctx.lineWidth = 10;
    ctx.stroke();

    // Bright radioactive core inside the fissure
    ctx.save();
    ctx.shadowColor = '#a8ff8a';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(52, 92);
    ctx.lineTo(135, 148);
    ctx.lineTo(172, 212);
    ctx.lineTo(252, 250);
    ctx.lineTo(312, 312);
    ctx.lineTo(412, 385);
    ctx.lineTo(450, 442);
    ctx.strokeStyle = '#d4ffbe';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // Secondary branching fissures
    const branches = [
      [[175, 200], [110, 295], [75, 355]],
      [[260, 235], [355, 165], [425, 120]],
      [[310, 295], [275, 405], [250, 465]],
    ];
    for (const b of branches) {
      ctx.beginPath();
      ctx.moveTo(b[0][0], b[0][1]);
      for (let i = 1; i < b.length; i++) ctx.lineTo(b[i][0], b[i][1]);
      ctx.strokeStyle = 'rgba(120, 255, 95, 0.85)';
      ctx.lineWidth = 10;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  _addCollider(cx, cz, sizeX, sizeZ) {
    const hx = sizeX * 0.5;
    const hz = sizeZ * 0.5;
    this.staticColliders.push({
      minX: cx - hx,
      maxX: cx + hx,
      minZ: cz - hz,
      maxZ: cz + hz,
    });
  }

  _buildFloorAndCeiling() {
    const totalW = CONFIG.GRID_COLS * CONFIG.ROOM_SIZE;
    const totalD = CONFIG.GRID_ROWS * CONFIG.ROOM_SIZE;

    const floorMat = this.materials.floor.clone();
    floorMat.map = this.materials.floor.map.clone();
    floorMat.map.repeat.set(CONFIG.GRID_COLS * 4, CONFIG.GRID_ROWS * 4);
    floorMat.map.needsUpdate = true;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(totalW, totalD), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(totalW * 0.5, 0, totalD * 0.5);
    this.root.add(floor);

    const ceilMat = this.materials.ceiling.clone();
    ceilMat.map = this.materials.ceiling.map.clone();
    ceilMat.map.repeat.set(CONFIG.GRID_COLS * 4, CONFIG.GRID_ROWS * 4);
    ceilMat.map.needsUpdate = true;

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(totalW, totalD), ceilMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(totalW * 0.5, CONFIG.ROOM_HEIGHT, totalD * 0.5);
    this.root.add(ceiling);
  }

  _buildWallsAndDoors() {
    const S = CONFIG.ROOM_SIZE;
    const H = CONFIG.ROOM_HEIGHT;
    const T = CONFIG.WALL_THICKNESS;
    const DW = CONFIG.DOOR_WIDTH;
    const DH = CONFIG.DOOR_HEIGHT;
    const sideW = (S - DW) * 0.5;
    const lintelH = H - DH;

    const fullWallXGeo = new THREE.BoxGeometry(S, H, T);
    const fullWallZGeo = new THREE.BoxGeometry(T, H, S);
    const sideWallXGeo = new THREE.BoxGeometry(sideW, H, T);
    const sideWallZGeo = new THREE.BoxGeometry(T, H, sideW);
    const lintelXGeo = new THREE.BoxGeometry(DW, lintelH, T);
    const lintelZGeo = new THREE.BoxGeometry(T, lintelH, DW);

    const framePostGeo = new THREE.BoxGeometry(0.24, DH, T + 0.18);
    const frameTopXGeo = new THREE.BoxGeometry(DW + 0.48, 0.26, T + 0.18);
    const frameTopZGeo = new THREE.BoxGeometry(T + 0.18, 0.26, DW + 0.48);

    const leafXGeo = new THREE.BoxGeometry(DW * 0.5, DH - 0.08, 0.15);
    const leafZGeo = new THREE.BoxGeometry(0.15, DH - 0.08, DW * 0.5);
    const ledGeo = new THREE.BoxGeometry(0.46, 0.1, 0.07);
    const readerBodyGeo = new THREE.BoxGeometry(0.24, 0.38, 0.11);
    const readerLedGeo = new THREE.BoxGeometry(0.16, 0.07, 0.04);

    // Helper: builds a radiation-shielded transparent sliding glass door on the Safe Room side
    const buildGlassDoorAssembly = (axis, cx, cz, dirSign) => {
      const glassOffset = T * 0.5 + 0.14;
      const gx = axis === 'Z' ? cx + dirSign * glassOffset : cx;
      const gz = axis === 'X' ? cz + dirSign * glassOffset : cz;

      const paneW = DW * 0.5 - 0.04;
      const paneH = DH - 0.14;
      const makeLeaf = (isLeft) => {
        const g = new THREE.Group();
        const paneGeo =
          axis === 'X'
            ? new THREE.BoxGeometry(paneW, paneH, 0.05)
            : new THREE.BoxGeometry(0.05, paneH, paneW);
        const pane = new THREE.Mesh(paneGeo, this.materials.glassDoor);
        g.add(pane);

        // Top & bottom metallic glass rails
        const railGeo =
          axis === 'X'
            ? new THREE.BoxGeometry(DW * 0.5, 0.12, 0.09)
            : new THREE.BoxGeometry(0.09, 0.12, DW * 0.5);
        const topRail = new THREE.Mesh(railGeo, this.materials.glassFrame);
        topRail.position.y = paneH * 0.5 - 0.02;
        const botRail = new THREE.Mesh(railGeo, this.materials.glassFrame);
        botRail.position.y = -paneH * 0.5 + 0.02;
        g.add(topRail, botRail);

        // Mid horizontal reinforcement bar (subtle eye-level reference)
        const midBarGeo =
          axis === 'X'
            ? new THREE.BoxGeometry(DW * 0.5, 0.05, 0.07)
            : new THREE.BoxGeometry(0.07, 0.05, DW * 0.5);
        const midBar = new THREE.Mesh(midBarGeo, this.materials.glassFrame);
        midBar.position.y = -0.35;
        g.add(midBar);

        // Inner center-seam cyan seal strip
        const seamGeo =
          axis === 'X'
            ? new THREE.BoxGeometry(0.04, paneH - 0.1, 0.08)
            : new THREE.BoxGeometry(0.08, paneH - 0.1, 0.04);
        const seam = new THREE.Mesh(seamGeo, this.materials.ledCyan);
        const edgeSign = isLeft ? 1 : -1;
        if (axis === 'X') seam.position.x = edgeSign * (DW * 0.25 - 0.02);
        else seam.position.z = edgeSign * (DW * 0.25 - 0.02);
        g.add(seam);

        return g;
      };

      const glassLeafL = makeLeaf(true);
      const glassLeafR = makeLeaf(false);
      if (axis === 'X') {
        glassLeafL.position.set(gx - DW * 0.25, DH * 0.5, gz);
        glassLeafR.position.set(gx + DW * 0.25, DH * 0.5, gz);
      } else {
        glassLeafL.position.set(gx, DH * 0.5, gz - DW * 0.25);
        glassLeafR.position.set(gx, DH * 0.5, gz + DW * 0.25);
      }
      this.root.add(glassLeafL, glassLeafR);

      // Slim inner glass frame housing bolted to the Safe Room wall
      const gPostGeo = new THREE.BoxGeometry(0.14, DH, 0.14);
      const gTopGeo =
        axis === 'X'
          ? new THREE.BoxGeometry(DW + 0.28, 0.14, 0.14)
          : new THREE.BoxGeometry(0.14, 0.14, DW + 0.28);
      const gPost1 = new THREE.Mesh(gPostGeo, this.materials.glassFrame);
      const gPost2 = new THREE.Mesh(gPostGeo, this.materials.glassFrame);
      const gTop = new THREE.Mesh(gTopGeo, this.materials.glassFrame);
      if (axis === 'X') {
        gPost1.position.set(gx - DW * 0.5 - 0.06, DH * 0.5, gz);
        gPost2.position.set(gx + DW * 0.5 + 0.06, DH * 0.5, gz);
        gTop.position.set(gx, DH + 0.05, gz);
      } else {
        gPost1.position.set(gx, DH * 0.5, gz - DW * 0.5 - 0.06);
        gPost2.position.set(gx, DH * 0.5, gz + DW * 0.5 + 0.06);
        gTop.position.set(gx, DH + 0.05, gz);
      }
      this.root.add(gPost1, gPost2, gTop);

      const glassCollider =
        axis === 'X'
          ? { minX: gx - DW * 0.5, maxX: gx + DW * 0.5, minZ: gz - 0.12, maxZ: gz + 0.12 }
          : { minX: gx - 0.12, maxX: gx + 0.12, minZ: gz - DW * 0.5, maxZ: gz + DW * 0.5 };

      return { glassLeafL, glassLeafR, gx, gz, glassCollider };
    };

    // 1. Horizontal walls
    for (let r = 0; r <= CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cx = (c + 0.5) * S;
        const cz = r * S;
        const hasDoor =
          r > 0 && r < CONFIG.GRID_ROWS && this.layout.cells[r - 1][c].doors.S;

        if (!hasDoor) {
          const wall = new THREE.Mesh(fullWallXGeo, this.wallMatFull);
          wall.position.set(cx, H * 0.5, cz);
          this.root.add(wall);
          this._addCollider(cx, cz, S, T);
        } else {
          const leftX = c * S + sideW * 0.5;
          const rightX = (c + 1) * S - sideW * 0.5;

          const leftWall = new THREE.Mesh(sideWallXGeo, this.wallMatSide);
          leftWall.position.set(leftX, H * 0.5, cz);
          this.root.add(leftWall);
          this._addCollider(leftX, cz, sideW, T);

          const rightWall = new THREE.Mesh(sideWallXGeo, this.wallMatSide);
          rightWall.position.set(rightX, H * 0.5, cz);
          this.root.add(rightWall);
          this._addCollider(rightX, cz, sideW, T);

          const lintel = new THREE.Mesh(lintelXGeo, this.wallMatSide);
          lintel.position.set(cx, DH + lintelH * 0.5, cz);
          this.root.add(lintel);

          const postL = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postL.position.set(cx - DW * 0.5 - 0.09, DH * 0.5, cz);
          const postR = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postR.position.set(cx + DW * 0.5 + 0.09, DH * 0.5, cz);
          const frameTop = new THREE.Mesh(frameTopXGeo, this.materials.doorFrame);
          frameTop.position.set(cx, DH + 0.1, cz);
          this.root.add(postL, postR, frameTop);

          const ledN = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledN.position.set(cx, DH + 0.3, cz - T * 0.5 - 0.04);
          const ledS = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledS.position.set(cx, DH + 0.3, cz + T * 0.5 + 0.04);
          this.root.add(ledN, ledS);

          const readerOffset = DW * 0.5 + 0.46;
          const readerN = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerN.position.set(cx + readerOffset, 1.4, cz - T * 0.5 - 0.05);
          const readerLedN = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedN.position.set(cx + readerOffset, 1.51, cz - T * 0.5 - 0.11);

          const readerS = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerS.position.set(cx - readerOffset, 1.4, cz + T * 0.5 + 0.05);
          const readerLedS = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedS.position.set(cx - readerOffset, 1.51, cz + T * 0.5 + 0.11);
          this.root.add(readerN, readerLedN, readerS, readerLedS);

          const leafL = new THREE.Mesh(leafXGeo, this.materials.doorLeaf);
          const leafR = new THREE.Mesh(leafXGeo, this.materials.doorLeaf);
          leafL.position.set(cx - DW * 0.25, DH * 0.5, cz);
          leafR.position.set(cx + DW * 0.25, DH * 0.5, cz);
          this.root.add(leafL, leafR);

          const safeA = this.layout.cells[r - 1][c].isSafeRoom;
          const safeB = this.layout.cells[r][c].isSafeRoom;
          const hasGlassDoor = safeA || safeB;
          const safeSide = safeA ? 'A' : safeB ? 'B' : null;
          const glass = hasGlassDoor
            ? buildGlassDoorAssembly('X', cx, cz, safeSide === 'A' ? -1 : 1)
            : null;

          this.doors.push({
            id: `H_${r}_${c}`,
            rA: r - 1,
            cA: c,
            rB: r,
            cB: c,
            label: `${formatRoomCode(r - 1, c)} ⇄ ${formatRoomCode(r, c)}`,
            axis: 'X',
            cx,
            cz,
            leafL,
            leafR,
            leds: [ledN, ledS, readerLedN, readerLedS],
            openAmount: 0,
            targetOpen: 0,
            hasGlassDoor,
            safeSide,
            glassLeafL: glass ? glass.glassLeafL : null,
            glassLeafR: glass ? glass.glassLeafR : null,
            gx: glass ? glass.gx : cx,
            gz: glass ? glass.gz : cz,
            glassOpenAmount: hasGlassDoor ? 0 : 1,
            glassTargetOpen: hasGlassDoor ? 0 : 1,
            glassCollider: glass ? glass.glassCollider : null,
            slideDist: DW * 0.47,
            collider: {
              minX: cx - DW * 0.5,
              maxX: cx + DW * 0.5,
              minZ: cz - T * 0.5,
              maxZ: cz + T * 0.5,
            },
          });
        }
      }
    }

    // 2. Vertical walls
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c <= CONFIG.GRID_COLS; c++) {
        const cx = c * S;
        const cz = (r + 0.5) * S;
        const hasDoor =
          c > 0 && c < CONFIG.GRID_COLS && this.layout.cells[r][c - 1].doors.E;

        if (!hasDoor) {
          const wall = new THREE.Mesh(fullWallZGeo, this.wallMatFull);
          wall.position.set(cx, H * 0.5, cz);
          this.root.add(wall);
          this._addCollider(cx, cz, T, S);
        } else {
          const topZ = r * S + sideW * 0.5;
          const botZ = (r + 1) * S - sideW * 0.5;

          const topWall = new THREE.Mesh(sideWallZGeo, this.wallMatSide);
          topWall.position.set(cx, H * 0.5, topZ);
          this.root.add(topWall);
          this._addCollider(cx, topZ, T, sideW);

          const botWall = new THREE.Mesh(sideWallZGeo, this.wallMatSide);
          botWall.position.set(cx, H * 0.5, botZ);
          this.root.add(botWall);
          this._addCollider(cx, botZ, T, sideW);

          const lintel = new THREE.Mesh(lintelZGeo, this.wallMatSide);
          lintel.position.set(cx, DH + lintelH * 0.5, cz);
          this.root.add(lintel);

          const postT = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postT.rotation.y = Math.PI / 2;
          postT.position.set(cx, DH * 0.5, cz - DW * 0.5 - 0.09);
          const postB = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postB.rotation.y = Math.PI / 2;
          postB.position.set(cx, DH * 0.5, cz + DW * 0.5 + 0.09);
          const frameTop = new THREE.Mesh(frameTopZGeo, this.materials.doorFrame);
          frameTop.position.set(cx, DH + 0.1, cz);
          this.root.add(postT, postB, frameTop);

          const ledW = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledW.rotation.y = Math.PI / 2;
          ledW.position.set(cx - T * 0.5 - 0.04, DH + 0.3, cz);
          const ledE = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledE.rotation.y = Math.PI / 2;
          ledE.position.set(cx + T * 0.5 + 0.04, DH + 0.3, cz);
          this.root.add(ledW, ledE);

          const readerOffset = DW * 0.5 + 0.46;
          const readerW = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerW.rotation.y = Math.PI / 2;
          readerW.position.set(cx - T * 0.5 - 0.05, 1.4, cz - readerOffset);
          const readerLedW = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedW.rotation.y = Math.PI / 2;
          readerLedW.position.set(cx - T * 0.5 - 0.11, 1.51, cz - readerOffset);

          const readerE = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerE.rotation.y = Math.PI / 2;
          readerE.position.set(cx + T * 0.5 + 0.05, 1.4, cz + readerOffset);
          const readerLedE = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedE.rotation.y = Math.PI / 2;
          readerLedE.position.set(cx + T * 0.5 + 0.11, 1.51, cz + readerOffset);
          this.root.add(readerW, readerLedW, readerE, readerLedE);

          const leafL = new THREE.Mesh(leafZGeo, this.materials.doorLeaf);
          const leafR = new THREE.Mesh(leafZGeo, this.materials.doorLeaf);
          leafL.position.set(cx, DH * 0.5, cz - DW * 0.25);
          leafR.position.set(cx, DH * 0.5, cz + DW * 0.25);
          this.root.add(leafL, leafR);

          const safeA = this.layout.cells[r][c - 1].isSafeRoom;
          const safeB = this.layout.cells[r][c].isSafeRoom;
          const hasGlassDoor = safeA || safeB;
          const safeSide = safeA ? 'A' : safeB ? 'B' : null;
          const glass = hasGlassDoor
            ? buildGlassDoorAssembly('Z', cx, cz, safeSide === 'A' ? -1 : 1)
            : null;

          this.doors.push({
            id: `V_${r}_${c}`,
            rA: r,
            cA: c - 1,
            rB: r,
            cB: c,
            label: `${formatRoomCode(r, c - 1)} ⇄ ${formatRoomCode(r, c)}`,
            axis: 'Z',
            cx,
            cz,
            leafL,
            leafR,
            leds: [ledW, ledE, readerLedW, readerLedE],
            openAmount: 0,
            targetOpen: 0,
            hasGlassDoor,
            safeSide,
            glassLeafL: glass ? glass.glassLeafL : null,
            glassLeafR: glass ? glass.glassLeafR : null,
            gx: glass ? glass.gx : cx,
            gz: glass ? glass.gz : cz,
            glassOpenAmount: hasGlassDoor ? 0 : 1,
            glassTargetOpen: hasGlassDoor ? 0 : 1,
            glassCollider: glass ? glass.glassCollider : null,
            slideDist: DW * 0.47,
            collider: {
              minX: cx - T * 0.5,
              maxX: cx + T * 0.5,
              minZ: cz - DW * 0.5,
              maxZ: cz + DW * 0.5,
            },
          });
        }
      }
    }
  }

  _buildCornerPillars() {
    const S = CONFIG.ROOM_SIZE;
    const H = CONFIG.ROOM_HEIGHT;
    const count = (CONFIG.GRID_ROWS + 1) * (CONFIG.GRID_COLS + 1);
    const jointGeo = new THREE.BoxGeometry(0.76, H, 0.76);
    const inst = new THREE.InstancedMesh(jointGeo, this.materials.darkSteel, count);

    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let r = 0; r <= CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c <= CONFIG.GRID_COLS; c++) {
        dummy.position.set(c * S, H * 0.5, r * S);
        dummy.updateMatrix();
        inst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    this.root.add(inst);
  }

  _buildRoomInteriors() {
    const S = CONFIG.ROOM_SIZE;
    const H = CONFIG.ROOM_HEIGHT;
    const T = CONFIG.WALL_THICKNESS;

    const lampHousingGeo = new THREE.BoxGeometry(2.4, 0.2, 0.54);
    const lampTubeGeo = new THREE.BoxGeometry(2.1, 0.08, 0.28);
    const plaqueGeo = new THREE.PlaneGeometry(2.0, 0.75);
    const crateGeo = new THREE.BoxGeometry(1.4, 1.4, 1.4);
    const smallCrateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    const barrelGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.2, 12);
    const pipeGeo = new THREE.CylinderGeometry(0.16, 0.16, H, 8);
    const rubbleGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const ceilingPipeGeo = new THREE.CylinderGeometry(0.12, 0.12, S - 1.0, 8);

    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cell = this.layout.cells[r][c];
        const arch = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
        const rng = createRng(cell.propSeed);
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;

        // 1. Ceiling lamp OR Giant Glowing Radiation Rift on the ceiling!
        let tubeMat = null;
        if (cell.hasRadiationSource) {
          this._buildCeilingRadiationRift(cx, cz, rng);
        } else {
          const housing = new THREE.Mesh(lampHousingGeo, this.materials.darkSteel);
          housing.position.set(cx, H - 0.12, cz);
          this.root.add(housing);

          tubeMat = new THREE.MeshStandardMaterial({
            color: arch.lightColor,
            emissive: arch.lightColor,
            emissiveIntensity: cell.archetype === 'BLACKOUT' ? 0.55 : 1.55,
            roughness: 0.4,
          });
          const tube = new THREE.Mesh(lampTubeGeo, tubeMat);
          tube.position.set(cx, H - 0.23, cz);
          this.root.add(tube);
        }

        this.roomFixtures.push({
          r,
          c,
          x: cx,
          y: H - 0.55,
          z: cz,
          arch,
          hasRadiationSource: cell.hasRadiationSource,
          tubeMat,
          phase: rng() * Math.PI * 2,
        });

        // 2. Overhead rusted conduit pipe
        const cPipe = new THREE.Mesh(ceilingPipeGeo, this.materials.rustMetal);
        cPipe.rotation.z = Math.PI / 2;
        cPipe.position.set(cx, H - 0.34, cz + (rng() > 0.5 ? 4.4 : -4.4));
        this.root.add(cPipe);

        // 3. Stenciled room plaque
        const plaqueMat = createRoomPlaqueMaterial(cell.code, cell.archetype);
        const wallOffset = S * 0.5 - T * 0.5 - 0.03;
        const plaqueCandidates = [
          { dir: 'N', x: cx, z: cz - wallOffset, ry: 0 },
          { dir: 'S', x: cx, z: cz + wallOffset, ry: Math.PI },
          { dir: 'W', x: cx - wallOffset, z: cz, ry: Math.PI / 2 },
          { dir: 'E', x: cx + wallOffset, z: cz, ry: -Math.PI / 2 },
        ];
        let placedPlaques = 0;
        for (const p of plaqueCandidates) {
          if (placedPlaques >= 2) break;
          if (!cell.doors[p.dir]) {
            const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
            plaque.position.set(p.x, 3.0, p.z);
            plaque.rotation.y = p.ry;
            this.root.add(plaque);
            placedPlaques++;
          }
        }
        if (placedPlaques === 0) {
          const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
          plaque.position.set(cx - 3.8, 3.0, cz - wallOffset);
          this.root.add(plaque);
        }

        // 4. Corner wasteland props
        const corners = [
          { x: cx - 5.9, z: cz - 5.9 },
          { x: cx + 5.9, z: cz - 5.9 },
          { x: cx - 5.9, z: cz + 5.9 },
          { x: cx + 5.9, z: cz + 5.9 },
        ];
        const cornerA = corners[Math.floor(rng() * corners.length)];
        const cornerB = corners[(corners.indexOf(cornerA) + 2) % 4];

        if (cell.archetype === 'STORAGE') {
          const crate1 = new THREE.Mesh(crateGeo, this.materials.crate);
          crate1.position.set(cornerA.x, 0.7, cornerA.z);
          crate1.rotation.y = rng() * 0.25;
          this.root.add(crate1);
          this._addCollider(cornerA.x, cornerA.z, 1.5, 1.5);

          const crate2 = new THREE.Mesh(smallCrateGeo, this.materials.crate);
          crate2.position.set(cornerA.x + 0.1, 1.88, cornerA.z - 0.08);
          crate2.rotation.y = rng() * 0.6;
          this.root.add(crate2);

          const barrel = new THREE.Mesh(barrelGeo, this.materials.barrel);
          barrel.position.set(cornerB.x, 0.6, cornerB.z);
          this.root.add(barrel);
          this._addCollider(cornerB.x, cornerB.z, 0.95, 0.95);
        } else if (cell.archetype === 'UTILITY') {
          for (let i = 0; i < 2; i++) {
            const pMesh = new THREE.Mesh(pipeGeo, this.materials.rustMetal);
            pMesh.position.set(cornerA.x + i * 0.42, H * 0.5, cornerA.z);
            this.root.add(pMesh);
          }
          this._addCollider(cornerA.x + 0.21, cornerA.z, 0.88, 0.55);

          const cab = new THREE.Mesh(
            new THREE.BoxGeometry(1.3, 2.5, 0.8),
            this.materials.darkSteel
          );
          cab.position.set(cornerB.x, 1.25, cornerB.z);
          this.root.add(cab);
          this._addCollider(cornerB.x, cornerB.z, 1.38, 0.88);
        } else if (cell.archetype === 'BUNKER' || cell.archetype === 'BLACKOUT') {
          for (let i = 0; i < 3; i++) {
            const rock = new THREE.Mesh(rubbleGeo, this.materials.rubble);
            const scale = 0.6 + rng() * 0.75;
            rock.scale.set(scale * 1.25, scale * 0.7, scale);
            rock.position.set(
              cornerA.x + (rng() - 0.5) * 1.4,
              0.3 * scale,
              cornerA.z + (rng() - 0.5) * 1.4
            );
            rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
            this.root.add(rock);
          }
          if (rng() > 0.45) {
            const barrel = new THREE.Mesh(barrelGeo, this.materials.barrel);
            barrel.position.set(cornerB.x, 0.6, cornerB.z);
            this.root.add(barrel);
            this._addCollider(cornerB.x, cornerB.z, 0.95, 0.95);
          }
        } else if (cell.archetype === 'EXIT') {
          this._buildExitAirlock(cx, cz, cell);
        } else if (cell.archetype === 'SAFE') {
          // Clean cyan perimeter floor trim to visually distinguish Safe Rooms
          const trimLen = S - T - 1.2;
          const trimH = 0.02;
          const trimW = 0.14;
          const trimGeoX = new THREE.BoxGeometry(trimLen, trimH, trimW);
          const trimGeoZ = new THREE.BoxGeometry(trimW, trimH, trimLen);
          const offset = S * 0.5 - T * 0.5 - 0.55;
          const tN = new THREE.Mesh(trimGeoX, this.materials.ledCyan);
          tN.position.set(cx, 0.015, cz - offset);
          const tS = new THREE.Mesh(trimGeoX, this.materials.ledCyan);
          tS.position.set(cx, 0.015, cz + offset);
          const tW = new THREE.Mesh(trimGeoZ, this.materials.ledCyan);
          tW.position.set(cx - offset, 0.015, cz);
          const tE = new THREE.Mesh(trimGeoZ, this.materials.ledCyan);
          tE.position.set(cx + offset, 0.015, cz);
          this.root.add(tN, tS, tW, tE);
        }
      }
    }
  }

  /**
   * Builds a giant jagged ceiling crack pouring radioactive green light shafts down into the room
   * (plus fallen concrete debris directly underneath).
   */
  _buildCeilingRadiationRift(cx, cz, rng) {
    const H = CONFIG.ROOM_HEIGHT;
    const rotY = rng() * Math.PI * 2;

    // Massive glowing ceiling fissure decal
    const riftPlane = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 11.5), this.riftMat);
    riftPlane.rotation.x = Math.PI / 2;
    riftPlane.rotation.z = rotY;
    riftPlane.position.set(cx, H - 0.04, cz);
    this.root.add(riftPlane);

    // Volumetric translucent green light shaft pouring down from the ceiling fracture
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 5.4, H - 0.1, 16, 1, true),
      this.radBeamMat.clone()
    );
    beam.position.set(cx, H * 0.5, cz);
    this.root.add(beam);

    // Fallen cracked concrete chunks beneath the ceiling rupture
    const debrisGeo = new THREE.DodecahedronGeometry(0.45, 0);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + rng() * 0.6;
      const dist = 1.2 + rng() * 2.6;
      const chunk = new THREE.Mesh(debrisGeo, this.materials.rubble);
      const sc = 0.55 + rng() * 0.7;
      chunk.scale.set(sc * 1.4, sc * 0.55, sc);
      chunk.position.set(cx + Math.cos(ang) * dist, 0.22 * sc, cz + Math.sin(ang) * dist);
      chunk.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      this.root.add(chunk);
    }

    this.radRifts.push({ beam, phase: rng() * Math.PI * 2 });
  }

  _buildExitAirlock(cx, cz, cell) {
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const wallDist = S * 0.5 - T * 0.5 - 0.18;
    const options = [
      { dir: 'E', x: cx + wallDist, z: cz, ry: -Math.PI / 2 },
      { dir: 'S', x: cx, z: cz + wallDist, ry: Math.PI },
      { dir: 'N', x: cx, z: cz - wallDist, ry: 0 },
      { dir: 'W', x: cx - wallDist, z: cz, ry: Math.PI / 2 },
    ];
    const spot = options.find((o) => !cell.doors[o.dir]) || options[0];

    const exitGroup = new THREE.Group();
    exitGroup.position.set(spot.x, 0, spot.z);
    exitGroup.rotation.y = spot.ry;

    const bulkhead = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 4.0, 0.36),
      this.materials.exitDoor
    );
    bulkhead.position.set(0, 2.0, 0);
    exitGroup.add(bulkhead);

    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.08, 8, 20),
      this.materials.darkSteel
    );
    wheel.position.set(0, 1.85, 0.24);
    exitGroup.add(wheel);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.3, 12),
      this.materials.ledGreen
    );
    beacon.position.set(0, 4.25, 0.15);
    exitGroup.add(beacon);
    this.exitBeaconMesh = beacon;

    const beaconLight = new THREE.PointLight(0x52f282, 24, 13, 1.8);
    beaconLight.position.set(0, 4.0, 1.1);
    exitGroup.add(beaconLight);
    this.exitBeaconLight = beaconLight;

    this.root.add(exitGroup);
  }

  _initLightPool() {
    // 2 pooled lights: current room + room behind the single open door (zero wall bleed when closed!)
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xdca468, 0, 22, 1.55);
      light.position.set(0, -100, 0);
      this.root.add(light);
      this.lightPool.push(light);
    }
  }

  _circleHitsBox(x, z, radius, b) {
    const closestX = Math.max(b.minX, Math.min(x, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - closestX;
    const dz = z - closestZ;
    return dx * dx + dz * dz < radius * radius;
  }

  collidesCircle(x, z, radius, curX = x, curZ = z) {
    for (let i = 0; i < this.staticColliders.length; i++) {
      if (this._circleHitsBox(x, z, radius, this.staticColliders[i])) {
        return true;
      }
    }

    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.openAmount < 0.72) {
        if (this._circleHitsBox(x, z, radius, d.collider)) {
          if (!this._circleHitsBox(curX, curZ, radius, d.collider)) {
            return true;
          }
        }
      }
      if (d.hasGlassDoor && d.glassOpenAmount < 0.72 && d.glassCollider) {
        if (this._circleHitsBox(x, z, radius, d.glassCollider)) {
          if (!this._circleHitsBox(curX, curZ, radius, d.glassCollider)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  getNearestDoor(px, pz, maxDist = CONFIG.DOOR_INTERACT_DIST) {
    let best = null;
    let bestDist = maxDist;
    for (const d of this.doors) {
      const dist = Math.hypot(d.cx - px, d.cz - pz);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  /**
   * Returns the room cell on the OTHER side of `door` relative to `playerRoom`.
   */
  getTargetRoomAcrossDoor(door, playerRoom) {
    if (!door) return null;
    if (door.rA === playerRoom.r && door.cA === playerRoom.c) {
      return this.layout.cells[door.rB][door.cB];
    }
    if (door.rB === playerRoom.r && door.cB === playerRoom.c) {
      return this.layout.cells[door.rA][door.cA];
    }
    return null;
  }

  swipeDoor(door, playerRoom = null) {
    if (!door) return null;

    const inSafeRoom =
      playerRoom &&
      this.layout.cells[playerRoom.r] &&
      this.layout.cells[playerRoom.r][playerRoom.c] &&
      this.layout.cells[playerRoom.r][playerRoom.c].isSafeRoom;

    const closeOtherActive = () => {
      if (this.activeDoor && this.activeDoor !== door) {
        this.activeDoor.targetOpen = 0;
        if (this.activeDoor.hasGlassDoor) {
          this.activeDoor.glassTargetOpen = 0;
        }
        return true;
      }
      return false;
    };

    // Safe Room two-stage door logic when swiping from INSIDE a Safe Room:
    // Stage 1: Open blast door ONLY while transparent glass door stays closed (blocks radiation!)
    // Stage 2: Open transparent glass door to allow passage
    // Stage 3: Close both doors
    if (door.hasGlassDoor && inSafeRoom) {
      if (this.activeDoor === door && door.targetOpen === 1 && door.glassTargetOpen === 0) {
        door.glassTargetOpen = 1;
        return {
          opened: true,
          stage: 'both_open',
          shielded: false,
          closedOther: false,
          door,
        };
      }
      if (this.activeDoor === door && door.targetOpen === 1 && door.glassTargetOpen === 1) {
        door.targetOpen = 0;
        door.glassTargetOpen = 0;
        this.activeDoor = null;
        return {
          opened: false,
          stage: 'closed',
          shielded: false,
          closedOther: false,
          door,
        };
      }
      const closedOther = closeOtherActive();
      door.targetOpen = 1;
      door.glassTargetOpen = 0;
      this.activeDoor = door;
      return {
        opened: true,
        stage: 'blast_only',
        shielded: true,
        closedOther,
        door,
      };
    }

    // Outside Safe Room (entering a Safe Room) or normal door: open/close full doorway
    if (this.activeDoor === door && door.targetOpen === 1) {
      door.targetOpen = 0;
      if (door.hasGlassDoor) door.glassTargetOpen = 0;
      this.activeDoor = null;
      return { opened: false, stage: 'closed', shielded: false, closedOther: false, door };
    }

    const closedOther = closeOtherActive();
    door.targetOpen = 1;
    if (door.hasGlassDoor) door.glassTargetOpen = 1;
    this.activeDoor = door;
    return {
      opened: true,
      stage: door.hasGlassDoor ? 'both_open' : 'open',
      shielded: false,
      closedOther,
      door,
    };
  }

  closeDoor(door) {
    if (!door) return false;
    const wasOpen = door.targetOpen === 1 || (door.hasGlassDoor && door.glassTargetOpen === 1);
    door.targetOpen = 0;
    if (door.hasGlassDoor) {
      door.glassTargetOpen = 0;
    }
    if (this.activeDoor === door) {
      this.activeDoor = null;
    }
    return wasOpen;
  }

  update(dt, elapsed, playerPos, playerRoom) {
    for (const d of this.doors) {
      if (Math.abs(d.openAmount - d.targetOpen) > 0.001) {
        const speed =
          d.targetOpen > d.openAmount ? CONFIG.DOOR_OPEN_SPEED : CONFIG.DOOR_CLOSE_SPEED;
        const step = speed * dt;
        if (d.openAmount < d.targetOpen) {
          d.openAmount = Math.min(d.targetOpen, d.openAmount + step);
        } else {
          d.openAmount = Math.max(d.targetOpen, d.openAmount - step);
        }

        const offset = d.openAmount * d.slideDist;
        const halfDoor = CONFIG.DOOR_WIDTH * 0.25;
        if (d.axis === 'X') {
          d.leafL.position.x = d.cx - halfDoor - offset;
          d.leafR.position.x = d.cx + halfDoor + offset;
        } else {
          d.leafL.position.z = d.cz - halfDoor - offset;
          d.leafR.position.z = d.cz + halfDoor + offset;
        }
      }

      if (d.hasGlassDoor && Math.abs(d.glassOpenAmount - d.glassTargetOpen) > 0.001) {
        const gSpeed =
          d.glassTargetOpen > d.glassOpenAmount
            ? CONFIG.DOOR_OPEN_SPEED * 1.15
            : CONFIG.DOOR_CLOSE_SPEED;
        const gStep = gSpeed * dt;
        if (d.glassOpenAmount < d.glassTargetOpen) {
          d.glassOpenAmount = Math.min(d.glassTargetOpen, d.glassOpenAmount + gStep);
        } else {
          d.glassOpenAmount = Math.max(d.glassTargetOpen, d.glassOpenAmount - gStep);
        }

        const gOffset = d.glassOpenAmount * d.slideDist;
        const halfDoor = CONFIG.DOOR_WIDTH * 0.25;
        if (d.axis === 'X') {
          d.glassLeafL.position.x = d.gx - halfDoor - gOffset;
          d.glassLeafR.position.x = d.gx + halfDoor + gOffset;
        } else {
          d.glassLeafL.position.z = d.gz - halfDoor - gOffset;
          d.glassLeafR.position.z = d.gz + halfDoor + gOffset;
        }
      }

      const isActive = this.activeDoor === d && d.targetOpen === 1;
      const isShieldedOpen = isActive && d.hasGlassDoor && d.glassTargetOpen === 0;
      const ledMat = isShieldedOpen
        ? this.materials.ledCyan
        : isActive
          ? this.materials.ledGreen
          : d.openAmount > 0.05
            ? this.materials.ledAmber
            : this.materials.ledRed;
      for (let i = 0; i < d.leds.length; i++) {
        d.leds[i].material = ledMat;
      }
    }

    // Illuminate current room + room across the currently open door ONLY
    // When a radiation room's door opens, its ceiling rift floods the entire room with green light!
    const activeFixtures = [];
    const curFixture = this.roomFixtures.find(
      (f) => f.r === playerRoom.r && f.c === playerRoom.c
    );
    if (curFixture) activeFixtures.push(curFixture);

    if (this.activeDoor && this.activeDoor.openAmount > 0.05) {
      const d = this.activeDoor;
      let otherR = -1;
      let otherC = -1;
      if (d.rA === playerRoom.r && d.cA === playerRoom.c) {
        otherR = d.rB;
        otherC = d.cB;
      } else if (d.rB === playerRoom.r && d.cB === playerRoom.c) {
        otherR = d.rA;
        otherC = d.cA;
      }
      if (otherR >= 0) {
        const adjFixture = this.roomFixtures.find((f) => f.r === otherR && f.c === otherC);
        if (adjFixture) activeFixtures.push(adjFixture);
      }
    }

    for (let i = 0; i < this.lightPool.length; i++) {
      const light = this.lightPool[i];
      const f = activeFixtures[i];
      if (!f) {
        light.intensity = 0;
        continue;
      }
      const flickerWave =
        1 -
        f.arch.flicker *
          (0.5 + 0.5 * Math.sin(elapsed * 14.5 + f.phase) * Math.sin(elapsed * 3.7 + f.phase * 2));
      if (f.hasRadiationSource) {
        // Vivid green glow from the giant ceiling crack filling the entire radiation room
        light.color.setHex(0x5eff47);
        light.position.set(f.x, f.y, f.z);
        light.intensity = 82 * (0.86 + 0.14 * Math.sin(elapsed * 7.5 + f.phase));
      } else {
        light.color.setHex(f.arch.lightColor);
        light.position.set(f.x, f.y, f.z);
        light.intensity = f.arch.lightIntensity * flickerWave;
        if (f.tubeMat) {
          f.tubeMat.emissiveIntensity =
            (f.arch.id === 'BLACKOUT' ? 0.55 : 1.55) * flickerWave;
        }
      }
    }

    // Pulse ceiling rift volumetric shafts
    for (const rr of this.radRifts) {
      rr.beam.material.opacity = 0.12 + 0.05 * Math.sin(elapsed * 5.2 + rr.phase);
    }

    if (this.exitBeaconLight) {
      const pulse = 0.6 + 0.4 * Math.sin(elapsed * 4.2);
      this.exitBeaconLight.intensity = 18 + pulse * 14;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}
