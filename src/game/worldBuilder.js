import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES, formatRoomCode } from './config.js';
import { createRng } from './layoutGenerator.js';
import { createRoomPlaqueMaterial } from './textures.js';

/**
 * Builds the 3D 8x12 enclosed wasteland grid world (24m x 24m x 7m per chamber),
 * keycard-controlled single-active sliding blast doors, card readers,
 * wasteland vault props, pooled flickering lights, and AABB collision index.
 */
export class WastelandWorld {
  constructor(scene, materials, layout) {
    this.scene = scene;
    this.materials = materials;
    this.layout = layout;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.staticColliders = []; // { minX, maxX, minZ, maxZ }
    this.doors = []; // keycard-controlled blast door objects
    this.activeDoor = null; // ONLY ONE door can be open at any time
    this.roomFixtures = [];
    this.lightPool = [];
    this.exitBeaconLight = null;
    this.exitBeaconMesh = null;

    // Scaled wall material so 24m concrete walls keep crisp tile density
    this.wallMatFull = this.materials.wall.clone();
    this.wallMatFull.map = this.materials.wall.map.clone();
    this.wallMatFull.map.repeat.set(6, 2);
    this.wallMatFull.map.needsUpdate = true;

    this.wallMatSide = this.materials.wall.clone();
    this.wallMatSide.map = this.materials.wall.map.clone();
    this.wallMatSide.map.repeat.set(2.6, 2);
    this.wallMatSide.map.needsUpdate = true;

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
    floorMat.map.repeat.set(CONFIG.GRID_COLS * 6, CONFIG.GRID_ROWS * 6);
    floorMat.map.needsUpdate = true;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(totalW, totalD), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(totalW * 0.5, 0, totalD * 0.5);
    this.root.add(floor);

    const ceilMat = this.materials.ceiling.clone();
    ceilMat.map = this.materials.ceiling.map.clone();
    ceilMat.map.repeat.set(CONFIG.GRID_COLS * 6, CONFIG.GRID_ROWS * 6);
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

    // Shared geometries
    const fullWallXGeo = new THREE.BoxGeometry(S, H, T);
    const fullWallZGeo = new THREE.BoxGeometry(T, H, S);
    const sideWallXGeo = new THREE.BoxGeometry(sideW, H, T);
    const sideWallZGeo = new THREE.BoxGeometry(T, H, sideW);
    const lintelXGeo = new THREE.BoxGeometry(DW, lintelH, T);
    const lintelZGeo = new THREE.BoxGeometry(T, lintelH, DW);

    const framePostGeo = new THREE.BoxGeometry(0.28, DH, T + 0.22);
    const frameTopXGeo = new THREE.BoxGeometry(DW + 0.56, 0.3, T + 0.22);
    const frameTopZGeo = new THREE.BoxGeometry(T + 0.22, 0.3, DW + 0.56);

    const leafXGeo = new THREE.BoxGeometry(DW * 0.5, DH - 0.08, 0.18);
    const leafZGeo = new THREE.BoxGeometry(0.18, DH - 0.08, DW * 0.5);
    const ledGeo = new THREE.BoxGeometry(0.56, 0.12, 0.08);
    const readerBodyGeo = new THREE.BoxGeometry(0.28, 0.42, 0.12);
    const readerLedGeo = new THREE.BoxGeometry(0.18, 0.08, 0.04);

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

          // Heavy steel door frame
          const postL = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postL.position.set(cx - DW * 0.5 - 0.1, DH * 0.5, cz);
          const postR = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postR.position.set(cx + DW * 0.5 + 0.1, DH * 0.5, cz);
          const frameTop = new THREE.Mesh(frameTopXGeo, this.materials.doorFrame);
          frameTop.position.set(cx, DH + 0.12, cz);
          this.root.add(postL, postR, frameTop);

          // Overhead status LEDs
          const ledN = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledN.position.set(cx, DH + 0.36, cz - T * 0.5 - 0.05);
          const ledS = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledS.position.set(cx, DH + 0.36, cz + T * 0.5 + 0.05);
          this.root.add(ledN, ledS);

          // Wall-mounted Keycard Readers on both sides
          const readerOffset = DW * 0.5 + 0.55;
          const readerN = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerN.position.set(cx + readerOffset, 1.42, cz - T * 0.5 - 0.06);
          const readerLedN = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedN.position.set(cx + readerOffset, 1.54, cz - T * 0.5 - 0.13);

          const readerS = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerS.position.set(cx - readerOffset, 1.42, cz + T * 0.5 + 0.06);
          const readerLedS = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedS.position.set(cx - readerOffset, 1.54, cz + T * 0.5 + 0.13);
          this.root.add(readerN, readerLedN, readerS, readerLedS);

          // Double-leaf sliding blast door
          const leafL = new THREE.Mesh(leafXGeo, this.materials.doorLeaf);
          const leafR = new THREE.Mesh(leafXGeo, this.materials.doorLeaf);
          leafL.position.set(cx - DW * 0.25, DH * 0.5, cz);
          leafR.position.set(cx + DW * 0.25, DH * 0.5, cz);
          this.root.add(leafL, leafR);

          this.doors.push({
            id: `H_${r}_${c}`,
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
          postT.position.set(cx, DH * 0.5, cz - DW * 0.5 - 0.1);
          const postB = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postB.rotation.y = Math.PI / 2;
          postB.position.set(cx, DH * 0.5, cz + DW * 0.5 + 0.1);
          const frameTop = new THREE.Mesh(frameTopZGeo, this.materials.doorFrame);
          frameTop.position.set(cx, DH + 0.12, cz);
          this.root.add(postT, postB, frameTop);

          const ledW = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledW.rotation.y = Math.PI / 2;
          ledW.position.set(cx - T * 0.5 - 0.05, DH + 0.36, cz);
          const ledE = new THREE.Mesh(ledGeo, this.materials.ledRed);
          ledE.rotation.y = Math.PI / 2;
          ledE.position.set(cx + T * 0.5 + 0.05, DH + 0.36, cz);
          this.root.add(ledW, ledE);

          // Wall-mounted Keycard Readers on both sides
          const readerOffset = DW * 0.5 + 0.55;
          const readerW = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerW.rotation.y = Math.PI / 2;
          readerW.position.set(cx - T * 0.5 - 0.06, 1.42, cz - readerOffset);
          const readerLedW = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedW.rotation.y = Math.PI / 2;
          readerLedW.position.set(cx - T * 0.5 - 0.13, 1.54, cz - readerOffset);

          const readerE = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerE.rotation.y = Math.PI / 2;
          readerE.position.set(cx + T * 0.5 + 0.06, 1.42, cz + readerOffset);
          const readerLedE = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedE.rotation.y = Math.PI / 2;
          readerLedE.position.set(cx + T * 0.5 + 0.13, 1.54, cz + readerOffset);
          this.root.add(readerW, readerLedW, readerE, readerLedE);

          const leafL = new THREE.Mesh(leafZGeo, this.materials.doorLeaf);
          const leafR = new THREE.Mesh(leafZGeo, this.materials.doorLeaf);
          leafL.position.set(cx, DH * 0.5, cz - DW * 0.25);
          leafR.position.set(cx, DH * 0.5, cz + DW * 0.25);
          this.root.add(leafL, leafR);

          this.doors.push({
            id: `V_${r}_${c}`,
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
    const pillarGeo = new THREE.BoxGeometry(1.4, H, 1.4);
    const inst = new THREE.InstancedMesh(pillarGeo, this.materials.darkSteel, count);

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

    // Shared prop geometries scaled for 24m x 24m x 7m bunker chambers
    const lampHousingGeo = new THREE.BoxGeometry(3.2, 0.24, 0.72);
    const lampTubeGeo = new THREE.BoxGeometry(2.85, 0.1, 0.36);
    const plaqueGeo = new THREE.PlaneGeometry(2.7, 1.0);
    const innerPillarGeo = new THREE.BoxGeometry(1.25, H, 1.25);
    const crateGeo = new THREE.BoxGeometry(1.85, 1.85, 1.85);
    const smallCrateGeo = new THREE.BoxGeometry(1.25, 1.25, 1.25);
    const barrelGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.45, 12);
    const pipeGeo = new THREE.CylinderGeometry(0.22, 0.22, H, 8);
    const rubbleGeo = new THREE.DodecahedronGeometry(0.75, 0);
    const ceilingPipeGeo = new THREE.CylinderGeometry(0.16, 0.16, S - 1.2, 8);

    // Instanced interior structural columns (4 per room -> 384 columns, single draw call!)
    const totalInnerCols = CONFIG.GRID_ROWS * CONFIG.GRID_COLS * 4;
    const innerColInst = new THREE.InstancedMesh(
      innerPillarGeo,
      this.materials.darkSteel,
      totalInnerCols
    );
    const dummy = new THREE.Object3D();
    let colIdx = 0;

    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cell = this.layout.cells[r][c];
        const arch = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
        const rng = createRng(cell.propSeed);
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;

        // 4 quadrant support columns inside each 24m x 24m vault (leaving wide central + lanes)
        const qOffset = 6.2;
        const quadPts = [
          { x: cx - qOffset, z: cz - qOffset },
          { x: cx + qOffset, z: cz - qOffset },
          { x: cx - qOffset, z: cz + qOffset },
          { x: cx + qOffset, z: cz + qOffset },
        ];
        for (const qp of quadPts) {
          dummy.position.set(qp.x, H * 0.5, qp.z);
          dummy.updateMatrix();
          innerColInst.setMatrixAt(colIdx++, dummy.matrix);
          this._addCollider(qp.x, qp.z, 1.32, 1.32);
        }

        // 1. Ceiling fluorescent cage lamp + emissive tube
        const housing = new THREE.Mesh(lampHousingGeo, this.materials.darkSteel);
        housing.position.set(cx, H - 0.14, cz);
        this.root.add(housing);

        const tubeMat = new THREE.MeshStandardMaterial({
          color: arch.lightColor,
          emissive: arch.lightColor,
          emissiveIntensity: cell.archetype === 'BLACKOUT' ? 0.55 : 1.65,
          roughness: 0.4,
        });
        const tube = new THREE.Mesh(lampTubeGeo, tubeMat);
        tube.position.set(cx, H - 0.28, cz);
        this.root.add(tube);

        this.roomFixtures.push({
          r,
          c,
          x: cx,
          y: H - 0.65,
          z: cz,
          arch,
          tubeMat,
          phase: rng() * Math.PI * 2,
        });

        // 2. Overhead rusted conduit pipes
        const cPipeA = new THREE.Mesh(ceilingPipeGeo, this.materials.rustMetal);
        cPipeA.rotation.z = Math.PI / 2;
        cPipeA.position.set(cx, H - 0.42, cz - 6.2);
        const cPipeB = new THREE.Mesh(ceilingPipeGeo, this.materials.rustMetal);
        cPipeB.rotation.z = Math.PI / 2;
        cPipeB.position.set(cx, H - 0.42, cz + 6.2);
        this.root.add(cPipeA, cPipeB);

        // 3. Large stenciled room plaque readable across 24m chamber
        const plaqueMat = createRoomPlaqueMaterial(cell.code, cell.archetype);
        const wallOffset = S * 0.5 - T * 0.5 - 0.04;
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
            plaque.position.set(p.x, 3.65, p.z);
            plaque.rotation.y = p.ry;
            this.root.add(plaque);
            placedPlaques++;
          }
        }
        if (placedPlaques === 0) {
          const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
          plaque.position.set(cx - 5.2, 3.65, cz - wallOffset);
          this.root.add(plaque);
        }

        // 4. Corner wasteland props tucked cleanly in outer corners
        const corners = [
          { x: cx - 9.2, z: cz - 9.2 },
          { x: cx + 9.2, z: cz - 9.2 },
          { x: cx - 9.2, z: cz + 9.2 },
          { x: cx + 9.2, z: cz + 9.2 },
        ];
        const cornerA = corners[Math.floor(rng() * corners.length)];
        const cornerB = corners[(corners.indexOf(cornerA) + 2) % 4];

        if (cell.archetype === 'STORAGE') {
          const crate1 = new THREE.Mesh(crateGeo, this.materials.crate);
          crate1.position.set(cornerA.x, 0.925, cornerA.z);
          crate1.rotation.y = rng() * 0.25;
          this.root.add(crate1);
          this._addCollider(cornerA.x, cornerA.z, 1.95, 1.95);

          const crate2 = new THREE.Mesh(smallCrateGeo, this.materials.crate);
          crate2.position.set(cornerA.x + 0.14, 2.48, cornerA.z - 0.1);
          crate2.rotation.y = rng() * 0.6;
          this.root.add(crate2);

          const barrel = new THREE.Mesh(barrelGeo, this.materials.barrel);
          barrel.position.set(cornerB.x, 0.725, cornerB.z);
          this.root.add(barrel);
          this._addCollider(cornerB.x, cornerB.z, 1.15, 1.15);
        } else if (cell.archetype === 'UTILITY') {
          for (let i = 0; i < 2; i++) {
            const pMesh = new THREE.Mesh(pipeGeo, this.materials.rustMetal);
            pMesh.position.set(cornerA.x + i * 0.55, H * 0.5, cornerA.z);
            this.root.add(pMesh);
          }
          this._addCollider(cornerA.x + 0.27, cornerA.z, 1.1, 0.75);

          const cab = new THREE.Mesh(
            new THREE.BoxGeometry(1.7, 3.1, 1.0),
            this.materials.darkSteel
          );
          cab.position.set(cornerB.x, 1.55, cornerB.z);
          this.root.add(cab);
          this._addCollider(cornerB.x, cornerB.z, 1.8, 1.1);
        } else if (cell.archetype === 'BUNKER' || cell.archetype === 'BLACKOUT') {
          for (let i = 0; i < 4; i++) {
            const rock = new THREE.Mesh(rubbleGeo, this.materials.rubble);
            const scale = 0.65 + rng() * 0.85;
            rock.scale.set(scale * 1.25, scale * 0.72, scale);
            rock.position.set(
              cornerA.x + (rng() - 0.5) * 1.9,
              0.42 * scale,
              cornerA.z + (rng() - 0.5) * 1.9
            );
            rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
            this.root.add(rock);
          }
          if (rng() > 0.4) {
            const barrel = new THREE.Mesh(barrelGeo, this.materials.barrel);
            barrel.position.set(cornerB.x, 0.725, cornerB.z);
            this.root.add(barrel);
            this._addCollider(cornerB.x, cornerB.z, 1.15, 1.15);
          }
        } else if (cell.archetype === 'EXIT') {
          this._buildExitAirlock(cx, cz, cell);
        }
      }
    }

    innerColInst.instanceMatrix.needsUpdate = true;
    this.root.add(innerColInst);
  }

  _buildExitAirlock(cx, cz, cell) {
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const wallDist = S * 0.5 - T * 0.5 - 0.22;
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
      new THREE.BoxGeometry(4.4, 4.8, 0.45),
      this.materials.exitDoor
    );
    bulkhead.position.set(0, 2.4, 0);
    exitGroup.add(bulkhead);

    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.1, 8, 20),
      this.materials.darkSteel
    );
    wheel.position.set(0, 2.1, 0.3);
    exitGroup.add(wheel);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.36, 12),
      this.materials.ledGreen
    );
    beacon.position.set(0, 5.1, 0.18);
    exitGroup.add(beacon);
    this.exitBeaconMesh = beacon;

    const beaconLight = new THREE.PointLight(0x52f282, 75, 36, 1.45);
    beaconLight.position.set(0, 4.8, 1.4);
    exitGroup.add(beaconLight);
    this.exitBeaconLight = beaconLight;

    this.root.add(exitGroup);
  }

  _initLightPool() {
    for (let i = 0; i < CONFIG.ACTIVE_LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xdca468, 0, 38, 1.5);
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

  /**
   * Checks if a circle at (x, z) collides with any solid wall, prop, or closed blast door.
   * Passing current (curX, curZ) prevents trapping the player if they manually close a door while inside it.
   */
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
        // Allow stepping out if already overlapping the doorway
        if (this._circleHitsBox(curX, curZ, radius, d.collider)) {
          continue;
        }
        return true;
      }
    }
    return false;
  }

  /**
   * Finds the nearest blast door within keycard swipe range.
   */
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
   * Keycard swipe rule:
   * - Only ONE door in the entire 8x12 complex can be open at a time.
   * - Swiping a closed door immediately closes any previously open door and opens this one.
   * - Swiping the currently open door closes it.
   */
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

  /**
   * Updates animated blast doors (keycard-controlled only) and dynamic pooled bunker lighting.
   */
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

    // Assign pooled PointLights to current room + nearest rooms
    const ranked = this.roomFixtures
      .filter(
        (f) =>
          Math.abs(f.r - playerRoom.r) <= 1 && Math.abs(f.c - playerRoom.c) <= 1
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - playerPos.x, a.z - playerPos.z) -
          Math.hypot(b.x - playerPos.x, b.z - playerPos.z)
      );

    for (let i = 0; i < this.lightPool.length; i++) {
      const light = this.lightPool[i];
      const f = ranked[i];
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
        (f.arch.id === 'BLACKOUT' ? 0.55 : 1.65) * flickerWave;
    }

    if (this.exitBeaconLight) {
      const pulse = 0.6 + 0.4 * Math.sin(elapsed * 4.2);
      this.exitBeaconLight.intensity = 55 + pulse * 35;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}
