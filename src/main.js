import './style.css';
import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES } from './game/config.js';
import { generateLayout } from './game/layoutGenerator.js';
import { createWastelandMaterials } from './game/textures.js';
import { WastelandWorld } from './game/worldBuilder.js';
import { HandheldMap } from './game/handheldMap.js';
import { PlayerController } from './game/playerController.js';

// DOM Elements
const canvas = document.getElementById('game-canvas');
const hud = document.getElementById('hud');
const hudRoomCode = document.getElementById('hud-room-code');
const hudRoomType = document.getElementById('hud-room-type');
const hudVisited = document.getElementById('hud-visited');
const hudSeed = document.getElementById('hud-seed');
const hudMapMode = document.getElementById('hud-map-mode');
const interactPrompt = document.getElementById('interact-prompt');
const overlay = document.getElementById('overlay');
const overlayStatus = document.getElementById('overlay-status');
const btnStart = document.getElementById('btn-start');
const btnRegen = document.getElementById('btn-regen');
const exitBanner = document.getElementById('exit-banner');
const btnContinue = document.getElementById('btn-continue');
const btnNewLayout = document.getElementById('btn-new-layout');

// Renderer (autoClear=false so we can render the handheld map viewmodel cleanly on top)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.autoClear = false;

// Main World Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x110e0b);
scene.fog = new THREE.FogExp2(0x14100c, 0.052);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 45);
scene.add(camera);

// Base wasteland ambient fill
const hemiLight = new THREE.HemisphereLight(0x8a7558, 0x241d16, 0.42);
scene.add(hemiLight);

// Floating wasteland dust particles following player
const dustCount = 220;
const dustPositions = new Float32Array(dustCount * 3);
for (let i = 0; i < dustCount; i++) {
  dustPositions[i * 3] = (Math.random() - 0.5) * 18;
  dustPositions[i * 3 + 1] = Math.random() * CONFIG.ROOM_HEIGHT;
  dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 18;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
const dustMat = new THREE.PointsMaterial({
  color: 0xd9c29e,
  size: 0.032,
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
});
const dustPoints = new THREE.Points(dustGeo, dustMat);
scene.add(dustPoints);

// Shared materials & handheld map
const materials = createWastelandMaterials();
const handheldMap = new HandheldMap();

let layout = null;
let world = null;
let visitedCount = 1;
let lastRoomKey = '';
let lastMapYaw = 999;
let exitTriggered = false;

const player = new PlayerController(camera, canvas, {
  onLockChange(locked) {
    if (locked) {
      overlay.classList.add('hidden');
      exitBanner.classList.add('hidden');
      hud.classList.remove('hidden');
    } else {
      if (exitBanner.classList.contains('hidden')) {
        overlay.classList.remove('hidden');
      }
    }
  },
  onMouseMove(dx, dy) {
    handheldMap.addMouseSway(dx, dy);
  },
  onToggleMap() {
    handheldMap.toggleRaise();
  },
  onToggleMapReveal() {
    const full = handheldMap.toggleRevealAll();
    hudMapMode.textContent = full
      ? '地图: 全图布局预览 [G 切回迷雾]'
      : '地图: 探索迷雾 [G 切换全图]';
    forceRedrawMap();
  },
  onInteract() {
    if (!world) return;
    const door = world.getNearestDoor(player.position.x, player.position.z, 3.2);
    if (door) {
      world.toggleDoor(door);
    }
  },
  onRegenerate() {
    buildNewFacility();
  },
});

function forceRedrawMap() {
  if (!layout) return;
  const { r, c } = player.getRoomCoords();
  handheldMap.redraw(layout, r, c, player.yaw);
  lastMapYaw = player.yaw;
}

function updateRoomHud(r, c) {
  const cell = layout.cells[r][c];
  const arch = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
  hudRoomCode.textContent = cell.code;
  hudRoomType.textContent = arch.label;
  hudVisited.textContent = String(visitedCount);
}

function buildNewFacility(seed) {
  if (world) {
    world.dispose();
    world = null;
  }

  layout = generateLayout(seed);
  world = new WastelandWorld(scene, materials, layout);
  visitedCount = 1;
  exitTriggered = false;
  lastRoomKey = '';

  // Face toward an open doorway in the starting room
  const startCell = layout.cells[layout.start.r][layout.start.c];
  let startYaw = -Math.PI * 0.5; // East
  if (startCell.doors.E) startYaw = -Math.PI * 0.5;
  else if (startCell.doors.S) startYaw = Math.PI;
  else if (startCell.doors.N) startYaw = 0;

  player.teleportToRoom(layout.start.r, layout.start.c, startYaw);

  hudSeed.textContent = `#${layout.seed}`;
  overlayStatus.textContent = `当前 8×12 布局种子 #${layout.seed} · 入口 ${layout.start.code} → 出口 ${layout.exit.code} (最短 ${layout.exit.minSteps} 间)`;
  updateRoomHud(layout.start.r, layout.start.c);
  forceRedrawMap();
}

// UI Buttons
btnStart.addEventListener('click', () => {
  player.lock();
});

btnRegen.addEventListener('click', () => {
  buildNewFacility();
});

btnContinue.addEventListener('click', () => {
  exitBanner.classList.add('hidden');
  player.lock();
});

btnNewLayout.addEventListener('click', () => {
  exitBanner.classList.add('hidden');
  buildNewFacility();
  player.lock();
});

// Resize handler
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  handheldMap.onResize(w, h);
});

// Initialize initial 8x12 facility
buildNewFacility();

// Main loop
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  if (world && layout) {
    player.update(dt, world);
    const room = player.getRoomCoords();
    const roomKey = `${room.r}_${room.c}`;

    // Mark newly entered room as explored and update HUD + handheld map
    if (roomKey !== lastRoomKey) {
      lastRoomKey = roomKey;
      const cell = layout.cells[room.r][room.c];
      if (!cell.visited) {
        cell.visited = true;
        visitedCount++;
      }
      updateRoomHud(room.r, room.c);
      forceRedrawMap();

      if (cell.archetype === 'EXIT' && !exitTriggered) {
        exitTriggered = true;
        player.unlock();
        exitBanner.classList.remove('hidden');
      }
    } else if (Math.abs(player.yaw - lastMapYaw) > 0.055) {
      // Smoothly refresh heading arrow on handheld map as player turns
      forceRedrawMap();
    }

    // Update nearby door prompt
    if (player.isLocked) {
      const nearDoor = world.getNearestDoor(player.position.x, player.position.z, 3.0);
      if (nearDoor) {
        interactPrompt.textContent =
          nearDoor.openAmount > 0.5 ? '[E] 关闭气密防爆门' : '[E] 开启气密防爆门';
        interactPrompt.classList.remove('hidden');
      } else {
        interactPrompt.classList.add('hidden');
      }
    } else {
      interactPrompt.classList.add('hidden');
    }

    // Keep dust cloud centered near player with gentle drift
    dustPoints.position.set(
      player.position.x,
      Math.sin(elapsed * 0.4) * 0.15,
      player.position.z
    );

    world.update(dt, elapsed, player.position, room);
    handheldMap.update(dt, player.moveSpeedRatio);
  }

  // Dual-pass render: 3D wasteland world first, then handheld map overlay without wall clipping
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(handheldMap.scene, handheldMap.camera);
}

animate();
