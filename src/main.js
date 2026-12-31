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
const hudActiveDoor = document.getElementById('hud-active-door');
const hudMapMode = document.getElementById('hud-map-mode');
const interactPrompt = document.getElementById('interact-prompt');
const sprintBadge = document.getElementById('sprint-badge');
const overlay = document.getElementById('overlay');
const overlayStatus = document.getElementById('overlay-status');
const btnStart = document.getElementById('btn-start');
const btnRegen = document.getElementById('btn-regen');
const exitBanner = document.getElementById('exit-banner');
const btnContinue = document.getElementById('btn-continue');
const btnNewLayout = document.getElementById('btn-new-layout');

// Settings DOM
const inputSens = document.getElementById('input-sens');
const valSens = document.getElementById('val-sens');
const inputFov = document.getElementById('input-fov');
const valFov = document.getElementById('val-fov');

const STORAGE_KEY = 'sector_8x12_settings_v1';

// Renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.autoClear = false;

// Main World Scene (fog & far plane scaled for 24m x 24m chambers)
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x110e0b);
scene.fog = new THREE.FogExp2(0x14100c, 0.021);

const camera = new THREE.PerspectiveCamera(
  CONFIG.DEFAULT_FOV,
  window.innerWidth / window.innerHeight,
  0.1,
  115
);
scene.add(camera);

const hemiLight = new THREE.HemisphereLight(0x8a7558, 0x241d16, 0.45);
scene.add(hemiLight);

// Floating wasteland dust particles scaled to 24m chamber
const dustCount = 320;
const dustPositions = new Float32Array(dustCount * 3);
for (let i = 0; i < dustCount; i++) {
  dustPositions[i * 3] = (Math.random() - 0.5) * 34;
  dustPositions[i * 3 + 1] = Math.random() * CONFIG.ROOM_HEIGHT;
  dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 34;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
const dustMat = new THREE.PointsMaterial({
  color: 0xd9c29e,
  size: 0.05,
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
});
const dustPoints = new THREE.Points(dustGeo, dustMat);
scene.add(dustPoints);

const materials = createWastelandMaterials();
const handheldMap = new HandheldMap();

let layout = null;
let world = null;
let visitedCount = 1;
let lastRoomKey = '';
let lastMapYaw = 999;
let exitTriggered = false;
let swipeToastText = '';
let swipeToastTimer = 0;

const player = new PlayerController(camera, canvas, {
  onLockChange(locked) {
    if (locked) {
      overlay.classList.add('hidden');
      exitBanner.classList.add('hidden');
      hud.classList.remove('hidden');
      btnStart.textContent = '继续探索';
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
    const door = world.getNearestDoor(player.position.x, player.position.z);
    if (!door) return;
    const res = world.swipeDoor(door);
    if (!res) return;

    handheldMap.triggerKeycardSwipe(res.opened);
    updateActiveDoorHud();
    forceRedrawMap();

    if (res.opened && res.closedOther) {
      swipeToastText = `已刷卡开启 ${res.door.label}（上一扇门已立即关闭）`;
      swipeToastTimer = 2.0;
    } else if (res.opened) {
      swipeToastText = `已刷卡开启 ${res.door.label}`;
      swipeToastTimer = 1.6;
    } else {
      swipeToastText = `已刷卡关闭 ${res.door.label}`;
      swipeToastTimer = 1.4;
    }
  },
  onRegenerate() {
    buildNewFacility();
  },
});

// Load & bind Settings (Sensitivity + FOV)
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.sens === 'number') {
      inputSens.value = String(saved.sens);
      player.setSensitivityMultiplier(saved.sens);
      valSens.textContent = `${saved.sens.toFixed(2)}x`;
    }
    if (typeof saved.fov === 'number') {
      inputFov.value = String(saved.fov);
      player.setBaseFov(saved.fov);
      valFov.textContent = `${saved.fov}°`;
    }
  } catch {
    // ignore storage errors
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        sens: Number(inputSens.value),
        fov: Number(inputFov.value),
      })
    );
  } catch {
    // ignore storage errors
  }
}

inputSens.addEventListener('input', () => {
  const v = Number(inputSens.value);
  player.setSensitivityMultiplier(v);
  valSens.textContent = `${v.toFixed(2)}x`;
  saveSettings();
});

inputFov.addEventListener('input', () => {
  const v = Number(inputFov.value);
  player.setBaseFov(v);
  valFov.textContent = `${v}°`;
  saveSettings();
});

loadSettings();

function updateActiveDoorHud() {
  if (world && world.activeDoor) {
    hudActiveDoor.textContent = world.activeDoor.label;
    hudActiveDoor.classList.add('open');
  } else {
    hudActiveDoor.textContent = '无 (全部密闭)';
    hudActiveDoor.classList.remove('open');
  }
}

function forceRedrawMap() {
  if (!layout) return;
  const { r, c } = player.getRoomCoords();
  handheldMap.redraw(layout, r, c, player.yaw, world ? world.activeDoor : null);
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

  const startCell = layout.cells[layout.start.r][layout.start.c];
  let startYaw = -Math.PI * 0.5;
  if (startCell.doors.E) startYaw = -Math.PI * 0.5;
  else if (startCell.doors.S) startYaw = Math.PI;
  else if (startCell.doors.N) startYaw = 0;

  player.teleportToRoom(layout.start.r, layout.start.c, startYaw);

  hudSeed.textContent = `#${layout.seed}`;
  overlayStatus.textContent = `当前 8×12 布局种子 #${layout.seed} · 入口 ${layout.start.code} → 出口 ${layout.exit.code} (最短 ${layout.exit.minSteps} 间)`;
  updateRoomHud(layout.start.r, layout.start.c);
  updateActiveDoorHud();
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

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  handheldMap.onResize(w, h);
});

buildNewFacility();

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  if (world && layout) {
    player.update(dt, world);
    const room = player.getRoomCoords();
    const roomKey = `${room.r}_${room.c}`;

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
      forceRedrawMap();
    }

    // Sprint badge visibility
    if (player.isLocked && player.isSprinting) {
      sprintBadge.classList.remove('hidden');
    } else {
      sprintBadge.classList.add('hidden');
    }

    // Interact prompt / swipe toast
    if (swipeToastTimer > 0) {
      swipeToastTimer -= dt;
    }

    if (player.isLocked) {
      const nearDoor = world.getNearestDoor(player.position.x, player.position.z);
      if (swipeToastTimer > 0) {
        interactPrompt.textContent = swipeToastText;
        interactPrompt.classList.remove('hidden');
      } else if (nearDoor) {
        const isCurrentOpen = world.activeDoor === nearDoor && nearDoor.targetOpen === 1;
        interactPrompt.textContent = isCurrentOpen
          ? `[E / 左键] 刷门卡关闭 (${nearDoor.label})`
          : world.activeDoor
            ? `[E / 左键] 刷门卡开启 (${nearDoor.label} · 将关闭上一扇门)`
            : `[E / 左键] 刷门卡开启 (${nearDoor.label})`;
        interactPrompt.classList.remove('hidden');
      } else {
        interactPrompt.classList.add('hidden');
      }
    } else {
      interactPrompt.classList.add('hidden');
    }

    dustPoints.position.set(
      player.position.x,
      Math.sin(elapsed * 0.4) * 0.25,
      player.position.z
    );

    world.update(dt, elapsed, player.position, room);
    handheldMap.update(dt, player.moveSpeedRatio);
  }

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(handheldMap.scene, handheldMap.camera);
}

animate();
