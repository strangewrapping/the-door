import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES, formatRoomCode, getFacilitySector } from './config.js';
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
    this.roomColliders = Array.from({ length: CONFIG.GRID_ROWS }, () =>
      Array.from({ length: CONFIG.GRID_COLS }, () => [])
    );
    this.roomInteriorGroups = Array.from({ length: CONFIG.GRID_ROWS }, () =>
      Array(CONFIG.GRID_COLS).fill(null)
    );
    this.roomRiftGroups = Array.from({ length: CONFIG.GRID_ROWS }, () =>
      Array(CONFIG.GRID_COLS).fill(null)
    );
    this.roomContamGroups = Array.from({ length: CONFIG.GRID_ROWS }, () =>
      Array(CONFIG.GRID_COLS).fill(null)
    );
    this.roomSealGroups = Array.from({ length: CONFIG.GRID_ROWS }, () =>
      Array(CONFIG.GRID_COLS).fill(null)
    );
    this.doors = [];
    this.activeDoor = null; // ONLY ONE door can be open at any time
    this.roomFixtures = [];
    this.lightPool = [];
    this.radRifts = [];
    this.searchableProps = [];
    this.animatedProps = [];
    this.turrets = [];
    this.thrownBalls = [];
    this.soundRings = [];
    this.cctvConsoles = [];
    this.sterilizeFlash = { r: -1, c: -1, timer: 0 };
    this.exitBeaconLight = null;
    this.exitBeaconMesh = null;
    this.exitRoom = null;

    // Offscreen CCTV surveillance camera renderer (zero-stall GPU RenderTarget per screen)
    this._cctvW = 192;
    this._cctvH = 120;
    this._cctvCam = new THREE.PerspectiveCamera(68, this._cctvW / this._cctvH, 0.25, 28);
    this._cctvRefreshIdx = 0;
    this._cctvRefreshTimer = 0;
    this._cctvStaticTimer = 0;

    // Underground laboratory shared prop materials
    this.labSteelMat = new THREE.MeshStandardMaterial({
      color: 0x62686c,
      roughness: 0.42,
      metalness: 0.72,
    });
    this.labDeskTopMat = new THREE.MeshStandardMaterial({
      color: 0x3b4044,
      roughness: 0.55,
      metalness: 0.45,
    });
    this.medWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xc2c8c4,
      roughness: 0.58,
      metalness: 0.2,
    });
    this.medCrossMat = new THREE.MeshStandardMaterial({
      color: 0xc9352b,
      emissive: 0x5c110c,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });
    this.specimenMat = new THREE.MeshStandardMaterial({
      color: 0x59e6b8,
      emissive: 0x1e8c68,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      transparent: true,
      opacity: 0.82,
    });
    this.screenGlowMat = new THREE.MeshStandardMaterial({
      color: 0x5ce082,
      emissive: 0x269948,
      emissiveIntensity: 1.15,
      roughness: 0.3,
    });
    this.searchedLedMat = new THREE.MeshStandardMaterial({
      color: 0x2c2f2d,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.7,
    });
    this.fireBoxGlassMat = new THREE.MeshStandardMaterial({
      color: 0xdcf4ff,
      transparent: true,
      opacity: 0.28,
      roughness: 0.15,
      metalness: 0.1,
    });
    this.crowbarRedMat = new THREE.MeshStandardMaterial({
      color: 0xc22820,
      roughness: 0.42,
      metalness: 0.58,
    });
    this.suitYellowMat = new THREE.MeshStandardMaterial({
      color: 0xd4a62a,
      roughness: 0.65,
      metalness: 0.15,
    });
    this.suitVisorMat = new THREE.MeshStandardMaterial({
      color: 0x1e2c30,
      emissive: 0x0c242a,
      emissiveIntensity: 0.4,
      roughness: 0.2,
      metalness: 0.6,
    });
    this.ballMat = new THREE.MeshStandardMaterial({
      color: 0xff5a36,
      emissive: 0x551808,
      emissiveIntensity: 0.4,
      roughness: 0.35,
      metalness: 0.08,
    });
    this.turretConeMat = new THREE.MeshBasicMaterial({
      color: 0xff2222,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.turretEdgeMat = new THREE.MeshBasicMaterial({
      color: 0xff5544,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // Shared uniforms for shader-level Room-AABB PointLight clamping (zero wall light bleeding)
    // Must be initialized BEFORE any material calls _applyRoomLightClamping()
    this.lightClipUniforms = {
      uInvViewMatrix: { value: new THREE.Matrix4() },
      uRoomSize: { value: CONFIG.ROOM_SIZE },
      // xy = active door center (cx, cz), z = 1.0 if axis === 'X' else 0.0, w = openAmount (0..1)
      uDoorPortal: { value: new THREE.Vector4(0, 0, 0, 0) },
    };

    this.foamFloorMat = this._createFoamFloorMaterial();
    this.graffitiWallMat = this._createGraffitiMaterial();

    // Apply room-AABB light clamping to shared architectural & prop materials so zero light bleeds across walls
    const clampList = [
      this.materials.hazardStripe,
      this.materials.ventGrate,
      this.materials.galvanizedDuct,
      this.materials.copperPipe,
      this.materials.concreteBarrier,
      this.materials.hazardDrum,
      this.materials.crate,
      this.materials.barrel,
      this.materials.rubble,
      this.materials.darkSteel,
      this.materials.rustMetal,
      this.materials.cleanEpoxyFloor,
      this.materials.cleanWallPanel,
      this.materials.raisedServerFloor,
      this.materials.armorWallPanel,
      this.materials.industrialGrateFloor,
      this.materials.corrugatedWall,
      this.materials.puddleOverlay,
      this.materials.wireMeshCage,
      ...Object.values(this.materials.sectorStripeMats || {}),
      this.labSteelMat,
      this.labDeskTopMat,
      this.medWhiteMat,
      ...(this.materials.floorDecals || []),
      ...(this.materials.wallDecals || []),
    ];
    for (const m of clampList) {
      if (m) this._applyRoomLightClamping(m);
    }

    // Shared geometries for zero-cost contact shadows & storytelling decals
    this._contactShadowGeo = new THREE.PlaneGeometry(1, 1);
    this._contactShadowGeo.rotateX(-Math.PI / 2);
    this._decalFloorGeo = new THREE.PlaneGeometry(1, 1);
    this._decalFloorGeo.rotateX(-Math.PI / 2);
    this._decalWallGeo = new THREE.PlaneGeometry(2.35, 1.45);
    this._fogTargetColor = new THREE.Color(0x0d1216);
    this._tmpLightColor = new THREE.Color();
    this._contamTintColor = new THREE.Color(0xa6e052);
    this._sealTintColor = new THREE.Color(0x59c4d4);
    this._doorParticles = [];
    this._radLeakParticleTimer = 0;
    this._initDoorParticlePool();

    this.wallMatFull = this.materials.wall.clone();
    this.wallMatFull.map = this.materials.wall.map.clone();
    this.wallMatFull.map.repeat.set(4, 1);
    this.wallMatFull.map.needsUpdate = true;
    if (this.materials.wall.normalMap) {
      this.wallMatFull.normalMap = this.materials.wall.normalMap.clone();
      this.wallMatFull.normalMap.repeat.set(4, 1);
      this.wallMatFull.normalMap.needsUpdate = true;
    }
    if (this.materials.wall.roughnessMap) {
      this.wallMatFull.roughnessMap = this.materials.wall.roughnessMap.clone();
      this.wallMatFull.roughnessMap.repeat.set(4, 1);
      this.wallMatFull.roughnessMap.needsUpdate = true;
    }
    if (this.materials.wall.bumpMap) {
      this.wallMatFull.bumpMap = this.materials.wall.bumpMap.clone();
      this.wallMatFull.bumpMap.repeat.set(4, 1);
      this.wallMatFull.bumpMap.needsUpdate = true;
    }
    this._applyRoomLightClamping(this.wallMatFull);

    this.wallMatSide = this.materials.wall.clone();
    this.wallMatSide.map = this.materials.wall.map.clone();
    this.wallMatSide.map.repeat.set(1.7, 1);
    this.wallMatSide.map.needsUpdate = true;
    if (this.materials.wall.normalMap) {
      this.wallMatSide.normalMap = this.materials.wall.normalMap.clone();
      this.wallMatSide.normalMap.repeat.set(1.7, 1);
      this.wallMatSide.normalMap.needsUpdate = true;
    }
    if (this.materials.wall.roughnessMap) {
      this.wallMatSide.roughnessMap = this.materials.wall.roughnessMap.clone();
      this.wallMatSide.roughnessMap.repeat.set(1.7, 1);
      this.wallMatSide.roughnessMap.needsUpdate = true;
    }
    if (this.materials.wall.bumpMap) {
      this.wallMatSide.bumpMap = this.materials.wall.bumpMap.clone();
      this.wallMatSide.bumpMap.repeat.set(1.7, 1);
      this.wallMatSide.bumpMap.needsUpdate = true;
    }
    this._applyRoomLightClamping(this.wallMatSide);

    // Room-level portal culling state (only current room + open-door neighbor are rendered)
    this._visibleRooms = new Set();
    this._lastVisKey = '';
    this._cullingInitialized = false;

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
    this._initRoomPortalCulling();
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

  _createFoamFloorMaterial() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const colors = ['#d96b6b', '#5ba8d9', '#e6c24c', '#6bc48c'];
    const tiles = 8;
    const step = 512 / tiles;
    for (let y = 0; y < tiles; y++) {
      for (let x = 0; x < tiles; x++) {
        ctx.fillStyle = colors[(x + y * 2) % colors.length];
        ctx.fillRect(x * step, y * step, step, step);
        ctx.strokeStyle = 'rgba(28, 24, 20, 0.45)';
        ctx.lineWidth = 4;
        ctx.strokeRect(x * step + 2, y * step + 2, step - 4, step - 4);
      }
    }
    // Weathered wasteland grime overlay
    ctx.fillStyle = 'rgba(30, 24, 18, 0.28)';
    ctx.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.92,
      metalness: 0.02,
    });
    this._applyRoomLightClamping(mat);
    return mat;
  }

  _createGraffitiMaterial() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#332e29';
    ctx.fillRect(0, 0, 1024, 512);

    // Colorful spray-paint splashes & geometric childlike doodles
    const splashes = [
      { x: 180, y: 180, r: 95, c: 'rgba(255, 92, 122, 0.72)' },
      { x: 420, y: 260, r: 120, c: 'rgba(84, 214, 255, 0.65)' },
      { x: 740, y: 200, r: 110, c: 'rgba(255, 214, 72, 0.7)' },
      { x: 860, y: 340, r: 85, c: 'rgba(110, 240, 152, 0.65)' },
      { x: 260, y: 370, r: 75, c: 'rgba(210, 120, 255, 0.65)' },
    ];
    for (const s of splashes) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = s.c;
      ctx.fill();
    }

    // Playful smiley sun & stars
    ctx.strokeStyle = '#ffe86b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(190, 175, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#1d1916';
    ctx.beginPath();
    ctx.arc(170, 162, 8, 0, Math.PI * 2);
    ctx.arc(210, 162, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(190, 182, 26, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // Big wasteland graffiti lettering
    ctx.font = 'bold 92px Consolas, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#14110f';
    ctx.strokeText('PLAYROOM // TOYS', 540, 250);
    ctx.fillStyle = '#ff6b9d';
    ctx.fillText('PLAYROOM // TOYS', 540, 250);

    ctx.font = 'bold 42px Consolas, monospace';
    ctx.fillStyle = '#8ef5b0';
    ctx.fillText('THROW BALL -> DISTRACT TURRETS!', 540, 355);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.85,
      metalness: 0.05,
    });
    this._applyRoomLightClamping(mat);
    return mat;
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

  _addRoomCollider(r, c, cx, cz, sizeX, sizeZ) {
    const hx = sizeX * 0.5;
    const hz = sizeZ * 0.5;
    this.roomColliders[r][c].push({
      minX: cx - hx,
      maxX: cx + hx,
      minZ: cz - hz,
      maxZ: cz + hz,
    });
    // Automatically ground floor-standing furniture/props with a soft contact shadow plane (zero real-time shadow cost)
    const group = this.roomInteriorGroups[r]?.[c];
    if (group && this.materials.contactShadow && sizeX <= 7.2 && sizeZ <= 7.2) {
      const sh = new THREE.Mesh(this._contactShadowGeo, this.materials.contactShadow);
      sh.position.set(cx, 0.015, cz);
      sh.scale.set(sizeX * 1.28, 1, sizeZ * 1.28);
      sh.renderOrder = 1;
      group.add(sh);
    }
  }

  /**
   * Injects Room-AABB + open-doorway portal masking into MeshStandardMaterial's
   * point-light loop so PointLights strictly illuminate their own 16m×16m chamber
   * (with a soft natural spill only through an actually open doorway) and NEVER
   * bleed through solid concrete walls or ceilings.
   */
  _applyRoomLightClamping(material) {
    const sharedUniforms = this.lightClipUniforms;
    material.customProgramCacheKey = () => 'sector_room_light_clamp_v1';
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uInvViewMatrix = sharedUniforms.uInvViewMatrix;
      shader.uniforms.uRoomSize = sharedUniforms.uRoomSize;
      shader.uniforms.uDoorPortal = sharedUniforms.uDoorPortal;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vRoomWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vRoomWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform mat4 uInvViewMatrix;
uniform float uRoomSize;
uniform vec4 uDoorPortal;
varying vec3 vRoomWorldPos;`
        )
        .replace(
          'getPointLightInfo( pointLight, geometryPosition, directLight );',
          `getPointLightInfo( pointLight, geometryPosition, directLight );
{
  vec3 lightWorldPos = ( uInvViewMatrix * vec4( pointLight.position, 1.0 ) ).xyz;
  vec2 lightCell = floor( lightWorldPos.xz / uRoomSize );
  vec2 roomMin = lightCell * uRoomSize;
  vec2 roomMax = ( lightCell + 1.0 ) * uRoomSize;
  vec2 dBox = max( roomMin - vRoomWorldPos.xz, vRoomWorldPos.xz - roomMax );
  float outsideDist = length( max( dBox, 0.0 ) );
  float roomMask = 1.0 - smoothstep( 0.04, 0.24, outsideDist );
  if ( uDoorPortal.w > 0.02 && roomMask < 1.0 ) {
    vec2 relDoor = vRoomWorldPos.xz - uDoorPortal.xy;
    float alongDoor = ( uDoorPortal.z > 0.5 ) ? abs( relDoor.x ) : abs( relDoor.y );
    float thruDoor = ( uDoorPortal.z > 0.5 ) ? abs( relDoor.y ) : abs( relDoor.x );
    float widthMask = 1.0 - smoothstep( 1.05, 1.55, alongDoor );
    float depthMask = 1.0 - smoothstep( 0.0, 2.8, thruDoor );
    float portalSpill = widthMask * depthMask * uDoorPortal.w * 0.72;
    roomMask = max( roomMask, portalSpill );
  }
  directLight.color *= roomMask;
}`
        );
    };
    material.needsUpdate = true;
  }

  _buildFloorAndCeiling() {
    const totalW = CONFIG.GRID_COLS * CONFIG.ROOM_SIZE;
    const totalD = CONFIG.GRID_ROWS * CONFIG.ROOM_SIZE;

    const floorMat = this.materials.floor.clone();
    floorMat.map = this.materials.floor.map.clone();
    floorMat.map.repeat.set(CONFIG.GRID_COLS * 4, CONFIG.GRID_ROWS * 4);
    floorMat.map.needsUpdate = true;
    if (this.materials.floor.normalMap) {
      floorMat.normalMap = this.materials.floor.normalMap.clone();
      floorMat.normalMap.repeat.set(CONFIG.GRID_COLS * 4, CONFIG.GRID_ROWS * 4);
      floorMat.normalMap.needsUpdate = true;
    }
    if (this.materials.floor.roughnessMap) {
      floorMat.roughnessMap = this.materials.floor.roughnessMap.clone();
      floorMat.roughnessMap.repeat.set(CONFIG.GRID_COLS * 4, CONFIG.GRID_ROWS * 4);
      floorMat.roughnessMap.needsUpdate = true;
    }
    this._applyRoomLightClamping(floorMat);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(totalW, totalD), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(totalW * 0.5, 0, totalD * 0.5);
    this.root.add(floor);

    const ceilMat = this.materials.ceiling.clone();
    ceilMat.map = this.materials.ceiling.map.clone();
    ceilMat.map.repeat.set(CONFIG.GRID_COLS * 4, CONFIG.GRID_ROWS * 4);
    ceilMat.map.needsUpdate = true;
    this._applyRoomLightClamping(ceilMat);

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
    const buildGlassDoorAssembly = (axis, cx, cz, dirSign) =>
      this._buildGlassDoorAssembly(axis, cx, cz, dirSign);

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

          const safeA = this.layout.cells[r - 1][c].isSafeRoom;
          const safeB = this.layout.cells[r][c].isSafeRoom;
          const hasGlassDoor = safeA || safeB;
          const safeSide = safeA ? 'A' : safeB ? 'B' : null;
          const glass = hasGlassDoor
            ? buildGlassDoorAssembly('X', cx, cz, safeSide === 'A' ? -1 : 1)
            : null;

          // Place card readers on the player's RIGHT-HAND side when facing the door,
          // and outside the glass door's full open sliding span on Safe Room sides.
          const slideDist = DW * 0.47;
          const normalReaderOffset = DW * 0.5 + 0.42;
          const safeReaderOffset = DW * 0.5 + slideDist + 0.28;
          const readerOffsetN = safeSide === 'A' ? safeReaderOffset : normalReaderOffset;
          const readerOffsetS = safeSide === 'B' ? safeReaderOffset : normalReaderOffset;

          // Room N (z < cz) faces +Z: player's right hand is -X
          const readerNx = cx - readerOffsetN;
          const readerNz = cz - T * 0.5 - 0.05;
          const readerN = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerN.position.set(readerNx, 1.42, readerNz);
          const readerLedN = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedN.position.set(readerNx, 1.53, cz - T * 0.5 - 0.11);

          // Room S (z > cz) faces -Z: player's right hand is +X
          const readerSx = cx + readerOffsetS;
          const readerSz = cz + T * 0.5 + 0.05;
          const readerS = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerS.position.set(readerSx, 1.42, readerSz);
          const readerLedS = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedS.position.set(readerSx, 1.53, cz + T * 0.5 + 0.11);
          this.root.add(readerN, readerLedN, readerS, readerLedS);

          // Subtle conduit linking Safe Room offset reader to the glass frame post
          if (hasGlassDoor) {
            const conduitLen = safeReaderOffset - (DW * 0.5 + 0.06);
            const conduitGeo = new THREE.BoxGeometry(conduitLen, 0.05, 0.05);
            const conduit = new THREE.Mesh(conduitGeo, this.materials.glassFrame);
            if (safeSide === 'A') {
              conduit.position.set(cx - (DW * 0.5 + 0.06) - conduitLen * 0.5, 1.42, cz - T * 0.5 - 0.03);
            } else {
              conduit.position.set(cx + (DW * 0.5 + 0.06) + conduitLen * 0.5, 1.42, cz + T * 0.5 + 0.03);
            }
            this.root.add(conduit);
          }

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
            readers: [
              { x: readerNx, z: readerNz },
              { x: readerSx, z: readerSz },
            ],
            leafL,
            leafR,
            leds: [ledN, ledS, readerLedN, readerLedS],
            openAmount: 0,
            targetOpen: 0,
            hasGlassDoor,
            safeSide,
            glassGroup: glass ? glass.group : null,
            glassLeafL: glass ? glass.glassLeafL : null,
            glassLeafR: glass ? glass.glassLeafR : null,
            gx: glass ? glass.gx : cx,
            gz: glass ? glass.gz : cz,
            glassOpenAmount: hasGlassDoor ? 0 : 1,
            glassTargetOpen: hasGlassDoor ? 0 : 1,
            glassCollider: glass ? glass.glassCollider : null,
            slideDist,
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

          const safeA = this.layout.cells[r][c - 1].isSafeRoom;
          const safeB = this.layout.cells[r][c].isSafeRoom;
          const hasGlassDoor = safeA || safeB;
          const safeSide = safeA ? 'A' : safeB ? 'B' : null;
          const glass = hasGlassDoor
            ? buildGlassDoorAssembly('Z', cx, cz, safeSide === 'A' ? -1 : 1)
            : null;

          // Place card readers on the player's RIGHT-HAND side when facing the door,
          // and outside the glass door's full open sliding span on Safe Room sides.
          const slideDist = DW * 0.47;
          const normalReaderOffset = DW * 0.5 + 0.42;
          const safeReaderOffset = DW * 0.5 + slideDist + 0.28;
          const readerOffsetW = safeSide === 'A' ? safeReaderOffset : normalReaderOffset;
          const readerOffsetE = safeSide === 'B' ? safeReaderOffset : normalReaderOffset;

          // Room W (x < cx) faces +X: player's right hand is +Z
          const readerWx = cx - T * 0.5 - 0.05;
          const readerWz = cz + readerOffsetW;
          const readerW = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerW.rotation.y = Math.PI / 2;
          readerW.position.set(readerWx, 1.42, readerWz);
          const readerLedW = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedW.rotation.y = Math.PI / 2;
          readerLedW.position.set(cx - T * 0.5 - 0.11, 1.53, readerWz);

          // Room E (x > cx) faces -X: player's right hand is -Z
          const readerEx = cx + T * 0.5 + 0.05;
          const readerEz = cz - readerOffsetE;
          const readerE = new THREE.Mesh(readerBodyGeo, this.materials.darkSteel);
          readerE.rotation.y = Math.PI / 2;
          readerE.position.set(readerEx, 1.42, readerEz);
          const readerLedE = new THREE.Mesh(readerLedGeo, this.materials.ledAmber);
          readerLedE.rotation.y = Math.PI / 2;
          readerLedE.position.set(cx + T * 0.5 + 0.11, 1.53, readerEz);
          this.root.add(readerW, readerLedW, readerE, readerLedE);

          if (hasGlassDoor) {
            const conduitLen = safeReaderOffset - (DW * 0.5 + 0.06);
            const conduitGeo = new THREE.BoxGeometry(0.05, 0.05, conduitLen);
            const conduit = new THREE.Mesh(conduitGeo, this.materials.glassFrame);
            if (safeSide === 'A') {
              conduit.position.set(cx - T * 0.5 - 0.03, 1.42, cz + (DW * 0.5 + 0.06) + conduitLen * 0.5);
            } else {
              conduit.position.set(cx + T * 0.5 + 0.03, 1.42, cz - (DW * 0.5 + 0.06) - conduitLen * 0.5);
            }
            this.root.add(conduit);
          }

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
            readers: [
              { x: readerWx, z: readerWz },
              { x: readerEx, z: readerEz },
            ],
            leafL,
            leafR,
            leds: [ledW, ledE, readerLedW, readerLedE],
            openAmount: 0,
            targetOpen: 0,
            hasGlassDoor,
            safeSide,
            glassGroup: glass ? glass.group : null,
            glassLeafL: glass ? glass.glassLeafL : null,
            glassLeafR: glass ? glass.glassLeafR : null,
            gx: glass ? glass.gx : cx,
            gz: glass ? glass.gz : cz,
            glassOpenAmount: hasGlassDoor ? 0 : 1,
            glassTargetOpen: hasGlassDoor ? 0 : 1,
            glassCollider: glass ? glass.glassCollider : null,
            slideDist,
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

  _buildGlassDoorAssembly(axis, cx, cz, dirSign) {
    const T = CONFIG.WALL_THICKNESS;
    const DW = CONFIG.DOOR_WIDTH;
    const DH = CONFIG.DOOR_HEIGHT;
    const glassOffset = T * 0.5 + 0.14;
    const gx = axis === 'Z' ? cx + dirSign * glassOffset : cx;
    const gz = axis === 'X' ? cz + dirSign * glassOffset : cz;

    const group = new THREE.Group();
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

      const railGeo =
        axis === 'X'
          ? new THREE.BoxGeometry(DW * 0.5, 0.12, 0.09)
          : new THREE.BoxGeometry(0.09, 0.12, DW * 0.5);
      const topRail = new THREE.Mesh(railGeo, this.materials.glassFrame);
      topRail.position.y = paneH * 0.5 - 0.02;
      const botRail = new THREE.Mesh(railGeo, this.materials.glassFrame);
      botRail.position.y = -paneH * 0.5 + 0.02;
      g.add(topRail, botRail);

      const midBarGeo =
        axis === 'X'
          ? new THREE.BoxGeometry(DW * 0.5, 0.05, 0.07)
          : new THREE.BoxGeometry(0.07, 0.05, DW * 0.5);
      const midBar = new THREE.Mesh(midBarGeo, this.materials.glassFrame);
      midBar.position.y = -0.35;
      g.add(midBar);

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
    group.add(glassLeafL, glassLeafR);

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
    group.add(gPost1, gPost2, gTop);
    this.root.add(group);

    const glassCollider =
      axis === 'X'
        ? { minX: gx - DW * 0.5, maxX: gx + DW * 0.5, minZ: gz - 0.12, maxZ: gz + 0.12 }
        : { minX: gx - 0.12, maxX: gx + 0.12, minZ: gz - DW * 0.5, maxZ: gz + DW * 0.5 };

    return { group, glassLeafL, glassLeafR, gx, gz, glassCollider };
  }

  _syncSafeRoomGlassDoors(r, c) {
    for (const d of this.doors) {
      const touches = (d.rA === r && d.cA === c) || (d.rB === r && d.cB === c);
      if (!touches) continue;
      const safeA = this.layout.cells[d.rA][d.cA].isSafeRoom;
      const safeB = this.layout.cells[d.rB][d.cB].isSafeRoom;
      const shouldHave = safeA || safeB;
      const desiredSide = safeA ? 'A' : safeB ? 'B' : null;

      if (d.hasGlassDoor && (!shouldHave || d.safeSide !== desiredSide)) {
        if (d.glassGroup) {
          this.root.remove(d.glassGroup);
          d.glassGroup = null;
        }
        d.hasGlassDoor = false;
        d.safeSide = null;
        d.glassLeafL = null;
        d.glassLeafR = null;
        d.glassCollider = null;
        d.glassOpenAmount = 1;
        d.glassTargetOpen = 1;
      }

      if (shouldHave && !d.hasGlassDoor) {
        const dirSign = desiredSide === 'A' ? -1 : 1;
        const glass = this._buildGlassDoorAssembly(d.axis, d.cx, d.cz, dirSign);
        d.hasGlassDoor = true;
        d.safeSide = desiredSide;
        d.glassGroup = glass.group;
        d.glassLeafL = glass.glassLeafL;
        d.glassLeafR = glass.glassLeafR;
        d.gx = glass.gx;
        d.gz = glass.gz;
        d.glassCollider = glass.glassCollider;
        d.glassOpenAmount = 0;
        d.glassTargetOpen = 0;
      }
    }
  }

  _buildCornerPillars() {
    const S = CONFIG.ROOM_SIZE;
    const H = CONFIG.ROOM_HEIGHT;
    const count = (CONFIG.GRID_ROWS + 1) * (CONFIG.GRID_COLS + 1);
    const jointGeo = new THREE.BoxGeometry(0.82, H, 0.82);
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

    // Brutalist ceiling structural I-beams (2 parallel overhead trusses per room, 1 InstancedMesh draw call)
    const beamCount = CONFIG.GRID_ROWS * CONFIG.GRID_COLS * 2;
    const beamGeo = new THREE.BoxGeometry(S - 0.6, 0.28, 0.26);
    const beamInst = new THREE.InstancedMesh(beamGeo, this.materials.darkSteel, beamCount);
    let bIdx = 0;
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(cx, H - 0.14, cz - 3.6);
        dummy.updateMatrix();
        beamInst.setMatrixAt(bIdx++, dummy.matrix);
        dummy.position.set(cx, H - 0.14, cz + 3.6);
        dummy.updateMatrix();
        beamInst.setMatrixAt(bIdx++, dummy.matrix);
      }
    }
    beamInst.instanceMatrix.needsUpdate = true;
    this.root.add(beamInst);

    // Wall structural steel pilasters (2 vertical ribs flanking each of the 4 walls per room at ±4.4m, safely outside doorways)
    const T = CONFIG.WALL_THICKNESS;
    const wallInner = S * 0.5 - T * 0.5 - 0.08;
    const pilasterGeo = new THREE.BoxGeometry(0.24, H, 0.18);
    const pilasterCount = CONFIG.GRID_ROWS * CONFIG.GRID_COLS * 8;
    const pilasterInst = new THREE.InstancedMesh(pilasterGeo, this.materials.darkSteel, pilasterCount);
    let pIdx = 0;
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;
        for (const off of [-4.4, 4.4]) {
          // North & South walls
          dummy.rotation.set(0, 0, 0);
          dummy.position.set(cx + off, H * 0.5, cz - wallInner);
          dummy.updateMatrix();
          pilasterInst.setMatrixAt(pIdx++, dummy.matrix);
          dummy.position.set(cx + off, H * 0.5, cz + wallInner);
          dummy.updateMatrix();
          pilasterInst.setMatrixAt(pIdx++, dummy.matrix);
          // West & East walls
          dummy.rotation.set(0, Math.PI / 2, 0);
          dummy.position.set(cx - wallInner, H * 0.5, cz + off);
          dummy.updateMatrix();
          pilasterInst.setMatrixAt(pIdx++, dummy.matrix);
          dummy.position.set(cx + wallInner, H * 0.5, cz + off);
          dummy.updateMatrix();
          pilasterInst.setMatrixAt(pIdx++, dummy.matrix);
        }
      }
    }
    pilasterInst.instanceMatrix.needsUpdate = true;
    this.root.add(pilasterInst);

    // Overhead galvanized HVAC ventilation ducts (1 wide duct per room, alternating orientation)
    const ductGeo = new THREE.BoxGeometry(S - 1.2, 0.36, 0.62);
    const ductCount = CONFIG.GRID_ROWS * CONFIG.GRID_COLS;
    const ductInst = new THREE.InstancedMesh(ductGeo, this.materials.galvanizedDuct, ductCount);
    let dIdx = 0;
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;
        const alongZ = (r + c) % 2 === 1;
        dummy.rotation.set(0, alongZ ? Math.PI / 2 : 0, 0);
        dummy.position.set(
          alongZ ? cx + 4.9 : cx,
          H - 0.28,
          alongZ ? cz : cz - 4.9
        );
        dummy.updateMatrix();
        ductInst.setMatrixAt(dIdx++, dummy.matrix);
      }
    }
    ductInst.instanceMatrix.needsUpdate = true;
    this.root.add(ductInst);

    // Upper ceiling-wall perimeter cornice trim beams (4 per room)
    const corniceGeo = new THREE.BoxGeometry(S - T, 0.16, 0.14);
    const corniceCount = CONFIG.GRID_ROWS * CONFIG.GRID_COLS * 4;
    const corniceInst = new THREE.InstancedMesh(corniceGeo, this.materials.rustMetal, corniceCount);
    let cIdx = 0;
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(cx, H - 0.08, cz - wallInner);
        dummy.updateMatrix();
        corniceInst.setMatrixAt(cIdx++, dummy.matrix);
        dummy.position.set(cx, H - 0.08, cz + wallInner);
        dummy.updateMatrix();
        corniceInst.setMatrixAt(cIdx++, dummy.matrix);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.position.set(cx - wallInner, H - 0.08, cz);
        dummy.updateMatrix();
        corniceInst.setMatrixAt(cIdx++, dummy.matrix);
        dummy.position.set(cx + wallInner, H - 0.08, cz);
        dummy.updateMatrix();
        corniceInst.setMatrixAt(cIdx++, dummy.matrix);
      }
    }
    corniceInst.instanceMatrix.needsUpdate = true;
    this.root.add(corniceInst);
  }

  _buildRoomInteriors() {
    const S = CONFIG.ROOM_SIZE;
    const H = CONFIG.ROOM_HEIGHT;
    const T = CONFIG.WALL_THICKNESS;
    const DW = CONFIG.DOOR_WIDTH;
    const innerSpan = S - T - 0.16;
    const sideSpan = (innerSpan - DW - 0.36) * 0.5;

    this._sharedArchGeo = {
      lampHousing: new THREE.BoxGeometry(2.6, 0.18, 0.62),
      lampRod: new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6),
      lampTube: new THREE.BoxGeometry(2.25, 0.08, 0.3),
      lampGuard: new THREE.BoxGeometry(2.55, 0.03, 0.04),
      cleanPanelFrame: new THREE.BoxGeometry(3.4, 0.09, 1.35),
      cleanPanelTube: new THREE.BoxGeometry(3.05, 0.04, 1.05),
      stripHousing: new THREE.BoxGeometry(4.6, 0.12, 0.28),
      stripTube: new THREE.BoxGeometry(4.35, 0.05, 0.16),
      floodTruss: new THREE.BoxGeometry(3.6, 0.14, 0.22),
      floodHead: new THREE.BoxGeometry(0.76, 0.24, 0.44),
      floodLens: new THREE.BoxGeometry(0.64, 0.05, 0.32),
      plaque: new THREE.PlaneGeometry(2.0, 0.75),
      ceilingPipe: new THREE.CylinderGeometry(0.11, 0.11, S - 1.0, 8),
      copperPipe: new THREE.CylinderGeometry(0.065, 0.065, S - 1.0, 8),
      floorOverlay: new THREE.PlaneGeometry(innerSpan, innerSpan),
      dadoFull: new THREE.PlaneGeometry(innerSpan, 0.16),
      dadoSide: new THREE.PlaneGeometry(sideSpan, 0.16),
      wallCladFull: new THREE.PlaneGeometry(innerSpan - 0.5, 2.35),
      railFull: new THREE.BoxGeometry(innerSpan - 0.48, 0.06, 0.05),
    };
    this._sharedArchGeo.floorOverlay.rotateX(-Math.PI / 2);

    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        const cell = this.layout.cells[r][c];
        const arch = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
        const rng = createRng(cell.propSeed);
        const cx = (c + 0.5) * S;
        const cz = (r + 0.5) * S;

        if (cell.hasRadiationSource) {
          this._buildCeilingRadiationRift(cx, cz, rng);
        }

        this.roomFixtures.push({
          r,
          c,
          x: cx,
          y: H - 0.62,
          z: cz,
          arch,
          hasRadiationSource: cell.hasRadiationSource,
          tubeMat: null,
          lampGroup: null,
          phase: rng() * Math.PI * 2,
        });

        // Room-specific interior group (now includes luminaires, pipes, plaques & cladding for Room Portal Culling!)
        this._buildSingleRoomInterior(r, c);
      }
    }
  }

  _buildCeilingLuminaire(cx, cz, cell, arch, rng, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const g = this._sharedArchGeo;
    const lampGroup = new THREE.Group();
    const isBlackout = cell.archetype === 'BLACKOUT';
    const tubeMat = new THREE.MeshStandardMaterial({
      color: arch.lightColor,
      emissive: arch.lightColor,
      emissiveIntensity: isBlackout ? 0.65 : 1.65,
      roughness: 0.32,
    });

    if (cell.archetype === 'SAFE' || cell.archetype === 'STERILIZE') {
      // Flush recessed cleanroom LED light panel
      const frame = new THREE.Mesh(g.cleanPanelFrame, this.medWhiteMat);
      frame.position.set(cx, H - 0.05, cz);
      const panel = new THREE.Mesh(g.cleanPanelTube, tubeMat);
      panel.position.set(cx, H - 0.105, cz);
      lampGroup.add(frame, panel);
    } else if (cell.archetype === 'STORAGE') {
      // Dual parallel industrial warehouse strip lights
      for (const zOff of [-2.4, 2.4]) {
        const hMesh = new THREE.Mesh(g.stripHousing, this.materials.darkSteel);
        hMesh.position.set(cx, H - 0.36, cz + zOff);
        const tMesh = new THREE.Mesh(g.stripTube, tubeMat);
        tMesh.position.set(cx, H - 0.43, cz + zOff);
        for (const xOff of [-1.7, 1.7]) {
          const rod = new THREE.Mesh(g.lampRod, this.materials.rustMetal);
          rod.position.set(cx + xOff, H - 0.18, cz + zOff);
          lampGroup.add(rod);
        }
        lampGroup.add(hMesh, tMesh);
      }
    } else if (cell.archetype === 'POWER' || cell.archetype === 'VAULT') {
      // Heavy overhead steel truss with twin angled industrial floodlights
      const truss = new THREE.Mesh(g.floodTruss, this.materials.darkSteel);
      truss.position.set(cx, H - 0.44, cz);
      lampGroup.add(truss);
      for (const xOff of [-1.3, 1.3]) {
        const rod = new THREE.Mesh(g.lampRod, this.materials.rustMetal);
        rod.position.set(cx + xOff, H - 0.21, cz);
        const head = new THREE.Mesh(g.floodHead, this.materials.darkSteel);
        head.position.set(cx + xOff, H - 0.56, cz);
        head.rotation.z = xOff < 0 ? 0.22 : -0.22;
        const lens = new THREE.Mesh(g.floodLens, tubeMat);
        lens.position.set(cx + xOff * 0.96, H - 0.67, cz);
        lens.rotation.z = head.rotation.z;
        lampGroup.add(rod, head, lens);
      }
    } else if (isBlackout) {
      // Snapped & tilted hanging emergency tube light
      const broken = new THREE.Group();
      broken.position.set(cx, H - 0.58, cz);
      broken.rotation.z = (rng() < 0.5 ? 1 : -1) * 0.28;
      broken.rotation.x = 0.08;
      const housing = new THREE.Mesh(g.lampHousing, this.materials.darkSteel);
      const tube = new THREE.Mesh(g.lampTube, tubeMat);
      tube.position.y = -0.11;
      broken.add(housing, tube);
      // Only one intact rod holding the crooked fixture
      const intactRod = new THREE.Mesh(g.lampRod, this.materials.rustMetal);
      intactRod.position.set(cx - 0.92, H - 0.21, cz);
      lampGroup.add(broken, intactRod);
    } else if (cell.archetype === 'EXIT') {
      // Wide bright surface-access skylight frame
      const frame = new THREE.Mesh(g.cleanPanelFrame, this.materials.exitDoor);
      frame.scale.set(1.3, 1.4, 1.3);
      frame.position.set(cx, H - 0.08, cz);
      const panel = new THREE.Mesh(g.cleanPanelTube, tubeMat);
      panel.scale.set(1.28, 1, 1.28);
      panel.position.set(cx, H - 0.15, cz);
      lampGroup.add(frame, panel);
    } else {
      // Default industrial suspended cage luminaire
      const lampY = H - 0.42;
      const housing = new THREE.Mesh(g.lampHousing, this.materials.darkSteel);
      housing.position.set(cx, lampY, cz);
      lampGroup.add(housing);
      for (const rx of [-0.95, 0.95]) {
        const rod = new THREE.Mesh(g.lampRod, this.materials.rustMetal);
        rod.position.set(cx + rx, H - 0.21, cz);
        lampGroup.add(rod);
      }
      const tube = new THREE.Mesh(g.lampTube, tubeMat);
      tube.position.set(cx, lampY - 0.11, cz);
      lampGroup.add(tube);
      for (const gz of [-0.24, 0.24]) {
        const guard = new THREE.Mesh(g.lampGuard, this.materials.rustMetal);
        guard.position.set(cx, lampY - 0.14, cz + gz);
        lampGroup.add(guard);
      }
    }

    lampGroup.visible = !cell.hasRadiationSource;
    parent.add(lampGroup);
    return { tubeMat, lampGroup };
  }

  _buildRoomArchitectureShell(cx, cz, cell, rng, parent) {
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const DW = CONFIG.DOOR_WIDTH;
    const g = this._sharedArchGeo;
    const arch = cell.archetype;
    const sector = getFacilitySector(cell.r, cell.c);

    // 1. Per-archetype floor cladding overlay (y = 0.004, cleanly below 0.008–0.014 decals & mats)
    if (arch === 'SAFE' || arch === 'STERILIZE') {
      const floor = new THREE.Mesh(g.floorOverlay, this.materials.cleanEpoxyFloor);
      floor.position.set(cx, 0.004, cz);
      parent.add(floor);
    } else if (arch === 'CCTV' || arch === 'VAULT') {
      const floor = new THREE.Mesh(g.floorOverlay, this.materials.raisedServerFloor);
      floor.position.set(cx, 0.004, cz);
      parent.add(floor);
    } else if (arch === 'POWER' || arch === 'UTILITY') {
      const floor = new THREE.Mesh(g.floorOverlay, this.materials.industrialGrateFloor);
      floor.position.set(cx, 0.004, cz);
      parent.add(floor);
    } else if (arch === 'BLACKOUT') {
      // Glossy reflective water/oil seepage puddles catching the industrial IBL
      const puddleCount = 2 + Math.floor(rng() * 2);
      for (let i = 0; i < puddleCount; i++) {
        const px = cx + (rng() - 0.5) * 9.5;
        const pz = cz + (rng() - 0.5) * 9.5;
        const scale = 2.6 + rng() * 2.2;
        const puddle = new THREE.Mesh(this._decalFloorGeo, this.materials.puddleOverlay);
        puddle.scale.set(scale, 1, scale * (0.75 + rng() * 0.4));
        puddle.rotation.y = rng() * Math.PI * 2;
        puddle.position.set(px, 0.005 + i * 0.0006, pz);
        parent.add(puddle);
      }
    }

    // 2. Facility Sector color-coded dado stripes (all 4 walls, split cleanly around doorways)
    // + Per-archetype solid wall wainscoting panels (TOYROOM keeps its own nursery aesthetic)
    if (arch !== 'TOYROOM') {
      const stripeMat =
        this.materials.sectorStripeMats?.[sector.id] || this.materials.sectorStripeMats['SEC-A'];
      const innerSpan = S - T - 0.16;
      const sideSpan = (innerSpan - DW - 0.36) * 0.5;
      const sideCenterOff = (DW + 0.36) * 0.5 + sideSpan * 0.5;

      let cladMat = null;
      if (arch === 'SAFE' || arch === 'STERILIZE') {
        cladMat = this.materials.cleanWallPanel;
      } else if (arch === 'CCTV' || arch === 'VAULT' || arch === 'POWER') {
        cladMat = this.materials.armorWallPanel;
      } else if (arch === 'STORAGE') {
        cladMat = this.materials.corrugatedWall;
      }

      for (const dir of ['N', 'S', 'W', 'E']) {
        const hasDoor = !!cell.doors[dir];
        if (hasDoor) {
          for (const sign of [-1, 1]) {
            const wt = this._getWallTransform(cx, cz, dir, 0.025, sign * sideCenterOff);
            const strip = new THREE.Mesh(g.dadoSide, stripeMat);
            strip.position.set(wt.x, 1.18, wt.z);
            strip.rotation.y = wt.ry;
            parent.add(strip);
          }
        } else {
          if (cladMat) {
            const wtClad = this._getWallTransform(cx, cz, dir, 0.018, 0);
            const panel = new THREE.Mesh(g.wallCladFull, cladMat);
            panel.position.set(wtClad.x, 1.24, wtClad.z);
            panel.rotation.y = wtClad.ry;
            parent.add(panel);

            const wtRail = this._getWallTransform(cx, cz, dir, 0.04, 0);
            const rail = new THREE.Mesh(
              g.railFull,
              arch === 'SAFE' || arch === 'STERILIZE' ? this.labSteelMat : this.materials.darkSteel
            );
            rail.position.set(wtRail.x, 2.42, wtRail.z);
            rail.rotation.y = wtRail.ry;
            parent.add(rail);
          }
          const wt = this._getWallTransform(cx, cz, dir, 0.032, 0);
          const strip = new THREE.Mesh(g.dadoFull, stripeMat);
          strip.position.set(wt.x, 1.18, wt.z);
          strip.rotation.y = wt.ry;
          parent.add(strip);
        }
      }
    }
  }

  _getSolidWallDirs(cell) {
    const dirs = [];
    if (!cell.doors.N) dirs.push('N');
    if (!cell.doors.S) dirs.push('S');
    if (!cell.doors.W) dirs.push('W');
    if (!cell.doors.E) dirs.push('E');
    return dirs;
  }

  _getWallTransform(cx, cz, dir, inset = 0.04, lateralOffset = 0) {
    const wallOffset = CONFIG.ROOM_SIZE * 0.5 - CONFIG.WALL_THICKNESS * 0.5 - inset;
    if (dir === 'N') return { x: cx + lateralOffset, z: cz - wallOffset, ry: 0, nx: 0, nz: 1 };
    if (dir === 'S') return { x: cx - lateralOffset, z: cz + wallOffset, ry: Math.PI, nx: 0, nz: -1 };
    if (dir === 'W') return { x: cx - wallOffset, z: cz - lateralOffset, ry: Math.PI / 2, nx: 1, nz: 0 };
    return { x: cx + wallOffset, z: cz + lateralOffset, ry: -Math.PI / 2, nx: -1, nz: 0 };
  }

  _buildSingleRoomInterior(r, c) {
    // Clear existing dynamic interior for (r, c) if rebuilding via console
    if (this.roomInteriorGroups[r][c]) {
      this.root.remove(this.roomInteriorGroups[r][c]);
      this.roomInteriorGroups[r][c] = null;
    }
    this.roomColliders[r][c] = [];
    this.searchableProps = this.searchableProps.filter((p) => !(p.r === r && p.c === c));
    this.animatedProps = this.animatedProps.filter((a) => !(a.r === r && a.c === c));
    this.turrets = this.turrets.filter((t) => !(t.r === r && t.c === c));
    for (const cc of this.cctvConsoles) {
      if (cc.r === r && cc.c === c) {
        for (const s of cc.screens) {
          if (s.rt) s.rt.dispose();
          if (s.hudTex) s.hudTex.dispose();
        }
      }
    }
    this.cctvConsoles = this.cctvConsoles.filter((cc) => !(cc.r === r && cc.c === c));

    const cell = this.layout.cells[r][c];
    const rng = createRng(cell.propSeed + 31);
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;

    const group = new THREE.Group();
    if (this._cullingInitialized) {
      group.visible = this._isRoomVisible(r, c);
    }
    this.root.add(group);
    this.roomInteriorGroups[r][c] = group;

    // 0. Culled per-room ceiling luminaire, overhead pipes, sector plaques & architectural cladding
    const archObj = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
    const shellRng = createRng(cell.propSeed);
    const { tubeMat, lampGroup } = this._buildCeilingLuminaire(cx, cz, cell, archObj, shellRng, group);
    const fixture = this.roomFixtures.find((f) => f.r === r && f.c === c);
    if (fixture) {
      fixture.arch = archObj;
      fixture.tubeMat = tubeMat;
      fixture.lampGroup = lampGroup;
    }

    const H = CONFIG.ROOM_HEIGHT;
    const gArch = this._sharedArchGeo;
    const pipeSide = shellRng() > 0.5 ? 4.4 : -4.4;
    const cPipe = new THREE.Mesh(gArch.ceilingPipe, this.materials.rustMetal);
    cPipe.rotation.z = Math.PI / 2;
    cPipe.position.set(cx, H - 0.34, cz + pipeSide);
    group.add(cPipe);

    const cuPipe = new THREE.Mesh(gArch.copperPipe, this.materials.copperPipe);
    cuPipe.rotation.z = Math.PI / 2;
    cuPipe.position.set(cx, H - 0.46, cz + pipeSide + (pipeSide > 0 ? -0.24 : 0.24));
    group.add(cuPipe);

    const sector = getFacilitySector(r, c);
    const plaqueMat = createRoomPlaqueMaterial(cell.code, cell.archetype, sector);
    this._applyRoomLightClamping(plaqueMat);
    const wallOffset = S * 0.5 - T * 0.5 - 0.036;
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
        const plaque = new THREE.Mesh(gArch.plaque, plaqueMat);
        plaque.position.set(p.x, 3.0, p.z);
        plaque.rotation.y = p.ry;
        group.add(plaque);
        placedPlaques++;
      }
    }
    if (placedPlaques === 0) {
      const plaque = new THREE.Mesh(gArch.plaque, plaqueMat);
      plaque.position.set(cx - 3.8, 3.0, cz - wallOffset);
      group.add(plaque);
    }

    this._buildRoomArchitectureShell(cx, cz, cell, shellRng, group);

    const solidDirs = this._getSolidWallDirs(cell);
    let usedWallDir = null;

    if (cell.archetype === 'EXIT') {
      this.exitRoom = { r, c };
      this._buildExitAirlock(cx, cz, cell, group);
    } else if (cell.archetype === 'FALSE_EXIT' || cell.isFalseExit) {
      this._buildFalseExitShaft(cx, cz, rng, group, r, c);
    } else if (cell.archetype === 'ENTRY') {
      usedWallDir = solidDirs[0] || null;
      this._buildEntryAirlock(cx, cz, cell, usedWallDir, group);
    } else if (cell.archetype === 'SAFE') {
      this._buildSafeRoomInterior(cx, cz, cell, rng, group);
    } else if (cell.archetype === 'POWER') {
      this._buildPowerStation(cx, cz, cell, group);
    } else if (cell.archetype === 'STERILIZE') {
      this._buildSterilizeChamber(cx, cz, cell, group);
    } else if (cell.archetype === 'VAULT') {
      usedWallDir = solidDirs[0] || 'N';
      this._buildVaultSafe(cx, cz, cell, usedWallDir, group);
    } else if (cell.archetype === 'TOYROOM') {
      usedWallDir = solidDirs[0] || 'N';
      this._buildToyRoom(cx, cz, cell, usedWallDir, rng, group);
    } else if (cell.archetype === 'CCTV') {
      usedWallDir = solidDirs[0] || 'N';
      this._buildCctvControlWall(cx, cz, cell, usedWallDir, group);
    } else if (cell.archetype === 'STORAGE') {
      this._buildStorageInterior(cx, cz, cell, rng, group);
    } else if (cell.archetype === 'UTILITY') {
      this._buildUtilityInterior(cx, cz, cell, rng, group);
    } else if (cell.archetype === 'BUNKER') {
      this._buildBunkerInterior(cx, cz, cell, rng, group);
    } else if (cell.archetype === 'BLACKOUT') {
      this._buildBlackoutInterior(cx, cz, cell, rng, group);
    }

    // Spawn wall-mounted Crowbar (transparent fire box) or Hazmat Suit if assigned
    let itemWallDir = null;
    if (cell.wallItem && solidDirs.length > 0) {
      const availWall = solidDirs.find((d) => d !== usedWallDir) || solidDirs[0];
      itemWallDir = availWall;
      if (cell.wallItem === 'crowbar') {
        this._spawnWallCrowbarBox(cx, cz, cell, availWall, group);
      } else if (cell.wallItem === 'suit') {
        this._spawnWallHazmatSuit(cx, cz, cell, availWall, group);
      }
    }

    // Wall-mounted industrial storytelling details (vents, junction boxes, fire extinguishers, pipe manifolds)
    if (cell.archetype !== 'TOYROOM') {
      this._addWallArchitecturalDetails(cx, cz, cell, rng, usedWallDir, itemWallDir, group);
      this._addEnvironmentalDecals(cx, cz, cell, rng, usedWallDir, itemWallDir, group);
    }

    // Spawn interactive Map Fragment if assigned
    if (cell.hasMapFragment) {
      const fx = cx + (rng() < 0.5 ? -2.6 : 2.6);
      const fz = cz + (rng() < 0.5 ? -2.6 : 2.6);
      this._spawnMapFragment(fx, fz, cell, group);
    }

    // Spawn wall-mounted 3D CCTV camera if this room is monitored by a CCTV room
    if (cell.hasCctvCamera) {
      this._mountCctvCameraInRoom(cell, group);
    }

    // Safe rooms and Toyrooms strictly forbid turrets and any hostile hazards
    if (cell.archetype === 'SAFE' || cell.isSafeRoom) {
      cell.turretType = null;
      cell.hasRadiationSource = false;
    } else if (cell.archetype === 'TOYROOM') {
      cell.turretType = null;
    }

    // Spawn Auto-Turret if assigned (VAULT or random turret room; never in SAFE or TOYROOM)
    if (cell.turretType && !cell.isSafeRoom && cell.archetype !== 'SAFE' && cell.archetype !== 'TOYROOM') {
      const tx = cx + (rng() - 0.5) * 2.2;
      const tz = cz + (rng() - 0.5) * 2.2;
      this._spawnTurret(cell.turretType, tx, tz, cell, rng() * Math.PI * 2, group);
    }
  }

  _buildEntryAirlock(cx, cz, cell, wallDir, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const dir = wallDir || 'W';
    const wt = this._getWallTransform(cx, cz, dir, 0.28);
    const cosR = Math.cos(wt.ry);
    const sinR = Math.sin(wt.ry);
    const toWorld = (lx, lz) => ({
      x: wt.x + lx * cosR + lz * sinR,
      z: wt.z - lx * sinR + lz * cosR,
    });

    // Unified Airlock Arrival Layout anchored to the sealed descent bulkhead wall:
    // Center of wall: sealed blast hatch + flanking pressurization tanks + floor staging grate right in front
    // Right of hatch: check-in briefing terminal + stacked arrival supply crates right beside it
    const g = new THREE.Group();
    g.position.set(wt.x, 0, wt.z);
    g.rotation.y = wt.ry;

    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.6, 0.45), this.materials.darkSteel);
    frame.position.y = 1.8;
    const hatch = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.0, 0.16), this.materials.doorLeaf);
    hatch.position.set(0, 1.65, 0.22);
    const lockBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.18, 0.14), this.materials.rustMetal);
    lockBar.position.set(0, 1.65, 0.34);
    const status = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.08), this.materials.ledRed);
    status.position.set(0, 3.38, 0.26);
    g.add(frame, hatch, lockBar, status);

    // Twin pressurization cylinders plumbed directly into the left & right flanks of the blast hatch
    for (const tx of [-2.45, 2.45]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 2.2, 12), this.materials.galvanizedDuct);
      tank.position.set(tx, 1.1, 0.32);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.16, 12), this.materials.ledAmber);
      band.position.set(tx, 1.6, 0.32);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, H - 2.2, 8), this.materials.copperPipe);
      pipe.position.set(tx, 2.2 + (H - 2.2) * 0.5, 0.32);
      const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.65, 8), this.materials.copperPipe);
      feed.rotation.z = Math.PI / 2;
      feed.position.set(tx > 0 ? tx - 0.32 : tx + 0.32, 1.9, 0.32);
      g.add(tank, band, pipe, feed);
    }

    // Decontamination staging floor pad directly in front of the blast hatch
    const grate = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.6), this.materials.ventGrate);
    grate.rotation.x = -Math.PI / 2;
    grate.position.set(0, 0.014, 2.1);
    const apronFront = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.016, 0.2), this.materials.hazardStripe);
    apronFront.position.set(0, 0.009, 3.55);
    g.add(grate, apronFront);

    // Check-in briefing terminal desk angled beside the staging pad (at local x = 3.2, z = 2.4)
    const desk = new THREE.Group();
    desk.position.set(3.2, 0, 2.4);
    desk.rotation.y = -0.32;
    const dBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.94, 0.84), this.materials.darkSteel);
    dBase.position.y = 0.47;
    const dTop = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.07, 0.94), this.labDeskTopMat);
    dTop.position.y = 0.97;
    const mon = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.12), this.materials.darkSteel);
    mon.position.set(-0.32, 1.32, -0.18);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.46), this.materials.terminalScreen);
    scr.position.set(-0.32, 1.32, -0.115);
    const mon2 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.38, 0.1), this.materials.darkSteel);
    mon2.position.set(0.52, 1.24, -0.14);
    mon2.rotation.y = -0.25;
    const scr2 = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.3), this.screenGlowMat);
    scr2.position.set(0.505, 1.24, -0.085);
    scr2.rotation.y = -0.25;
    desk.add(dBase, dTop, mon, scr, mon2, scr2);
    g.add(desk);

    // Stacked emergency arrival supply crates tucked neatly beside the left side of the staging pad
    const crateA = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.92, 1.12), this.materials.crate);
    crateA.position.set(-3.3, 0.46, 2.2);
    crateA.rotation.y = 0.16;
    const crateB = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.8), this.materials.crate);
    crateB.position.set(-3.26, 1.27, 2.18);
    crateB.rotation.y = -0.22;
    g.add(crateA, crateB);

    parent.add(g);
    const isX = dir === 'N' || dir === 'S';
    this._addRoomCollider(cell.r, cell.c, wt.x, wt.z, isX ? 5.8 : 0.95, isX ? 0.95 : 5.8);

    const deskW = toWorld(3.2, 2.4);
    this._addRoomCollider(cell.r, cell.c, deskW.x, deskW.z, 2.0, 1.4);
    this.searchableProps.push({
      id: `ENTRY_TERM_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'intel_terminal',
      action: 'intel_terminal',
      label: '入境简报终端',
      x: deskW.x,
      z: deskW.z,
      searched: false,
      ledMesh: scr,
    });

    const crateW = toWorld(-3.3, 2.2);
    this._addRoomCollider(cell.r, cell.c, crateW.x, crateW.z, 1.28, 1.28);
    this.searchableProps.push({
      id: `ENTRY_CRATE_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'storage_crate',
      action: 'search',
      label: '应急补给箱',
      x: crateW.x,
      z: crateW.z,
      searched: false,
      lidMesh: crateB,
    });
  }

  _buildSafeRoomInterior(cx, cz, cell, rng, parent) {
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const H = CONFIG.ROOM_HEIGHT;

    // 1. Calm glowing cyan perimeter floor strips
    const trimLen = S - T - 1.2;
    const trimGeoX = new THREE.BoxGeometry(trimLen, 0.02, 0.14);
    const trimGeoZ = new THREE.BoxGeometry(0.14, 0.02, trimLen);
    const offset = S * 0.5 - T * 0.5 - 0.55;
    const tN = new THREE.Mesh(trimGeoX, this.materials.ledCyan);
    tN.position.set(cx, 0.015, cz - offset);
    const tS = new THREE.Mesh(trimGeoX, this.materials.ledCyan);
    tS.position.set(cx, 0.015, cz + offset);
    const tW = new THREE.Mesh(trimGeoZ, this.materials.ledCyan);
    tW.position.set(cx - offset, 0.015, cz);
    const tE = new THREE.Mesh(trimGeoZ, this.materials.ledCyan);
    tE.position.set(cx + offset, 0.015, cz);
    parent.add(tN, tS, tW, tE);

    // 2. Functional Zone A (West Side): Cohesive Life-Support & Air Filtration Bank
    //    Two HEPA scrubbers side-by-side linked by a shared overhead exhaust header + telemetry console right beside them!
    const lifeSupport = new THREE.Group();
    lifeSupport.position.set(cx - 3.9, 0, cz - 2.6);
    lifeSupport.rotation.y = Math.PI / 2;
    let mainHepaLed = null;
    for (const ox of [-0.78, 0.78]) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.35, 0.9), this.medWhiteMat);
      body.position.set(ox, 1.175, 0);
      const grate = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.08), this.materials.ventGrate);
      grate.position.set(ox, 1.15, 0.456);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.05), this.materials.ledCyan);
      led.position.set(ox, 2.08, 0.45);
      if (!mainHepaLed) mainHepaLed = led;
      const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, H - 2.35, 10), this.materials.galvanizedDuct);
      duct.position.set(ox, 2.35 + (H - 2.35) * 0.5, 0);
      lifeSupport.add(body, grate, led, duct);
    }
    const sharedHeader = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.28, 0.42), this.materials.galvanizedDuct);
    sharedHeader.position.set(0, 3.05, 0);
    lifeSupport.add(sharedHeader);

    // Atmospheric monitoring stand mounted directly next to the filtration bank
    const stand = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.15, 0.65), this.materials.darkSteel);
    stand.position.set(2.15, 0.575, 0.05);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.62, 0.12), this.labSteelMat);
    frame.position.set(2.15, 1.48, 0.06);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.52), this.materials.terminalScreen);
    screen.position.set(2.15, 1.48, 0.13);
    lifeSupport.add(stand, frame, screen);
    parent.add(lifeSupport);

    this._addRoomCollider(cell.r, cell.c, cx - 3.9, cz - 2.6, 1.1, 3.2);
    this._addRoomCollider(cell.r, cell.c, cx - 3.9, cz - 4.75, 0.9, 1.15);
    this.searchableProps.push({
      id: `SAFE_HEPA_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'safe_hepa',
      action: 'safe_hepa',
      label: 'HEPA 正压净化机组',
      x: cx - 3.4,
      z: cz - 2.6,
      searched: Boolean(cell.hepaUsed),
      ledMesh: mainHepaLed,
    });
    this.searchableProps.push({
      id: `SAFE_TERM_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'intel_terminal',
      action: 'intel_terminal',
      label: '避难所大气遥测终端',
      x: cx - 3.4,
      z: cz - 4.75,
      searched: false,
      ledMesh: screen,
    });

    // 3. Functional Zone B (East Side): Cohesive Medical & Rest Bay
    //    Rest bench right beside the clinical medical cabinet — leaving the center & southern half calm and open!
    const bench = new THREE.Group();
    bench.position.set(cx + 3.9, 0, cz - 2.8);
    bench.rotation.y = -Math.PI / 2;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.68), this.labSteelMat);
    seat.position.y = 0.52;
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.42, 0.08), this.labSteelMat);
    back.position.set(0, 0.85, -0.3);
    for (const lx of [-0.92, 0.92]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.6), this.materials.darkSteel);
      leg.position.set(lx, 0.26, 0);
      bench.add(leg);
    }
    bench.add(seat, back);
    parent.add(bench);
    this._addRoomCollider(cell.r, cell.c, cx + 3.9, cz - 2.8, 0.85, 2.3);

    // Clinical medical cabinet paired directly beside the rest bench
    this._spawnLabProp('med_cabinet', cx + 3.9, cz - 4.7, -Math.PI / 2, cell, true, parent);
  }

  _buildBunkerInterior(cx, cz, cell, rng, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const variant = cell.turretType ? (rng() < 0.5 ? 1 : 2) : Math.floor(rng() * 3);

    if (variant === 0) {
      // Variant A: Specimen Observation Lab
      // Central glass stasis pod + researcher's lab bench & instrument cart grouped right beside it studying the pod!
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      const borderX = new THREE.BoxGeometry(3.2, 0.015, 0.16);
      const borderZ = new THREE.BoxGeometry(0.16, 0.015, 3.2);
      for (const s of [-1.6, 1.6]) {
        const bx = new THREE.Mesh(borderX, this.materials.hazardStripe);
        bx.position.set(0, 0.008, s);
        const bz = new THREE.Mesh(borderZ, this.materials.hazardStripe);
        bz.position.set(s, 0.008, 0);
        g.add(bx, bz);
      }
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.28, 0.52, 8), this.materials.darkSteel);
      plinth.position.y = 0.26;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 0.34, 8), this.materials.darkSteel);
      cap.position.y = 3.15;
      const conduitUp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, H - 3.3, 8), this.materials.rustMetal);
      conduitUp.position.y = 3.3 + (H - 3.3) * 0.5;
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 2.48, 16), this.materials.glassDoor);
      glass.position.y = 1.76;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 1.45, 10), this.specimenMat);
      core.position.y = 1.72;
      g.add(plinth, cap, conduitUp, glass, core);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.55, 0.1), this.labSteelMat);
        strut.position.set(Math.cos(ang) * 0.96, 1.76, Math.sin(ang) * 0.96);
        g.add(strut);
      }
      parent.add(g);
      this._addRoomCollider(cell.r, cell.c, cx, cz, 2.45, 2.45);

      // Researcher's observation bench & sample cart grouped together facing the stasis pod
      this._spawnLabProp('lab_bench', cx - 3.4, cz - 1.2, Math.PI / 2, cell, true, parent);
      this._spawnLabProp('inst_cart', cx - 3.4, cz + 1.15, Math.PI / 2, cell, true, parent);
    } else if (variant === 1) {
      // Variant B: Cohesive Security Checkpoint Booth (grouped on North-West side, leaving approach side clean!)
      const lane = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.014, 0.22), this.materials.hazardStripe);
      lane.position.set(cx - 1.2, 0.007, cz - 1.85);
      parent.add(lane);

      // Waist-high concrete barrier + framed glass observation partition directly in front of the guard desk
      const booth = new THREE.Group();
      booth.position.set(cx - 2.6, 0, cz - 2.5);
      const low = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.44, 0.68), this.materials.concreteBarrier);
      low.position.y = 0.22;
      const high = new THREE.Mesh(new THREE.BoxGeometry(3.36, 0.56, 0.34), this.materials.concreteBarrier);
      high.position.y = 0.72;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.12, 0.36), this.materials.hazardStripe);
      stripe.position.y = 0.88;
      const glassPane = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.35, 0.06), this.materials.glassDoor);
      glassPane.position.set(0, 1.68, 0);
      const gTop = new THREE.Mesh(new THREE.BoxGeometry(3.36, 0.08, 0.1), this.materials.darkSteel);
      gTop.position.set(0, 2.36, 0);
      for (const gx of [-1.62, 0, 1.62]) {
        const gPost = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.1), this.materials.darkSteel);
        gPost.position.set(gx, 1.68, 0);
        booth.add(gPost);
      }
      booth.add(low, high, stripe, glassPane, gTop);
      parent.add(booth);
      this._addRoomCollider(cell.r, cell.c, cx - 2.6, cz - 2.5, 3.45, 0.78);

      // Guard telemetry desk tucked directly behind the glass barrier
      const desk = new THREE.Group();
      desk.position.set(cx - 2.6, 0, cz - 3.65);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.96, 0.76), this.materials.darkSteel);
      body.position.y = 0.48;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.44), this.materials.terminalScreen);
      scr.position.set(0, 1.24, 0.05);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.12), this.labSteelMat);
      mon.position.set(0, 1.24, -0.02);
      desk.add(body, mon, scr);
      parent.add(desk);
      this._addRoomCollider(cell.r, cell.c, cx - 2.6, cz - 3.65, 1.7, 0.85);
      this.searchableProps.push({
        id: `BUNKER_TERM_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'intel_terminal',
        action: 'intel_terminal',
        label: '哨卡遥测终端',
        x: cx - 2.6,
        z: cz - 3.65,
        searched: false,
        ledMesh: scr,
      });

      // Security post medical cabinet right beside the guard desk
      this._spawnLabProp('med_cabinet', cx - 4.4, cz - 3.65, 0, cell, true, parent);
    } else {
      // Variant C: Server Cooling Aisle (2 symmetrical server rows + overhead cable bridge + aisle-end service cart)
      const grate = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 5.4), this.materials.ventGrate);
      grate.rotation.x = -Math.PI / 2;
      grate.position.set(cx, 0.012, cz);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 0.52), this.materials.darkSteel);
      bridge.position.set(cx, 3.35, cz);
      parent.add(grate, bridge);

      for (const sx of [-3.4, 3.4]) {
        const island = new THREE.Group();
        island.position.set(cx + sx, 0, cz);
        island.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
        for (const ox of [-0.72, 0.72]) {
          const cab = new THREE.Mesh(new THREE.BoxGeometry(1.26, 2.45, 0.88), this.materials.darkSteel);
          cab.position.set(ox, 1.225, 0);
          const face = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 2.2), this.materials.serverRack);
          face.position.set(ox, 1.24, 0.446);
          island.add(cab, face);
        }
        const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.36, H - 2.45, 0.36), this.materials.rustMetal);
        chimney.position.set(0, 2.45 + (H - 2.45) * 0.5, 0);
        island.add(chimney);
        parent.add(island);
        this._addRoomCollider(cell.r, cell.c, cx + sx, cz, 1.0, 2.75);
      }
      this.searchableProps.push({
        id: `SERVER_TERM_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'intel_terminal',
        action: 'intel_terminal',
        label: '档案服务器终端',
        x: cx - 2.9,
        z: cz,
        searched: false,
      });
      this._spawnLabProp('power_rack', cx + 3.4, cz - 2.35, -Math.PI / 2, cell, true, parent);
    }
  }

  _buildStorageInterior(cx, cz, cell, rng, parent) {
    const variant = Math.floor(rng() * 3);

    if (variant === 0) {
      // Variant A: Cohesive Industrial Warehouse Aisle + overhead gantry cross-beam
      const aisleLineW = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.014, 7.6), this.materials.hazardStripe);
      aisleLineW.position.set(cx - 2.1, 0.008, cz);
      const aisleLineE = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.014, 7.6), this.materials.hazardStripe);
      aisleLineE.position.set(cx + 2.1, 0.008, cz);
      const gantry = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.24, 0.3), this.materials.rustMetal);
      gantry.position.set(cx, 3.45, cz);
      parent.add(aisleLineW, aisleLineE, gantry);

      // West warehouse rack row (2 aligned pallet racks along Z)
      for (const rz of [-2.35, 2.35]) {
        const rack = new THREE.Group();
        rack.position.set(cx - 3.65, 0, cz + rz);
        rack.rotation.y = Math.PI / 2;
        for (const px of [-1.45, 1.45]) {
          for (const pz of [-0.55, 0.55]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.85, 0.1), this.materials.rustMetal);
            post.position.set(px, 1.425, pz);
            rack.add(post);
          }
        }
        for (const sy of [1.28, 2.52]) {
          const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.09, 1.18), this.materials.darkSteel);
          shelf.position.y = sy;
          rack.add(shelf);
        }
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.96, 0.96), this.materials.crate);
        c1.position.set(-0.78, 0.48, 0);
        c1.rotation.y = (rng() - 0.5) * 0.16;
        const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.88, 0.92), this.materials.crate);
        c2.position.set(0.68, 0.44, 0.04);
        const c3 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.92, 0.92), this.materials.crate);
        c3.position.set(-0.62, 1.78, 0);
        const c4 = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.78, 0.84), this.materials.crate);
        c4.position.set(0.74, 1.72, -0.05);
        rack.add(c1, c2, c3, c4);
        parent.add(rack);
        this._addRoomCollider(cell.r, cell.c, cx - 3.65, cz + rz, 1.28, 3.1);
        this.searchableProps.push({
          id: `RACK_CRATE_${cell.r}_${cell.c}_${rz < 0 ? 'N' : 'S'}`,
          r: cell.r,
          c: cell.c,
          kind: 'storage_crate',
          action: 'search',
          label: '货架物资箱',
          x: cx - 3.1,
          z: cz + rz,
          searched: false,
          lidMesh: c2,
        });
      }

      // East staging bay across the aisle: palletized drums + logistics workbench
      const drumGroup = new THREE.Group();
      drumGroup.position.set(cx + 3.6, 0, cz - 1.5);
      const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 2.1), this.materials.darkSteel);
      pallet.position.y = 0.07;
      drumGroup.add(pallet);
      for (const [dx, dz, isHaz] of [
        [-0.38, -0.52, true],
        [0.38, -0.42, false],
        [-0.08, 0.45, true],
      ]) {
        const barrel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.38, 0.38, 1.16, 12),
          isHaz ? this.materials.hazardDrum : this.materials.barrel
        );
        barrel.position.set(dx, 0.72, dz);
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.025, 6, 14), this.materials.darkSteel);
        rib.rotation.x = Math.PI / 2;
        rib.position.set(dx, 0.72, dz);
        drumGroup.add(barrel, rib);
      }
      parent.add(drumGroup);
      this._addRoomCollider(cell.r, cell.c, cx + 3.6, cz - 1.5, 1.9, 2.2);
      this._spawnLabProp('lab_bench', cx + 3.6, cz + 1.6, -Math.PI / 2, cell, true, parent);
    } else if (variant === 1) {
      // Variant B: Semi-transparent Chain-Link Quarantine Cage (sightline-permeable tactical divider!)
      const cage = new THREE.Group();
      cage.position.set(cx - 3.3, 0, cz - 2.6);
      // Front wire-mesh wall (along X, 4.4m wide) + East wire-mesh wall (along Z, 3.6m deep, leaving south open entry)
      const meshFront = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.1), this.materials.wireMeshCage);
      meshFront.position.set(0, 1.55, 1.8);
      const meshEast = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.1), this.materials.wireMeshCage);
      meshEast.rotation.y = Math.PI / 2;
      meshEast.position.set(2.2, 1.55, 0);
      const topBarX = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.1, 0.1), this.materials.darkSteel);
      topBarX.position.set(0, 3.1, 1.8);
      const topBarZ = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.7), this.materials.darkSteel);
      topBarZ.position.set(2.2, 3.1, 0);
      const hazEdge = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.015, 0.2), this.materials.hazardStripe);
      hazEdge.position.set(0, 0.008, 1.98);
      cage.add(meshFront, meshEast, topBarX, topBarZ, hazEdge);
      for (const [px, pz] of [
        [-2.2, 1.8],
        [0, 1.8],
        [2.2, 1.8],
        [2.2, 0],
        [2.2, -1.8],
      ]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 3.16, 0.11), this.materials.darkSteel);
        post.position.set(px, 1.58, pz);
        cage.add(post);
      }
      // Stacked crates tucked inside the wire cage
      const cA = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.05, 1.15), this.materials.crate);
      cA.position.set(-0.8, 0.525, -0.5);
      const cB = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.92, 1.0), this.materials.crate);
      cB.position.set(0.65, 0.46, -0.4);
      const cTop = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.8, 0.86), this.materials.crate);
      cTop.position.set(-0.72, 1.45, -0.45);
      cTop.rotation.y = 0.22;
      cage.add(cA, cB, cTop);
      parent.add(cage);

      // Colliders for the 2 cage walls + inner crate stack (leaving West/North entry clear)
      this._addRoomCollider(cell.r, cell.c, cx - 3.3, cz - 0.8, 4.5, 0.24);
      this._addRoomCollider(cell.r, cell.c, cx - 1.1, cz - 2.6, 0.24, 3.7);
      this._addRoomCollider(cell.r, cell.c, cx - 3.4, cz - 3.05, 2.6, 1.25);

      this.searchableProps.push({
        id: `CAGE_CRATE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'storage_crate',
        action: 'search',
        label: '隔离笼物资箱',
        x: cx - 2.65,
        z: cz - 3.0,
        searched: false,
        lidMesh: cB,
      });

      // Opposite corner: supply cart + medical locker outside the cage
      this._spawnLabProp('inst_cart', cx + 3.2, cz + 2.4, -Math.PI / 2, cell, true, parent);
      this._spawnLabProp('med_cabinet', cx + 3.2, cz + 0.4, -Math.PI / 2, cell, true, parent);
    } else {
      // Variant C: Overhead Hoist Rail & Cargo Staging Bay
      const railBeam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.26, 0.24), this.materials.hazardDrum);
      railBeam.position.set(cx, 3.75, cz - 1.6);
      const trolley = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 0.46), this.materials.darkSteel);
      trolley.position.set(cx + 0.9, 3.52, cz - 1.6);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.55, 6), this.materials.rustMetal);
      chain.position.set(cx + 0.9, 2.62, cz - 1.6);
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 6, 12, Math.PI * 1.4), this.materials.darkSteel);
      hook.position.set(cx + 0.9, 1.78, cz - 1.6);
      const bayBorder = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.015, 0.16), this.materials.hazardStripe);
      bayBorder.position.set(cx + 0.9, 0.008, cz + 0.3);
      parent.add(railBeam, trolley, chain, hook, bayBorder);

      // Suspended-zone cargo pallet stack
      const stack = new THREE.Group();
      stack.position.set(cx + 2.6, 0, cz - 2.4);
      const pal = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 2.2), this.materials.darkSteel);
      pal.position.y = 0.07;
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 1.05), this.materials.crate);
      b1.position.set(-0.58, 0.64, -0.35);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.95, 1.05), this.materials.crate);
      b2.position.set(0.62, 0.61, 0.25);
      const b3 = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.86, 0.92), this.materials.crate);
      b3.position.set(-0.45, 1.57, -0.25);
      b3.rotation.y = -0.18;
      stack.add(pal, b1, b2, b3);
      parent.add(stack);
      this._addRoomCollider(cell.r, cell.c, cx + 2.6, cz - 2.4, 2.7, 2.3);

      this.searchableProps.push({
        id: `HOIST_CRATE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'storage_crate',
        action: 'search',
        label: '吊装区物资箱',
        x: cx + 3.2,
        z: cz - 2.15,
        searched: false,
        lidMesh: b2,
      });

      // West side: logistics bench & drum cluster
      this._spawnLabProp('lab_bench', cx - 3.6, cz + 1.8, Math.PI / 2, cell, true, parent);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.18, 12), this.materials.hazardDrum);
      drum.position.set(cx - 3.5, 0.59, cz - 0.6);
      const drum2 = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.14, 12), this.materials.barrel);
      drum2.position.set(cx - 2.7, 0.57, cz - 1.1);
      parent.add(drum, drum2);
      this._addRoomCollider(cell.r, cell.c, cx - 3.1, cz - 0.85, 1.65, 1.35);
    }
  }

  _buildUtilityInterior(cx, cz, cell, rng, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const variant = Math.floor(rng() * 3);

    if (variant === 0) {
      // Variant A: Pressurized Boiler & Turbine Pump Plant
      const grate = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4.4), this.materials.ventGrate);
      grate.rotation.x = -Math.PI / 2;
      grate.position.set(cx - 1.6, 0.012, cz);
      const trench = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.04, 0.36), this.materials.darkSteel);
      trench.position.set(cx - 0.6, 0.02, cz);
      parent.add(grate, trench);

      const boiler = new THREE.Group();
      boiler.position.set(cx - 3.6, 0, cz);
      for (const czOff of [-1.0, 1.0]) {
        const cradle = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.72, 0.28), this.materials.darkSteel);
        cradle.position.set(0, 0.36, czOff);
        boiler.add(cradle);
      }
      const tankBody = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 3.1, 16), this.materials.galvanizedDuct);
      tankBody.rotation.x = Math.PI / 2;
      tankBody.position.y = 1.24;
      boiler.add(tankBody);
      for (const ez of [-1.55, 1.55]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 8), this.materials.rustMetal);
        cap.scale.set(1, 1, 0.45);
        cap.position.set(0, 1.24, ez);
        boiler.add(cap);
      }
      const valve = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 8, 14), this.crowbarRedMat);
      valve.rotation.y = Math.PI / 2;
      valve.position.set(0.84, 1.24, 0.45);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8), this.materials.darkSteel);
      stem.rotation.z = Math.PI / 2;
      stem.position.set(0.74, 1.24, 0.45);
      for (const rz of [-0.65, 0.65]) {
        const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, H - 1.9, 10), this.materials.copperPipe);
        riser.position.set(0, 1.9 + (H - 1.9) * 0.5, rz);
        boiler.add(riser);
      }
      boiler.add(valve, stem);
      parent.add(boiler);
      this._addRoomCollider(cell.r, cell.c, cx - 3.6, cz, 1.75, 3.65);
      this.searchableProps.push({
        id: `UTILITY_VALVE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'utility_valve',
        action: 'utility_valve',
        label: '高压泄压阀门',
        x: cx - 2.75,
        z: cz + 0.45,
        searched: false,
        valveWheel: valve,
      });

      const crossPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 5.4, 10), this.materials.copperPipe);
      crossPipe.rotation.z = Math.PI / 2;
      crossPipe.position.set(cx - 0.85, 3.15, cz - 0.65);
      parent.add(crossPipe);

      const pump = new THREE.Group();
      pump.position.set(cx + 2.2, 0, cz - 0.65);
      const pBase = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.36, 1.4), this.materials.concreteBarrier);
      pBase.position.y = 0.18;
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 1.25, 12), this.materials.rustMetal);
      motor.rotation.z = Math.PI / 2;
      motor.position.set(0, 0.84, 0);
      const pipeOut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.2, 8), this.materials.copperPipe);
      pipeOut.position.set(-0.35, 2.05, 0);
      const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.06), this.materials.ledAmber);
      statusLed.position.set(-0.45, 1.15, 0.52);
      pump.add(pBase, motor, pipeOut, statusLed);
      parent.add(pump);
      this._addRoomCollider(cell.r, cell.c, cx + 2.2, cz - 0.65, 1.7, 1.5);
      this._spawnLabProp('power_rack', cx + 2.2, cz + 1.45, -Math.PI / 2, cell, true, parent);
    } else if (variant === 1) {
      // Variant B: Low-Ceiling Cantilevered Catwalk Mezzanine & Pipe Gallery (breaks 5.4m cube silhouette!)
      const catwalk = new THREE.Group();
      catwalk.position.set(cx, 3.35, cz - 4.3);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.16, 2.6), this.materials.industrialGrateFloor);
      const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.24, 0.18), this.materials.darkSteel);
      frontBeam.position.set(0, -0.06, 1.32);
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.06, 0.06), this.materials.hazardDrum);
      railTop.position.set(0, 0.96, 1.28);
      const railMid = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.05, 0.05), this.materials.darkSteel);
      railMid.position.set(0, 0.5, 1.28);
      catwalk.add(deck, frontBeam, railTop, railMid);
      for (const rx of [-5.2, -2.6, 0, 2.6, 5.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.0, 0.07), this.materials.darkSteel);
        post.position.set(rx, 0.5, 1.28);
        catwalk.add(post);
      }
      // Support struts & dense vertical pipe risers tucked cleanly off-center
      for (const sx of [-4.6, 4.6]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.35, 0.22), this.materials.darkSteel);
        col.position.set(sx, -1.68, 1.1);
        catwalk.add(col);
        this._addRoomCollider(cell.r, cell.c, cx + sx, cz - 3.2, 0.45, 0.45);
      }
      for (const [px, mat] of [
        [-3.4, this.materials.copperPipe],
        [-3.05, this.materials.galvanizedDuct],
        [3.1, this.materials.copperPipe],
        [3.48, this.materials.rustMetal],
      ]) {
        const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, H, 8), mat);
        riser.position.set(px, -3.35 + H * 0.5, 0.4);
        catwalk.add(riser);
      }
      parent.add(catwalk);

      // Manifold & searchable power cabinet tucked underneath the low catwalk
      const manifold = new THREE.Group();
      manifold.position.set(cx - 3.2, 0, cz + 2.2);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.85, 0.9), this.materials.darkSteel);
      body.position.y = 0.925;
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 14), this.crowbarRedMat);
      wheel.position.set(0.15, 1.25, 0.52);
      manifold.add(body, wheel);
      parent.add(manifold);
      this._addRoomCollider(cell.r, cell.c, cx - 3.2, cz + 2.2, 1.65, 1.05);
      this.searchableProps.push({
        id: `UTILITY_VALVE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'utility_valve',
        action: 'utility_valve',
        label: '管廊压力总阀',
        x: cx - 3.05,
        z: cz + 2.75,
        searched: false,
        valveWheel: wheel,
      });
      this._spawnLabProp('power_rack', cx + 3.1, cz + 2.1, -Math.PI / 2, cell, true, parent);
    } else {
      // Variant C: Flooded Sump Pump Chamber (glossy reflective puddles + twin vertical coolant towers)
      for (const [px, pz, sc] of [
        [cx - 1.8, cz + 1.6, 3.8],
        [cx + 2.1, cz - 1.4, 3.2],
      ]) {
        const puddle = new THREE.Mesh(this._decalFloorGeo, this.materials.puddleOverlay);
        puddle.scale.set(sc, 1, sc * 0.85);
        puddle.position.set(px, 0.009, pz);
        parent.add(puddle);
      }

      // Twin vertical cylindrical coolant towers on West side
      for (const tz of [-1.85, 1.85]) {
        const tower = new THREE.Group();
        tower.position.set(cx - 3.4, 0, cz + tz);
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.1, 0.42, 12), this.materials.darkSteel);
        plinth.position.y = 0.21;
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 3.6, 16), this.materials.galvanizedDuct);
        cyl.position.y = 2.22;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.04, 6, 16), this.materials.copperPipe);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 2.2;
        const pipeUp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, H - 4.0, 8), this.materials.rustMetal);
        pipeUp.position.y = 4.0 + (H - 4.0) * 0.5;
        tower.add(plinth, cyl, ring, pipeUp);
        parent.add(tower);
        this._addRoomCollider(cell.r, cell.c, cx - 3.4, cz + tz, 2.0, 2.0);
      }
      const bridgePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.7, 10), this.materials.copperPipe);
      bridgePipe.rotation.x = Math.PI / 2;
      bridgePipe.position.set(cx - 3.4, 2.85, cz);
      parent.add(bridgePipe);

      const sumpValve = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 8, 14), this.crowbarRedMat);
      sumpValve.rotation.y = Math.PI / 2;
      sumpValve.position.set(cx - 2.5, 1.35, cz - 1.85);
      parent.add(sumpValve);
      this.searchableProps.push({
        id: `UTILITY_VALVE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'utility_valve',
        action: 'utility_valve',
        label: '冷却液排水阀',
        x: cx - 2.35,
        z: cz - 1.85,
        searched: false,
        valveWheel: sumpValve,
      });

      this._spawnLabProp('power_rack', cx + 3.2, cz + 1.8, -Math.PI / 2, cell, true, parent);
    }
  }

  _buildBlackoutInterior(cx, cz, cell, rng, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const variant = Math.floor(rng() * 3);

    if (variant === 0) {
      // Variant A: Structural Collapse & Spilled Cargo
      const collapse = new THREE.Group();
      collapse.position.set(cx - 2.9, 0, cz - 2.4);
      const rubble1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.92, 0), this.materials.rubble);
      rubble1.scale.set(1.45, 0.72, 1.25);
      rubble1.position.set(0.2, 0.36, 0.15);
      const rubble2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), this.materials.rubble);
      rubble2.position.set(-0.72, 0.28, 0.48);
      const rubble3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), this.materials.concreteBarrier);
      rubble3.position.set(0.88, 0.22, -0.35);
      const fallenBeam = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.5, 0.28), this.materials.rustMetal);
      fallenBeam.position.set(-0.45, 1.75, -0.35);
      fallenBeam.rotation.z = -0.58;
      fallenBeam.rotation.x = 0.22;

      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.0, 1.12), this.materials.crate);
      crate.position.set(1.55, 0.5, 0.55);
      crate.rotation.set(0.14, 0.42, -0.18);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.15, 12), this.materials.hazardDrum);
      barrel.rotation.z = Math.PI / 2;
      barrel.rotation.y = 0.58;
      barrel.position.set(1.15, 0.36, -0.72);
      collapse.add(rubble1, rubble2, rubble3, fallenBeam, crate, barrel);
      parent.add(collapse);
      this._addRoomCollider(cell.r, cell.c, cx - 2.4, cz - 2.4, 3.6, 2.3);

      this.searchableProps.push({
        id: `DEBRIS_CRATE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'storage_crate',
        action: 'search',
        label: '倾倒物资箱',
        x: cx - 1.35,
        z: cz - 1.85,
        searched: false,
        lidMesh: crate,
      });

      const emStrip = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.015, 0.09), this.materials.ledRed);
      emStrip.position.set(cx - 2.4, 0.008, cz - 0.6);
      parent.add(emStrip);
      this._spawnLabProp('power_rack', cx - 4.8, cz - 0.6, Math.PI / 2, cell, true, parent);
    } else if (variant === 1) {
      // Variant B: Collapsed Overhead HVAC Duct & Dangling Cable Nest
      const ductFall = new THREE.Group();
      ductFall.position.set(cx + 2.4, 0, cz - 2.2);
      const fallenDuct = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.55, 0.85), this.materials.galvanizedDuct);
      fallenDuct.position.set(0, 1.65, 0);
      fallenDuct.rotation.z = 0.62;
      fallenDuct.rotation.y = 0.25;
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), this.materials.rubble);
      chunk.scale.set(1.4, 0.6, 1.1);
      chunk.position.set(-1.3, 0.28, 0.25);
      // Dangling broken power cables from the ceiling
      for (const [ox, oz, len] of [
        [0.4, 0.3, 2.4],
        [0.9, -0.2, 1.9],
        [-0.3, -0.5, 2.1],
      ]) {
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), this.materials.darkSteel);
        cable.position.set(ox, H - len * 0.5, oz);
        cable.rotation.z = (ox - 0.2) * 0.16;
        ductFall.add(cable);
      }
      ductFall.add(fallenDuct, chunk);
      parent.add(ductFall);
      this._addRoomCollider(cell.r, cell.c, cx + 2.0, cz - 2.1, 3.2, 1.6);

      // Overturned server cabinet to search
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.25, 0.82), this.materials.darkSteel);
      cab.position.set(cx - 2.8, 0.42, cz + 2.1);
      cab.rotation.z = Math.PI / 2 - 0.12;
      cab.rotation.y = 0.38;
      parent.add(cab);
      this._addRoomCollider(cell.r, cell.c, cx - 2.8, cz + 2.1, 2.3, 1.2);
      this.searchableProps.push({
        id: `DEBRIS_CRATE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'storage_crate',
        action: 'search',
        label: '倾倒机柜残骸',
        x: cx - 2.5,
        z: cz + 1.5,
        searched: false,
        lidMesh: cab,
      });

      const emStrip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.015, 4.2), this.materials.ledRed);
      emStrip.position.set(cx + 0.2, 0.008, cz + 1.8);
      parent.add(emStrip);
    } else {
      // Variant C: Abandoned Evacuation Barricade (tactical half-wall cover against turrets!)
      const bar = new THREE.Group();
      bar.position.set(cx - 2.2, 0, cz + 2.2);
      bar.rotation.y = 0.32;
      const wall1 = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.05, 0.56), this.materials.concreteBarrier);
      wall1.position.set(0, 0.525, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.14, 0.58), this.materials.hazardStripe);
      stripe.position.set(0, 0.84, 0);
      const tippedDesk = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.85, 0.72), this.labDeskTopMat);
      tippedDesk.position.set(2.1, 0.42, 0.45);
      tippedDesk.rotation.x = Math.PI / 2 - 0.18;
      tippedDesk.rotation.y = -0.35;
      bar.add(wall1, stripe, tippedDesk);
      parent.add(bar);
      this._addRoomCollider(cell.r, cell.c, cx - 2.2, cz + 2.2, 3.2, 1.15);

      // Emergency crate & red beacon strip behind the barricade
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.9, 1.0), this.materials.crate);
      crate.position.set(cx - 2.8, 0.45, cz + 3.45);
      crate.rotation.y = 0.26;
      const emStrip = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.015, 0.09), this.materials.ledRed);
      emStrip.position.set(cx - 2.2, 0.008, cz + 1.1);
      parent.add(crate, emStrip);
      this._addRoomCollider(cell.r, cell.c, cx - 2.8, cz + 3.45, 1.1, 1.1);
      this.searchableProps.push({
        id: `DEBRIS_CRATE_${cell.r}_${cell.c}`,
        r: cell.r,
        c: cell.c,
        kind: 'storage_crate',
        action: 'search',
        label: '掩体应急补给箱',
        x: cx - 2.8,
        z: cz + 3.45,
        searched: false,
        lidMesh: crate,
      });

      this._spawnLabProp('med_cabinet', cx + 3.4, cz - 2.5, -Math.PI / 2, cell, true, parent);
    }
  }

  _addWallArchitecturalDetails(cx, cz, cell, rng, usedWallDir, itemWallDir, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const solidDirs = this._getSolidWallDirs(cell).filter(
      (d) => d !== usedWallDir && d !== itemWallDir
    );
    if (solidDirs.length === 0) return;

    const maxWalls = Math.min(2, solidDirs.length);
    for (let i = 0; i < maxWalls; i++) {
      const dir = solidDirs[i];
      const kind = Math.floor(rng() * 3);
      const sideSign = rng() < 0.5 ? -1 : 1;
      const lat = sideSign * 2.55;
      const wt = this._getWallTransform(cx, cz, dir, 0.05, lat);
      const g = new THREE.Group();
      g.position.set(wt.x, 0, wt.z);
      g.rotation.y = wt.ry;

      if (kind === 0) {
        // Wall-mounted Industrial Exhaust Louver Vent + Electrical Junction Box
        const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.86, 0.14), this.materials.darkSteel);
        ventFrame.position.set(0, 3.88, 0.06);
        const ventFace = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.72), this.materials.ventGrate);
        ventFace.position.set(0, 3.88, 0.135);
        g.add(ventFrame, ventFace);
      } else if (kind === 1) {
        // Wall Electrical Junction Box + Twin Conduit Risers to Ceiling + Status LED
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.86, 0.22), this.materials.darkSteel);
        box.position.set(0, 1.72, 0.11);
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.74, 0.04), this.labSteelMat);
        door.position.set(0, 1.72, 0.22);
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.05, 0.04),
          cell.archetype === 'BLACKOUT' ? this.materials.ledRed : this.materials.ledAmber
        );
        led.position.set(0.16, 1.98, 0.24);
        for (const ox of [-0.14, 0.14]) {
          const cond = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, H - 2.15, 6), this.materials.rustMetal);
          cond.position.set(ox, 2.15 + (H - 2.15) * 0.5, 0.08);
          g.add(cond);
        }
        g.add(box, door, led);
      } else {
        // Wall-Mounted Red Fire Extinguisher + Copper Pipe Manifold with Valve Wheel
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.06), this.materials.darkSteel);
        bracket.position.set(-0.55, 1.24, 0.04);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.56, 10), this.crowbarRedMat);
        cyl.position.set(-0.55, 1.22, 0.14);
        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 8), this.materials.darkSteel);
        nozzle.position.set(-0.55, 1.54, 0.14);

        const pipeV = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, H - 0.8, 8), this.materials.copperPipe);
        pipeV.position.set(0.42, 0.4 + (H - 0.8) * 0.5, 0.12);
        const valve = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 6, 12), this.crowbarRedMat);
        valve.position.set(0.42, 1.55, 0.24);
        g.add(bracket, cyl, nozzle, pipeV, valve);
      }

      parent.add(g);
    }
  }

  _buildPowerStation(cx, cz, cell, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Painted amber/obsidian floor hazard apron around HV substation
    const apronXGeo = new THREE.BoxGeometry(3.8, 0.016, 0.22);
    const apronZGeo = new THREE.BoxGeometry(0.22, 0.016, 2.8);
    const apN = new THREE.Mesh(apronXGeo, this.materials.hazardStripe);
    apN.position.set(0, 0.008, -1.4);
    const apS = new THREE.Mesh(apronXGeo, this.materials.hazardStripe);
    apS.position.set(0, 0.008, 1.4);
    const apW = new THREE.Mesh(apronZGeo, this.materials.hazardStripe);
    apW.position.set(-1.8, 0.008, 0);
    const apE = new THREE.Mesh(apronZGeo, this.materials.hazardStripe);
    apE.position.set(1.8, 0.008, 0);
    g.add(apN, apS, apW, apE);

    // Heavy stepped transformer plinth + console body
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.16, 1.75), this.materials.concreteBarrier);
    plinth.position.y = 0.08;
    g.add(plinth);

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.32, 1.32), this.materials.darkSteel);
    base.position.y = 0.82;
    g.add(base);

    // Side cooling radiator fins
    const finGeo = new THREE.BoxGeometry(0.06, 0.92, 1.04);
    for (const sx of [-1.28, -1.36, 1.28, 1.36]) {
      const fin = new THREE.Mesh(finGeo, this.materials.rustMetal);
      fin.position.set(sx, 0.82, 0);
      g.add(fin);
    }

    // 3 High-voltage induction coils + ceramic insulator rings + overhead busbar conduits to ceiling
    const coilGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.95, 12);
    const ringGeo = new THREE.TorusGeometry(0.24, 0.032, 8, 14);
    const busGeo = new THREE.CylinderGeometry(0.055, 0.055, H - 2.35, 8);
    const coilMat = new THREE.MeshStandardMaterial({
      color: 0xf5c842,
      emissive: 0xd49b1a,
      emissiveIntensity: cell.powerUsed ? 0.08 : 1.45,
      roughness: 0.3,
      metalness: 0.6,
    });
    for (const ox of [-0.72, 0, 0.72]) {
      const coil = new THREE.Mesh(coilGeo, coilMat);
      coil.position.set(ox, 1.94, -0.14);
      g.add(coil);
      for (const ry of [1.66, 1.92, 2.18]) {
        const ring = new THREE.Mesh(ringGeo, this.materials.darkSteel);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(ox, ry, -0.14);
        g.add(ring);
      }
      const bus = new THREE.Mesh(busGeo, this.materials.copperPipe);
      bus.position.set(ox, 2.35 + (H - 2.35) * 0.5, -0.14);
      g.add(bus);
    }

    // Overhead collector busbar linking the 3 risers
    const crossBus = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.18), this.materials.darkSteel);
    crossBus.position.set(0, 3.1, -0.14);
    g.add(crossBus);

    // Front glowing charge console screen + telemetry gauge
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 0.46),
      cell.powerUsed ? this.searchedLedMat : this.materials.ledAmber
    );
    screen.position.set(0, 1.05, 0.67);
    g.add(screen);

    // Floor heavy power cable conduits radiating to flanking capacitor banks
    const cableGeo = new THREE.BoxGeometry(3.2, 0.06, 0.24);
    for (const sx of [-2.4, 2.4]) {
      const cab = new THREE.Mesh(cableGeo, this.materials.darkSteel);
      cab.position.set(sx, 0.03, 0);
      g.add(cab);
    }

    // Flanking HV capacitor / switchgear cabinets linked via overhead copper busbars + searchable power_rack in lineup
    const overheadBus = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 8.2, 8), this.materials.copperPipe);
    overheadBus.rotation.z = Math.PI / 2;
    overheadBus.position.set(0, 2.78, 0);
    g.add(overheadBus);

    for (const sx of [-4.1, 4.1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.35, 0.92), this.materials.darkSteel);
      cap.position.set(sx, 1.175, 0);
      g.add(cap);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 2.08), this.materials.serverRack);
      face.position.set(sx, 1.2, 0.466);
      g.add(face);
      const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.45, 10), this.materials.copperPipe);
      topCap.position.set(sx, 2.55, 0);
      g.add(topCap);
      this._addRoomCollider(cell.r, cell.c, cx + sx, cz, 1.35, 1.0);
    }

    parent.add(g);
    this._addRoomCollider(cell.r, cell.c, cx, cz, 2.85, 1.65);
    // Integrated searchable auxiliary breaker rack right beside the East switchgear cabinet
    this._spawnLabProp('power_rack', cx + 4.1, cz + 1.35, 0, cell, true, parent);

    this.searchableProps.push({
      id: `POWER_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'power_charger',
      action: 'power_charge',
      label: '配电充能台',
      x: cx,
      z: cz,
      searched: Boolean(cell.powerUsed),
      ledMesh: screen,
      coilMat,
    });
  }

  _buildSterilizeChamber(cx, cz, cell, parent) {
    const H = CONFIG.ROOM_HEIGHT;
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;

    // Cleanroom glowing floor perimeter strips
    const trimLen = S - T - 2.2;
    const stripGeo = new THREE.BoxGeometry(trimLen, 0.02, 0.16);
    const s1 = new THREE.Mesh(stripGeo, this.materials.ledCyan);
    s1.position.set(cx, 0.015, cz - 3.6);
    const s2 = new THREE.Mesh(stripGeo, this.materials.ledCyan);
    s2.position.set(cx, 0.015, cz + 3.6);
    parent.add(s1, s2);

    // Central recessed stainless-steel drainage grate platform (walkable!)
    const grateFrame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.03, 4.4), this.labSteelMat);
    grateFrame.position.set(cx, 0.015, cz);
    const gratePad = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 3.9), this.materials.ventGrate);
    gratePad.rotation.x = -Math.PI / 2;
    gratePad.position.set(cx, 0.034, cz);
    parent.add(grateFrame, gratePad);

    // Walk-through Industrial Stainless-Steel Decontamination Portal Arch (2 wide ribs)
    const archSpan = 4.2;
    const archH = 3.55;
    for (const az of [-1.45, 1.45]) {
      for (const ax of [-archSpan * 0.5, archSpan * 0.5]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, archH, 0.34), this.labSteelMat);
        post.position.set(cx + ax, archH * 0.5, cz + az);
        parent.add(post);
        // Vertical UV sterilizer light strip on inner post face
        const uvBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.5, 0.1), this.materials.ledCyan);
        uvBar.position.set(cx + ax + (ax < 0 ? 0.15 : -0.15), 1.65, cz + az);
        parent.add(uvBar);
        this._addRoomCollider(cell.r, cell.c, cx + ax, cz + az, 0.38, 0.42);
      }
      // Overhead arch header beam + glowing UV bar
      const header = new THREE.Mesh(new THREE.BoxGeometry(archSpan + 0.3, 0.32, 0.38), this.labSteelMat);
      header.position.set(cx, archH + 0.1, cz + az);
      const topUv = new THREE.Mesh(new THREE.BoxGeometry(archSpan - 0.5, 0.07, 0.12), this.materials.ledCyan);
      topUv.position.set(cx, archH - 0.07, cz + az);
      parent.add(header, topUv);
    }

    // Overhead mist sprayers + pressurized decontaminant tanks flanking corners
    const nozzleGeo = new THREE.CylinderGeometry(0.18, 0.32, 0.38, 12);
    for (const ox of [-3.2, 3.2]) {
      for (const oz of [-3.2, 3.2]) {
        const nz = new THREE.Mesh(nozzleGeo, this.labSteelMat);
        nz.position.set(cx + ox, H - 0.22, cz + oz);
        parent.add(nz);
      }
    }

    // Twin pressurized cyan decontaminant chemical tanks plumbed DIRECTLY into the sides of the decontamination arch!
    for (const sx of [-3.25, 3.25]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.2, 14), this.medWhiteMat);
      tank.position.set(cx + sx, 1.1, cz);
      const sightGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.48, 14), this.materials.ledCyan);
      sightGlass.position.set(cx + sx, 1.25, cz);
      const pipeUp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, H - 2.2, 8), this.labSteelMat);
      pipeUp.position.set(cx + sx, 2.2 + (H - 2.2) * 0.5, cz);
      // Horizontal feed pipe visibly linking tank into the decontamination archway header
      const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.15, 8), this.materials.copperPipe);
      feed.rotation.z = Math.PI / 2;
      feed.position.set(cx + (sx < 0 ? sx + 0.58 : sx - 0.58), 2.1, cz);
      parent.add(tank, sightGlass, pipeUp, feed);
      this._addRoomCollider(cell.r, cell.c, cx + sx, cz, 0.92, 0.92);
    }

    // Clinical first-aid cabinet positioned neatly beside the decontamination bay
    this._spawnLabProp('med_cabinet', cx + 4.35, cz - 1.5, -Math.PI / 2, cell, true, parent);
  }

  _buildVaultSafe(cx, cz, cell, wallDir, parent) {
    const wt = this._getWallTransform(cx, cz, wallDir, 0.42);
    const g = new THREE.Group();
    g.position.set(wt.x, 0, wt.z);
    g.rotation.y = wt.ry;

    // Massive armored bank-vault bulkhead outer frame (hollowed front recess!)
    const frameBack = new THREE.Mesh(new THREE.BoxGeometry(3.5, 3.65, 0.24), this.materials.darkSteel);
    frameBack.position.set(0, 1.825, -0.27);
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.65, 0.78), this.materials.darkSteel);
    frameL.position.set(-1.525, 1.825, 0);
    const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.65, 0.78), this.materials.darkSteel);
    frameR.position.set(1.525, 1.825, 0);
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.52, 0.78), this.materials.darkSteel);
    frameTop.position.set(0, 3.39, 0);
    const frameBot = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.16, 0.78), this.materials.darkSteel);
    frameBot.position.set(0, 0.08, 0);
    g.add(frameBack, frameL, frameR, frameTop, frameBot);

    // Recessed illuminated vault interior (revealed when the hinged door swings open!)
    const innerLight = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.12), this.materials.ledAmber);
    innerLight.position.set(0, 3.04, 0.05);
    const innerShelf1 = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.08, 0.42), this.labSteelMat);
    innerShelf1.position.set(0, 1.15, 0.02);
    const innerShelf2 = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.08, 0.42), this.labSteelMat);
    innerShelf2.position.set(0, 2.05, 0.02);
    const goldCase1 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.34), this.materials.crate);
    goldCase1.position.set(-0.55, 1.4, 0.05);
    const goldCase2 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.36, 0.32), this.materials.hazardDrum);
    goldCase2.position.set(0.52, 2.28, 0.05);
    g.add(innerLight, innerShelf1, innerShelf2, goldCase1, goldCase2);

    // Properly side-hinged Vault Door Pivot (hinged on left edge x = -1.325, z = 0.36)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-1.325, 1.64, 0.36);
    if (cell.vaultOpened) {
      doorPivot.rotation.y = -1.46;
    }

    // Heavy twin cylindrical hinge knuckles on left jamb
    for (const hy of [-0.95, 0.95]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.34, 10), this.materials.rustMetal);
      hinge.position.set(0, hy, 0.04);
      doorPivot.add(hinge);
    }

    const doorPlate = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.98, 0.22), this.labSteelMat);
    doorPlate.position.set(1.325, 0, 0);
    doorPivot.add(doorPlate);

    // Recessed inner bevel panel on door front
    const bevel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.52, 0.05), this.materials.darkSteel);
    bevel.position.set(1.325, 0, 0.11);
    doorPivot.add(bevel);

    // 4 heavy horizontal locking pistons on right/left edges of the door
    const boltGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.45, 8);
    for (const by of [-0.85, -0.28, 0.28, 0.85]) {
      for (const bx of [0.16, 2.49]) {
        const bolt = new THREE.Mesh(boltGeo, this.materials.doorFrame);
        bolt.rotation.z = Math.PI / 2;
        bolt.position.set(bx, by, 0.12);
        doorPivot.add(bolt);
      }
    }

    // Heavy circular spoked steel dial wheel attached to the door (moves with door!)
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(1.325, -0.02, 0.22);
    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.06, 10, 20),
      this.materials.doorFrame
    );
    wheelGroup.add(wheel);
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.05), this.materials.doorFrame);
      spoke.rotation.z = (s * Math.PI) / 3;
      wheelGroup.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), this.materials.rustMetal);
    hub.rotation.x = Math.PI / 2;
    wheelGroup.add(hub);
    doorPivot.add(wheelGroup);

    g.add(doorPivot);

    const ledMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.12, 0.08),
      cell.vaultOpened ? this.searchedLedMat : this.materials.ledAmber
    );
    ledMesh.position.set(0, 3.42, 0.42);
    g.add(ledMesh);

    // Hazard floor apron & 2 heavy steel security bollards flanking vault entrance
    const apron = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.018, 1.8), this.materials.hazardStripe);
    apron.position.set(0, 0.009, 1.25);
    g.add(apron);

    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.96, 10);
    for (const bx of [-2.15, 2.15]) {
      const bol = new THREE.Mesh(bollardGeo, this.materials.darkSteel);
      bol.position.set(bx, 0.48, 1.65);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.14, 10), this.materials.ledAmber);
      cap.position.set(bx, 0.88, 1.65);
      g.add(bol, cap);
    }

    // Flanking interactive armored safe-deposit locker banks on the same wall
    const cosR = Math.cos(wt.ry);
    const sinR = Math.sin(wt.ry);
    for (const lx of [-3.35, 3.35]) {
      const locker = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.65, 0.65), this.materials.darkSteel);
      locker.position.set(lx, 1.325, 0.02);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 2.35), this.materials.serverRack);
      face.position.set(lx, 1.325, 0.352);
      const lLed = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.05), this.materials.ledAmber);
      lLed.position.set(lx, 2.52, 0.35);
      g.add(locker, face, lLed);
      const wx = wt.x + lx * cosR + 0.65 * sinR;
      const wz = wt.z - lx * sinR + 0.65 * cosR;
      this.searchableProps.push({
        id: `VAULT_LOCKER_${cell.r}_${cell.c}_${lx < 0 ? 'L' : 'R'}`,
        r: cell.r,
        c: cell.c,
        kind: 'vault_locker',
        action: 'search',
        label: '装甲保管箱',
        x: wx,
        z: wz,
        searched: false,
        ledMesh: lLed,
      });
    }

    parent.add(g);
    const isX = wallDir === 'N' || wallDir === 'S';
    this._addRoomCollider(cell.r, cell.c, wt.x, wt.z, isX ? 8.2 : 1.05, isX ? 1.05 : 8.2);

    // Manifest inspection cart parked right next to the vault apron
    const cartX = wt.x + 3.4 * cosR + 2.2 * sinR;
    const cartZ = wt.z - 3.4 * sinR + 2.2 * cosR;
    this._spawnLabProp('inst_cart', cartX, cartZ, wt.ry - 0.35, cell, true, parent);

    this.searchableProps.push({
      id: `VAULT_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'vault_safe',
      action: 'vault_open',
      label: '重型保险箱',
      x: wt.x + wt.nx * 0.9,
      z: wt.z + wt.nz * 0.9,
      searched: Boolean(cell.vaultOpened),
      ledMesh,
      vaultDoorPivot: doorPivot,
      vaultWheel: wheelGroup,
    });
  }

  _buildToyRoom(cx, cz, cell, wallDir, rng, parent) {
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const H = CONFIG.ROOM_HEIGHT;

    // 1. Colorful interlocking foam floor mat
    const matSize = S - T - 0.6;
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(matSize, matSize), this.foamFloorMat);
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(cx, 0.014, cz);
    parent.add(foam);

    // 2. Anchor the ENTIRE playroom layout to the Graffiti Mural focal wall!
    const wt = this._getWallTransform(cx, cz, wallDir, 0.04);
    const cosR = Math.cos(wt.ry);
    const sinR = Math.sin(wt.ry);
    const toWorld = (lx, lz) => ({
      x: wt.x + lx * cosR + lz * sinR,
      z: wt.z - lx * sinR + lz * cosR,
    });

    const roomG = new THREE.Group();
    roomG.position.set(wt.x, 0, wt.z);
    roomG.rotation.y = wt.ry;

    const mural = new THREE.Mesh(new THREE.PlaneGeometry(S - 2.6, 3.8), this.graffitiWallMat);
    mural.position.set(0, 2.35, 0.02);
    roomG.add(mural);

    // Shared muted-pastel abandoned toy materials (room-light clamped)
    const toyColors = [0xc95555, 0x4c8ec2, 0xd4ad42, 0x56a874, 0x9b66b8];
    const toyMats = toyColors.map((hex) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72, metalness: 0.06 });
      this._applyRoomLightClamping(m);
      return m;
    });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xa68356, roughness: 0.8, metalness: 0.05 });
    this._applyRoomLightClamping(woodMat);

    // 3. Overhead colorful triangular pennant bunting strings draped across the play area
    const pennantGeo = new THREE.ConeGeometry(0.16, 0.34, 3);
    pennantGeo.rotateX(Math.PI);
    for (const diag of [-1, 1]) {
      for (let i = -5; i <= 5; i++) {
        const t = i / 5;
        const px = cx + t * 5.2;
        const pz = cz + diag * t * 5.2;
        const sag = (1 - t * t) * 0.55;
        const flag = new THREE.Mesh(pennantGeo, toyMats[(i + 10) % toyMats.length]);
        flag.position.set(px, H - 0.85 - sag, pz);
        flag.rotation.y = diag > 0 ? Math.PI / 4 : -Math.PI / 4;
        parent.add(flag);
      }
    }

    // 4. COHESIVE PLAY STRUCTURE (Left of Mural):
    //    Climbing Playhouse & Yellow Slide positioned against the mural wall, feeding DIRECTLY into the Colorful Ball Pit!
    const playStruct = new THREE.Group();
    playStruct.position.set(-2.9, 0, 1.55);
    const plat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 1.5), woodMat);
    plat.position.set(0, 1.25, 0);
    playStruct.add(plat);
    for (const px of [-0.68, 0.68]) {
      for (const pz of [-0.68, 0.68]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.35, 0.11), toyMats[1]);
        post.position.set(px, 1.175, pz);
        playStruct.add(post);
      }
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.22, 0.72, 4), toyMats[0]);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 2.68, 0);
    playStruct.add(roof);
    // Yellow slide chute angled forward directly into the ball pit at z = +2.8
    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 2.15), toyMats[2]);
    chute.position.set(0, 0.68, 1.48);
    chute.rotation.x = 0.54;
    playStruct.add(chute);
    for (const sx of [-0.49, 0.49]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 2.15), toyMats[3]);
      rail.position.set(sx, 0.78, 1.48);
      rail.rotation.x = 0.54;
      playStruct.add(rail);
    }

    // Ball Pit directly at the foot of the slide chute (connected as ONE unified play attraction!)
    const pitGroup = new THREE.Group();
    pitGroup.position.set(0, 0, 3.65);
    const pitWalls = [
      { x: 0, z: -1.35, w: 2.9, d: 0.24, mat: toyMats[0] },
      { x: 0, z: 1.35, w: 2.9, d: 0.24, mat: toyMats[1] },
      { x: -1.35, z: 0, w: 0.24, d: 2.5, mat: toyMats[2] },
      { x: 1.35, z: 0, w: 0.24, d: 2.5, mat: toyMats[3] },
    ];
    for (const pw of pitWalls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(pw.w, 0.56, pw.d), pw.mat);
      m.position.set(pw.x, 0.28, pw.z);
      pitGroup.add(m);
    }
    const ballGeo = new THREE.SphereGeometry(0.14, 8, 8);
    for (let b = 0; b < 32; b++) {
      const bx = (rng() - 0.5) * 2.25;
      const bz = (rng() - 0.5) * 2.25;
      const by = 0.14 + (b % 3) * 0.08;
      const sph = new THREE.Mesh(ballGeo, toyMats[b % toyMats.length]);
      sph.position.set(bx, by, bz);
      pitGroup.add(sph);
    }
    playStruct.add(pitGroup);
    roomG.add(playStruct);

    const slideW = toWorld(-2.9, 2.0);
    this._addRoomCollider(cell.r, cell.c, slideW.x, slideW.z, 2.0, 2.6);
    const pitW = toWorld(-2.9, 5.2);
    this._addRoomCollider(cell.r, cell.c, pitW.x, pitW.z, 2.95, 2.95);
    this.searchableProps.push({
      id: `TOY_BALLPIT_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'toy_bin',
      action: 'toy_bin',
      label: '彩色波波球池',
      x: pitW.x,
      z: pitW.z,
      searched: false,
    });

    // 5. COHESIVE CRAFT & READING NOOK (Right of Mural):
    //    Low wooden-capped playpen divider + Toy Cubby Shelf against the mural + giant blocks + Round Kids' Table & Stools!
    const nookG = new THREE.Group();
    nookG.position.set(2.9, 0, 2.6);

    // Low L-shaped playpen partition wall defining the craft nook
    const divBack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.92, 3.6), toyMats[4]);
    divBack.position.set(-1.75, 0.46, 0.2);
    const divCap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 3.66), woodMat);
    divCap.position.set(-1.75, 0.95, 0.2);
    nookG.add(divBack, divCap);

    // Toy Cubby Shelf flush against the mural wall inside the nook
    const cubbyFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.32, 0.64), woodMat);
    cubbyFrame.position.set(0, 0.66, -1.85);
    nookG.add(cubbyFrame);
    for (let b = 0; b < 3; b++) {
      const bin = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.58), toyMats[b]);
      bin.position.set(-0.66 + b * 0.66, 0.34, -1.78);
      nookG.add(bin);
    }
    // Oversized stacked toy blocks tucked right beside the cubby
    const big1 = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.64, 0.64), toyMats[0]);
    big1.position.set(1.45, 0.32, -1.75);
    big1.rotation.y = 0.22;
    const big2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.58), toyMats[2]);
    big2.position.set(1.48, 0.93, -1.78);
    big2.rotation.y = -0.35;
    nookG.add(big1, big2);

    // Round Kids' Activity Table + 3 Colorful Stools centered inside the nook
    const tTop = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.09, 16), woodMat);
    tTop.position.set(0.15, 0.68, 0.65);
    const tLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 0.66, 10), toyMats[1]);
    tLeg.position.set(0.15, 0.33, 0.65);
    nookG.add(tTop, tLeg);
    for (let s = 0; s < 3; s++) {
      const ang = (s * Math.PI * 2) / 3 + 0.4;
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.42, 10), toyMats[(s + 2) % toyMats.length]);
      stool.position.set(0.15 + Math.cos(ang) * 1.15, 0.21, 0.65 + Math.sin(ang) * 1.15);
      nookG.add(stool);
    }
    for (let mb = 0; mb < 4; mb++) {
      const blk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), toyMats[mb]);
      blk.position.set(-0.12 + mb * 0.18, 0.8, 0.65 + (mb % 2 === 0 ? -0.14 : 0.16));
      blk.rotation.y = mb * 0.5;
      nookG.add(blk);
    }
    roomG.add(nookG);
    parent.add(roomG);

    const cubbyW = toWorld(2.9, 0.75);
    this._addRoomCollider(cell.r, cell.c, cubbyW.x, cubbyW.z, 2.4, 1.0);
    const tableW = toWorld(3.05, 3.25);
    this._addRoomCollider(cell.r, cell.c, tableW.x, tableW.z, 2.35, 2.35);
    this.searchableProps.push({
      id: `TOY_CUBBY_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'toy_bin',
      action: 'toy_bin',
      label: '玩具收纳架',
      x: cubbyW.x,
      z: cubbyW.z,
      searched: false,
    });

    // 6. Deliberate open foam play floor in the opposite half with 1-2 rubber decoy balls resting naturally
    const openBall1 = toWorld(-0.4, 8.8);
    this._spawnPickupBall(openBall1.x, openBall1.z, cell, parent);
    if (rng() < 0.45) {
      const openBall2 = toWorld(1.8, 9.6);
      this._spawnPickupBall(openBall2.x, openBall2.z, cell, parent);
    }
  }

  _ensureMonitoredRooms(excludeR = -1, excludeC = -1) {
    if (!this.layout.monitoredRooms) {
      this.layout.monitoredRooms = [];
    }
    const targetCount = CONFIG.CCTV_MONITOR_COUNT || 9;
    if (this.layout.monitoredRooms.length >= targetCount) {
      return this.layout.monitoredRooms;
    }
    const existing = new Set(this.layout.monitoredRooms.map((m) => `${m.r}_${m.c}`));
    const pool = [];
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        if (r === excludeR && c === excludeC) continue;
        if (existing.has(`${r}_${c}`)) continue;
        const cell = this.layout.cells[r][c];
        if (
          cell.archetype === 'ENTRY' ||
          cell.archetype === 'EXIT' ||
          cell.isFalseExit ||
          cell.archetype === 'CCTV'
        ) {
          continue;
        }
        pool.push(cell);
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    while (this.layout.monitoredRooms.length < targetCount && pool.length > 0) {
      const pick = pool.pop();
      pick.hasCctvCamera = true;
      const entry = {
        r: pick.r,
        c: pick.c,
        code: pick.code,
        camCorner: Math.floor(Math.random() * 4),
      };
      this.layout.monitoredRooms.push(entry);
      const grp = this.roomInteriorGroups[pick.r] && this.roomInteriorGroups[pick.r][pick.c];
      if (grp) {
        this._mountCctvCameraInRoom(pick, grp);
      }
    }
    return this.layout.monitoredRooms;
  }

  _getCctvCameraPose(r, c, camCorner = 0) {
    const S = CONFIG.ROOM_SIZE;
    const H = CONFIG.ROOM_HEIGHT;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;
    const off = S * 0.5 - 1.15;
    const sx = camCorner === 0 || camCorner === 2 ? -1 : 1;
    const sz = camCorner === 0 || camCorner === 1 ? -1 : 1;
    return {
      pos: new THREE.Vector3(cx + sx * off, H - 0.85, cz + sz * off),
      lookAt: new THREE.Vector3(cx, 1.35, cz),
    };
  }

  _mountCctvCameraInRoom(cell, parent) {
    const info = (this.layout.monitoredRooms || []).find(
      (m) => m.r === cell.r && m.c === cell.c
    );
    const corner = info ? info.camCorner : 0;
    const pose = this._getCctvCameraPose(cell.r, cell.c, corner);

    const camGroup = new THREE.Group();
    camGroup.position.copy(pose.pos);
    camGroup.lookAt(pose.lookAt);

    // Wall/ceiling steel bracket
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.32), this.materials.darkSteel);
    mount.position.set(0, 0.16, -0.18);
    camGroup.add(mount);

    // Cylindrical security camera housing
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.44), this.labSteelMat);
    camGroup.add(body);

    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.08, 0.12, 12),
      this.materials.darkSteel
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, -0.01, 0.24);
    camGroup.add(lens);

    // Glowing red REC indicator
    const recLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2b2b })
    );
    recLed.position.set(0.08, 0.05, 0.23);
    camGroup.add(recLed);

    parent.add(camGroup);
  }

  _buildCctvControlWall(cx, cz, cell, wallDir, parent) {
    const monitored = this._ensureMonitoredRooms(cell.r, cell.c);
    const wt = this._getWallTransform(cx, cz, wallDir, 0.52);

    const g = new THREE.Group();
    g.position.set(wt.x, 0, wt.z);
    g.rotation.y = wt.ry;

    // Lower operator control desk (wide console spanning the wall)
    const deskBase = new THREE.Mesh(
      new THREE.BoxGeometry(6.35, 0.94, 0.96),
      this.materials.darkSteel
    );
    deskBase.position.set(0, 0.47, 0.28);
    g.add(deskBase);

    const deskTop = new THREE.Mesh(
      new THREE.BoxGeometry(6.48, 0.08, 1.06),
      this.labDeskTopMat
    );
    deskTop.position.set(0, 0.98, 0.3);
    g.add(deskTop);

    // Angled keyboard & switch panel + joystick
    const kbPanel = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.06, 0.42),
      this.labSteelMat
    );
    kbPanel.position.set(0, 1.05, 0.46);
    kbPanel.rotation.x = 0.22;
    g.add(kbPanel);

    const statusLed = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.07, 0.06),
      this.materials.ledAmber
    );
    statusLed.position.set(0, 1.12, 0.24);
    g.add(statusLed);

    // Upper recessed 3x3 surveillance monitor wall frame
    const monitorWall = new THREE.Mesh(
      new THREE.BoxGeometry(6.45, 2.95, 0.32),
      this.materials.darkSteel
    );
    monitorWall.position.set(0, 2.52, -0.02);
    g.add(monitorWall);

    // Flanking NVR storage / telemetry server racks on left & right of monitor wall
    for (const rx of [-4.05, 4.05]) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.65, 0.88), this.materials.darkSteel);
      rack.position.set(rx, 1.325, 0.22);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 2.38), this.materials.serverRack);
      face.position.set(rx, 1.34, 0.668);
      g.add(rack, face);
    }

    // Offset security operator swivel chair + floor cable channel
    const chair = new THREE.Group();
    chair.position.set(-1.35, 0, 1.62);
    chair.rotation.y = 0.28;
    const cBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.08, 10), this.materials.darkSteel);
    cBase.position.y = 0.04;
    const cStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.44, 8), this.labSteelMat);
    cStem.position.y = 0.26;
    const cSeat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.09, 0.52), this.materials.doorFrame);
    cSeat.position.y = 0.5;
    const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.58, 0.08), this.materials.doorFrame);
    cBack.position.set(0, 0.82, 0.24);
    chair.add(cBase, cStem, cSeat, cBack);
    g.add(chair);

    const floorCable = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 3.4), this.materials.darkSteel);
    floorCable.position.set(0, 0.015, 2.2);
    g.add(floorCable);

    const screens = [];
    for (let i = 0; i < 9; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const sx = (col - 1) * 2.02;
      const sy = 3.42 - row * 0.9;

      // Monitor bezel
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(1.88, 0.84, 0.08),
        this.labSteelMat
      );
      bezel.position.set(sx, sy, 0.14);
      g.add(bezel);

      // Direct GPU WebGLRenderTarget for live 3D camera feed (zero GPU-CPU stall!)
      const rt = new THREE.WebGLRenderTarget(this._cctvW, this._cctvH);
      const liveMat = new THREE.MeshBasicMaterial({ map: rt.texture });
      const liveMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.74, 0.72), liveMat);
      liveMesh.position.set(sx, sy, 0.184);
      g.add(liveMesh);

      // Transparent HUD overlay (switches to opaque radiation static/花屏 if room is irradiated)
      const hudCanvas = document.createElement('canvas');
      hudCanvas.width = 256;
      hudCanvas.height = 160;
      const hudCtx = hudCanvas.getContext('2d');
      hudCtx.fillStyle = '#071216';
      hudCtx.fillRect(0, 0, 256, 160);
      hudCtx.fillStyle = '#59c4d4';
      hudCtx.font = 'bold 14px Consolas, monospace';
      hudCtx.fillText(`CAM-0${i + 1} // LINKING...`, 16, 84);

      const hudTex = new THREE.CanvasTexture(hudCanvas);
      hudTex.colorSpace = THREE.SRGBColorSpace;
      hudTex.minFilter = THREE.LinearFilter;
      hudTex.magFilter = THREE.LinearFilter;

      const hudMat = new THREE.MeshBasicMaterial({ map: hudTex, transparent: true });
      const hudMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.74, 0.72), hudMat);
      hudMesh.position.set(sx, sy, 0.192);
      g.add(hudMesh);

      screens.push({
        slotIdx: i,
        target: monitored[i] || null,
        rt,
        liveMesh,
        hudCanvas,
        hudCtx,
        hudTex,
        needsInitialCapture: true,
      });
    }

    parent.add(g);

    const isX = wallDir === 'N' || wallDir === 'S';
    this._addRoomCollider(
      cell.r,
      cell.c,
      wt.x + wt.nx * 0.25,
      wt.z + wt.nz * 0.25,
      isX ? 6.5 : 1.35,
      isX ? 1.35 : 6.5
    );

    this.cctvConsoles.push({
      r: cell.r,
      c: cell.c,
      screens,
      statusLed,
    });

    this.searchableProps.push({
      id: `CCTV_${cell.r}_${cell.c}`,
      r: cell.r,
      c: cell.c,
      kind: 'cctv_console',
      action: 'cctv_sync',
      label: '安保监控台',
      x: wt.x + wt.nx * 1.15,
      z: wt.z + wt.nz * 1.15,
      searched: false,
      repeatable: true,
      ledMesh: statusLed,
    });
  }

  _drawCctvStaticScreen(scr, code, elapsed) {
    const { hudCtx: ctx, hudCanvas: canvas, hudTex: texture, slotIdx } = scr;
    const W = canvas.width;
    const H = canvas.height;

    ctx.fillStyle = '#07120a';
    ctx.fillRect(0, 0, W, H);

    // Dense radiation static / snow blocks (花屏)
    for (let y = 0; y < H; y += 5) {
      const bandShift = Math.sin(elapsed * 20 + y * 0.22 + slotIdx) > 0.7;
      for (let x = 0; x < W; x += 8) {
        const v = Math.random();
        if (v < 0.24) {
          ctx.fillStyle = '#112116';
        } else if (v < 0.54) {
          ctx.fillStyle = bandShift ? '#5ae06a' : '#536658';
        } else if (v < 0.84) {
          ctx.fillStyle = bandShift ? '#b8ffc2' : '#aabcb0';
        } else {
          ctx.fillStyle = '#e8f5ec';
        }
        ctx.fillRect(x, y, 8, 5);
      }
    }

    // Horizontal glitch tear bars
    for (let b = 0; b < 3; b++) {
      const by = Math.floor(Math.random() * (H - 12));
      const bh = 3 + Math.floor(Math.random() * 8);
      ctx.fillStyle = Math.random() < 0.55 ? 'rgba(123, 224, 74, 0.48)' : 'rgba(255, 255, 255, 0.45)';
      ctx.fillRect(0, by, W, bh);
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillRect(6, 6, 152, 22);
    ctx.fillStyle = '#7be04a';
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.fillText(`CAM-0${slotIdx + 1} // ${code}`, 12, 21);

    ctx.fillStyle = 'rgba(12, 22, 10, 0.88)';
    ctx.fillRect(22, H * 0.5 - 22, W - 44, 44);
    ctx.strokeStyle = '#7be04a';
    ctx.lineWidth = 2;
    ctx.strokeRect(22, H * 0.5 - 22, W - 44, 44);
    ctx.fillStyle = '#a8ff70';
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RAD SIGNAL CORRUPTED', W * 0.5, H * 0.5 - 3);
    ctx.font = '11px Consolas, monospace';
    ctx.fillStyle = '#daf5cc';
    ctx.fillText('HIGH RADIATION INTERFERENCE', W * 0.5, H * 0.5 + 14);
    ctx.textAlign = 'left';

    texture.needsUpdate = true;
  }

  _captureCctvLiveScreen(scr, target, targetCell, renderer, elapsed) {
    const { hudCtx: ctx, hudCanvas: canvas, hudTex: texture, slotIdx, rt } = scr;
    const W = canvas.width;
    const H = canvas.height;
    const S = CONFIG.ROOM_SIZE;
    const r = target.r;
    const c = target.c;

    // Save main uniforms & lightPool[0] (reusing existing PointLight avoids shader recompile!)
    const prevPortal = this.lightClipUniforms.uDoorPortal.value.clone();
    const prevInvView = this.lightClipUniforms.uInvViewMatrix.value.clone();
    const lp0 = this.lightPool[0];
    const lp1 = this.lightPool[1];
    const prevPos0 = lp0 ? lp0.position.clone() : null;
    const prevCol0 = lp0 ? lp0.color.getHex() : 0xffffff;
    const prevInt0 = lp0 ? lp0.intensity : 0;
    const prevInt1 = lp1 ? lp1.intensity : 0;

    if (lp1) lp1.intensity = 0;

    // Position CCTV camera & repurposed ceiling light inside target room
    const pose = this._getCctvCameraPose(r, c, target.camCorner || 0);
    this._cctvCam.position.copy(pose.pos);
    this._cctvCam.lookAt(pose.lookAt);
    this._cctvCam.updateMatrixWorld(true);

    const arch = ROOM_ARCHETYPES[targetCell.archetype] || ROOM_ARCHETYPES.BUNKER;
    if (lp0) {
      lp0.color.setHex(arch.lightColor || 0xdca468);
      lp0.intensity = Math.max(48, (arch.lightIntensity || 34) * 1.45);
      lp0.position.set((c + 0.5) * S, CONFIG.ROOM_HEIGHT - 0.55, (r + 0.5) * S);
    }

    this.lightClipUniforms.uDoorPortal.value.set(0, 0, 0, 0);
    this.lightClipUniforms.uInvViewMatrix.value.copy(this._cctvCam.matrixWorld);

    // Temporarily unhide the monitored room if culled by room portal culling
    const wasTargetVisible = this._isRoomVisible(r, c);
    if (!wasTargetVisible) {
      this._setRoomVisible(r, c, true);
    }

    // Pure GPU render directly into screen's RenderTarget (zero readPixels stall!)
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(this.scene, this._cctvCam);
    renderer.setRenderTarget(prevTarget);

    if (!wasTargetVisible) {
      this._setRoomVisible(r, c, false);
    }

    // Restore main lighting & uniforms immediately
    this.lightClipUniforms.uDoorPortal.value.copy(prevPortal);
    this.lightClipUniforms.uInvViewMatrix.value.copy(prevInvView);
    if (lp0 && prevPos0) {
      lp0.position.copy(prevPos0);
      lp0.color.setHex(prevCol0);
      lp0.intensity = prevInt0;
    }
    if (lp1) lp1.intensity = prevInt1;

    // Draw crisp transparent surveillance HUD overlay over the live GPU texture
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(18, 52, 58, 0.14)';
    ctx.fillRect(0, 0, W, H);

    // Subtle CRT scanlines
    ctx.fillStyle = 'rgba(0, 10, 12, 0.24)';
    for (let y = 0; y < H; y += 4) {
      ctx.fillRect(0, y, W, 1);
    }

    // Corner viewfinder brackets
    ctx.strokeStyle = 'rgba(89, 196, 212, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(6, 18); ctx.lineTo(6, 6); ctx.lineTo(18, 6);
    ctx.moveTo(W - 18, 6); ctx.lineTo(W - 6, 6); ctx.lineTo(W - 6, 18);
    ctx.moveTo(6, H - 18); ctx.lineTo(6, H - 6); ctx.lineTo(18, H - 6);
    ctx.moveTo(W - 18, H - 6); ctx.lineTo(W - 6, H - 6); ctx.lineTo(W - 6, H - 18);
    ctx.stroke();

    // Top-left label
    ctx.fillStyle = 'rgba(8, 12, 14, 0.72)';
    ctx.fillRect(10, 10, 146, 20);
    ctx.fillStyle = '#7de3f2';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(`CAM-0${slotIdx + 1} // ${target.code}`, 15, 24);

    // Blinking REC dot
    if (Math.floor(elapsed * 2) % 2 === 0) {
      ctx.fillStyle = '#e04a3a';
      ctx.beginPath();
      ctx.arc(W - 44, 19, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#e2f0f2';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillText('REC', W - 35, 23);

    // Bottom status bar
    ctx.fillStyle = 'rgba(8, 12, 14, 0.72)';
    ctx.fillRect(10, H - 26, W - 20, 18);
    ctx.fillStyle = '#7be09e';
    ctx.font = '11px Consolas, monospace';
    ctx.fillText(`${targetCell.archetype} · SIGNAL CLEAR`, 16, H - 13);

    scr.needsInitialCapture = false;
    texture.needsUpdate = true;
  }

  updateCctvMonitors(dt, elapsed, renderer, playerRoom) {
    if (!renderer || this.cctvConsoles.length === 0) return;

    const visibleConsoles = this.cctvConsoles.filter((cc) => {
      if (cc.r === playerRoom.r && cc.c === playerRoom.c) return true;
      if (
        this.activeDoor &&
        this.activeDoor.openAmount > 0.12 &&
        ((this.activeDoor.rA === cc.r && this.activeDoor.cA === cc.c && this.activeDoor.rB === playerRoom.r && this.activeDoor.cB === playerRoom.c) ||
          (this.activeDoor.rB === cc.r && this.activeDoor.cB === cc.c && this.activeDoor.rA === playerRoom.r && this.activeDoor.cA === playerRoom.c))
      ) {
        return true;
      }
      return false;
    });
    if (visibleConsoles.length === 0) return;

    this._cctvStaticTimer += dt;
    const doStaticTick = this._cctvStaticTimer >= 0.06;
    if (doStaticTick) this._cctvStaticTimer = 0;

    this._cctvRefreshTimer += dt;
    const doLiveTick = this._cctvRefreshTimer >= 0.14;
    if (doLiveTick) this._cctvRefreshTimer = 0;

    const monitored = this.layout.monitoredRooms || [];

    for (const cc of visibleConsoles) {
      let capturedOneThisFrame = false;
      for (let i = 0; i < cc.screens.length; i++) {
        const scr = cc.screens[i];
        const target = monitored[i] || scr.target;
        if (!target) continue;
        scr.target = target;
        const targetCell = this.layout.cells[target.r] && this.layout.cells[target.r][target.c];
        if (!targetCell) continue;

        if (targetCell.hasRadiationSource) {
          if (doStaticTick || scr.needsInitialCapture) {
            scr.needsInitialCapture = false;
            this._drawCctvStaticScreen(scr, target.code, elapsed);
          }
        } else if (scr.needsInitialCapture && !capturedOneThisFrame) {
          this._captureCctvLiveScreen(scr, target, targetCell, renderer, elapsed);
          capturedOneThisFrame = true;
        }
      }

      if (doLiveTick && !capturedOneThisFrame && cc.screens.length > 0) {
        // Round-robin refresh 1 non-radiation live camera feed
        for (let tries = 0; tries < cc.screens.length; tries++) {
          const idx = this._cctvRefreshIdx % cc.screens.length;
          this._cctvRefreshIdx++;
          const scr = cc.screens[idx];
          const target = monitored[idx] || scr.target;
          if (!target) continue;
          const targetCell = this.layout.cells[target.r] && this.layout.cells[target.r][target.c];
          if (targetCell && !targetCell.hasRadiationSource) {
            this._captureCctvLiveScreen(scr, target, targetCell, renderer, elapsed);
            break;
          }
        }
      }
    }
  }

  _spawnPickupBall(x, z, cell, parent) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), this.ballMat);
    mesh.position.set(x, 0.16, z);
    parent.add(mesh);

    this.searchableProps.push({
      id: `BALL_${cell.r}_${cell.c}_${this.searchableProps.length}`,
      r: cell.r,
      c: cell.c,
      kind: 'pickup_ball',
      action: 'pickup_ball',
      label: '橡胶小球',
      x,
      z,
      searched: false,
      removeMesh: mesh,
      removeParent: parent,
    });
  }

  _spawnWallCrowbarBox(cx, cz, cell, wallDir, parent, lateralOffset = 0) {
    const wt = this._getWallTransform(cx, cz, wallDir, 0.14, lateralOffset);
    const g = new THREE.Group();
    g.position.set(wt.x, 1.55, wt.z);
    g.rotation.y = wt.ry;

    // Recessed red fire-box cabinet (thin rear plate + 4 perimeter frame walls + glass front)
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.06, 0.04), this.medCrossMat);
    back.position.set(0, 0, -0.09);
    g.add(back);

    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.06, 0.2), this.medCrossMat);
    sideL.position.set(-0.325, 0, 0);
    const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.06, 0.2), this.medCrossMat);
    sideR.position.set(0.325, 0, 0);
    const topF = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.2), this.medCrossMat);
    topF.position.set(0, 0.505, 0);
    const botF = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.2), this.medCrossMat);
    botF.position.set(0, -0.505, 0);
    g.add(sideL, sideR, topF, botF);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.96, 0.02), this.fireBoxGlassMat);
    glass.position.set(0, 0, 0.1);
    g.add(glass);

    // Visible red crowbar hanging cleanly inside the recessed cavity
    const barGroup = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.74, 8), this.crowbarRedMat);
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.032), this.labSteelMat);
    hook.position.set(0.055, 0.37, 0);
    hook.rotation.z = -0.65;
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.026), this.labSteelMat);
    tip.position.set(-0.02, -0.37, 0);
    tip.rotation.z = 0.25;
    barGroup.add(shaft, hook, tip);
    barGroup.position.set(0, 0, 0.01);
    barGroup.rotation.z = 0.22;
    g.add(barGroup);

    const ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.04), this.materials.ledAmber);
    ledMesh.position.set(0, 0.56, 0.08);
    g.add(ledMesh);

    parent.add(g);

    this.searchableProps.push({
      id: `WALL_CROWBAR_${cell.r}_${cell.c}_${this.searchableProps.length}`,
      r: cell.r,
      c: cell.c,
      kind: 'wall_crowbar',
      action: 'pickup_crowbar',
      label: '透明消防箱（撬棍）',
      x: wt.x + wt.nx * 0.55,
      z: wt.z + wt.nz * 0.55,
      searched: false,
      ledMesh,
      removeMesh: barGroup,
      removeParent: g,
    });
  }

  _spawnWallHazmatSuit(cx, cz, cell, wallDir, parent, lateralOffset = 0) {
    const wt = this._getWallTransform(cx, cz, wallDir, 0.18, lateralOffset);
    const g = new THREE.Group();
    g.position.set(wt.x, 1.24, wt.z);
    g.rotation.y = wt.ry;

    // Open industrial wall-mounted hazmat rack (recessed backplate + side guard rails + hanger bar)
    const backplate = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.22, 0.05), this.materials.darkSteel);
    backplate.position.set(0, 0, -0.14);
    g.add(backplate);

    // Top yellow-amber hazard canopy & bottom drip tray
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.1, 0.34), this.materials.darkSteel);
    canopy.position.set(0, 1.06, 0.01);
    const dripTray = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.36), this.materials.darkSteel);
    dripTray.position.set(0, -1.07, 0.02);
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.12, 0.28), this.labSteelMat);
    railL.position.set(-0.56, 0, -0.02);
    const railR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.12, 0.28), this.labSteelMat);
    railR.position.set(0.56, 0, -0.02);
    const hangerBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1.04, 10),
      this.labSteelMat
    );
    hangerBar.rotation.z = Math.PI / 2;
    hangerBar.position.set(0, 0.9, 0.05);
    const hookStem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8), this.labSteelMat);
    hookStem.position.set(0, 0.83, 0.05);
    g.add(canopy, dripTray, railL, railR, hangerBar, hookStem);

    // Detailed yellow hazmat suit hanging in FULL VIEW on the wall rack
    const suitGroup = new THREE.Group();
    suitGroup.position.set(0, 0, 0.05);

    const bootMat = new THREE.MeshStandardMaterial({ color: 0x1d1f21, roughness: 0.72, metalness: 0.15 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x2a261f, roughness: 0.6, metalness: 0.25 });

    // Hood + reflective dark visor + twin respirator canisters
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), this.suitYellowMat);
    hood.scale.set(0.95, 1.08, 0.95);
    hood.position.set(0, 0.64, 0.0);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.11), this.suitVisorMat);
    visor.position.set(0, 0.66, 0.14);
    const maskBridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.1), trimMat);
    maskBridge.position.set(0, 0.55, 0.16);
    const filterL = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.07, 10), trimMat);
    filterL.rotation.x = Math.PI / 2;
    filterL.position.set(-0.08, 0.54, 0.18);
    const filterR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.07, 10), trimMat);
    filterR.rotation.x = Math.PI / 2;
    filterR.position.set(0.08, 0.54, 0.18);

    // Shoulders & torso with front zipper & black waist belt
    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.22), this.suitYellowMat);
    shoulders.position.set(0, 0.42, 0);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.21), this.suitYellowMat);
    torso.position.set(0, 0.1, 0);
    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.58, 0.02), trimMat);
    zipper.position.set(0, 0.12, 0.11);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.23), bootMat);
    belt.position.set(0, -0.14, 0);
    const chestBadge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.02), this.materials.ledAmber);
    chestBadge.position.set(-0.12, 0.25, 0.11);

    // Hanging sleeves + chemical rubber gloves
    const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.62, 10), this.suitYellowMat);
    armL.position.set(-0.33, 0.1, 0);
    armL.rotation.z = -0.11;
    const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.62, 10), this.suitYellowMat);
    armR.position.set(0.33, 0.1, 0);
    armR.rotation.z = 0.11;
    const gloveL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.08), bootMat);
    gloveL.position.set(-0.37, -0.24, 0.01);
    const gloveR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.08), bootMat);
    gloveR.position.set(0.37, -0.24, 0.01);

    // Separated trouser legs + dark chemical boots
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.66, 10), this.suitYellowMat);
    legL.position.set(-0.13, -0.52, 0);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.66, 10), this.suitYellowMat);
    legR.position.set(0.13, -0.52, 0);
    const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.18, 0.24), bootMat);
    bootL.position.set(-0.13, -0.9, 0.05);
    const bootR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.18, 0.24), bootMat);
    bootR.position.set(0.13, -0.9, 0.05);

    suitGroup.add(
      hood, visor, maskBridge, filterL, filterR,
      shoulders, torso, zipper, belt, chestBadge,
      armL, armR, gloveL, gloveR,
      legL, legR, bootL, bootR
    );
    g.add(suitGroup);

    const ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.055, 0.04), this.materials.ledCyan);
    ledMesh.position.set(0, 1.06, 0.19);
    g.add(ledMesh);

    parent.add(g);

    this.searchableProps.push({
      id: `WALL_SUIT_${cell.r}_${cell.c}_${this.searchableProps.length}`,
      r: cell.r,
      c: cell.c,
      kind: 'wall_suit',
      action: 'pickup_suit',
      label: '墙挂防护服',
      x: wt.x + wt.nx * 0.68,
      z: wt.z + wt.nz * 0.68,
      searched: false,
      ledMesh,
      removeMesh: suitGroup,
      removeParent: g,
    });
  }

  _spawnMapFragment(x, z, cell, parent) {
    const g = new THREE.Group();
    g.position.set(x, 0.04, z);
    g.rotation.y = (cell.propSeed % 10) * 0.6;

    const sheet = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.03, 0.34),
      new THREE.MeshStandardMaterial({
        color: 0xe6d6ad,
        emissive: 0x5c4c24,
        emissiveIntensity: 0.65,
        roughness: 0.7,
      })
    );
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8), this.materials.ledCyan);
    beacon.position.set(0.16, 0.08, -0.1);
    g.add(sheet, beacon);
    parent.add(g);

    this.searchableProps.push({
      id: `FRAG_${cell.r}_${cell.c}_${this.searchableProps.length}`,
      r: cell.r,
      c: cell.c,
      kind: 'map_fragment',
      action: 'map_fragment',
      label: '残缺地图碎片',
      x,
      z,
      searched: false,
      removeMesh: g,
      removeParent: parent,
    });
  }

  _createTurretConeGeometry(segs = 24) {
    // 2 triangular fan sheets (slanted floor sweep + horizontal beam) -> segs * 6 vertices
    const positions = new Float32Array(segs * 6 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }

  _rayVsRoomColliders(ox, oz, dx, dz, r, c, maxDist, ignoreOriginInside = false, minStart = 0.05) {
    let best = maxDist;
    const colliders = this.roomColliders[r] && this.roomColliders[r][c];
    if (!colliders) return best;
    for (const box of colliders) {
      if (
        ignoreOriginInside &&
        ox >= box.minX - 0.15 &&
        ox <= box.maxX + 0.15 &&
        oz >= box.minZ - 0.15 &&
        oz <= box.maxZ + 0.15
      ) {
        continue;
      }
      let tMin = 0;
      let tMax = best;
      if (Math.abs(dx) < 1e-6) {
        if (ox < box.minX || ox > box.maxX) continue;
      } else {
        let tx1 = (box.minX - ox) / dx;
        let tx2 = (box.maxX - ox) / dx;
        if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
        tMin = Math.max(tMin, tx1);
        tMax = Math.min(tMax, tx2);
        if (tMin > tMax) continue;
      }
      if (Math.abs(dz) < 1e-6) {
        if (oz < box.minZ || oz > box.maxZ) continue;
      } else {
        let tz1 = (box.minZ - oz) / dz;
        let tz2 = (box.maxZ - oz) / dz;
        if (tz1 > tz2) [tz1, tz2] = [tz2, tz1];
        tMin = Math.max(tMin, tz1);
        tMax = Math.min(tMax, tz2);
        if (tMin > tMax) continue;
      }
      if (tMin >= minStart && tMin < best) {
        best = tMin;
      }
    }
    return best;
  }

  /**
   * 2D raycast from turret sensor against its room's inner concrete walls & interior AABB obstacles.
   * When an adjacent door is open, rays passing cleanly through the doorway opening continue into
   * the connected room and clip against that room's walls and interior obstacles.
   */
  _castTurretRay(t, worldAngle, maxRange, { forShooting = false } = {}) {
    const S = CONFIG.ROOM_SIZE;
    const T = CONFIG.WALL_THICKNESS;
    const pad = T * 0.5 + 0.05;
    const minX = t.c * S + pad;
    const maxX = (t.c + 1) * S - pad;
    const minZ = t.r * S + pad;
    const maxZ = (t.r + 1) * S - pad;

    const ox = t.x + Math.sin(t.yaw) * 0.35;
    const oz = t.z + Math.cos(t.yaw) * 0.35;
    const dx = Math.sin(worldAngle);
    const dz = Math.cos(worldAngle);

    let wallDist = maxRange;
    let hitWall = null;
    if (dx > 1e-5) {
      const tx = (maxX - ox) / dx;
      if (tx < wallDist) {
        wallDist = tx;
        hitWall = 'E';
      }
    } else if (dx < -1e-5) {
      const tx = (minX - ox) / dx;
      if (tx < wallDist) {
        wallDist = tx;
        hitWall = 'W';
      }
    }
    if (dz > 1e-5) {
      const tz = (maxZ - oz) / dz;
      if (tz < wallDist) {
        wallDist = tz;
        hitWall = 'S';
      }
    } else if (dz < -1e-5) {
      const tz = (minZ - oz) / dz;
      if (tz < wallDist) {
        wallDist = tz;
        hitWall = 'N';
      }
    }

    // Clip against interior obstacles in turret's own room (excluding turret's tripod base)
    const ownObsDist = this._rayVsRoomColliders(ox, oz, dx, dz, t.r, t.c, wallDist, true, 0.05);
    if (ownObsDist < wallDist) {
      return Math.max(0.05, ownObsDist);
    }

    // If the ray reached a room wall, check whether it passes through an open active doorway
    const d = this.activeDoor;
    if (hitWall && wallDist < maxRange && d) {
      const isA = d.rA === t.r && d.cA === t.c;
      const isB = d.rB === t.r && d.cB === t.c;
      if (isA || isB) {
        const nR = isA ? d.rB : d.rA;
        const nC = isA ? d.cB : d.cA;
        const doorWall = d.axis === 'X' ? (nR < t.r ? 'N' : 'S') : nC < t.c ? 'W' : 'E';
        const doorPassable = forShooting
          ? d.openAmount > 0.45 && (!d.hasGlassDoor || d.glassOpenAmount > 0.35)
          : d.openAmount > 0.15;

        if (doorPassable && hitWall === doorWall) {
          const halfOpen = Math.max(0.05, CONFIG.DOOR_WIDTH * 0.5 * d.openAmount - 0.06);
          let tExit = wallDist;
          let passesOpening = false;

          if (d.axis === 'X' && Math.abs(dz) > 1e-5) {
            const nZ = nR < t.r ? d.cz - pad : d.cz + pad;
            tExit = (nZ - oz) / dz;
            const tCheck = Math.min(tExit, maxRange);
            const xEntry = ox + dx * wallDist;
            const xCheck = ox + dx * tCheck;
            passesOpening =
              Math.abs(xEntry - d.cx) <= halfOpen && Math.abs(xCheck - d.cx) <= halfOpen;
          } else if (d.axis === 'Z' && Math.abs(dx) > 1e-5) {
            const nX = nC < t.c ? d.cx - pad : d.cx + pad;
            tExit = (nX - ox) / dx;
            const tCheck = Math.min(tExit, maxRange);
            const zEntry = oz + dz * wallDist;
            const zCheck = oz + dz * tCheck;
            passesOpening =
              Math.abs(zEntry - d.cz) <= halfOpen && Math.abs(zCheck - d.cz) <= halfOpen;
          }

          if (passesOpening) {
            if (tExit >= maxRange) {
              return Math.max(0.05, maxRange);
            }
            const nMinX = nC * S + pad;
            const nMaxX = (nC + 1) * S - pad;
            const nMinZ = nR * S + pad;
            const nMaxZ = (nR + 1) * S - pad;

            let nWallDist = maxRange;
            if (dx > 1e-5) nWallDist = Math.min(nWallDist, (nMaxX - ox) / dx);
            else if (dx < -1e-5) nWallDist = Math.min(nWallDist, (nMinX - ox) / dx);
            if (dz > 1e-5) nWallDist = Math.min(nWallDist, (nMaxZ - oz) / dz);
            else if (dz < -1e-5) nWallDist = Math.min(nWallDist, (nMinZ - oz) / dz);

            const nObsDist = this._rayVsRoomColliders(
              ox,
              oz,
              dx,
              dz,
              nR,
              nC,
              nWallDist,
              false,
              Math.max(0.05, tExit)
            );
            return Math.max(0.05, nObsDist);
          }
        }
      }
    }

    return Math.max(0.05, wallDist);
  }

  _updateTurretConeGeometry(t) {
    const segs = t.coneSegs || 24;
    const halfAngle = CONFIG.TURRET_CONE_HALF_ANGLE;
    const maxRange = CONFIG.TURRET_RANGE;
    const posAttr = t.coneMesh.geometry.attributes.position;
    const arr = posAttr.array;

    const rayDists = [];
    const localAngles = [];
    for (let i = 0; i <= segs; i++) {
      const localA = -halfAngle + (i / segs) * (halfAngle * 2);
      localAngles.push(localA);
      rayDists.push(this._castTurretRay(t, t.yaw + localA, maxRange));
    }

    let ptr = 0;
    for (let i = 0; i < segs; i++) {
      const a0 = localAngles[i];
      const a1 = localAngles[i + 1];
      const d0 = rayDists[i];
      const d1 = rayDists[i + 1];
      const x0 = Math.sin(a0) * d0;
      const z0 = Math.cos(a0) * d0;
      const x1 = Math.sin(a1) * d1;
      const z1 = Math.cos(a1) * d1;

      const yFloor0 = -0.95 * (d0 / maxRange);
      const yFloor1 = -0.95 * (d1 / maxRange);
      const yTop0 = -0.14 * (d0 / maxRange);
      const yTop1 = -0.14 * (d1 / maxRange);

      // Slanted floor sheet
      arr[ptr++] = 0; arr[ptr++] = 0; arr[ptr++] = 0;
      arr[ptr++] = x0; arr[ptr++] = yFloor0; arr[ptr++] = z0;
      arr[ptr++] = x1; arr[ptr++] = yFloor1; arr[ptr++] = z1;

      // Upper horizontal sheet
      arr[ptr++] = 0; arr[ptr++] = 0; arr[ptr++] = 0;
      arr[ptr++] = x0; arr[ptr++] = yTop0; arr[ptr++] = z0;
      arr[ptr++] = x1; arr[ptr++] = yTop1; arr[ptr++] = z1;
    }
    posAttr.needsUpdate = true;
  }

  _spawnTurret(type, x, z, cell, initialYaw, parent) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    // 1. Tactical Heavy Tripod Base (3 angled hydraulic stabilizer legs + foot pads + central pedestal)
    const hubRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.38, 0.24, 12),
      this.materials.darkSteel
    );
    hubRing.position.y = 0.64;
    g.add(hubRing);

    const centralCol = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 0.62, 10),
      this.materials.rustMetal
    );
    centralCol.position.y = 0.31;
    g.add(centralCol);

    const legGeo = new THREE.BoxGeometry(0.11, 0.88, 0.14);
    const pistonGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.68, 8);
    const footGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.08, 8);
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3 + Math.PI / 6;
      const legGroup = new THREE.Group();
      legGroup.rotation.y = ang;

      const strut = new THREE.Mesh(legGeo, this.materials.darkSteel);
      strut.position.set(0, 0.38, 0.36);
      strut.rotation.x = -0.54;
      const piston = new THREE.Mesh(pistonGeo, this.materials.copperPipe);
      piston.position.set(0, 0.44, 0.26);
      piston.rotation.x = -0.42;
      const foot = new THREE.Mesh(footGeo, this.labSteelMat);
      foot.position.set(0, 0.04, 0.56);
      const kneeGuard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.16), this.materials.hazardStripe);
      kneeGuard.position.set(0, 0.44, 0.33);
      kneeGuard.rotation.x = -0.54;
      legGroup.add(strut, piston, foot, kneeGuard);
      g.add(legGroup);
    }

    // Swivel neck + elevation collar
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.24, 0.24, 12),
      this.labSteelMat
    );
    neck.position.y = 0.88;
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.032, 8, 16),
      this.materials.darkSteel
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.98;
    g.add(neck, collar);

    // 2. Sculpted Rotating Armored Sentry Head (local +Z is forward)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.24, 0);
    headGroup.rotation.y = initialYaw;

    // Core receiver chassis
    const coreBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.72), this.materials.darkSteel);
    headGroup.add(coreBody);

    // Sloped armored upper cowl
    const upperCowl = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.58), this.labSteelMat);
    upperCowl.position.set(0, 0.2, -0.02);
    headGroup.add(upperCowl);

    // Twin angled armored side cheek shields
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.64), this.labSteelMat);
      cheek.position.set(side * 0.27, 0.01, 0.02);
      cheek.rotation.z = side * -0.14;
      headGroup.add(cheek);
    }

    // Rear counterweight power pack + glowing rear status bar
    const rearPack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.22), this.materials.rustMetal);
    rearPack.position.set(0, 0.02, -0.44);
    const rearLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.05, 0.04),
      type === 'sound' ? this.materials.ledAmber : this.materials.ledRed
    );
    rearLed.position.set(0, 0.08, -0.56);
    headGroup.add(rearPack, rearLed);

    // Side-mounted cylindrical ammo drum magazine
    const ammoDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.18, 12),
      this.materials.hazardDrum
    );
    ammoDrum.rotation.z = Math.PI / 2;
    ammoDrum.position.set(-0.34, -0.08, -0.06);
    headGroup.add(ammoDrum);

    // Type-distinct sensor silhouette:
    // - 'sound' turret: twin angled parabolic acoustic radar dishes on upper cheeks
    // - 'sweep' turret: armored overhead laser-targeting visor bar + antenna
    if (type === 'sound') {
      const dishGeo = new THREE.CylinderGeometry(0.16, 0.06, 0.08, 12);
      dishGeo.rotateX(Math.PI / 2);
      for (const side of [-1, 1]) {
        const dish = new THREE.Mesh(dishGeo, this.labSteelMat);
        dish.position.set(side * 0.32, 0.26, 0.08);
        dish.rotation.y = side * 0.22;
        const dishCore = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), this.materials.ledAmber);
        dishCore.position.set(side * 0.33, 0.26, 0.13);
        headGroup.add(dish, dishCore);
      }
    } else {
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.07, 0.22), this.materials.darkSteel);
      visor.position.set(0, 0.3, 0.18);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.36, 6), this.materials.rustMetal);
      ant.position.set(0.2, 0.42, -0.22);
      headGroup.add(visor, ant);
    }

    // Recessed circular optical targeting lens housing + glowing eye
    const lensRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.13, 0.12, 14),
      this.materials.darkSteel
    );
    lensRim.rotation.x = Math.PI / 2;
    lensRim.position.set(0, 0.1, 0.36);
    const eyeMat = new THREE.MeshBasicMaterial({ color: type === 'sound' ? 0xff9422 : 0xff2222 });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), eyeMat);
    eye.position.set(0, 0.1, 0.41);
    headGroup.add(lensRim, eye);

    // Twin heavy ribbed autocannon barrels + perforated muzzle brakes
    const barrelGeo = new THREE.CylinderGeometry(0.044, 0.052, 0.86, 10);
    barrelGeo.rotateX(Math.PI / 2);
    const brakeGeo = new THREE.CylinderGeometry(0.064, 0.056, 0.14, 10);
    brakeGeo.rotateX(Math.PI / 2);
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.32), this.materials.rustMetal);
    shroud.position.set(0, -0.06, 0.44);
    headGroup.add(shroud);
    for (const bx of [-0.12, 0.12]) {
      const brl = new THREE.Mesh(barrelGeo, this.materials.darkSteel);
      brl.position.set(bx, -0.06, 0.64);
      const brake = new THREE.Mesh(brakeGeo, this.labSteelMat);
      brake.position.set(bx, -0.06, 1.04);
      headGroup.add(brl, brake);
    }

    // Dynamic wall-clipped red fan/sector vision cone (48 rays for silky-smooth wall clipping)
    const coneSegs = 48;
    const coneGeo = this._createTurretConeGeometry(coneSegs);
    const coneMesh = new THREE.Mesh(coneGeo, this.turretConeMat);
    coneMesh.position.set(0, 0.08, 0.42);
    coneMesh.frustumCulled = false;
    headGroup.add(coneMesh);

    // Muzzle flash sphere
    const muzzleMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe488 })
    );
    muzzleMesh.position.set(0, -0.06, 1.16);
    muzzleMesh.visible = false;
    headGroup.add(muzzleMesh);

    g.add(headGroup);
    parent.add(g);
    this._addRoomCollider(cell.r, cell.c, x, z, 1.12, 1.12);

    const turret = {
      id: `TURRET_${cell.r}_${cell.c}_${this.turrets.length}`,
      r: cell.r,
      c: cell.c,
      type,
      x,
      z,
      yaw: initialYaw,
      targetYaw: initialYaw,
      hp: CONFIG.TURRET_HP,
      maxHp: CONFIG.TURRET_HP,
      alive: true,
      fireCooldown: 0.25,
      muzzleTimer: 0,
      group: g,
      headGroup,
      coneMesh,
      coneSegs,
      muzzleMesh,
      eyeMat,
    };
    this._updateTurretConeGeometry(turret);
    this.turrets.push(turret);
    return turret;
  }

  _spawnLabProp(kind, x, z, ry, cell, searchable, parent = this.root) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;

    let label = '实验设备';
    let colW = 1.6;
    let colD = 1.0;
    let ledMesh = null;
    let lidMesh = null;

    if (kind === 'lab_bench') {
      label = '实验工作台';
      colW = 2.0;
      colD = 1.1;
      // Stainless steel tabletop + 4 legs + lower shelf
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.92), this.labDeskTopMat);
      top.position.y = 0.92;
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.05, 0.82), this.labSteelMat);
      shelf.position.y = 0.34;
      g.add(top, shelf);

      const legGeo = new THREE.BoxGeometry(0.07, 0.92, 0.07);
      for (const lx of [-0.88, 0.88]) {
        for (const lz of [-0.38, 0.38]) {
          const leg = new THREE.Mesh(legGeo, this.labSteelMat);
          leg.position.set(lx, 0.46, lz);
          g.add(leg);
        }
      }

      // Desktop oscilloscope/monitor + specimen vials
      const monBody = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.38, 0.34), this.materials.darkSteel);
      monBody.position.set(-0.48, 1.15, -0.1);
      const monScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.24), this.screenGlowMat);
      monScreen.position.set(-0.48, 1.16, 0.075);
      g.add(monBody, monScreen);

      const vialGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.22, 8);
      for (let v = 0; v < 3; v++) {
        const vial = new THREE.Mesh(vialGeo, this.specimenMat);
        vial.position.set(0.28 + v * 0.14, 1.07, -0.08 + (v % 2) * 0.12);
        g.add(vial);
      }

      // Drawer/tray + status LED
      lidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.42), this.labSteelMat);
      lidMesh.position.set(0.42, 0.8, 0.18);
      g.add(lidMesh);

      if (searchable) {
        ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.04), this.materials.ledAmber);
        ledMesh.position.set(0.42, 0.97, 0.44);
        g.add(ledMesh);
      }
    } else if (kind === 'med_cabinet') {
      label = '医疗急救柜';
      colW = 1.25;
      colD = 0.76;
      // Heavy gunmetal outer frame + recessed clinical medical locker
      const outer = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.02, 0.62), this.materials.darkSteel);
      outer.position.y = 1.01;
      g.add(outer);

      const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.92, 0.06), this.medWhiteMat);
      upperPanel.position.set(0, 1.44, 0.3);
      g.add(upperPanel);

      // Red cross emblem on upper clinical door
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.03), this.medCrossMat);
      crossV.position.set(0, 1.44, 0.34);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.03), this.medCrossMat);
      crossH.position.set(0, 1.44, 0.34);
      g.add(crossV, crossH);

      // Lower steel supply drawer with handle
      lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.78, 0.06), this.labSteelMat);
      lidMesh.position.set(0, 0.54, 0.3);
      g.add(lidMesh);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.06), this.materials.darkSteel);
      handle.position.set(0, 0.72, 0.35);
      g.add(handle);

      if (searchable) {
        ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.05), this.materials.ledCyan);
        ledMesh.position.set(0, 1.94, 0.32);
        g.add(ledMesh);
      }
    } else if (kind === 'power_rack') {
      label = '实验室配电柜';
      colW = 1.25;
      colD = 0.85;
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.25, 0.74), this.materials.darkSteel);
      rack.position.y = 1.125;
      g.add(rack);

      // Vent panels + server blade strips
      for (let s = 0; s < 4; s++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.16, 0.04), this.labSteelMat);
        blade.position.set(0, 0.65 + s * 0.34, 0.38);
        g.add(blade);
      }

      lidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.32, 0.06), this.materials.rustMetal);
      lidMesh.position.set(0, 0.3, 0.38);
      g.add(lidMesh);

      if (searchable) {
        ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.05), this.materials.ledAmber);
        ledMesh.position.set(0, 2.08, 0.38);
        g.add(ledMesh);
      }
    } else {
      // inst_cart
      label = '仪器推车';
      colW = 1.2;
      colD = 0.8;
      const topTray = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.68), this.labSteelMat);
      topTray.position.y = 0.96;
      const midTray = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.05, 0.64), this.labSteelMat);
      midTray.position.y = 0.42;
      g.add(topTray, midTray);

      const postGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.96, 8);
      for (const lx of [-0.5, 0.5]) {
        for (const lz of [-0.3, 0.3]) {
          const p = new THREE.Mesh(postGeo, this.materials.darkSteel);
          p.position.set(lx, 0.48, lz);
          g.add(p);
        }
      }

      // Sealed yellow/dark sample case on top tray
      lidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.38), this.materials.doorFrame);
      lidMesh.position.set(0, 1.1, 0);
      g.add(lidMesh);

      if (searchable) {
        ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.04), this.materials.ledAmber);
        ledMesh.position.set(0, 1.22, 0.19);
        g.add(ledMesh);
      }
    }

    parent.add(g);
    const colSpan = Math.max(colW, colD) * 0.82;
    this._addRoomCollider(cell.r, cell.c, x, z, colSpan, colSpan);

    if (searchable) {
      this.searchableProps.push({
        id: `PROP_${cell.r}_${cell.c}_${this.searchableProps.length}`,
        r: cell.r,
        c: cell.c,
        kind,
        action: 'search',
        label,
        x,
        z,
        searched: false,
        ledMesh,
        lidMesh,
      });
    }
  }

  /**
   * Builds a collapsed decoy exit shaft in FALSE_EXIT rooms so players discover it is blocked.
   */
  _buildFalseExitShaft(cx, cz, rng, parent = this.root, r = 0, c = 0) {
    const H = CONFIG.ROOM_HEIGHT;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Shattered stair stub + heavy concrete rubble mound
    const stub = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.75, 1.8), this.materials.doorFrame);
    stub.position.set(0, 0.375, 0.9);
    g.add(stub);

    const rubbleGeo = new THREE.DodecahedronGeometry(0.75, 0);
    for (let i = 0; i < 9; i++) {
      const rock = new THREE.Mesh(rubbleGeo, this.materials.rubble);
      const sc = 0.65 + rng() * 0.95;
      rock.scale.set(sc * 1.35, sc * 0.8, sc);
      const ang = (i / 9) * Math.PI * 2 + rng() * 0.5;
      const dist = i < 3 ? rng() * 0.7 : 0.9 + rng() * 1.6;
      rock.position.set(Math.cos(ang) * dist, 0.45 * sc + (i < 3 ? 0.6 : 0), Math.sin(ang) * dist - 0.5);
      rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      g.add(rock);
    }

    // Broken bent steel girders hanging down from the collapsed ceiling hatch
    const beamGeo = new THREE.BoxGeometry(0.18, 2.8, 0.18);
    for (let i = 0; i < 3; i++) {
      const beam = new THREE.Mesh(beamGeo, this.materials.rustMetal);
      beam.position.set((i - 1) * 0.85, H - 1.35, -0.6 + (i % 2) * 0.4);
      beam.rotation.set(0.35 + rng() * 0.25, rng(), (i - 1) * 0.28);
      g.add(beam);
    }

    // Dim red warning beacon on rubble
    const warnBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.26, 10),
      this.materials.ledRed
    );
    warnBeacon.position.set(0, 0.88, 1.35);
    g.add(warnBeacon);

    parent.add(g);
    this._addRoomCollider(r, c, cx, cz, 3.2, 3.2);
  }

  /**
   * Adds or removes mild floor-level contamination visuals for doorway-spread rooms
   * (distinct from primary radiation sources' blinding ceiling rifts).
   */
  setRoomContaminatedVisual(r, c, enabled) {
    if (this.roomContamGroups[r]?.[c]) {
      this.root.remove(this.roomContamGroups[r][c]);
      this.roomContamGroups[r][c] = null;
    }
    const fixture = this.roomFixtures.find((f) => f.r === r && f.c === c);
    if (fixture) fixture.isContaminated = Boolean(enabled);
    if (!enabled) return;

    const S = CONFIG.ROOM_SIZE;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;
    const g = new THREE.Group();

    const hazeMat = new THREE.MeshBasicMaterial({
      color: 0x9ce04a,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0xa6e052,
      emissive: 0x6cb828,
      emissiveIntensity: 1.35,
      roughness: 0.35,
    });

    // Subtle glowing floor mist & corner vent seepage strips
    const mist = new THREE.Mesh(new THREE.RingGeometry(1.4, 5.2, 24), hazeMat);
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(cx, 0.03, cz);
    g.add(mist);

    const offsets = [
      [-5.6, -5.6],
      [5.6, -5.6],
      [-5.6, 5.6],
      [5.6, 5.6],
    ];
    const stripGeo = new THREE.BoxGeometry(1.6, 0.05, 0.16);
    for (const [ox, oz] of offsets) {
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(cx + ox, 0.035, cz + oz);
      strip.rotation.y = ox * oz > 0 ? Math.PI * 0.25 : -Math.PI * 0.25;
      g.add(strip);
    }

    if (this._cullingInitialized) {
      g.visible = this._isRoomVisible(r, c);
    }
    this.root.add(g);
    this.roomContamGroups[r][c] = g;
  }

  /**
   * Adds or removes positive-pressure cyan containment seal visuals when player
   * deploys a Decon Canister in a room, and triggers a crisp aerosol burst.
   */
  setRoomSealedVisual(r, c, enabled) {
    if (enabled) {
      this.setRoomContaminatedVisual(r, c, false);
    }
    if (this.roomSealGroups[r]?.[c]) {
      this.root.remove(this.roomSealGroups[r][c]);
      this.roomSealGroups[r][c] = null;
    }
    const fixture = this.roomFixtures.find((f) => f.r === r && f.c === c);
    if (fixture) fixture.isSealed = Boolean(enabled);
    if (!enabled) return;

    const S = CONFIG.ROOM_SIZE;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;
    const g = new THREE.Group();

    const sealMat = new THREE.MeshStandardMaterial({
      color: 0x59c4d4,
      emissive: 0x2ca2b8,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });
    const canisterMat = new THREE.MeshStandardMaterial({
      color: 0x263138,
      roughness: 0.45,
      metalness: 0.7,
    });

    // Deployed pressurized canister resting near room center + glowing cyan containment ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.32, 32),
      new THREE.MeshBasicMaterial({
        color: 0x59c4d4,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(cx, 0.025, cz);
    g.add(ring);

    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.36, 12), canisterMat);
    can.position.set(cx + 0.85, 0.18, cz + 0.85);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.08, 12), sealMat);
    band.position.set(cx + 0.85, 0.22, cz + 0.85);
    g.add(can, band);

    // Subtle cyan threshold seal bars at each doorway of this room
    const cell = this.layout.cells[r][c];
    const barGeo = new THREE.BoxGeometry(CONFIG.DOOR_WIDTH - 0.2, 0.04, 0.12);
    const half = S * 0.5 - CONFIG.WALL_THICKNESS * 0.5 - 0.25;
    if (cell.doors.N) {
      const b = new THREE.Mesh(barGeo, sealMat);
      b.position.set(cx, 0.02, cz - half);
      g.add(b);
    }
    if (cell.doors.S) {
      const b = new THREE.Mesh(barGeo, sealMat);
      b.position.set(cx, 0.02, cz + half);
      g.add(b);
    }
    if (cell.doors.W) {
      const b = new THREE.Mesh(barGeo, sealMat);
      b.rotation.y = Math.PI / 2;
      b.position.set(cx - half, 0.02, cz);
      g.add(b);
    }
    if (cell.doors.E) {
      const b = new THREE.Mesh(barGeo, sealMat);
      b.rotation.y = Math.PI / 2;
      b.position.set(cx + half, 0.02, cz);
      g.add(b);
    }

    if (this._cullingInitialized) {
      g.visible = this._isRoomVisible(r, c);
    }
    this.root.add(g);
    this.roomSealGroups[r][c] = g;
    this.spawnDeconBurst(cx, cz);
  }

  spawnDeconBurst(cx, cz) {
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 2.4 + Math.random() * 2.6;
      this._spawnSingleDoorParticle(
        'steam',
        cx + Math.cos(ang) * 0.4,
        0.9 + Math.random() * 0.7,
        cz + Math.sin(ang) * 0.4,
        Math.cos(ang) * spd,
        0.25 + Math.random() * 0.5,
        Math.sin(ang) * spd,
        0.75 + Math.random() * 0.4,
        0.55,
        2.1,
        0.48,
        2.4
      );
    }
  }

  getNearestSearchableProp(px, pz, maxDist = CONFIG.PROP_INTERACT_DIST) {
    let best = null;
    let bestDist = maxDist;
    for (const p of this.searchableProps) {
      if (p.searched) continue;
      const dist = Math.hypot(p.x - px, p.z - pz);
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    }
    return best;
  }

  markPropSearched(prop) {
    if (!prop || prop.searched) return;
    prop.searched = true;
    if (prop.ledMesh) {
      prop.ledMesh.material = this.searchedLedMat;
    }
    if (prop.coilMat) {
      prop.coilMat.emissiveIntensity = 0.08;
    }
    if (prop.removeMesh && prop.removeParent) {
      prop.removeParent.remove(prop.removeMesh);
    }
    if (prop.vaultDoorPivot) {
      this.animatedProps.push({
        type: 'vault_door',
        r: prop.r,
        c: prop.c,
        pivot: prop.vaultDoorPivot,
        wheel: prop.vaultWheel || null,
        progress: 0,
      });
    } else if (prop.valveWheel) {
      this.animatedProps.push({
        type: 'valve_spin',
        r: prop.r,
        c: prop.c,
        wheel: prop.valveWheel,
        progress: 0,
      });
    } else if (prop.lidMesh) {
      prop.lidMesh.position.z += 0.12;
      prop.lidMesh.rotation.x = 0.18;
    }
  }

  /**
   * Builds a giant jagged ceiling crack pouring radioactive green light shafts down into the room
   * (plus fallen concrete debris directly underneath).
   */
  _buildCeilingRadiationRift(cx, cz, rng) {
    const H = CONFIG.ROOM_HEIGHT;
    const rotY = rng() * Math.PI * 2;
    const c = Math.floor(cx / CONFIG.ROOM_SIZE);
    const r = Math.floor(cz / CONFIG.ROOM_SIZE);
    const riftGroup = new THREE.Group();

    // Massive glowing ceiling fissure decal
    const riftPlane = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 11.5), this.riftMat);
    riftPlane.rotation.x = Math.PI / 2;
    riftPlane.rotation.z = rotY;
    riftPlane.position.set(cx, H - 0.04, cz);
    riftGroup.add(riftPlane);

    // Volumetric translucent green light shaft pouring down from the ceiling fracture
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 5.4, H - 0.1, 16, 1, true),
      this.radBeamMat.clone()
    );
    beam.position.set(cx, H * 0.5, cz);
    riftGroup.add(beam);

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
      riftGroup.add(chunk);
    }

    if (this._cullingInitialized) {
      riftGroup.visible = this._isRoomVisible(r, c);
    }
    this.root.add(riftGroup);
    if (this.roomRiftGroups[r]) {
      this.roomRiftGroups[r][c] = riftGroup;
    }
    this.radRifts.push({ r, c, beam, phase: rng() * Math.PI * 2 });
  }

  _buildExitAirlock(cx, cz, cell, parent = this.root) {
    const H = CONFIG.ROOM_HEIGHT;

    // Orient the staircase so its bottom entrance faces the room's doorway
    let stairYaw = 0;
    if (cell.doors.N) stairYaw = Math.PI;
    else if (cell.doors.S) stairYaw = 0;
    else if (cell.doors.W) stairYaw = -Math.PI / 2;
    else if (cell.doors.E) stairYaw = Math.PI / 2;

    const exitGroup = new THREE.Group();
    exitGroup.position.set(cx, 0, cz);
    exitGroup.rotation.y = stairYaw;

    const stairW = 2.8;
    const stepCount = 14;
    const totalRun = 5.8;
    const totalRise = H - 0.18;
    const stepRise = totalRise / stepCount;
    const stepRun = totalRun / stepCount;
    const startZ = totalRun * 0.5; // Bottom step faces +Z (toward doorway)

    // 1. Concrete/steel stepped ascent + glowing green guide strips
    const stepGeo = new THREE.BoxGeometry(stairW, stepRise, stepRun + 0.06);
    const nosingGeo = new THREE.BoxGeometry(stairW - 0.12, 0.035, 0.055);
    const baseFillMat = this.materials.darkSteel;

    for (let i = 0; i < stepCount; i++) {
      const yTop = (i + 1) * stepRise;
      const zCenter = startZ - (i + 0.5) * stepRun;

      const tread = new THREE.Mesh(stepGeo, this.materials.exitDoor);
      tread.position.set(0, yTop - stepRise * 0.5, zCenter);
      exitGroup.add(tread);

      if (i > 0) {
        const underH = i * stepRise;
        const under = new THREE.Mesh(
          new THREE.BoxGeometry(stairW - 0.16, underH, stepRun),
          baseFillMat
        );
        under.position.set(0, underH * 0.5, zCenter);
        exitGroup.add(under);
      }

      if (i % 2 === 0 || i === stepCount - 1) {
        const nosing = new THREE.Mesh(nosingGeo, this.materials.ledGreen);
        nosing.position.set(0, yTop + 0.008, zCenter + stepRun * 0.5);
        exitGroup.add(nosing);
      }
    }

    // 2. Angled side stringers & industrial steel handrails
    const slopeLen = Math.hypot(totalRun, totalRise);
    const slopeAngle = Math.atan2(totalRise, totalRun);
    const stringerGeo = new THREE.BoxGeometry(0.14, 0.34, slopeLen + 0.25);
    const railGeo = new THREE.CylinderGeometry(0.036, 0.036, slopeLen + 0.3, 8);
    const postGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.02, 8);

    for (const side of [-1, 1]) {
      const sx = side * (stairW * 0.5 + 0.06);

      const stringer = new THREE.Mesh(stringerGeo, this.materials.doorFrame);
      stringer.position.set(sx, totalRise * 0.5, 0);
      stringer.rotation.x = slopeAngle;
      exitGroup.add(stringer);

      for (const railYOff of [0.98, 0.52]) {
        const rail = new THREE.Mesh(railGeo, this.materials.rustMetal);
        rail.position.set(sx, totalRise * 0.5 + railYOff, 0);
        rail.rotation.x = Math.PI / 2 + slopeAngle;
        exitGroup.add(rail);
      }

      const postStops = [0, 0.33, 0.66, 1.0];
      for (const t of postStops) {
        const post = new THREE.Mesh(postGeo, this.materials.darkSteel);
        post.position.set(sx, t * totalRise + 0.5, startZ - t * totalRun);
        exitGroup.add(post);
      }
    }

    // 3. Overhead glowing Surface Escape Hatch framed in the ceiling at the top of the stairs
    const hatchZ = -startZ - 0.55;
    const hatchFrameMat = this.materials.doorFrame;
    const hatchW = stairW + 0.9;
    const hatchD = 3.0;
    const frameBarH = 0.26;
    const hBar1 = new THREE.Mesh(new THREE.BoxGeometry(hatchW, frameBarH, 0.24), hatchFrameMat);
    hBar1.position.set(0, H - frameBarH * 0.5, hatchZ - hatchD * 0.5);
    const hBar2 = new THREE.Mesh(new THREE.BoxGeometry(hatchW, frameBarH, 0.24), hatchFrameMat);
    hBar2.position.set(0, H - frameBarH * 0.5, hatchZ + hatchD * 0.5);
    const hBar3 = new THREE.Mesh(new THREE.BoxGeometry(0.24, frameBarH, hatchD), hatchFrameMat);
    hBar3.position.set(-hatchW * 0.5, H - frameBarH * 0.5, hatchZ);
    const hBar4 = new THREE.Mesh(new THREE.BoxGeometry(0.24, frameBarH, hatchD), hatchFrameMat);
    hBar4.position.set(hatchW * 0.5, H - frameBarH * 0.5, hatchZ);
    exitGroup.add(hBar1, hBar2, hBar3, hBar4);

    const hatchGlowMat = new THREE.MeshBasicMaterial({
      color: 0xa6ffbe,
      side: THREE.DoubleSide,
    });
    const hatchGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(hatchW - 0.28, hatchD - 0.28),
      hatchGlowMat
    );
    hatchGlow.rotation.x = Math.PI / 2;
    hatchGlow.position.set(0, H - 0.05, hatchZ);
    exitGroup.add(hatchGlow);
    this.exitBeaconMesh = hatchGlow;

    const exitShaftMat = new THREE.MeshBasicMaterial({
      color: 0x7effa8,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const exitShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 2.8, H - 0.15, 16, 1, true),
      exitShaftMat
    );
    exitShaft.position.set(0, H * 0.5, hatchZ + 0.55);
    exitGroup.add(exitShaft);

    const beaconLight = new THREE.PointLight(0x62f290, 0, 15, 1.7);
    beaconLight.position.set(0, H - 0.55, hatchZ + 0.7);
    exitGroup.add(beaconLight);
    this.exitBeaconLight = beaconLight;

    const isZAxis = cell.doors.W || cell.doors.E;
    if (isZAxis) {
      this._addRoomCollider(cell.r, cell.c, cx, cz, 4.2, stairW + 0.3);
    } else {
      this._addRoomCollider(cell.r, cell.c, cx, cz, stairW + 0.3, 4.2);
    }

    parent.add(exitGroup);
  }

  _initLightPool() {
    // Pooled lights: current room + room behind the single open door (zero wall bleed when closed!)
    const poolSize = CONFIG.ACTIVE_LIGHT_POOL_SIZE || 2;
    for (let i = 0; i < poolSize; i++) {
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

    const cr = Math.max(0, Math.min(CONFIG.GRID_ROWS - 1, Math.floor(z / CONFIG.ROOM_SIZE)));
    const cc = Math.max(0, Math.min(CONFIG.GRID_COLS - 1, Math.floor(x / CONFIG.ROOM_SIZE)));
    const localCols = this.roomColliders[cr] && this.roomColliders[cr][cc];
    if (localCols) {
      for (let i = 0; i < localCols.length; i++) {
        if (this._circleHitsBox(x, z, radius, localCols[i])) {
          return true;
        }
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
      let dist = Math.hypot(d.cx - px, d.cz - pz);
      if (d.readers) {
        for (let i = 0; i < d.readers.length; i++) {
          const rDist = Math.hypot(d.readers[i].x - px, d.readers[i].z - pz);
          if (rDist < dist) dist = rDist;
        }
      }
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

  /**
   * Finds the door in `playerRoom` that the player's camera is currently aiming at,
   * for directional camcorder radiation scanning.
   */
  getAimedDoor(playerPos, lookDir, playerRoom, minDot = 0.78, maxDist = 14.5) {
    if (!playerRoom || !lookDir) return null;
    const hLen = Math.hypot(lookDir.x, lookDir.z);
    if (hLen < 0.001) return null;
    const fx = lookDir.x / hLen;
    const fz = lookDir.z / hLen;

    let best = null;
    let bestDot = minDot;
    let bestDist = maxDist;

    for (const d of this.doors) {
      const inRoom =
        (d.rA === playerRoom.r && d.cA === playerRoom.c) ||
        (d.rB === playerRoom.r && d.cB === playerRoom.c);
      if (!inRoom) continue;

      const dx = d.cx - playerPos.x;
      const dz = d.cz - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist || dist < 0.05) continue;

      const dot = (dx * fx + dz * fz) / dist;
      if (dot >= bestDot) {
        bestDot = dot;
        bestDist = dist;
        best = d;
      }
    }

    if (!best) return null;
    return {
      door: best,
      across: this.getTargetRoomAcrossDoor(best, playerRoom),
      dot: bestDot,
      dist: bestDist,
    };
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
    const cellA = this.layout.cells[door.rA]?.[door.cA];
    const cellB = this.layout.cells[door.rB]?.[door.cB];
    const doorHasRad = Boolean(cellA?.hasRadiationSource || cellB?.hasRadiationSource);

    if (door.hasGlassDoor && inSafeRoom) {
      if (this.activeDoor === door && door.targetOpen === 1 && door.glassTargetOpen === 0) {
        door.glassTargetOpen = 1;
        this.spawnDoorAirlockEffect(door, doorHasRad, playerRoom);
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
      // Glass stays sealed so spray depressurization steam only (no radiation motes)
      this.spawnDoorAirlockEffect(door, false, playerRoom);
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
    this.spawnDoorAirlockEffect(door, doorHasRad, playerRoom);
    return {
      opened: true,
      stage: door.hasGlassDoor ? 'both_open' : 'open',
      shielded: false,
      closedOther,
      door,
    };
  }

  update(dt, elapsed, playerPos, playerRoom, camera = null) {
    if (camera) {
      camera.updateMatrixWorld();
      this.lightClipUniforms.uInvViewMatrix.value.copy(camera.matrixWorld);
    }
    // Smoothly animate vault door hinge swings & utility valve rotations
    for (let i = this.animatedProps.length - 1; i >= 0; i--) {
      const a = this.animatedProps[i];
      if (a.type === 'vault_door') {
        a.progress = Math.min(1, a.progress + dt * 1.15);
        // First 30%: spin the dial wheel to unlock bolts; last 70%: swing heavy door outward smoothly
        if (a.wheel && a.progress < 0.35) {
          a.wheel.rotation.z += dt * 7.5;
        }
        const swingT = Math.max(0, (a.progress - 0.25) / 0.75);
        const eased = 1 - Math.pow(1 - swingT, 3);
        a.pivot.rotation.y = -1.46 * eased;
        if (a.progress >= 1) this.animatedProps.splice(i, 1);
      } else if (a.type === 'valve_spin') {
        a.progress = Math.min(1, a.progress + dt * 1.4);
        a.wheel.rotation.x += dt * 8.0 * (1 - a.progress * 0.6);
        if (a.progress >= 1) this.animatedProps.splice(i, 1);
      }
    }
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

    // Room-level portal culling: only render interiors/rifts/overlays for current room + open-door neighbor
    this._syncRoomVisibility(playerRoom);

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
      const hasAliveTurret = this.turrets.some(
        (t) => t.alive && t.r === f.r && t.c === f.c
      );
      const turretDim = hasAliveTurret ? 0.24 : 1.0;

      if (this.sterilizeFlash.timer > 0 && this.sterilizeFlash.r === f.r && this.sterilizeFlash.c === f.c) {
        light.color.setHex(0xb8fcff);
        light.position.set(f.x, f.y, f.z);
        light.intensity = 95 * Math.min(1, this.sterilizeFlash.timer);
      } else if (f.hasRadiationSource) {
        // Vivid green glow from the giant ceiling crack filling the entire radiation room
        light.color.setHex(0x5eff47);
        light.position.set(f.x, f.y, f.z);
        light.intensity = 82 * (0.86 + 0.14 * Math.sin(elapsed * 7.5 + f.phase)) * (hasAliveTurret ? 0.45 : 1.0);
      } else {
        this._tmpLightColor.setHex(f.arch.lightColor);
        if (f.isContaminated) {
          this._tmpLightColor.lerp(this._contamTintColor, 0.34);
        } else if (f.isSealed) {
          this._tmpLightColor.lerp(this._sealTintColor, 0.18);
        }
        light.color.copy(this._tmpLightColor);
        light.position.set(f.x, f.y, f.z);
        light.intensity = f.arch.lightIntensity * flickerWave * turretDim;
        if (f.tubeMat) {
          f.tubeMat.emissiveIntensity =
            (f.arch.id === 'BLACKOUT' ? 0.55 : 1.55) * flickerWave * turretDim;
        }
      }
    }
    if (this.sterilizeFlash.timer > 0) {
      this.sterilizeFlash.timer = Math.max(0, this.sterilizeFlash.timer - dt * 0.9);
    }

    // Update active doorway portal uniform for shader-level room light clamping
    if (this.activeDoor && this.activeDoor.openAmount > 0.02) {
      this.lightClipUniforms.uDoorPortal.value.set(
        this.activeDoor.cx,
        this.activeDoor.cz,
        this.activeDoor.axis === 'X' ? 1.0 : 0.0,
        this.activeDoor.openAmount
      );
    } else {
      this.lightClipUniforms.uDoorPortal.value.set(0, 0, 0, 0);
    }

    // Pulse ceiling rift volumetric shafts
    for (const rr of this.radRifts) {
      rr.beam.material.opacity = 0.12 + 0.05 * Math.sin(elapsed * 5.2 + rr.phase);
    }

    // Only illuminate the EXIT beacon light when player is in EXIT or viewing through an open door to EXIT
    if (this.exitBeaconLight && this.exitRoom) {
      const inExitRoom =
        playerRoom.r === this.exitRoom.r && playerRoom.c === this.exitRoom.c;
      const doorToExit =
        this.activeDoor &&
        this.activeDoor.openAmount > 0.05 &&
        ((this.activeDoor.rA === this.exitRoom.r && this.activeDoor.cA === this.exitRoom.c) ||
          (this.activeDoor.rB === this.exitRoom.r && this.activeDoor.cB === this.exitRoom.c));

      if (inExitRoom || doorToExit) {
        const pulse = 0.6 + 0.4 * Math.sin(elapsed * 4.2);
        const visScale = inExitRoom ? 1.0 : this.activeDoor.openAmount;
        this.exitBeaconLight.intensity = (18 + pulse * 14) * visScale;
      } else {
        this.exitBeaconLight.intensity = 0;
      }
    }
    // Update thrown decoy balls, expanding sound ripples & doorway airlock/radiation particles
    this._updateThrownBalls(dt);
    this._updateSoundRings(dt);
    this._updateDoorParticles(dt, playerRoom);

    // Smoothly tint scene fog toward current room's atmospheric color temperature
    if (this.scene && this.scene.fog && curFixture) {
      let targetHex = 0x0d1216;
      if (curFixture.hasRadiationSource) {
        targetHex = 0x0e1d10;
      } else if (curFixture.isContaminated) {
        targetHex = 0x111a0f;
      } else if (curFixture.isSealed) {
        targetHex = 0x0a171c;
      } else {
        const id = curFixture.arch.id;
        if (id === 'SAFE' || id === 'STERILIZE' || id === 'CCTV') targetHex = 0x0b161b;
        else if (id === 'EXIT') targetHex = 0x0b1a12;
        else if (id === 'POWER' || id === 'VAULT' || id === 'ENTRY') targetHex = 0x15120e;
        else if (id === 'BLACKOUT') targetHex = 0x08090b;
        else if (id === 'TOYROOM') targetHex = 0x161214;
      }
      this._fogTargetColor.setHex(targetHex);
      this.scene.fog.color.lerp(this._fogTargetColor, Math.min(1, dt * 3.2));
    }
  }

  _setRoomVisible(r, c, visible) {
    const interior = this.roomInteriorGroups[r]?.[c];
    if (interior) interior.visible = visible;
    const rift = this.roomRiftGroups[r]?.[c];
    if (rift) rift.visible = visible;
    const contam = this.roomContamGroups[r]?.[c];
    if (contam) contam.visible = visible;
    const seal = this.roomSealGroups[r]?.[c];
    if (seal) seal.visible = visible;
  }

  _isRoomVisible(r, c) {
    return this._visibleRooms.has(`${r},${c}`);
  }

  _initRoomPortalCulling() {
    this._visibleRooms.clear();
    this._lastVisKey = '';
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        this._setRoomVisible(r, c, false);
      }
    }
    this._cullingInitialized = true;
    const entry = this.layout.entry;
    if (entry) {
      this._syncRoomVisibility(entry);
    }
  }

  /**
   * Pre-compiles all WebGL shaders and pre-uploads all room/plaque/decal textures
   * at startup so opening a door into an unseen room type never stalls on lazy compile/upload.
   */
  warmupGpuResources(renderer, camera) {
    if (!renderer || !camera) return;

    // Temporarily reveal all rooms + 1 sample particle per kind so renderer.compile sees every shader variant
    for (let r = 0; r < CONFIG.GRID_ROWS; r++) {
      for (let c = 0; c < CONFIG.GRID_COLS; c++) {
        this._setRoomVisible(r, c, true);
      }
    }
    const sampleSteam = this._doorParticles.find((p) => p.kind === 'steam');
    const sampleRad = this._doorParticles.find((p) => p.kind === 'rad');
    if (sampleSteam) sampleSteam.sprite.visible = true;
    if (sampleRad) sampleRad.sprite.visible = true;

    renderer.compile(this.scene, camera);

    // Pre-upload all textures (including per-room stenciled canvas plaques & cladding maps) to GPU
    if (typeof renderer.initTexture === 'function') {
      const seenTex = new Set();
      const uploadTex = (tex) => {
        if (tex && !seenTex.has(tex)) {
          seenTex.add(tex);
          renderer.initTexture(tex);
        }
      };
      const texKeys = ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap', 'bumpMap'];
      this.root.traverse((obj) => {
        if (!obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          for (const k of texKeys) uploadTex(m[k]);
        }
      });
    }

    if (sampleSteam && !sampleSteam.active) sampleSteam.sprite.visible = false;
    if (sampleRad && !sampleRad.active) sampleRad.sprite.visible = false;

    // Restore strict Room Portal Culling
    this._initRoomPortalCulling();
  }

  _syncRoomVisibility(playerRoom) {
    if (!playerRoom || !this._cullingInitialized) return;
    let adjR = -1;
    let adjC = -1;
    if (this.activeDoor && (this.activeDoor.openAmount > 0.005 || this.activeDoor.targetOpen > 0)) {
      const d = this.activeDoor;
      if (d.rA === playerRoom.r && d.cA === playerRoom.c) {
        adjR = d.rB;
        adjC = d.cB;
      } else if (d.rB === playerRoom.r && d.cB === playerRoom.c) {
        adjR = d.rA;
        adjC = d.cA;
      }
    }
    const visKey = `${playerRoom.r},${playerRoom.c}|${adjR},${adjC}`;
    if (visKey === this._lastVisKey) return;

    const nextSet = new Set();
    nextSet.add(`${playerRoom.r},${playerRoom.c}`);
    if (adjR >= 0 && adjC >= 0) {
      nextSet.add(`${adjR},${adjC}`);
    }

    for (const key of this._visibleRooms) {
      if (!nextSet.has(key)) {
        const [rr, cc] = key.split(',').map(Number);
        this._setRoomVisible(rr, cc, false);
      }
    }
    for (const key of nextSet) {
      if (!this._visibleRooms.has(key)) {
        const [rr, cc] = key.split(',').map(Number);
        this._setRoomVisible(rr, cc, true);
      }
    }
    this._visibleRooms = nextSet;
    this._lastVisKey = visKey;
  }

  _initDoorParticlePool() {
    const steamCount = 32;
    const radCount = 24;
    for (let i = 0; i < steamCount + radCount; i++) {
      const isRad = i >= steamCount;
      const mat = new THREE.SpriteMaterial({
        map: isRad ? this.materials.radDustTex : this.materials.doorSteamTex,
        color: isRad ? 0x9bff70 : 0xdbeaf2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: isRad ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.root.add(sprite);
      this._doorParticles.push({
        sprite,
        mat,
        kind: isRad ? 'rad' : 'steam',
        active: false,
        age: 0,
        life: 0.7,
        vx: 0,
        vy: 0,
        vz: 0,
        drag: 2.6,
        baseScale: 0.5,
        growRate: 1.4,
        maxOpacity: 0.45,
      });
    }
  }

  _spawnSingleDoorParticle(kind, x, y, z, vx, vy, vz, life, baseScale, growRate, maxOpacity, drag) {
    const slot = this._doorParticles.find((p) => !p.active && p.kind === kind);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.baseScale = baseScale;
    slot.growRate = growRate;
    slot.maxOpacity = maxOpacity;
    slot.drag = drag;
    slot.sprite.position.set(x, y, z);
    slot.sprite.scale.set(baseScale, baseScale, 1);
    slot.mat.opacity = 0;
    slot.sprite.visible = true;
  }

  spawnDoorAirlockEffect(door, hasRadiation, playerRoom) {
    if (!door) return;
    // Direction pointing into the player's current room from the door center
    let inX = 0;
    let inZ = 0;
    if (playerRoom) {
      const prx = (playerRoom.c + 0.5) * CONFIG.ROOM_SIZE;
      const prz = (playerRoom.r + 0.5) * CONFIG.ROOM_SIZE;
      if (door.axis === 'X') {
        inZ = prz >= door.cz ? 1 : -1;
      } else {
        inX = prx >= door.cx ? 1 : -1;
      }
    }

    // 1. Lateral pneumatic depressurization steam jets from both door seam edges
    // (Tuned to 7 crisp compact puffs to avoid full-screen close-range translucent overdraw)
    for (let i = 0; i < 7; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hFrac = 0.35 + Math.random() * (CONFIG.DOOR_HEIGHT - 0.7);
      const tang = side * (0.28 + Math.random() * 0.42);
      const x = door.axis === 'X' ? door.cx + tang : door.cx + inX * 0.34;
      const z = door.axis === 'X' ? door.cz + inZ * 0.34 : door.cz + tang;
      const lateralSpd = side * (2.0 + Math.random() * 1.9);
      const spillSpd = 0.65 + Math.random() * 0.8;
      const vx = door.axis === 'X' ? lateralSpd : inX * spillSpd + (Math.random() - 0.5) * 0.35;
      const vz = door.axis === 'X' ? inZ * spillSpd + (Math.random() - 0.5) * 0.35 : lateralSpd;
      const vy = (Math.random() - 0.35) * 0.45;
      this._spawnSingleDoorParticle(
        'steam',
        x,
        hFrac,
        z,
        vx,
        vy,
        vz,
        0.38 + Math.random() * 0.2,
        0.3 + Math.random() * 0.16,
        0.95,
        0.32 + Math.random() * 0.12,
        3.6
      );
    }

    // 2. Acid-green Cherenkov radiation motes seeping out if adjacent room is irradiated
    if (hasRadiation) {
      for (let i = 0; i < 8; i++) {
        const spread = (Math.random() - 0.5) * (CONFIG.DOOR_WIDTH * 0.85);
        const y = 0.35 + Math.random() * (CONFIG.DOOR_HEIGHT - 0.55);
        const x = door.axis === 'X' ? door.cx + spread : door.cx + inX * 0.22;
        const z = door.axis === 'X' ? door.cz + inZ * 0.22 : door.cz + spread;
        const drift = 0.75 + Math.random() * 1.15;
        const vx = door.axis === 'X' ? (Math.random() - 0.5) * 0.55 : inX * drift;
        const vz = door.axis === 'X' ? inZ * drift : (Math.random() - 0.5) * 0.55;
        const vy = 0.18 + Math.random() * 0.42;
        this._spawnSingleDoorParticle(
          'rad',
          x,
          y,
          z,
          vx,
          vy,
          vz,
          1.1 + Math.random() * 0.85,
          0.12 + Math.random() * 0.12,
          0.26,
          0.72 + Math.random() * 0.2,
          1.0
        );
      }
    }
  }

  _updateDoorParticles(dt, playerRoom) {
    // Continuous subtle acid-green mote trickle while an unshielded radiation doorway stays open
    if (
      this.activeDoor &&
      this.activeDoor.openAmount > 0.25 &&
      (!this.activeDoor.hasGlassDoor || this.activeDoor.glassOpenAmount > 0.25)
    ) {
      const d = this.activeDoor;
      const cellA = this.layout.cells[d.rA]?.[d.cA];
      const cellB = this.layout.cells[d.rB]?.[d.cB];
      if (cellA?.hasRadiationSource || cellB?.hasRadiationSource) {
        this._radLeakParticleTimer -= dt;
        if (this._radLeakParticleTimer <= 0) {
          this._radLeakParticleTimer = 0.18;
          let inX = 0;
          let inZ = 0;
          if (playerRoom) {
            const prx = (playerRoom.c + 0.5) * CONFIG.ROOM_SIZE;
            const prz = (playerRoom.r + 0.5) * CONFIG.ROOM_SIZE;
            if (d.axis === 'X') inZ = prz >= d.cz ? 1 : -1;
            else inX = prx >= d.cx ? 1 : -1;
          }
          const spread = (Math.random() - 0.5) * (CONFIG.DOOR_WIDTH * 0.8);
          const y = 0.3 + Math.random() * (CONFIG.DOOR_HEIGHT - 0.4);
          const x = d.axis === 'X' ? d.cx + spread : d.cx + inX * 0.2;
          const z = d.axis === 'X' ? d.cz + inZ * 0.2 : d.cz + spread;
          const drift = 0.55 + Math.random() * 0.7;
          this._spawnSingleDoorParticle(
            'rad',
            x,
            y,
            z,
            d.axis === 'X' ? (Math.random() - 0.5) * 0.35 : inX * drift,
            0.12 + Math.random() * 0.28,
            d.axis === 'X' ? inZ * drift : (Math.random() - 0.5) * 0.35,
            1.2 + Math.random() * 0.9,
            0.12 + Math.random() * 0.14,
            0.28,
            0.65,
            0.8
          );
        }
      }
    }

    for (let i = 0; i < this._doorParticles.length; i++) {
      const p = this._doorParticles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const s = p.baseScale * (1 + t * p.growRate);
      p.sprite.scale.set(s, s, 1);
      // Smooth fade-in then fade-out
      const env = t < 0.18 ? t / 0.18 : Math.pow(1 - (t - 0.18) / 0.82, 1.45);
      p.mat.opacity = p.maxOpacity * env;
    }
  }

  _addEnvironmentalDecals(cx, cz, cell, rng, usedWallDir, itemWallDir, parent) {
    const floorMats = this.materials.floorDecals;
    const wallMats = this.materials.wallDecals;
    if (!floorMats || floorMats.length === 0) return;

    // Clean clinical rooms only get subtle stencils; weathered rooms get oil/scuffs/chalk
    const isClean = cell.archetype === 'SAFE' || cell.archetype === 'STERILIZE';
    const floorCount = isClean ? (rng() < 0.45 ? 1 : 0) : rng() < 0.72 ? 2 : 1;

    for (let i = 0; i < floorCount; i++) {
      const matIdx = isClean ? 3 : Math.floor(rng() * floorMats.length);
      const decal = new THREE.Mesh(this._decalFloorGeo, floorMats[matIdx]);
      const scale = matIdx === 3 ? 2.1 : 1.55 + rng() * 1.15;
      const ox = (rng() - 0.5) * 9.2;
      const oz = (rng() - 0.5) * 9.2;
      decal.position.set(cx + ox, 0.012 + i * 0.002, cz + oz);
      decal.scale.set(scale, 1, scale);
      decal.rotation.y = Math.floor(rng() * 4) * (Math.PI * 0.5) + (rng() - 0.5) * 0.35;
      parent.add(decal);
    }

    // Survivor chalk/graffiti or scorch mark on an unused solid wall (~42% of rooms)
    if (!isClean && wallMats && wallMats.length > 0 && rng() < 0.42) {
      const solidDirs = this._getSolidWallDirs(cell).filter(
        (d) => d !== usedWallDir && d !== itemWallDir
      );
      if (solidDirs.length > 0) {
        const dir = solidDirs[Math.floor(rng() * solidDirs.length)];
        const lateral = (rng() < 0.5 ? -1 : 1) * (2.6 + rng() * 1.6);
        const wt = this._getWallTransform(cx, cz, dir, 0.025, lateral);
        const matIdx = Math.floor(rng() * wallMats.length);
        const wDecal = new THREE.Mesh(this._decalWallGeo, wallMats[matIdx]);
        wDecal.position.set(wt.x, 1.45 + rng() * 0.55, wt.z);
        wDecal.rotation.y = wt.ry;
        parent.add(wDecal);
      }
    }
  }

  _normalizeAngle(a) {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
  }

  updateTurrets(dt, elapsed, playerPos, playerRoom, activePlay, onPlayerShot) {
    for (const t of this.turrets) {
      if (!t.alive) continue;

      if (t.muzzleTimer > 0) {
        t.muzzleTimer -= dt;
        if (t.muzzleTimer <= 0) t.muzzleMesh.visible = false;
      }

      if (!activePlay) continue;

      const sameRoom = t.r === playerRoom.r && t.c === playerRoom.c;
      const connectedOpen =
        !sameRoom &&
        this.activeDoor &&
        this.activeDoor.openAmount > 0.15 &&
        ((this.activeDoor.rA === t.r && this.activeDoor.cA === t.c && this.activeDoor.rB === playerRoom.r && this.activeDoor.cB === playerRoom.c) ||
          (this.activeDoor.rB === t.r && this.activeDoor.cB === t.c && this.activeDoor.rA === playerRoom.r && this.activeDoor.cA === playerRoom.c));

      // Never render red cone from sealed neighboring rooms
      t.coneMesh.visible = sameRoom || connectedOpen;
      if (!sameRoom && !connectedOpen) continue;

      // Turret rotation AI (smooth, zero-jitter convergence)
      const prevYaw = t.yaw;
      if (Math.abs(t.headGroup.rotation.z) > 0.001) {
        t.headGroup.rotation.z *= Math.exp(-dt * 12);
      }
      if (t.type === 'sweep') {
        t.yaw = this._normalizeAngle(t.yaw + CONFIG.TURRET_SWEEP_SPEED * dt);
      } else {
        const diff = this._normalizeAngle(t.targetYaw - t.yaw);
        const step = CONFIG.TURRET_SOUND_TURN_SPEED * dt;
        if (Math.abs(diff) <= step) {
          t.yaw = t.targetYaw;
        } else {
          t.yaw = this._normalizeAngle(t.yaw + Math.sign(diff) * step);
        }
      }
      t.headGroup.rotation.y = t.yaw;
      const doorStateKey =
        this.activeDoor &&
        this.activeDoor.openAmount > 0.15 &&
        ((this.activeDoor.rA === t.r && this.activeDoor.cA === t.c) ||
          (this.activeDoor.rB === t.r && this.activeDoor.cB === t.c))
          ? `${this.activeDoor.id}:${Math.round(this.activeDoor.openAmount * 50)}`
          : '';
      if (
        Math.abs(this._normalizeAngle(t.yaw - prevYaw)) > 1e-5 ||
        t._lastDoorStateKey !== doorStateKey
      ) {
        t._lastDoorStateKey = doorStateKey;
        this._updateTurretConeGeometry(t);
      }

      if (t.fireCooldown > 0) {
        t.fireCooldown -= dt;
      }

      // Check if player is inside turret's red vision cone AND unobstructed (same room or through open doorway)
      const canShootThroughDoor =
        sameRoom ||
        (connectedOpen &&
          this.activeDoor.openAmount > 0.45 &&
          (!this.activeDoor.hasGlassDoor || this.activeDoor.glassOpenAmount > 0.35));
      if (!canShootThroughDoor) continue;

      const ox = t.x + Math.sin(t.yaw) * 0.35;
      const oz = t.z + Math.cos(t.yaw) * 0.35;
      const dx = playerPos.x - ox;
      const dz = playerPos.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist <= CONFIG.TURRET_RANGE && dist > 0.25) {
        const angleToPlayer = Math.atan2(dx, dz);
        const diff = Math.abs(this._normalizeAngle(angleToPlayer - t.yaw));
        if (diff <= CONFIG.TURRET_CONE_HALF_ANGLE) {
          const losDist = this._castTurretRay(t, angleToPlayer, dist, { forShooting: true });
          if (losDist + 0.25 >= dist) {
            if (t.fireCooldown <= 0) {
              t.fireCooldown = CONFIG.TURRET_FIRE_COOLDOWN;
              t.muzzleTimer = 0.09;
              t.muzzleMesh.visible = true;
              if (onPlayerShot) onPlayerShot(t);
            }
          }
        }
      }
    }
  }

  alertTurretsAt(soundX, soundZ, r, c, onAlert = null) {
    let alerted = 0;
    for (const t of this.turrets) {
      if (!t.alive || t.type !== 'sound') continue;
      const sameRoom = t.r === r && t.c === c;
      const connectedOpen =
        !sameRoom &&
        this.activeDoor &&
        this.activeDoor.openAmount > 0.2 &&
        ((this.activeDoor.rA === t.r && this.activeDoor.cA === t.c && this.activeDoor.rB === r && this.activeDoor.cB === c) ||
          (this.activeDoor.rB === t.r && this.activeDoor.cB === t.c && this.activeDoor.rA === r && this.activeDoor.cA === c));
      if (!sameRoom && !connectedOpen) continue;

      t.targetYaw = Math.atan2(soundX - t.x, soundZ - t.z);
      alerted++;
    }
    if (alerted > 0 && onAlert) onAlert(alerted);
    return alerted;
  }

  hitTurretWithCrowbar(playerPos, lookDir, playerRoom) {
    const hLen = Math.hypot(lookDir.x, lookDir.z);
    if (hLen < 0.001) return null;
    const fx = lookDir.x / hLen;
    const fz = lookDir.z / hLen;

    let best = null;
    let bestDist = 3.2;
    for (const t of this.turrets) {
      if (!t.alive || t.r !== playerRoom.r || t.c !== playerRoom.c) continue;
      const dx = t.x - playerPos.x;
      const dz = t.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist || dist < 0.1) continue;
      const dot = (dx * fx + dz * fz) / dist;
      if (dot >= 0.45) {
        bestDist = dist;
        best = t;
      }
    }
    if (!best) return null;

    best.hp -= 1;
    if (best.hp <= 0) {
      best.alive = false;
      best.coneMesh.visible = false;
      best.muzzleMesh.visible = false;
      best.headGroup.rotation.x = 0.55;
      best.eyeMat.color.setHex(0x222222);
      return { turret: best, destroyed: true };
    }
    // Slight knock jolt on hit
    best.headGroup.rotation.z = (Math.random() - 0.5) * 0.28;
    return { turret: best, destroyed: false, remainingHp: best.hp };
  }

  spawnSoundRing(x, z) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.34, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffc86b,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.06, z);
    this.root.add(ring);
    this.soundRings.push({ mesh: ring, life: 0, maxLife: 0.75 });
  }

  spawnThrownBall(originPos, lookDir, onBounce) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), this.ballMat);
    const startPos = originPos.clone().addScaledVector(lookDir, 0.65);
    startPos.y = Math.max(0.5, startPos.y - 0.15);
    mesh.position.copy(startPos);
    this.root.add(mesh);

    const vel = lookDir.clone().multiplyScalar(11.5);
    vel.y += 2.6;
    this.thrownBalls.push({
      mesh,
      pos: startPos,
      vel,
      bounces: 0,
      life: 0,
      onBounce,
    });
  }

  _updateThrownBalls(dt) {
    for (let i = this.thrownBalls.length - 1; i >= 0; i--) {
      const b = this.thrownBalls[i];
      b.life += dt;
      b.vel.y -= 15.5 * dt;

      const nextX = b.pos.x + b.vel.x * dt;
      const nextZ = b.pos.z + b.vel.z * dt;
      const nextY = b.pos.y + b.vel.y * dt;

      if (this.collidesCircle(nextX, b.pos.z, 0.18, b.pos.x, b.pos.z)) {
        b.vel.x *= -0.58;
      } else {
        b.pos.x = nextX;
      }
      if (this.collidesCircle(b.pos.x, nextZ, 0.18, b.pos.x, b.pos.z)) {
        b.vel.z *= -0.58;
      } else {
        b.pos.z = nextZ;
      }

      if (nextY <= 0.14) {
        b.pos.y = 0.14;
        if (Math.abs(b.vel.y) > 1.2) {
          b.vel.y = Math.abs(b.vel.y) * 0.52;
          b.vel.x *= 0.72;
          b.vel.z *= 0.72;
          b.bounces++;
          const br = Math.max(0, Math.min(CONFIG.GRID_ROWS - 1, Math.floor(b.pos.z / CONFIG.ROOM_SIZE)));
          const bc = Math.max(0, Math.min(CONFIG.GRID_COLS - 1, Math.floor(b.pos.x / CONFIG.ROOM_SIZE)));
          this.spawnSoundRing(b.pos.x, b.pos.z);
          if (b.onBounce) b.onBounce(b.pos.x, b.pos.z, br, bc, b.bounces);
        } else {
          b.vel.y = 0;
          b.vel.x *= Math.exp(-dt * 4);
          b.vel.z *= Math.exp(-dt * 4);
        }
      } else {
        b.pos.y = nextY;
      }

      b.mesh.position.copy(b.pos);

      const horizSpeed = Math.hypot(b.vel.x, b.vel.z);
      const settled = (b.pos.y <= 0.145 && horizSpeed < 0.45 && Math.abs(b.vel.y) < 0.25) || b.life > 3.8;
      if (settled) {
        const br = Math.max(0, Math.min(CONFIG.GRID_ROWS - 1, Math.floor(b.pos.z / CONFIG.ROOM_SIZE)));
        const bc = Math.max(0, Math.min(CONFIG.GRID_COLS - 1, Math.floor(b.pos.x / CONFIG.ROOM_SIZE)));
        const cell = this.layout.cells[br] && this.layout.cells[br][bc];
        const group = this.roomInteriorGroups[br] && this.roomInteriorGroups[br][bc];
        this.root.remove(b.mesh);
        this.thrownBalls.splice(i, 1);
        if (cell && group) {
          this._spawnPickupBall(b.pos.x, b.pos.z, cell, group);
        }
      }
    }
  }

  _updateSoundRings(dt) {
    for (let i = this.soundRings.length - 1; i >= 0; i--) {
      const sr = this.soundRings[i];
      sr.life += dt;
      const p = sr.life / sr.maxLife;
      if (p >= 1) {
        this.root.remove(sr.mesh);
        this.soundRings.splice(i, 1);
      } else {
        const s = 1 + p * 8.5;
        sr.mesh.scale.set(s, s, s);
        sr.mesh.material.opacity = (1 - p) * 0.78;
      }
    }
  }

  triggerSterilizeVisual(r, c) {
    this.sterilizeFlash = { r, c, timer: 1.8 };
  }

  /**
   * Dev Console: dynamically transforms room (r, c) into any specified archetype and rebuilds its 3D interior.
   */
  setRoomArchetypeLive(r, c, newArch) {
    const cell = this.layout.cells[r] && this.layout.cells[r][c];
    if (!cell || !ROOM_ARCHETYPES[newArch]) return false;

    cell.archetype = newArch;
    cell.isSafeRoom = newArch === 'SAFE';
    cell.isFalseExit = newArch === 'FALSE_EXIT';
    cell.sterilizedUsed = false;
    cell.powerUsed = false;
    cell.vaultOpened = false;

    if (newArch === 'SAFE') {
      cell.turretType = null;
      if (cell.hasRadiationSource) {
        this.setRoomRadiationLive(r, c, false);
      }
    } else if (newArch === 'TOYROOM') {
      cell.turretType = null;
    }
    if (newArch === 'VAULT' && !cell.turretType) {
      cell.turretType = Math.random() < 0.5 ? 'sweep' : 'sound';
    }

    const fixture = this.roomFixtures.find((f) => f.r === r && f.c === c);
    if (fixture) {
      fixture.arch = ROOM_ARCHETYPES[newArch];
      if (fixture.tubeMat) {
        fixture.tubeMat.color.setHex(fixture.arch.lightColor);
        fixture.tubeMat.emissive.setHex(fixture.arch.lightColor);
      }
    }

    this._syncSafeRoomGlassDoors(r, c);
    this._buildSingleRoomInterior(r, c);
    return true;
  }

  /**
   * Dev Console: dynamically toggles radiation source status for room (r, c).
   */
  setRoomRadiationLive(r, c, enabled) {
    const cell = this.layout.cells[r] && this.layout.cells[r][c];
    if (!cell) return false;
    if (enabled && cell.isSafeRoom) return false;

    const S = CONFIG.ROOM_SIZE;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;
    const fixture = this.roomFixtures.find((f) => f.r === r && f.c === c);

    if (enabled && !cell.hasRadiationSource) {
      cell.hasRadiationSource = true;
      this.layout.radiationSources.push({ r, c, code: cell.code });
      this._buildCeilingRadiationRift(cx, cz, createRng(cell.propSeed + 4219));
      if (fixture) {
        fixture.hasRadiationSource = true;
        if (fixture.lampGroup) fixture.lampGroup.visible = false;
      }
    } else if (!enabled && cell.hasRadiationSource) {
      cell.hasRadiationSource = false;
      this.layout.radiationSources = this.layout.radiationSources.filter(
        (s) => !(s.r === r && s.c === c)
      );
      if (this.roomRiftGroups[r][c]) {
        this.root.remove(this.roomRiftGroups[r][c]);
        this.roomRiftGroups[r][c] = null;
      }
      this.radRifts = this.radRifts.filter((rr) => !(rr.r === r && rr.c === c));
      if (fixture) {
        fixture.hasRadiationSource = false;
        if (fixture.lampGroup) fixture.lampGroup.visible = true;
      }
    }
    return true;
  }

  /**
   * Finds an unoccupied floor spot inside room (r, c) that avoids colliders,
   * existing props, turrets, and (optionally) stays clear of the player.
   */
  _findFreeFloorSpot(r, c, minRadius = 0.9, playerPos = null, isTurret = false) {
    const S = CONFIG.ROOM_SIZE;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;
    const minX = c * S + 2.1;
    const maxX = (c + 1) * S - 2.1;
    const minZ = r * S + 2.1;
    const maxZ = (r + 1) * S - 2.1;

    const candidates = [];
    // Sample a clean concentric grid of candidate spots around the room
    const rings = [0, 2.2, 3.8, 5.2];
    for (const rad of rings) {
      if (rad === 0) {
        candidates.push({ x: cx, z: cz });
      } else {
        const steps = rad < 3 ? 8 : 12;
        for (let i = 0; i < steps; i++) {
          const ang = (i / steps) * Math.PI * 2 + 0.35;
          const x = cx + Math.cos(ang) * rad;
          const z = cz + Math.sin(ang) * rad;
          if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
            candidates.push({ x, z });
          }
        }
      }
    }

    // For pickups, prefer spots reasonably near the player; for turrets, prefer spots away from player
    if (playerPos) {
      candidates.sort((a, b) => {
        const da = Math.hypot(a.x - playerPos.x, a.z - playerPos.z);
        const db = Math.hypot(b.x - playerPos.x, b.z - playerPos.z);
        return isTurret ? db - da : da - db;
      });
    }

    const colliders = this.roomColliders[r] && this.roomColliders[r][c] ? this.roomColliders[r][c] : [];
    const roomProps = this.searchableProps.filter((p) => p.r === r && p.c === c);
    const roomTurrets = this.turrets.filter((t) => t.r === r && t.c === c);

    for (const pt of candidates) {
      if (playerPos) {
        const dp = Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z);
        if (isTurret ? dp < 2.6 : dp < 1.15) continue;
      }
      let blocked = false;
      for (const box of colliders) {
        if (
          pt.x >= box.minX - minRadius &&
          pt.x <= box.maxX + minRadius &&
          pt.z >= box.minZ - minRadius &&
          pt.z <= box.maxZ + minRadius
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const p of roomProps) {
        if (Math.hypot(pt.x - p.x, pt.z - p.z) < 1.35) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const t of roomTurrets) {
        if (Math.hypot(pt.x - t.x, pt.z - t.z) < 1.85) {
          blocked = true;
          break;
        }
      }
      if (!blocked) return pt;
    }

    // Fallback jittered spot inside bounds
    return {
      x: THREE.MathUtils.clamp(cx + (Math.random() - 0.5) * 6, minX, maxX),
      z: THREE.MathUtils.clamp(cz + (Math.random() - 0.5) * 6, minZ, maxZ),
    };
  }

  /**
   * Finds an unoccupied wall slot (direction + lateral offset) for wall-mounted items (crowbar / hazmat suit).
   */
  _findFreeWallSpot(r, c, cell) {
    const S = CONFIG.ROOM_SIZE;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;
    const solidDirs = this._getSolidWallDirs(cell);
    const dirsToTry = solidDirs.length > 0 ? solidDirs : ['N', 'S', 'E', 'W'];
    const offsets = [0, -3.0, 3.0, -5.0, 5.0];
    const roomProps = this.searchableProps.filter((p) => p.r === r && p.c === c);

    for (const dir of dirsToTry) {
      const hasDoorOnWall = Boolean(cell.doors[dir]);
      for (const off of offsets) {
        if (hasDoorOnWall && Math.abs(off) < 3.5) continue;
        const wt = this._getWallTransform(cx, cz, dir, 0.2, off);
        const px = wt.x + wt.nx * 0.6;
        const pz = wt.z + wt.nz * 0.6;
        const overlap = roomProps.some((p) => Math.hypot(p.x - px, p.z - pz) < 1.65);
        if (!overlap) {
          return { dir, offset: off };
        }
      }
    }
    return { dir: dirsToTry[0], offset: (Math.random() - 0.5) * 5.0 };
  }

  /**
   * Ensures the player is never trapped inside newly built colliders after a live console room rebuild.
   */
  ensurePlayerClearOfColliders(r, c, playerPos, radius = CONFIG.PLAYER_RADIUS + 0.14) {
    if (!playerPos) return false;
    const cols = (this.roomColliders[r] && this.roomColliders[r][c]) || [];
    const isBlocked = (x, z, rad) =>
      cols.some(
        (b) => x + rad > b.minX && x - rad < b.maxX && z + rad > b.minZ && z - rad < b.maxZ
      );
    if (!isBlocked(playerPos.x, playerPos.z, radius)) return false;

    const S = CONFIG.ROOM_SIZE;
    const minX = c * S + 1.4;
    const maxX = (c + 1) * S - 1.4;
    const minZ = r * S + 1.4;
    const maxZ = (r + 1) * S - 1.4;
    const candidates = [];
    for (let rad = 0.8; rad <= 6.4; rad += 0.8) {
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const x = playerPos.x + Math.cos(ang) * rad;
        const z = playerPos.z + Math.sin(ang) * rad;
        if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
        if (!isBlocked(x, z, radius + 0.12)) {
          candidates.push({ x, z, d: rad });
        }
      }
      if (candidates.length > 0) break;
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => a.d - b.d);
      playerPos.x = candidates[0].x;
      playerPos.z = candidates[0].z;
      return true;
    }
    const fallback = this._findFreeFloorSpot(r, c, radius + 0.25, null, false);
    playerPos.x = fallback.x;
    playerPos.z = fallback.z;
    return true;
  }

  /**
   * Dev Console: spawns a specific interactive item or turret in a free unoccupied spot in room (r, c).
   */
  spawnInRoomLive(r, c, what, playerPos) {
    const cell = this.layout.cells[r] && this.layout.cells[r][c];
    const group = this.roomInteriorGroups[r] && this.roomInteriorGroups[r][c];
    if (!cell || !group) return false;

    if (
      (cell.isSafeRoom || cell.archetype === 'SAFE' || cell.archetype === 'TOYROOM') &&
      (what === 'turret_sweep' || what === 'turret_sound')
    ) {
      return 'blocked_safe';
    }

    const S = CONFIG.ROOM_SIZE;
    const cx = (c + 0.5) * S;
    const cz = (r + 0.5) * S;

    if (what === 'crowbar') {
      const slot = this._findFreeWallSpot(r, c, cell);
      this._spawnWallCrowbarBox(cx, cz, cell, slot.dir, group, slot.offset);
      return true;
    }
    if (what === 'suit') {
      const slot = this._findFreeWallSpot(r, c, cell);
      this._spawnWallHazmatSuit(cx, cz, cell, slot.dir, group, slot.offset);
      return true;
    }
    if (what === 'ball') {
      const pt = this._findFreeFloorSpot(r, c, 0.65, playerPos, false);
      this._spawnPickupBall(pt.x, pt.z, cell, group);
      return true;
    }
    if (what === 'fragment') {
      const pt = this._findFreeFloorSpot(r, c, 0.65, playerPos, false);
      this._spawnMapFragment(pt.x, pt.z, cell, group);
      return true;
    }
    if (what === 'turret_sweep' || what === 'turret_sound') {
      const tType = what === 'turret_sound' ? 'sound' : 'sweep';
      const pt = this._findFreeFloorSpot(r, c, 1.05, playerPos, true);
      this._spawnTurret(tType, pt.x, pt.z, cell, Math.random() * Math.PI * 2, group);
      return true;
    }
    return false;
  }

  dispose() {
    for (const cc of this.cctvConsoles) {
      for (const s of cc.screens) {
        if (s.rt) s.rt.dispose();
        if (s.hudTex) s.hudTex.dispose();
      }
    }
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}
