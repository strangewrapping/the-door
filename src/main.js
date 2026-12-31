import './style.css';
import * as THREE from 'three';
import { CONFIG, ROOM_ARCHETYPES } from './game/config.js';
import { generateLayout, getRadiationStatus } from './game/layoutGenerator.js';
import { createWastelandMaterials } from './game/textures.js';
import { WastelandWorld } from './game/worldBuilder.js';
import { HandheldMap, ITEM_DEFS } from './game/handheldMap.js';
import { PlayerController } from './game/playerController.js';
import { soundEngine } from './game/sound.js';

// DOM Elements
const canvas = document.getElementById('game-canvas');
const hud = document.getElementById('hud');
const hudRoomCode = document.getElementById('hud-room-code');
const hudRoomType = document.getElementById('hud-room-type');
const hudVisited = document.getElementById('hud-visited');
const hudSeed = document.getElementById('hud-seed');
const hudActiveDoor = document.getElementById('hud-active-door');
const hudMapMode = document.getElementById('hud-map-mode');
const bioPanel = document.getElementById('bio-panel');
const bioStatus = document.getElementById('bio-status');
const radFlash = document.getElementById('rad-flash');
const hurtSnowCanvas = document.getElementById('hurt-snow-canvas');
const hurtSnowCtx = hurtSnowCanvas.getContext('2d');
hurtSnowCanvas.width = 360;
hurtSnowCanvas.height = 202;
const interactPrompt = document.getElementById('interact-prompt');
const sprintBadge = document.getElementById('sprint-badge');
const hotbarSlots = Array.from(document.querySelectorAll('.hotbar-slot'));
const overlay = document.getElementById('overlay');
const overlayStatus = document.getElementById('overlay-status');
const btnStart = document.getElementById('btn-start');
const btnRegen = document.getElementById('btn-regen');
const exitBanner = document.getElementById('exit-banner');
const btnContinue = document.getElementById('btn-continue');
const btnNewLayout = document.getElementById('btn-new-layout');
const gameoverBanner = document.getElementById('gameover-banner');
const btnRetrySame = document.getElementById('btn-retry-same');
const btnRetryNew = document.getElementById('btn-retry-new');

// Settings DOM
const inputSens = document.getElementById('input-sens');
const valSens = document.getElementById('val-sens');
const inputFov = document.getElementById('input-fov');
const valFov = document.getElementById('val-fov');

const STORAGE_KEY = 'sector_8x12_settings_v1';
const MAX_RAD_HITS = 3;

// Renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.autoClear = false;

// Main World Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x110e0b);
scene.fog = new THREE.FogExp2(0x14100c, 0.03);

const camera = new THREE.PerspectiveCamera(
  CONFIG.DEFAULT_FOV,
  window.innerWidth / window.innerHeight,
  0.1,
  82
);
scene.add(camera);

const hemiLight = new THREE.HemisphereLight(0x8a7558, 0x241d16, 0.45);
scene.add(hemiLight);

// Floating wasteland dust particles
const dustCount = 260;
const dustPositions = new Float32Array(dustCount * 3);
for (let i = 0; i < dustCount; i++) {
  dustPositions[i * 3] = (Math.random() - 0.5) * 26;
  dustPositions[i * 3 + 1] = Math.random() * CONFIG.ROOM_HEIGHT;
  dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 26;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
const dustMat = new THREE.PointsMaterial({
  color: 0xd9c29e,
  size: 0.042,
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
});
const dustPoints = new THREE.Points(dustGeo, dustMat);
scene.add(dustPoints);

const materials = createWastelandMaterials();
const equipment = new HandheldMap();

let layout = null;
let world = null;
let visitedCount = 1;
let lastRoomKey = '';
let lastMapYaw = 999;
let exitTriggered = false;
let gameOver = false;
let radHits = 0;
let toastText = '';
let toastTimer = 0;
let radFlashTimer = 0;
let hurtSnowTimer = 0;
let hurtSnowDuration = 1.65;
let pendingTimers = [];

function scheduleTimer(fn, ms) {
  const id = window.setTimeout(() => {
    pendingTimers = pendingTimers.filter((t) => t !== id);
    fn();
  }, ms);
  pendingTimers.push(id);
  return id;
}

function clearAllTimers() {
  for (const id of pendingTimers) {
    window.clearTimeout(id);
  }
  pendingTimers = [];
}

function renderHurtSnow(dt) {
  if (hurtSnowTimer <= 0) {
    if (hurtSnowCanvas.style.opacity !== '0') {
      hurtSnowCanvas.style.opacity = '0';
    }
    return;
  }

  hurtSnowTimer = Math.max(0, hurtSnowTimer - dt);
  const p = hurtSnowTimer / hurtSnowDuration; // 1 -> 0
  const alpha = Math.min(0.92, Math.pow(p, 0.55) * 0.98);
  hurtSnowCanvas.style.opacity = alpha.toFixed(3);

  const W = hurtSnowCanvas.width;
  const H = hurtSnowCanvas.height;
  const img = hurtSnowCtx.createImageData(W, H);
  const data = img.data;

  // Mixed red & gray static snow grains
  for (let i = 0; i < data.length; i += 4) {
    const rRoll = Math.random();
    if (rRoll < 0.42) {
      // Blood / crimson radiation snow
      const intensity = 110 + Math.floor(Math.random() * 145);
      data[i] = intensity;
      data[i + 1] = Math.floor(intensity * 0.14);
      data[i + 2] = Math.floor(intensity * 0.14);
      data[i + 3] = 220;
    } else if (rRoll < 0.84) {
      // Gray / ash static snow
      const g = 55 + Math.floor(Math.random() * 175);
      data[i] = g;
      data[i + 1] = g;
      data[i + 2] = g;
      data[i + 3] = 205;
    } else {
      // Dark void specks
      data[i] = 24;
      data[i + 1] = 10;
      data[i + 2] = 10;
      data[i + 3] = 190;
    }
  }
  hurtSnowCtx.putImageData(img, 0, 0);

  // Horizontal red & gray tear bands
  const bandCount = 6 + Math.floor(p * 10);
  for (let b = 0; b < bandCount; b++) {
    const by = Math.random() * H;
    const bh = 2 + Math.random() * 10;
    hurtSnowCtx.fillStyle =
      Math.random() < 0.55
        ? `rgba(220, 35, 30, ${0.28 + Math.random() * 0.35})`
        : `rgba(195, 195, 195, ${0.25 + Math.random() * 0.3})`;
    hurtSnowCtx.fillRect(0, by, W, bh);
  }
}

function showToast(msg, duration = 1.8) {
  toastText = msg;
  toastTimer = duration;
}

function updateBioUI() {
  bioPanel.classList.remove('rad-0', 'rad-1', 'rad-2', 'rad-3');
  const clamped = Math.min(MAX_RAD_HITS, radHits);
  bioPanel.classList.add(`rad-${clamped}`);
  if (clamped === 0) {
    bioStatus.textContent = '正常 0/3';
  } else if (clamped === 1) {
    bioStatus.textContent = '受辐射 1/3';
  } else if (clamped === 2) {
    bioStatus.textContent = '危重 2/3';
  } else {
    bioStatus.textContent = '致命 3/3';
  }
}

function triggerRadiationHit(roomCode, door) {
  if (gameOver) return;
  radHits = Math.min(MAX_RAD_HITS, radHits + 1);
  updateBioUI();

  // Scream + camera recoil/shake + red-gray snow overlay
  soundEngine.playRadiationScream();
  if (door) {
    player.triggerHurtRecoil(door.cx, door.cz, 1.45);
  }
  radFlash.classList.add('active');
  radFlashTimer = 1.15;
  hurtSnowDuration = 1.65;
  hurtSnowTimer = hurtSnowDuration;

  // Automatically slam the radiation room door shut shortly after exposure
  if (door) {
    scheduleTimer(() => {
      if (world && world.closeDoor(door)) {
        soundEngine.playDoorSlide(true);
        updateActiveDoorHud();
        forceRedrawMap();
      }
    }, 950);
  }

  if (radHits >= MAX_RAD_HITS) {
    gameOver = true;
    showToast(`☢ ${roomCode} 强辐射致命！舱门已自动封锁`, 2.2);
    scheduleTimer(() => {
      player.unlock();
      gameoverBanner.classList.remove('hidden');
    }, 1250);
  } else if (radHits === 1) {
    showToast(`☢ 开启辐射舱室 ${roomCode}！受创 1/3（生命体征转橙，舱门即将自动关闭）`, 2.8);
  } else if (radHits === 2) {
    showToast(`☢ 严重警告：开启辐射舱室 ${roomCode}！受创 2/3（生命体征转红，再中一次致死）`, 3.2);
  }
}

function updateHotbarUI() {
  const { leftItem, rightItem } = equipment.getEquippedState();
  for (const el of hotbarSlots) {
    const id = el.dataset.item;
    const badge = el.querySelector('.slot-hand-badge');
    el.classList.remove('is-left', 'is-right');
    if (id === rightItem) {
      el.classList.add('is-right');
      badge.textContent = '右手';
    } else if (id === leftItem) {
      el.classList.add('is-left');
      badge.textContent = '左手';
    } else {
      badge.textContent = '';
    }
  }
}

function trySwipeDoor() {
  if (!world || gameOver || player.isHurtLocked()) return;
  const door = world.getNearestDoor(player.position.x, player.position.z);
  if (!door) {
    showToast('面前没有可刷卡的防爆门', 1.2);
    return;
  }

  if (!equipment.hasItemInHands('keycard')) {
    showToast('需手持「权限门卡」才可刷卡（滚轮或按 1 切出）', 1.8);
    return;
  }

  const playerRoom = player.getRoomCoords();
  const res = world.swipeDoor(door, playerRoom);
  if (!res) return;

  soundEngine.playCardBeep(res.opened);
  if (res.stage === 'both_open' && res.door.hasGlassDoor && layout.cells[playerRoom.r][playerRoom.c].isSafeRoom) {
    soundEngine.playGlassSlide();
  } else {
    soundEngine.playDoorSlide(false);
  }
  equipment.triggerKeycardSwipe(res.opened);
  updateActiveDoorHud();
  forceRedrawMap();

  if (res.opened) {
    const targetCell = world.getTargetRoomAcrossDoor(res.door, playerRoom);

    // Stage 1 inside Safe Room: blast door opened, transparent glass door stays closed & shields radiation!
    if (res.stage === 'blast_only' && res.shielded) {
      if (targetCell && !targetCell.visited) {
        targetCell.visited = true;
        visitedCount++;
        hudVisited.textContent = String(visitedCount);
      }
      forceRedrawMap();

      if (targetCell && targetCell.hasRadiationSource) {
        soundEngine.playShieldBlockPing();
        showToast(
          `🛡️ 联通门已开 · 透明隔离门已阻挡 ${targetCell.code} 强辐射！（再刷一次将开启透明门）`,
          3.0
        );
      } else if (targetCell) {
        showToast(
          `已开启联通门（透明门密闭中 · ${targetCell.code} 无辐射，再刷一次开启透明门）`,
          2.2
        );
      }
      return;
    }

    if (targetCell && targetCell.hasRadiationSource) {
      if (!targetCell.visited) {
        targetCell.visited = true;
        visitedCount++;
        hudVisited.textContent = String(visitedCount);
      }
      forceRedrawMap();
      showToast(`☢ 警告：${targetCell.code} 顶部裂缝强辐射泄出！`, 1.4);
      // Brief beat as the door cracks open revealing the green-lit rift, then trigger injury + scream + auto-close
      const openedDoor = res.door;
      scheduleTimer(() => {
        triggerRadiationHit(targetCell.code, openedDoor);
      }, 220);
      return;
    }
  }

  if (res.opened && res.stage === 'both_open' && res.door.hasGlassDoor && layout.cells[playerRoom.r][playerRoom.c].isSafeRoom) {
    showToast(`已开启透明隔离门，可通行 ${res.door.label}`, 1.6);
  } else if (res.opened && res.closedOther) {
    showToast(`已刷卡开启 ${res.door.label}（上一扇门已立即关闭）`, 2.0);
  } else if (res.opened) {
    showToast(`已刷卡开启 ${res.door.label}`, 1.5);
  } else {
    showToast(`已刷卡关闭 ${res.door.label}`, 1.4);
  }
}

/**
 * Left-Click uses Left Hand item; Right-Click uses Right Hand item.
 */
function useHand(hand) {
  if (gameOver) return;
  const state = equipment.getEquippedState();
  const itemId = hand === 'left' ? state.leftItem : state.rightItem;
  if (itemId === 'keycard') {
    trySwipeDoor();
  } else if (itemId === 'map' || itemId === 'camcorder') {
    equipment.toggleRaiseHand(hand);
  }
}

const player = new PlayerController(camera, canvas, {
  onLockChange(locked) {
    if (locked) {
      overlay.classList.add('hidden');
      exitBanner.classList.add('hidden');
      gameoverBanner.classList.add('hidden');
      hud.classList.remove('hidden');
      btnStart.textContent = '继续探索';
    } else {
      if (exitBanner.classList.contains('hidden') && gameoverBanner.classList.contains('hidden')) {
        overlay.classList.remove('hidden');
      }
    }
  },
  onMouseMove(dx, dy) {
    equipment.addMouseSway(dx, dy);
  },
  onSwapHands() {
    if (gameOver) return;
    equipment.swapHands(() => {
      updateHotbarUI();
    });
  },
  onScrollRightItem(dir) {
    if (gameOver) return;
    equipment.cycleRightItem(dir, () => {
      updateHotbarUI();
    });
  },
  onSelectHotbarSlot(slotIdx) {
    if (gameOver) return;
    const def = ITEM_DEFS[slotIdx];
    if (!def) return;
    equipment.selectRightItem(def.id, () => {
      updateHotbarUI();
    });
  },
  onUseLeftHand() {
    useHand('left');
  },
  onUseRightHand() {
    useHand('right');
  },
  onToggleMap() {
    if (gameOver) return;
    equipment.toggleRaiseMap();
  },
  onInteract() {
    trySwipeDoor();
  },
  onToggleMapReveal() {
    if (gameOver) return;
    const full = equipment.toggleRevealAll();
    hudMapMode.textContent = full
      ? '地图: 全图布局预览 [G 切回迷雾]'
      : '地图: 探索迷雾 [G 切换全图]';
    forceRedrawMap();
  },
  onRegenerate() {
    buildNewFacility();
  },
});

// Settings persistence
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
    // ignore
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
    // ignore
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
updateHotbarUI();

function updateActiveDoorHud() {
  if (world && world.activeDoor) {
    const isShielded = world.activeDoor.hasGlassDoor && world.activeDoor.glassTargetOpen === 0;
    hudActiveDoor.textContent = isShielded
      ? `${world.activeDoor.label} (透明门隔离中)`
      : world.activeDoor.label;
    hudActiveDoor.classList.add('open');
  } else {
    hudActiveDoor.textContent = '无 (全部密闭)';
    hudActiveDoor.classList.remove('open');
  }
}

function forceRedrawMap() {
  if (!layout) return;
  const { r, c } = player.getRoomCoords();
  equipment.redraw(layout, r, c, player.yaw, world ? world.activeDoor : null);
  lastMapYaw = player.yaw;
}

function updateRoomHud(r, c) {
  const cell = layout.cells[r][c];
  const arch = ROOM_ARCHETYPES[cell.archetype] || ROOM_ARCHETYPES.BUNKER;
  hudRoomCode.textContent = cell.code;
  hudRoomType.textContent = cell.hasRadiationSource ? '☢ 辐射源舱室 // RADIATION SOURCE' : arch.label;
  hudVisited.textContent = String(visitedCount);
}

function buildNewFacility(seed) {
  clearAllTimers();
  if (world) {
    world.dispose();
    world = null;
  }

  layout = generateLayout(seed);
  world = new WastelandWorld(scene, materials, layout);
  visitedCount = 1;
  exitTriggered = false;
  gameOver = false;
  radHits = 0;
  hurtSnowTimer = 0;
  radFlashTimer = 0;
  radFlash.classList.remove('active');
  hurtSnowCanvas.style.opacity = '0';
  lastRoomKey = `${layout.start.r}_${layout.start.c}`;
  updateBioUI();
  gameoverBanner.classList.add('hidden');
  exitBanner.classList.add('hidden');

  const startCell = layout.cells[layout.start.r][layout.start.c];
  let startYaw = -Math.PI * 0.5;
  if (startCell.doors.E) startYaw = -Math.PI * 0.5;
  else if (startCell.doors.S) startYaw = Math.PI;
  else if (startCell.doors.N) startYaw = 0;

  player.teleportToRoom(layout.start.r, layout.start.c, startYaw);

  hudSeed.textContent = `#${layout.seed}`;
  overlayStatus.textContent = `当前种子 #${layout.seed} · 入口 ${layout.start.code} → 单门出口 ${layout.exit.code} (主路线 ${layout.exit.minSteps} 步) · 安全屋 ${layout.safeRooms.length} 间 · 辐射源 ${layout.radiationSources.length} 处`;
  updateRoomHud(layout.start.r, layout.start.c);
  updateActiveDoorHud();
  forceRedrawMap();
}

btnStart.addEventListener('click', () => {
  if (gameOver) {
    buildNewFacility(layout ? layout.seed : undefined);
  }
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

btnRetrySame.addEventListener('click', () => {
  buildNewFacility(layout ? layout.seed : undefined);
  player.lock();
});

btnRetryNew.addEventListener('click', () => {
  buildNewFacility();
  player.lock();
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  equipment.onResize(w, h);
});

buildNewFacility();

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  if (radFlashTimer > 0) {
    radFlashTimer -= dt;
    if (radFlashTimer <= 0) {
      radFlash.classList.remove('active');
    }
  }
  renderHurtSnow(dt);

  if (world && layout) {
    player.update(dt, world);
    const room = player.getRoomCoords();
    const roomKey = `${room.r}_${room.c}`;
    const cell = layout.cells[room.r][room.c];
    const radStatus = getRadiationStatus(layout, room.r, room.c);

    if (roomKey !== lastRoomKey) {
      lastRoomKey = roomKey;
      if (!cell.visited) {
        cell.visited = true;
        visitedCount++;
      }
      updateRoomHud(room.r, room.c);
      forceRedrawMap();

      if (!gameOver && cell.archetype === 'EXIT' && !exitTriggered) {
        exitTriggered = true;
        player.unlock();
        exitBanner.classList.remove('hidden');
      }
    } else if (Math.abs(player.yaw - lastMapYaw) > 0.055) {
      forceRedrawMap();
    }

    if (equipment.hasItemInHands('camcorder')) {
      equipment.updateCamcorderScreen(elapsed, cell.code, radStatus);
    }

    if (player.isLocked && player.isSprinting) {
      sprintBadge.classList.remove('hidden');
    } else {
      sprintBadge.classList.add('hidden');
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
    }

    if (player.isLocked && !gameOver) {
      const nearDoor = world.getNearestDoor(player.position.x, player.position.z);
      if (toastTimer > 0) {
        interactPrompt.textContent = toastText;
        interactPrompt.classList.remove('hidden');
      } else if (nearDoor) {
        const eq = equipment.getEquippedState();
        const cardBtn =
          eq.leftItem === 'keycard'
            ? '左键 / E'
            : eq.rightItem === 'keycard'
              ? '右键 / E'
              : null;

        if (!cardBtn) {
          interactPrompt.textContent = `靠近 ${nearDoor.label} · 请先切出「权限门卡」(滚轮 / 1)`;
        } else if (nearDoor.hasGlassDoor && cell.isSafeRoom) {
          const isBlastOnly =
            world.activeDoor === nearDoor &&
            nearDoor.targetOpen === 1 &&
            nearDoor.glassTargetOpen === 0;
          const isBothOpen =
            world.activeDoor === nearDoor &&
            nearDoor.targetOpen === 1 &&
            nearDoor.glassTargetOpen === 1;
          if (isBlastOnly) {
            const targetCell = world.getTargetRoomAcrossDoor(nearDoor, room);
            if (targetCell && targetCell.hasRadiationSource) {
              interactPrompt.textContent = `⚠ 透明门外 ${targetCell.code} 存在强辐射！[${cardBtn}] 强行开启透明门（会受伤）`;
            } else {
              interactPrompt.textContent = `[${cardBtn}] 开启透明隔离门通行 (${nearDoor.label})`;
            }
          } else if (isBothOpen) {
            interactPrompt.textContent = `[${cardBtn}] 刷门卡关闭双层门 (${nearDoor.label})`;
          } else {
            interactPrompt.textContent = `[${cardBtn}] 先开联通门侦查（透明门保持隔离 · ${nearDoor.label}）`;
          }
        } else {
          const isCurrentOpen = world.activeDoor === nearDoor && nearDoor.targetOpen === 1;
          interactPrompt.textContent = isCurrentOpen
            ? `[${cardBtn}] 刷门卡关闭 (${nearDoor.label})`
            : world.activeDoor
              ? `[${cardBtn}] 刷门卡开启 (${nearDoor.label} · 将关闭上一扇门)`
              : `[${cardBtn}] 刷门卡开启 (${nearDoor.label})`;
        }
        interactPrompt.classList.remove('hidden');
      } else {
        interactPrompt.classList.add('hidden');
      }
    } else {
      interactPrompt.classList.add('hidden');
    }

    dustPoints.position.set(
      player.position.x,
      Math.sin(elapsed * 0.4) * 0.2,
      player.position.z
    );

    world.update(dt, elapsed, player.position, room);
    equipment.update(dt, player.moveSpeedRatio);
  }

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(equipment.scene, equipment.camera);
}

animate();
