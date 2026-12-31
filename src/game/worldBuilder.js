import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES, formatRoomCode } from './config.js';
import { createRng } from './layoutGenerator.js';
import { createRoomPlaqueMaterial } from './textures.js';

/**
 * Builds the 3D 8x12 enclosed wasteland grid world (16m x 16m x 5.4m per chamber,
 * open interiors with no columns), keycard-controlled single-active sliding blast doors,
 * wall card readers, radiation source canisters (no wall-bleeding green light),
 * and AABB collision index.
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
    this.radBeacons = [];
    this.exitBeaconLight = null;
    this.exitBeaconMesh = null;

    // Scaled wall material for 16m concrete walls
    this.wallMatFull = this.materials.wall.clone();
    this.wallMatFull.map = this.materials.wall.map.clone();
    this.wallMatFull.map.repeat.set(4, 1.5);
    this.wallMatFull.map.needsUpdate = true;

    this.wallMatSide = this.materials.wall.clone();
    this.wallMatSide.map = this.materials.wall.map.clone();
    this.wallMatSide.map.repeat.set(1.7, 1.5);
    this.wallMatSide.map.needsUpdate = true;

    // Local emissive material on the radiation canister itself (does NOT emit a wall-bleeding PointLight)
    this.radCoreMat = new THREE.MeshStandardMaterial({
      color: 0xb8c948,
      emissive: 0x738a22,
      emissiveIntensity: 1.35,
      roughness: 0.35,
    });
    this.radHazardMat = new THREE.MeshStandardMaterial({
      color: 0xc99c28,
      roughness: 0.72,
      metalness: 0.35,
    });

    this._buildFloorAndCeiling();
    this._buildWallsAndDoors();
    this._buildCornerPillars();
    this._buildRoomInteriors();
    this._initLightPool();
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

    // 1. Horizontal walls (running along X, at z = r * S)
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

    // 2. Vertical walls (running along Z, at x = c * S)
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

        // 1. Ceiling fluorescent cage lamp (normal warm bunker color — NO green bleed!)
        const housing = new THREE.Mesh(lampHousingGeo, this.materials.darkSteel);
        housing.position.set(cx, H - 0.12, cz);
        this.root.add(housing);

        const tubeMat = new THREE.MeshStandardMaterial({
          color: arch.lightColor,
          emissive: arch.lightColor,
          emissiveIntensity: cell.archetype === 'BLACKOUT' ? 0.55 : 1.55,
          roughness: 0.4,
        });
        const tube = new THREE.Mesh(lampTubeGeo, tubeMat);
        tube.position.set(cx, H - 0.23, cz);
        this.root.add(tube);

        this.roomFixtures.push({
          r,
          c,
          x: cx,
          y: H - 0.55,
          z: cz,
          arch,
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

        // 4. Corner wasteland props (open center, no interior pillars)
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
        }

        // 5. Radiation Source containment canister in marked rooms (no light bleed!)
        if (cell.hasRadiationSource) {
          this._buildRadiationSource(cx, cz);
        }
      }
    }
  }

  _buildRadiationSource(cx, cz) {
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.2, 0.28, 12),
      this.materials.darkSteel
    );
    base.position.y = 0.14;
    group.add(base);

    const ringBot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.65, 0.22, 14),
      this.radHazardMat
    );
    ringBot.position.y = 0.4;
    const ringTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.65, 0.22, 14),
      this.radHazardMat
    );
    ringTop.position.y = 1.68;
    group.add(ringBot, ringTop);

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.44, 1.12, 16),
      this.radCoreMat
    );
    core.position.y = 1.04;
    group.add(core);

    const strutGeo = new THREE.BoxGeometry(0.08, 1.38, 0.08);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const strut = new THREE.Mesh(strutGeo, this.materials.darkSteel);
      strut.position.set(Math.cos(ang) * 0.56, 1.04, Math.sin(ang) * 0.56);
      group.add(strut);
    }

    this.root.add(group);
    this._addCollider(cx, cz, 1.45, 1.45);
    this.radBeacons.push({ core, phase: Math.random() * Math.PI * 2 });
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

    // Keep exit beacon light short-range so it stays inside the exit room
    const beaconLight = new THREE.PointLight(0x52f282, 26, 13, 1.8);
    beaconLight.position.set(0, 4.0, 1.1);
    exitGroup.add(beaconLight);
    this.exitBeaconLight = beaconLight;

    this.root.add(exitGroup);
  }

  _initLightPool() {
    // Only need 2 pooled lights: current room + room behind the single open door (zero wall bleed!)
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xdca468, 0, 20, 1.65);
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
      if (d.openAmount >= 0.72) continue;
      if (this._circleHitsBox(x, z, radius, d.collider)) {
        if (this._circleHitsBox(curX, curZ, radius, d.collider)) {
          continue;
        }
        return true;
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

  swipeDoor(door) {
    if (!door) return null;

    if (this.activeDoor === door && door.targetOpen === 1) {
      door.targetOpen = 0;
      this.activeDoor = null;
      return { opened: false, closedOther: false, door };
    }

    let closedOther = false;
    if (this.activeDoor && this.activeDoor !== door) {
      this.activeDoor.targetOpen = 0;
      closedOther = true;
    }

    door.targetOpen = 1;
    this.activeDoor = door;
    return { opened: true, closedOther, door };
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

      const isActive = this.activeDoor === d && d.targetOpen === 1;
      const ledMat = isActive
        ? this.materials.ledGreen
        : d.openAmount > 0.05
          ? this.materials.ledAmber
          : this.materials.ledRed;
      for (let i = 0; i < d.leds.length; i++) {
        d.leds[i].material = ledMat;
      }
    }

    // Only illuminate the player's current room + the room across the open door (prevents any light bleed!)
    const activeFixtures = [];
    const curFixture = this.roomFixtures.find(
      (f) => f.r === playerRoom.r && f.c === playerRoom.c
    );
    if (curFixture) activeFixtures.push(curFixture);

    if (this.activeDoor && this.activeDoor.openAmount > 0.1) {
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
      light.color.setHex(f.arch.lightColor);
      light.position.set(f.x, f.y, f.z);
      light.intensity = f.arch.lightIntensity * flickerWave;
      f.tubeMat.emissiveIntensity =
        (f.arch.id === 'BLACKOUT' ? 0.55 : 1.55) * flickerWave;
    }

    this.radCoreMat.emissiveIntensity = 1.15 + 0.4 * Math.sin(elapsed * 4.2);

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
