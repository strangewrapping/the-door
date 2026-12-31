import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES } from './config.js';
import { createRng } from './layoutGenerator.js';
import { createRoomPlaqueMaterial } from './textures.js';

/**
 * Builds the 3D 8x12 enclosed wasteland grid world, sliding blast doors,
 * wasteland props, pooled flickering lights, and AABB collision index.
 */
export class WastelandWorld {
  constructor(scene, materials, layout) {
    this.scene = scene;
    this.materials = materials;
    this.layout = layout;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.staticColliders = []; // { minX, maxX, minZ, maxZ }
    this.doors = []; // animated blast door objects
    this.roomFixtures = []; // per-room light fixture metadata for pooled PointLights
    this.lightPool = [];
    this.exitBeaconLight = null;
    this.exitBeaconMesh = null;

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

    // Clone floor/ceiling materials to set full-grid UV tiling
    const floorMat = this.materials.floor.clone();
    floorMat.map = this.materials.floor.map.clone();
    floorMat.map.repeat.set(CONFIG.GRID_COLS * 2, CONFIG.GRID_ROWS * 2);
    floorMat.map.needsUpdate = true;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(totalW, totalD), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(totalW * 0.5, 0, totalD * 0.5);
    this.root.add(floor);

    const ceilMat = this.materials.ceiling.clone();
    ceilMat.map = this.materials.ceiling.map.clone();
    ceilMat.map.repeat.set(CONFIG.GRID_COLS * 2, CONFIG.GRID_ROWS * 2);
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

    const framePostGeo = new THREE.BoxGeometry(0.18, DH, T + 0.14);
    const frameTopXGeo = new THREE.BoxGeometry(DW + 0.32, 0.2, T + 0.14);
    const frameTopZGeo = new THREE.BoxGeometry(T + 0.14, 0.2, DW + 0.32);

    const leafXGeo = new THREE.BoxGeometry(DW * 0.5, DH - 0.06, 0.12);
    const leafZGeo = new THREE.BoxGeometry(0.12, DH - 0.06, DW * 0.5);
    const ledGeo = new THREE.BoxGeometry(0.32, 0.07, 0.06);

    // 1. Horizontal walls (running along X, at z = r * S)
    for (let r = 0; r <= CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cx = (c + 0.5) * S;
        const cz = r * S;
        const hasDoor =
          r > 0 && r < CONFIG.GRID_ROWS && this.layout.cells[r - 1][c].doors.S;

        if (!hasDoor) {
          const wall = new THREE.Mesh(fullWallXGeo, this.materials.wall);
          wall.position.set(cx, H * 0.5, cz);
          this.root.add(wall);
          this._addCollider(cx, cz, S, T);
        } else {
          // Left and right wall segments
          const leftX = c * S + sideW * 0.5;
          const rightX = (c + 1) * S - sideW * 0.5;

          const leftWall = new THREE.Mesh(sideWallXGeo, this.materials.wall);
          leftWall.position.set(leftX, H * 0.5, cz);
          this.root.add(leftWall);
          this._addCollider(leftX, cz, sideW, T);

          const rightWall = new THREE.Mesh(sideWallXGeo, this.materials.wall);
          rightWall.position.set(rightX, H * 0.5, cz);
          this.root.add(rightWall);
          this._addCollider(rightX, cz, sideW, T);

          // Top lintel
          const lintel = new THREE.Mesh(lintelXGeo, this.materials.wall);
          lintel.position.set(cx, DH + lintelH * 0.5, cz);
          this.root.add(lintel);

          // Heavy steel door frame
          const postL = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postL.position.set(cx - DW * 0.5 - 0.06, DH * 0.5, cz);
          const postR = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postR.position.set(cx + DW * 0.5 + 0.06, DH * 0.5, cz);
          const frameTop = new THREE.Mesh(frameTopXGeo, this.materials.doorFrame);
          frameTop.position.set(cx, DH + 0.08, cz);
          this.root.add(postL, postR, frameTop);

          // Indicator LEDs on both faces of lintel
          const ledN = new THREE.Mesh(ledGeo, this.materials.ledAmber);
          ledN.position.set(cx, DH + 0.24, cz - T * 0.5 - 0.04);
          const ledS = new THREE.Mesh(ledGeo, this.materials.ledAmber);
          ledS.position.set(cx, DH + 0.24, cz + T * 0.5 + 0.04);
          this.root.add(ledN, ledS);

          // Double-leaf sliding blast door
          const leafL = new THREE.Mesh(leafXGeo, this.materials.doorLeaf);
          const leafR = new THREE.Mesh(leafXGeo, this.materials.doorLeaf);
          leafL.position.set(cx - DW * 0.25, DH * 0.5, cz);
          leafR.position.set(cx + DW * 0.25, DH * 0.5, cz);
          this.root.add(leafL, leafR);

          this.doors.push({
            id: `H_${r}_${c}`,
            axis: 'X',
            cx,
            cz,
            leafL,
            leafR,
            ledA: ledN,
            ledB: ledS,
            openAmount: 0,
            targetOpen: 0,
            closeTimer: 0,
            manualOpen: false,
            slideDist: DW * 0.46,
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
          const wall = new THREE.Mesh(fullWallZGeo, this.materials.wall);
          wall.position.set(cx, H * 0.5, cz);
          this.root.add(wall);
          this._addCollider(cx, cz, T, S);
        } else {
          const topZ = r * S + sideW * 0.5;
          const botZ = (r + 1) * S - sideW * 0.5;

          const topWall = new THREE.Mesh(sideWallZGeo, this.materials.wall);
          topWall.position.set(cx, H * 0.5, topZ);
          this.root.add(topWall);
          this._addCollider(cx, topZ, T, sideW);

          const botWall = new THREE.Mesh(sideWallZGeo, this.materials.wall);
          botWall.position.set(cx, H * 0.5, botZ);
          this.root.add(botWall);
          this._addCollider(cx, botZ, T, sideW);

          const lintel = new THREE.Mesh(lintelZGeo, this.materials.wall);
          lintel.position.set(cx, DH + lintelH * 0.5, cz);
          this.root.add(lintel);

          const postT = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postT.rotation.y = Math.PI / 2;
          postT.position.set(cx, DH * 0.5, cz - DW * 0.5 - 0.06);
          const postB = new THREE.Mesh(framePostGeo, this.materials.doorFrame);
          postB.rotation.y = Math.PI / 2;
          postB.position.set(cx, DH * 0.5, cz + DW * 0.5 + 0.06);
          const frameTop = new THREE.Mesh(frameTopZGeo, this.materials.doorFrame);
          frameTop.position.set(cx, DH + 0.08, cz);
          this.root.add(postT, postB, frameTop);

          const ledW = new THREE.Mesh(ledGeo, this.materials.ledAmber);
          ledW.rotation.y = Math.PI / 2;
          ledW.position.set(cx - T * 0.5 - 0.04, DH + 0.24, cz);
          const ledE = new THREE.Mesh(ledGeo, this.materials.ledAmber);
          ledE.rotation.y = Math.PI / 2;
          ledE.position.set(cx + T * 0.5 + 0.04, DH + 0.24, cz);
          this.root.add(ledW, ledE);

          const leafL = new THREE.Mesh(leafZGeo, this.materials.doorLeaf);
          const leafR = new THREE.Mesh(leafZGeo, this.materials.doorLeaf);
          leafL.position.set(cx, DH * 0.5, cz - DW * 0.25);
          leafR.position.set(cx, DH * 0.5, cz + DW * 0.25);
          this.root.add(leafL, leafR);

          this.doors.push({
            id: `V_${r}_${c}`,
            axis: 'Z',
            cx,
            cz,
            leafL,
            leafR,
            ledA: ledW,
            ledB: ledE,
            openAmount: 0,
            targetOpen: 0,
            closeTimer: 0,
            manualOpen: false,
            slideDist: DW * 0.46,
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
    const pillarGeo = new THREE.BoxGeometry(0.68, H, 0.68);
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

    // Shared prop geometries
    const lampHousingGeo = new THREE.BoxGeometry(1.4, 0.14, 0.36);
    const lampTubeGeo = new THREE.BoxGeometry(1.22, 0.06, 0.18);
    const plaqueGeo = new THREE.PlaneGeometry(1.15, 0.43);
    const crateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    const smallCrateGeo = new THREE.BoxGeometry(0.68, 0.68, 0.68);
    const barrelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.98, 12);
    const pipeGeo = new THREE.CylinderGeometry(0.11, 0.11, H, 8);
    const rubbleGeo = new THREE.DodecahedronGeometry(0.38, 0);
    const ceilingPipeGeo = new THREE.CylinderGeometry(0.08, 0.08, S - 0.6, 8);

    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cell = this.layout.cells[r][c];
        const arch = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
        const rng = createRng(cell.propSeed);
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;

        // 1. Ceiling fluorescent cage lamp + emissive tube
        const housing = new THREE.Mesh(lampHousingGeo, this.materials.darkSteel);
        housing.position.set(cx, H - 0.08, cz);
        this.root.add(housing);

        const tubeMat = new THREE.MeshStandardMaterial({
          color: arch.lightColor,
          emissive: arch.lightColor,
          emissiveIntensity: cell.archetype === 'BLACKOUT' ? 0.55 : 1.5,
          roughness: 0.4,
        });
        const tube = new THREE.Mesh(lampTubeGeo, tubeMat);
        tube.position.set(cx, H - 0.16, cz);
        this.root.add(tube);

        this.roomFixtures.push({
          r,
          c,
          x: cx,
          y: H - 0.42,
          z: cz,
          arch,
          tubeMat,
          phase: rng() * Math.PI * 2,
        });

        // 2. Overhead rusted conduit pipe across room ceiling
        const cPipe = new THREE.Mesh(ceilingPipeGeo, this.materials.rustMetal);
        cPipe.rotation.z = Math.PI / 2;
        cPipe.position.set(cx, H - 0.24, cz + (rng() > 0.5 ? 2.4 : -2.4));
        this.root.add(cPipe);

        // 3. Stenciled room plaque on two solid walls (or offset beside doorway)
        const plaqueMat = createRoomPlaqueMaterial(cell.code, cell.archetype);
        const wallOffset = S * 0.5 - T * 0.5 - 0.025;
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
            plaque.position.set(p.x, 2.35, p.z);
            plaque.rotation.y = p.ry;
            this.root.add(plaque);
            placedPlaques++;
          }
        }
        // Fallback if all 4 walls have doors: mount offset to the side of North door
        if (placedPlaques === 0) {
          const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
          plaque.position.set(cx - 2.35, 2.35, cz - wallOffset);
          this.root.add(plaque);
        }

        // 4. Corner props (strictly tucked in corners so central doorway lanes stay clear)
        const corners = [
          { x: cx - 2.75, z: cz - 2.75 },
          { x: cx + 2.75, z: cz - 2.75 },
          { x: cx - 2.75, z: cz + 2.75 },
          { x: cx + 2.75, z: cz + 2.75 },
        ];
        const cornerA = corners[Math.floor(rng() * corners.length)];
        const cornerB = corners[(corners.indexOf(cornerA) + 2) % 4];

        if (cell.archetype === 'STORAGE') {
          const crate1 = new THREE.Mesh(crateGeo, this.materials.crate);
          crate1.position.set(cornerA.x, 0.475, cornerA.z);
          crate1.rotation.y = rng() * 0.3;
          this.root.add(crate1);
          this._addCollider(cornerA.x, cornerA.z, 1.0, 1.0);

          const crate2 = new THREE.Mesh(smallCrateGeo, this.materials.crate);
          crate2.position.set(cornerA.x + 0.08, 1.29, cornerA.z - 0.05);
          crate2.rotation.y = rng() * 0.6;
          this.root.add(crate2);

          const barrel = new THREE.Mesh(barrelGeo, this.materials.barrel);
          barrel.position.set(cornerB.x, 0.49, cornerB.z);
          this.root.add(barrel);
          this._addCollider(cornerB.x, cornerB.z, 0.72, 0.72);
        } else if (cell.archetype === 'UTILITY') {
          // Vertical corner industrial pipes
          for (let i = 0; i < 2; i++) {
            const pMesh = new THREE.Mesh(pipeGeo, this.materials.rustMetal);
            pMesh.position.set(cornerA.x + i * 0.28, H * 0.5, cornerA.z);
            this.root.add(pMesh);
          }
          this._addCollider(cornerA.x + 0.14, cornerA.z, 0.65, 0.45);

          // Metal utility cabinet in opposite corner
          const cab = new THREE.Mesh(
            new THREE.BoxGeometry(0.85, 1.85, 0.55),
            this.materials.darkSteel
          );
          cab.position.set(cornerB.x, 0.925, cornerB.z);
          this.root.add(cab);
          this._addCollider(cornerB.x, cornerB.z, 0.9, 0.65);
        } else if (cell.archetype === 'BUNKER' || cell.archetype === 'BLACKOUT') {
          // Scattered concrete rubble cluster in one corner
          for (let i = 0; i < 3; i++) {
            const rock = new THREE.Mesh(rubbleGeo, this.materials.rubble);
            const scale = 0.55 + rng() * 0.65;
            rock.scale.set(scale * 1.2, scale * 0.7, scale);
            rock.position.set(
              cornerA.x + (rng() - 0.5) * 0.85,
              0.22 * scale,
              cornerA.z + (rng() - 0.5) * 0.85
            );
            rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
            this.root.add(rock);
          }
          if (rng() > 0.45) {
            const barrel = new THREE.Mesh(barrelGeo, this.materials.barrel);
            barrel.position.set(cornerB.x, 0.49, cornerB.z);
            this.root.add(barrel);
            this._addCollider(cornerB.x, cornerB.z, 0.72, 0.72);
          }
        } else if (cell.archetype === 'EXIT') {
          this._buildExitAirlock(cx, cz, cell);
        }
      }
    }
  }

  _buildExitAirlock(cx, cz, cell) {
    // Place heavy surface-exit blast bulkhead on a solid wall inside the EXIT room
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const wallDist = S * 0.5 - T * 0.5 - 0.14;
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
      new THREE.BoxGeometry(2.7, 3.1, 0.28),
      this.materials.exitDoor
    );
    bulkhead.position.set(0, 1.55, 0);
    exitGroup.add(bulkhead);

    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.06, 8, 18),
      this.materials.darkSteel
    );
    wheel.position.set(0, 1.48, 0.19);
    exitGroup.add(wheel);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.22, 12),
      this.materials.ledGreen
    );
    beacon.position.set(0, 3.28, 0.12);
    exitGroup.add(beacon);
    this.exitBeaconMesh = beacon;

    const beaconLight = new THREE.PointLight(0x52f282, 22, 14, 1.6);
    beaconLight.position.set(0, 3.1, 0.8);
    exitGroup.add(beaconLight);
    this.exitBeaconLight = beaconLight;

    this.root.add(exitGroup);
  }

  _initLightPool() {
    for (let i = 0; i < CONFIG.ACTIVE_LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xdca468, 0, 15, 1.7);
      light.position.set(0, -100, 0);
      this.root.add(light);
      this.lightPool.push(light);
    }
  }

  /**
   * Checks if a circle at (x, z) with radius `radius` collides with any solid wall,
   * prop, or currently closed blast door.
   */
  collidesCircle(x, z, radius) {
    for (let i = 0; i < this.staticColliders.length; i++) {
      const b = this.staticColliders[i];
      const closestX = Math.max(b.minX, Math.min(x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - closestX;
      const dz = z - closestZ;
      if (dx * dx + dz * dz < radius * radius) {
        return true;
      }
    }

    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.openAmount >= 0.72) continue;
      const b = d.collider;
      const closestX = Math.max(b.minX, Math.min(x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - closestX;
      const dz = z - closestZ;
      if (dx * dx + dz * dz < radius * radius) {
        return true;
      }
    }
    return false;
  }

  /**
   * Finds the nearest blast door within interaction range of the player.
   */
  getNearestDoor(px, pz, maxDist = 3.1) {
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

  toggleDoor(door) {
    if (!door) return;
    door.manualOpen = !door.manualOpen;
    door.targetOpen = door.manualOpen ? 1 : 0;
    door.closeTimer = door.manualOpen ? CONFIG.DOOR_AUTO_CLOSE_DELAY * 2.5 : 0;
  }

  /**
   * Updates animated blast doors and dynamic pooled bunker lighting.
   */
  update(dt, elapsed, playerPos, playerRoom) {
    // 1. Update blast doors (proximity auto-open + smooth sliding leaves)
    for (const d of this.doors) {
      const dist = Math.hypot(d.cx - playerPos.x, d.cz - playerPos.z);
      if (dist < CONFIG.DOOR_AUTO_OPEN_DIST) {
        d.targetOpen = 1;
        d.closeTimer = CONFIG.DOOR_AUTO_CLOSE_DELAY;
      } else if (!d.manualOpen && d.targetOpen > 0) {
        d.closeTimer -= dt;
        if (d.closeTimer <= 0) {
          d.targetOpen = 0;
        }
      }

      if (Math.abs(d.openAmount - d.targetOpen) > 0.001) {
        const step = CONFIG.DOOR_SLIDE_SPEED * dt;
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

        const mat = d.openAmount > 0.65 ? this.materials.ledGreen : this.materials.ledAmber;
        d.ledA.material = mat;
        d.ledB.material = mat;
      }
    }

    // 2. Assign pooled PointLights to current room + nearest rooms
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
        (f.arch.id === 'BLACKOUT' ? 0.5 : 1.45) * flickerWave;
    }

    // 3. Pulse EXIT airlock beacon
    if (this.exitBeaconLight) {
      const pulse = 0.6 + 0.4 * Math.sin(elapsed * 4.2);
      this.exitBeaconLight.intensity = 16 + pulse * 14;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}
