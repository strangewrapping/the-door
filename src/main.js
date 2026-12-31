import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CONFIG, ROOM_ARCHETYPES } from './game/config.js';
import {
  generateLayout,
  getRadiationStatus,
  spreadDynamicRadiation,
} from './game/layoutGenerator.js';
import { createWastelandMaterials, createIndustrialEnvironment } from './game/textures.js';
import { WastelandWorld } from './game/worldBuilder.js';
import { HandheldMap } from './game/handheldMap.js';
import { InventoryManager, ITEM_CATALOG } from './game/inventory.js';
import { PlayerController } from './game/playerController.js';
import { soundEngine } from './game/sound.js';
import { RunTelemetry } from './game/telemetry.js';

// DOM Elements
const canvas = document.getElementById('game-canvas');
const hud = document.getElementById('hud');
const hudRoomCode = document.getElementById('hud-room-code');
const hudRoomType = document.getElementById('hud-room-type');
const hudFps = document.getElementById('hud-fps');
const hudVisited = document.getElementById('hud-visited');
const hudSeed = document.getElementById('hud-seed');
const hudActiveDoor = document.getElementById('hud-active-door');
const hudSpreadCountdown = document.getElementById('hud-spread-countdown');
const hudMapMode = document.getElementById('hud-map-mode');
const bioPanel = document.getElementById('bio-panel');
const hpStatus = document.getElementById('hp-status');
const hpBar = document.getElementById('hp-bar');
const bioStatus = document.getElementById('bio-status');
const bioDoseBar = document.getElementById('bio-dose-bar');
const suitPanelRow = document.getElementById('suit-panel-row');
const suitStatus = document.getElementById('suit-status');
const suitBar = document.getElementById('suit-bar');
const suitVisor = document.getElementById('suit-visor');
const suitVisorHud = document.getElementById('suit-visor-hud');
const visorCracksMid = document.getElementById('visor-cracks-mid');
const visorCracksCrit = document.getElementById('visor-cracks-crit');
const radFlash = document.getElementById('rad-flash');
const adrenalineFx = document.getElementById('adrenaline-fx');
const hurtSnowCanvas = document.getElementById('hurt-snow-canvas');
const hurtSnowCtx = hurtSnowCanvas.getContext('2d');
hurtSnowCanvas.width = 360;
hurtSnowCanvas.height = 202;
const searchBarWrap = document.getElementById('search-bar-wrap');
const searchBarLabel = document.getElementById('search-bar-label');
const searchBarFill = document.getElementById('search-bar-fill');
const SEARCH_RING_CIRCUMFERENCE = 2 * Math.PI * 35;
if (searchBarFill) {
  searchBarFill.style.strokeDasharray = `${SEARCH_RING_CIRCUMFERENCE}`;
  searchBarFill.style.strokeDashoffset = `${SEARCH_RING_CIRCUMFERENCE}`;
}
const interactPrompt = document.getElementById('interact-prompt');
const sprintBadge = document.getElementById('sprint-badge');
const adrenalineBadge = document.getElementById('adrenaline-badge');
const godBadge = document.getElementById('god-badge');
const hudLeftSlotsEl = document.getElementById('hud-left-slots');
const hudRightSlotsEl = document.getElementById('hud-right-slots');
const inventoryModal = document.getElementById('inventory-modal');
const btnCloseInventory = document.getElementById('btn-close-inventory');
const invBodyDrop = document.getElementById('inv-body-drop');
const invBodyDropHint = document.getElementById('inv-body-drop-hint');
const invHpVal = document.getElementById('inv-hp-val');
const invHpFill = document.getElementById('inv-hp-fill');
const invRadVal = document.getElementById('inv-rad-val');
const invRadFill = document.getElementById('inv-rad-fill');
const invSuitVal = document.getElementById('inv-suit-val');
const invSuitFill = document.getElementById('inv-suit-fill');
const invBuffStatus = document.getElementById('inv-buff-status');
const invLeftListEl = document.getElementById('inv-left-list');
const invRightListEl = document.getElementById('inv-right-list');
const invBagGridEl = document.getElementById('inv-bag-grid');
const invInspectorEl = document.getElementById('inv-inspector');
const overlay = document.getElementById('overlay');
const overlayStatus = document.getElementById('overlay-status');
const overlayTelemetrySummary = document.getElementById('overlay-telemetry-summary');
const btnExportHistory = document.getElementById('btn-export-history');
const btnStart = document.getElementById('btn-start');
const btnRegen = document.getElementById('btn-regen');
const exitBanner = document.getElementById('exit-banner');
const exitTelemetryEl = document.getElementById('exit-telemetry');
const btnCopyExitTelemetry = document.getElementById('btn-copy-exit-telemetry');
const btnExportExitTelemetry = document.getElementById('btn-export-exit-telemetry');
const btnContinue = document.getElementById('btn-continue');
const btnNewLayout = document.getElementById('btn-new-layout');
const gameoverBanner = document.getElementById('gameover-banner');
const gameoverTitle = document.getElementById('gameover-title');
const gameoverSub = document.getElementById('gameover-sub');
const gameoverTelemetryEl = document.getElementById('gameover-telemetry');
const btnCopyGameoverTelemetry = document.getElementById('btn-copy-gameover-telemetry');
const btnExportGameoverTelemetry = document.getElementById('btn-export-gameover-telemetry');
const btnRetrySame = document.getElementById('btn-retry-same');
const btnRetryNew = document.getElementById('btn-retry-new');
const devConsole = document.getElementById('dev-console');
const consoleLog = document.getElementById('console-log');
const consoleForm = document.getElementById('console-form');
const consoleInput = document.getElementById('console-input');
const btnCloseConsole = document.getElementById('btn-close-console');
const consoleQuickBtns = Array.from(document.querySelectorAll('.console-cmd-btn'));
const consoleSelectRoom = document.getElementById('console-select-room');
const btnConsoleSetRoom = document.getElementById('btn-console-setroom');
const consoleSelectSpawn = document.getElementById('console-select-spawn');
const btnConsoleSpawn = document.getElementById('btn-console-spawn');
const consoleSelectGive = document.getElementById('console-select-give');
const btnConsoleGive = document.getElementById('btn-console-give');

const telemetry = new RunTelemetry();

// Settings DOM
const inputSens = document.getElementById('input-sens');
const valSens = document.getElementById('val-sens');
const inputFov = document.getElementById('input-fov');
const valFov = document.getElementById('val-fov');

const STORAGE_KEY = 'sector_8x12_settings_v1';

// Renderer (cap DPR at 1.5 for crisp visuals without over-burning fillrate on high-DPI displays)
const MAX_PIXEL_RATIO = Math.min(window.devicePixelRatio || 1, 1.5);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(MAX_PIXEL_RATIO);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.autoClear = false;

// Main World Scene + One-Time Baked Procedural Cold-Brutalist Industrial IBL
const industrialEnvMap = createIndustrialEnvironment(renderer);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0f12);
scene.fog = new THREE.FogExp2(0x0d1216, 0.028);
scene.environment = industrialEnvMap;
scene.environmentIntensity = 0.42;

const camera = new THREE.PerspectiveCamera(
  CONFIG.DEFAULT_FOV,
  window.innerWidth / window.innerHeight,
  0.1,
  82
);
scene.add(camera);

const hemiLight = new THREE.HemisphereLight(0x88a2b2, 0x1a2026, 0.4);
scene.add(hemiLight);

// Lightweight Post-Processing Pipeline: Half-Res High-Threshold Bloom + Subtle Film Grain & Vignette
const composerTarget = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
  type: THREE.HalfFloatType,
});
const composer = new EffectComposer(renderer, composerTarget);
composer.setPixelRatio(MAX_PIXEL_RATIO);
composer.setSize(window.innerWidth, window.innerHeight);

const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(
    Math.max(1, Math.floor(window.innerWidth * 0.5)),
    Math.max(1, Math.floor(window.innerHeight * 0.5))
  ),
  0.34, // strength: crisp emissive glow without washing out concrete
  0.42, // radius
  0.88 // threshold: only emissive lamps, LEDs, terminals & radiation rifts bloom
);
composer.addPass(bloomPass);

function syncBloomHalfRes(w, h) {
  const bw = Math.max(1, Math.floor(w * MAX_PIXEL_RATIO * 0.5));
  const bh = Math.max(1, Math.floor(h * MAX_PIXEL_RATIO * 0.5));
  bloomPass.setSize(bw, bh);
}
syncBloomHalfRes(window.innerWidth, window.innerHeight);

const FilmVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrainIntensity: { value: 0.022 },
    uVignetteStrength: { value: 0.34 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrainIntensity;
    uniform float uVignetteStrength;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      float vig = 1.0 - smoothstep(0.36, 0.88, dist) * uVignetteStrength;
      float grain = (hash12(vUv * 512.0 + fract(uTime * 17.3) * 100.0) - 0.5) * uGrainIntensity;
      col.rgb = max(col.rgb * vig + vec3(grain), 0.0);
      gl_FragColor = col;
    }
  `,
};
const filmVignettePass = new ShaderPass(FilmVignetteShader);
composer.addPass(filmVignettePass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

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
equipment.scene.environment = industrialEnvMap;
equipment.scene.environmentIntensity = 0.48;
const inventory = new InventoryManager();

let layout = null;
let world = null;
let visitedCount = 1;
let lastRoomKey = '';
let lastMapYaw = 999;
let exitTriggered = false;
let gameOver = false;
let playerHp = CONFIG.HP_MAX;
let radDose = 0; // Continuous radiation dose 0..100
let suitDurability = 0; // 0 = no hazmat suit, >0..100 = equipped
let adrenalineTimer = 0;
let godMode = false;
let consoleOpen = false;
let inventoryOpen = false;
let dragSource = null; // { zone, idx, itemId }
let doorOpenCount = 0;
let roomTransitionCount = 0;
let dynamicSpreadCount = 0;
let activeSearch = null; // { prop, progress, duration, tickTimer }
let geigerCooldown = 0;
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
  // Keep alive traversal readable (max ~0.46 opacity); only go heavy on actual radiation death
  const maxOpacity = gameOver ? 0.82 : 0.46;
  const alpha = Math.min(maxOpacity, Math.pow(p, 0.6) * maxOpacity);
  hurtSnowCanvas.style.opacity = alpha.toFixed(3);

  const W = hurtSnowCanvas.width;
  const H = hurtSnowCanvas.height;
  const halfW = W * 0.5;
  const halfH = H * 0.5;
  const img = hurtSnowCtx.createImageData(W, H);
  const data = img.data;

  // Peripheral radiation static: center sightline stays clear so doors & card readers remain readable
  for (let y = 0; y < H; y++) {
    const ny = (y - halfH) / halfH;
    const ny2 = ny * ny;
    for (let x = 0; x < W; x++) {
      const nx = (x - halfW) / halfW;
      const dist = Math.sqrt(nx * nx + ny2); // 0 at center, ~1 at edge, ~1.41 at corners
      // Edge weight: very faint in center (<0.45), ramps up toward screen borders
      const edgeWeight = gameOver
        ? Math.min(1, 0.45 + dist * 0.6)
        : Math.min(1, Math.max(0, (dist - 0.36) / 0.72));
      const idx = (y * W + x) * 4;

      if (edgeWeight <= 0.02) {
        // Subtle sparse center film grain only (~6% of pixels)
        if (Math.random() < 0.06) {
          const g = 140 + Math.floor(Math.random() * 90);
          data[idx] = g;
          data[idx + 1] = Math.floor(g * 0.85);
          data[idx + 2] = Math.floor(g * 0.85);
          data[idx + 3] = 36;
        } else {
          data[idx + 3] = 0;
        }
        continue;
      }

      const rRoll = Math.random();
      const pxAlpha = Math.floor((65 + edgeWeight * 145) * edgeWeight);
      if (rRoll < 0.45) {
        // Crimson radiation grain
        const intensity = 120 + Math.floor(Math.random() * 135);
        data[idx] = intensity;
        data[idx + 1] = Math.floor(intensity * 0.16);
        data[idx + 2] = Math.floor(intensity * 0.14);
        data[idx + 3] = pxAlpha;
      } else if (rRoll < 0.82) {
        // Light ash/greenish static
        const g = 85 + Math.floor(Math.random() * 130);
        data[idx] = Math.floor(g * 0.9);
        data[idx + 1] = g;
        data[idx + 2] = Math.floor(g * 0.88);
        data[idx + 3] = Math.floor(pxAlpha * 0.8);
      } else {
        data[idx + 3] = 0;
      }
    }
  }
  hurtSnowCtx.putImageData(img, 0, 0);

  // Thin, subtle horizontal glitch lines concentrated away from the center crosshair
  const bandCount = gameOver ? 8 : 2 + Math.floor(p * 3);
  for (let b = 0; b < bandCount; b++) {
    const topOrBottom = Math.random() < 0.5;
    const by = topOrBottom ? Math.random() * (H * 0.28) : H * 0.72 + Math.random() * (H * 0.28);
    const bh = 1 + Math.random() * 3;
    hurtSnowCtx.fillStyle =
      Math.random() < 0.55
        ? `rgba(220, 45, 35, ${0.14 + Math.random() * 0.18})`
        : `rgba(195, 220, 200, ${0.12 + Math.random() * 0.16})`;
    hurtSnowCtx.fillRect(0, by, W, bh);
  }
}

function showToast(msg, duration = 1.8) {
  toastText = msg;
  toastTimer = duration;
}

function updateBioUI() {
  bioPanel.classList.remove('rad-0', 'rad-1', 'rad-2', 'rad-3');
  const clampedRad = Math.max(0, Math.min(CONFIG.RAD_DOSE_MAX, radDose));
  const clampedHp = Math.max(0, Math.min(CONFIG.HP_MAX, playerHp));
  if (clampedRad < 35 && clampedHp > 60) {
    bioPanel.classList.add('rad-0');
  } else if (clampedRad < 70 && clampedHp > 30) {
    bioPanel.classList.add('rad-1');
  } else if (clampedRad < 100 && clampedHp > 0) {
    bioPanel.classList.add('rad-2');
  } else {
    bioPanel.classList.add('rad-3');
  }
  if (hpStatus) hpStatus.textContent = `生命 ${Math.ceil(clampedHp)}`;
  if (hpBar) hpBar.style.width = `${((clampedHp / CONFIG.HP_MAX) * 100).toFixed(1)}%`;

  bioStatus.textContent = `辐射 ${Math.round(clampedRad)}%`;
  if (bioDoseBar) {
    bioDoseBar.style.width = `${clampedRad.toFixed(1)}%`;
  }

  const hasSuit = suitDurability > 0;
  if (suitPanelRow) suitPanelRow.classList.toggle('hidden', !hasSuit);
  if (suitVisor) suitVisor.classList.toggle('hidden', !hasSuit);
  if (hasSuit) {
    const sPct = Math.max(0, Math.min(100, (suitDurability / CONFIG.SUIT_MAX_DURABILITY) * 100));
    if (suitStatus) suitStatus.textContent = `防护 ${Math.ceil(sPct)}%`;
    if (suitBar) suitBar.style.width = `${sPct.toFixed(1)}%`;
    if (visorCracksMid) visorCracksMid.classList.toggle('hidden', sPct >= 65);
    if (visorCracksCrit) visorCracksCrit.classList.toggle('hidden', sPct >= 30);
    const sealState = sPct < 30 ? 'SEAL: CRITICAL' : sPct < 65 ? 'SEAL: DAMAGED' : 'SEAL: PRESSURIZED';
    if (suitVisorHud) suitVisorHud.textContent = `${sealState} // 防护耐久 ${Math.ceil(sPct)}%`;
  }
  if (inventoryOpen) updateInventoryBioPanel();
}

function updateConsumablesUI() {
  syncHandsAndUI();
}

function updateSpreadHud() {
  if (!hudSpreadCountdown) return;
  if (dynamicSpreadCount >= CONFIG.RAD_SPREAD_MAX_EXTRA) {
    hudSpreadCountdown.textContent = `已达上限 (+${dynamicSpreadCount} 处)`;
    return;
  }
  const rem =
    CONFIG.RAD_SPREAD_EVERY_ROOMS - (roomTransitionCount % CONFIG.RAD_SPREAD_EVERY_ROOMS);
  hudSpreadCountdown.textContent = `已进 ${roomTransitionCount} 房 · 距扩散 ${rem} 房`;
}

function getTelemetrySnapshot() {
  return {
    visitedCount,
    doorOpenCount,
    dynamicSpreadCount,
    radDose,
    camBattery: equipment.getCamcorderBattery(),
    invBattery: inventory.getItemCount('battery'),
    invAntirad: inventory.getItemCount('antirad'),
  };
}

function refreshTelemetryHistorySummary() {
  if (!overlayTelemetrySummary) return;
  const s = telemetry.getHistorySummary();
  if (s.total === 0) {
    overlayTelemetrySummary.textContent = '数据收集器：暂无历史对局';
  } else {
    const winRate = ((s.wins / s.total) * 100).toFixed(0);
    overlayTelemetrySummary.textContent = `数据收集器：已记录 ${s.total} 局 · 通关 ${s.wins} / 死亡 ${s.deaths} (胜率 ${winRate}%)`;
  }
}

async function copyLastTelemetry(btn) {
  const text = telemetry.formatRecordText(telemetry.lastRecord);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const prev = btn.textContent;
    btn.textContent = '已复制 ✓';
    setTimeout(() => {
      btn.textContent = prev;
    }, 1500);
  } catch {
    window.prompt('请手动复制本局遥测数据：', text);
  }
}

function exportTelemetryHistory() {
  const count = telemetry.exportHistoryJson();
  if (count === 0) {
    showToast('当前暂无历史对局数据可导出', 1.6);
  }
}

function triggerDeath(cause = 'RAD') {
  if (gameOver || exitTriggered) return;
  gameOver = true;
  if (cause === 'RAD') {
    radDose = CONFIG.RAD_DOSE_MAX;
    if (gameoverTitle) gameoverTitle.textContent = '☢ 辐射剂量超标 // GAME OVER';
    if (gameoverSub) {
      gameoverSub.textContent =
        '你的累计辐射剂量已达到 100%，生命体征归零。请合理利用录像机探测、防护服、杀菌室与抗辐射针，并在穿越辐射舱室时疾跑冲刺。';
    }
  } else {
    playerHp = 0;
    if (gameoverTitle) gameoverTitle.textContent = '☠ 遭自动炮塔击毙 // GAME OVER';
    if (gameoverSub) {
      gameoverSub.textContent =
        '你的生命值已归零。面对自动炮塔请避开红光扇区、使用小球引开听声炮塔、使用绷带止血或用撬棍正面摧毁炮塔。';
    }
  }
  activeSearch = null;
  searchBarWrap.classList.add('hidden');
  updateBioUI();

  const rec = telemetry.finalize('DEATH', getTelemetrySnapshot());
  if (gameoverTelemetryEl) {
    gameoverTelemetryEl.innerHTML = telemetry.renderSummaryHtml(rec);
  }
  refreshTelemetryHistorySummary();

  soundEngine.playRadiationScream();
  radFlash.classList.add('active');
  radFlashTimer = 1.4;
  hurtSnowDuration = 1.8;
  hurtSnowTimer = hurtSnowDuration;
  showToast(
    cause === 'RAD' ? '☢ 辐射剂量达到 100%！生命体征归零' : '☠ 生命值归零！你被自动炮塔击毙',
    2.4
  );
  scheduleTimer(() => {
    player.unlock();
    gameoverBanner.classList.remove('hidden');
  }, 1150);
}

function triggerRadiationDeath() {
  triggerDeath('RAD');
}

function handleTurretShot(turret) {
  if (godMode || gameOver || exitTriggered) return;
  soundEngine.playTurretShot();
  player.triggerCameraImpulse(0.68, Math.random() < 0.5 ? -1 : 1, 0.045);
  radFlash.classList.add('active');
  radFlashTimer = Math.max(radFlashTimer, 0.28);

  let dmg = CONFIG.TURRET_DAMAGE;
  if (suitDurability > 0) {
    suitDurability = Math.max(0, suitDurability - CONFIG.SUIT_TURRET_DURABILITY_LOSS);
    dmg = Math.max(4, Math.round(CONFIG.TURRET_DAMAGE * CONFIG.SUIT_TURRET_DAMAGE_MULT));
    if (suitDurability <= 0) {
      showToast('⚠ 炮塔火力击穿了防护服！面罩已破损', 2.4);
    } else {
      showToast(`⚠ 炮塔命中！防护服减伤（-${dmg} HP · 耐久剩 ${Math.ceil(suitDurability)}%）`, 1.4);
    }
  } else {
    showToast(`⚠ 遭到自动炮塔射击！-${dmg} HP`, 1.2);
  }

  playerHp = Math.max(0, playerHp - dmg);
  updateBioUI();
  if (playerHp <= 0) {
    triggerDeath('COMBAT');
  }
}

function applyContinuousRadiation(dt, cell, room) {
  if (godMode || gameOver || exitTriggered || !player.isLocked || !world || !layout) return;

  let doseRate = 0;
  let isRoomLeakOnly = false;
  if (cell.hasRadiationSource) {
    doseRate = CONFIG.RAD_DOSE_RATE_INSIDE;
  } else if (cell.radiationContaminated && !cell.radiationSealed) {
    doseRate = CONFIG.RAD_CONTAMINATED_RATE ?? 3.6;
    isRoomLeakOnly = true;
  } else if (
    world.activeDoor &&
    world.activeDoor.openAmount > 0.15 &&
    (!world.activeDoor.hasGlassDoor || world.activeDoor.glassOpenAmount > 0.25)
  ) {
    const across = world.getTargetRoomAcrossDoor(world.activeDoor, room);
    if (across && across.hasRadiationSource) {
      const leakScale = Math.min(1, world.activeDoor.openAmount);
      const baseLeak = CONFIG.RAD_DOSE_ROOM_LEAK_RATE * leakScale;
      const dDoor = Math.hypot(
        world.activeDoor.cx - player.position.x,
        world.activeDoor.cz - player.position.z
      );
      const doorBonus =
        dDoor < 3.6
          ? Math.max(0, CONFIG.RAD_DOSE_SPILL_RATE - CONFIG.RAD_DOSE_ROOM_LEAK_RATE) *
            (1 - dDoor / 3.6) *
            leakScale
          : 0;
      doseRate = baseLeak + doorBonus;
      isRoomLeakOnly = true;
    }
  }

  if (doseRate > 0) {
    const deltaDose = doseRate * dt;
    if (suitDurability > 0) {
      suitDurability = Math.max(0, suitDurability - deltaDose * CONFIG.SUIT_RAD_DRAIN_MULT);
      if (suitDurability <= 0) {
        showToast('⚠ 防护服耐久耗尽，面罩失效！开始直接承受辐射', 2.4);
      }
    } else {
      radDose = Math.min(CONFIG.RAD_DOSE_MAX, radDose + deltaDose);
    }
    updateBioUI();

    const intensity = Math.min(1, doseRate / CONFIG.RAD_DOSE_RATE_INSIDE);
    if (suitDurability <= 0) {
      hurtSnowDuration = 0.55;
      hurtSnowTimer = Math.max(hurtSnowTimer, isRoomLeakOnly ? 0.14 + intensity * 0.22 : 0.25 + intensity * 0.28);
      if (intensity > 0.5) {
        radFlash.classList.add('active');
        radFlashTimer = Math.max(radFlashTimer, 0.22);
      }
    }

    geigerCooldown -= dt;
    if (geigerCooldown <= 0) {
      soundEngine.playGeigerTick(isRoomLeakOnly ? Math.max(0.22, intensity) : intensity);
      geigerCooldown = isRoomLeakOnly
        ? 0.22 + Math.random() * 0.26
        : 0.045 + Math.random() * (0.11 - intensity * 0.06);
    }

    if (radDose >= CONFIG.RAD_DOSE_MAX) {
      triggerRadiationDeath();
    }
  }
}

function applyBatteryToChargeable(targetItemId, sourceZone, sourceIdx) {
  if (gameOver) return false;
  const targetDef = ITEM_CATALOG[targetItemId];
  if (!targetDef || !targetDef.chargeable) return false;
  if (targetItemId === 'camcorder') {
    if (equipment.getCamcorderBattery() >= CONFIG.CAMCORDER_BATTERY_MAX - 0.5) {
      showToast('废土录像机电量已满，无需更换电池', 1.4);
      if (invInspectorEl) invInspectorEl.textContent = '废土录像机电量已满，无需更换电池。';
      return false;
    }
    if (!inventory.consumeFromSlot(sourceZone, sourceIdx, 1)) return false;
    telemetry.recordItemUse('battery');
    const res = equipment.rechargeCamcorderBattery(CONFIG.BATTERY_RESTORE_AMOUNT);
    soundEngine.playUseConsumable('battery');
    syncHandsAndUI();
    const msg = `🔋 已装入应急电池：废土录像机电量 +${Math.round(res.gained)}%（当前 ${Math.round(res.after)}%）`;
    showToast(msg, 2.0);
    if (invInspectorEl) invInspectorEl.textContent = msg;
    return true;
  }
  return false;
}

function applyBodyConsumable(itemId, sourceZone, sourceIdx) {
  if (gameOver) return false;
  if (itemId === 'antirad') {
    if (radDose <= 0.5) {
      showToast('当前未受辐射，无需注射抗辐射针', 1.4);
      if (invInspectorEl) invInspectorEl.textContent = '当前未受辐射，无需注射抗辐射针。';
      return false;
    }
    if (!inventory.consumeFromSlot(sourceZone, sourceIdx, 1)) return false;
    telemetry.recordItemUse('antirad');
    const before = radDose;
    radDose = Math.max(0, radDose - CONFIG.ANTIRAD_HEAL_AMOUNT);
    soundEngine.playUseConsumable('antirad');
    updateBioUI();
    syncHandsAndUI();
    const msg = `💉 已注射抗辐射针：辐射剂量 -${Math.round(before - radDose)}%（当前 ${Math.round(radDose)}%）`;
    showToast(msg, 2.2);
    if (invInspectorEl) invInspectorEl.textContent = msg;
    return true;
  }
  if (itemId === 'bandage') {
    if (playerHp >= CONFIG.HP_MAX - 0.5) {
      showToast('生命值已满，无需包扎', 1.4);
      if (invInspectorEl) invInspectorEl.textContent = '生命值已满，无需包扎。';
      return false;
    }
    if (!inventory.consumeFromSlot(sourceZone, sourceIdx, 1)) return false;
    const before = playerHp;
    playerHp = Math.min(CONFIG.HP_MAX, playerHp + CONFIG.BANDAGE_HEAL_AMOUNT);
    soundEngine.playUseConsumable('antirad');
    updateBioUI();
    syncHandsAndUI();
    const msg = `🩹 已使用医用绷带：生命值 +${Math.round(playerHp - before)}（当前 ${Math.ceil(playerHp)}）`;
    showToast(msg, 2.0);
    if (invInspectorEl) invInspectorEl.textContent = msg;
    return true;
  }
  if (itemId === 'adrenaline') {
    if (!inventory.consumeFromSlot(sourceZone, sourceIdx, 1)) return false;
    adrenalineTimer = CONFIG.ADRENALINE_DURATION_SEC;
    player.setSpeedMultiplier(CONFIG.ADRENALINE_SPEED_MULT);
    soundEngine.playAdrenaline();
    updateBioUI();
    syncHandsAndUI();
    const msg = `⚡ 已注射肾上腺素！${CONFIG.ADRENALINE_DURATION_SEC} 秒内移速与交互速度大幅提升`;
    showToast(msg, 2.2);
    if (invInspectorEl) invInspectorEl.textContent = msg;
    return true;
  }
  return false;
}

function throwBallFromHand(hand) {
  if (gameOver || !world) return false;
  if (!inventory.consumeActiveHand(hand, 1)) return false;
  equipment.triggerItemUseAnim(hand);
  syncHandsAndUI();
  camera.getWorldDirection(_camLookDir);
  world.spawnThrownBall(player.position, _camLookDir, (bx, bz, br, bc, bounceIdx) => {
    soundEngine.playBallBounce(Math.max(0.35, 1.15 - bounceIdx * 0.25));
    world.alertTurretsAt(bx, bz, br, bc, () => {
      soundEngine.playTurretAlert();
    });
  });
  showToast('🟠 已掷出橡胶小球！落点声响将吸引听声炮塔', 1.5);
  return true;
}

/**
 * Weighted loot drop pool for standard searchable lab props.
 * Heavy wall-mounted gear (Crowbar, Hazmat Suit) NEVER enters this pool.
 */
function rollLabPropLoot(prop) {
  const cell = layout.cells[prop.r][prop.c];
  const dropChance =
    prop.kind === 'vault_locker'
      ? 0.65
      : cell.hasRadiationSource
        ? 0.52
        : prop.kind === 'med_cabinet' || prop.kind === 'power_rack' || prop.kind === 'storage_crate'
          ? 0.3
          : 0.22;

  if (Math.random() > dropChance) return null;

  const weightTable = {
    med_cabinet: { antirad: 30, bandage: 30, adrenaline: 12, battery: 10, decon_canister: 12, ball: 6 },
    power_rack: { battery: 44, adrenaline: 14, ball: 12, antirad: 10, decon_canister: 10, bandage: 10 },
    lab_bench: { battery: 20, antirad: 20, bandage: 18, adrenaline: 14, decon_canister: 14, ball: 14 },
    inst_cart: { ball: 22, bandage: 20, battery: 20, antirad: 14, decon_canister: 12, adrenaline: 12 },
    storage_crate: { battery: 26, bandage: 22, ball: 16, decon_canister: 16, antirad: 10, adrenaline: 10 },
    vault_locker: { adrenaline: 24, antirad: 22, battery: 22, decon_canister: 16, bandage: 16 },
  };
  const weights = weightTable[prop.kind] || weightTable.lab_bench;
  const entries = Object.entries(weights);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = Math.random() * total;
  for (const [item, w] of entries) {
    r -= w;
    if (r <= 0) return item;
  }
  return entries[0][0];
}

function getInteractDuration(prop) {
  let base = CONFIG.SEARCH_DURATION_SEC;
  if (prop.action === 'map_fragment') base = CONFIG.FRAGMENT_INTERACT_SEC;
  else if (prop.action === 'power_charge') base = CONFIG.POWER_INTERACT_SEC;
  else if (prop.action === 'cctv_sync') base = CONFIG.CCTV_INTERACT_SEC;
  else if (prop.action === 'intel_terminal') base = 1.15;
  else if (prop.action === 'toy_bin') base = 0.95;
  else if (prop.action === 'utility_valve') base = 1.25;
  else if (prop.action === 'safe_hepa') base = 1.4;
  else if (prop.action === 'pickup_crowbar' || prop.action === 'pickup_suit') {
    base = CONFIG.WALL_EQUIP_INTERACT_SEC;
  } else if (prop.action === 'pickup_ball') {
    base = 0.35;
  } else if (prop.action === 'vault_open') {
    base = inventory.hasItem('crowbar') ? CONFIG.VAULT_CROWBAR_SEC : CONFIG.VAULT_OPEN_SEC;
  }
  const speedMult = adrenalineTimer > 0 ? CONFIG.ADRENALINE_INTERACT_MULT : 1.0;
  return Math.max(0.25, base / speedMult);
}

function resolveMapFragment() {
  soundEngine.playMapFragment();
  // Small probability (22%) to reveal whether one unknown exit candidate is REAL or FAKE
  const unknownExits = (layout.exitCandidates || []).filter(
    (c) => !c.intelKnown && !layout.cells[c.r][c.c].visited
  );
  if (unknownExits.length > 0 && Math.random() < 0.22) {
    const pick = unknownExits[Math.floor(Math.random() * unknownExits.length)];
    pick.intelKnown = pick.isReal ? 'REAL' : 'FAKE';
    forceRedrawMap();
    showToast(
      pick.isReal
        ? `🗺️ 地图碎片破译：候选出口 ${pick.code} 确认为【真出口】！已标注在地图上`
        : `🗺️ 地图碎片破译：候选出口 ${pick.code} 已坍塌（假出口），已在地图上划除！`,
      3.4
    );
    return;
  }

  // Otherwise reveal a room's archetype on the map WITHOUT disclosing whether it has radiation
  const pool = [];
  for (let r = 0; r < layout.rows; r++) {
    for (let c = 0; c < layout.cols; c++) {
      const cell = layout.cells[r][c];
      if (cell.visited || cell.intelRevealed) continue;
      if (cell.archetype === 'ENTRY' || cell.archetype === 'EXIT' || cell.isFalseExit) continue;
      const isSpecial = ['POWER', 'STERILIZE', 'VAULT', 'TOYROOM', 'SAFE', 'CCTV'].includes(cell.archetype);
      pool.push({ cell, weight: isSpecial ? 4 : 1 });
    }
  }
  if (pool.length === 0) {
    showToast('🗺️ 地图碎片内容已全部掌握', 1.8);
    return;
  }
  const totalW = pool.reduce((s, x) => s + x.weight, 0);
  let roll = Math.random() * totalW;
  let chosen = pool[0].cell;
  for (const p of pool) {
    roll -= p.weight;
    if (roll <= 0) {
      chosen = p.cell;
      break;
    }
  }
  chosen.intelRevealed = true;
  const archLabel = (ROOM_ARCHETYPES[chosen.archetype] || ROOM_ARCHETYPES.BUNKER).label;
  forceRedrawMap();
  showToast(`🗺️ 地图碎片情报：${chosen.code} 为「${archLabel}」（辐射状况未知，已标注）`, 3.2);
}

function startSearchProp(prop) {
  if (!prop || prop.searched || activeSearch || gameOver) return;
  if (prop.action === 'power_charge') {
    const chargeable = equipment.getChargeableItemInHands();
    if (!chargeable) {
      showToast('请先手持可充电道具（如废土录像机）再使用配电充能台', 2.2);
      return;
    }
  }
  const duration = getInteractDuration(prop);
  activeSearch = {
    prop,
    progress: 0,
    duration,
    tickTimer: 0.12,
  };
  soundEngine.playSearchTick();
  const verb =
    prop.action === 'vault_open'
      ? inventory.hasItem('crowbar')
        ? '正在用撬棍撬开'
        : '正在徒手破解'
      : prop.action === 'power_charge'
        ? '正在充能'
        : prop.action === 'cctv_sync'
          ? '正在同步监控数据'
          : prop.action === 'intel_terminal'
            ? '正在检索终端'
            : prop.action === 'toy_bin'
              ? '正在翻找'
              : prop.action === 'utility_valve'
                ? '正在旋转泄压'
                : prop.action === 'safe_hepa'
                  ? '正在启动空气净化'
                  : prop.action === 'map_fragment'
                    ? '正在解读'
            : prop.action === 'pickup_crowbar' || prop.action === 'pickup_suit'
              ? '正在取出'
              : prop.action === 'pickup_ball'
                ? '正在拾取'
                : '正在搜索';
  activeSearch.verb = verb;
  searchBarLabel.textContent = `${verb} ${prop.label}... 0%`;
  searchBarFill.style.strokeDashoffset = `${SEARCH_RING_CIRCUMFERENCE}`;
  searchBarWrap.classList.remove('hidden');
}

function updateActiveSearch(dt) {
  if (!activeSearch) return;
  if (gameOver || !player.isLocked) {
    activeSearch = null;
    searchBarWrap.classList.add('hidden');
    return;
  }
  const { prop } = activeSearch;
  const dist = Math.hypot(prop.x - player.position.x, prop.z - player.position.z);
  if (dist > CONFIG.PROP_INTERACT_DIST + 0.85) {
    activeSearch = null;
    searchBarWrap.classList.add('hidden');
    showToast('已离开目标，交互中断', 1.2);
    return;
  }

  activeSearch.progress += dt / activeSearch.duration;
  activeSearch.tickTimer -= dt;
  if (activeSearch.tickTimer <= 0 && activeSearch.progress < 0.95) {
    soundEngine.playSearchTick();
    activeSearch.tickTimer = 0.36;
  }

  const progressClamped = Math.min(1, Math.max(0, activeSearch.progress));
  searchBarFill.style.strokeDashoffset = `${(SEARCH_RING_CIRCUMFERENCE * (1 - progressClamped)).toFixed(2)}`;
  searchBarLabel.textContent = `${activeSearch.verb} ${prop.label}... ${Math.round(progressClamped * 100)}%`;

  if (activeSearch.progress >= 1.0) {
    activeSearch = null;
    searchBarWrap.classList.add('hidden');

    if (prop.action === 'map_fragment') {
      world.markPropSearched(prop);
      resolveMapFragment();
      return;
    }

    if (prop.action === 'power_charge') {
      const chargeAmt = Math.round(
        CONFIG.POWER_CHARGE_MIN +
          Math.random() * (CONFIG.POWER_CHARGE_MAX - CONFIG.POWER_CHARGE_MIN)
      );
      const res = equipment.rechargeEquippedItem(chargeAmt);
      if (!res) {
        showToast('请手持可充电道具再进行充能', 1.8);
        return;
      }
      layout.cells[prop.r][prop.c].powerUsed = true;
      world.markPropSearched(prop);
      soundEngine.playPowerCharge();
      updateCamBatteryUI();
      showToast(
        `⚡ 配电室充能完成：${res.itemName} +${chargeAmt}%（当前 ${Math.round(res.after)}%）`,
        2.6
      );
      return;
    }

    if (prop.action === 'pickup_crowbar') {
      world.markPropSearched(prop);
      inventory.addItem('crowbar', 1);
      syncHandsAndUI();
      soundEngine.playLootFound(true);
      showToast('🔧 已获得「重型撬棍」！已加入物品栏，左/右键挥击破坏炮塔或极速撬开保险箱', 3.0);
      return;
    }

    if (prop.action === 'pickup_suit') {
      world.markPropSearched(prop);
      suitDurability = CONFIG.SUIT_MAX_DURABILITY;
      soundEngine.playSuitEquip();
      updateBioUI();
      showToast('🦺 已穿戴「防辐射防护服」！耐久 100%，可抵挡辐射并减轻炮塔伤害', 3.0);
      return;
    }

    if (prop.action === 'cctv_sync') {
      const monitored = layout.monitoredRooms || [];
      let radCount = 0;
      for (const m of monitored) {
        const tc = layout.cells[m.r] && layout.cells[m.r][m.c];
        if (!tc) continue;
        tc.cctvRevealed = true;
        tc.cctvRadKnown = Boolean(tc.hasRadiationSource);
        if (tc.hasRadiationSource) radCount++;
      }
      if (prop.ledMesh && world.materials && world.materials.ledCyan) {
        prop.ledMesh.material = world.materials.ledCyan;
      }
      soundEngine.playMapFragment();
      forceRedrawMap();
      showToast(
        `📹 监控台数据已同步至地图：共标注 ${monitored.length} 个监控房间（其中 ${radCount} 处辐射花屏）`,
        3.4
      );
      return;
    }

    if (prop.action === 'pickup_ball') {
      if (!inventory.addItem('ball', 1)) {
        showToast('🎒 背包空间已满，无法拾取橡胶小球！', 2.2);
        return;
      }
      world.markPropSearched(prop);
      soundEngine.playLootFound(true);
      syncHandsAndUI();
      showToast('🟠 已拾取「橡胶小球」（已放入空右手栏或背包，左/右键掷出）', 2.2);
      return;
    }

    if (prop.action === 'intel_terminal') {
      world.markPropSearched(prop);
      soundEngine.playMapFragment();
      const pool = [];
      for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
          const tc = layout.cells[r][c];
          if (tc.visited || tc.intelRevealed) continue;
          if (tc.archetype === 'ENTRY' || tc.archetype === 'EXIT' || tc.isFalseExit) continue;
          const isSpecial = ['POWER', 'STERILIZE', 'VAULT', 'TOYROOM', 'SAFE', 'CCTV'].includes(tc.archetype);
          pool.push({ cell: tc, weight: isSpecial ? 4 : 1 });
        }
      }
      if (pool.length > 0 && Math.random() < 0.72) {
        const totalW = pool.reduce((s, x) => s + x.weight, 0);
        let roll = Math.random() * totalW;
        let pick = pool[0].cell;
        for (const item of pool) {
          roll -= item.weight;
          if (roll <= 0) {
            pick = item.cell;
            break;
          }
        }
        pick.intelRevealed = true;
        forceRedrawMap();
        showToast(
          `终端日志破译：舱室 ${pick.code} 为「${(ROOM_ARCHETYPES[pick.archetype] || {}).label || pick.archetype}」（已标注地图）`,
          3.2
        );
      } else {
        const nextSpread =
          CONFIG.RAD_SPREAD_EVERY_ROOMS - (roomTransitionCount % CONFIG.RAD_SPREAD_EVERY_ROOMS);
        showToast(
          `终端遥测：当前全区辐射源 ${layout.radiationSources.length} 处 · 距离下次泄漏扩散还有 ${nextSpread} 间切换`,
          3.2
        );
      }
      return;
    }

    if (prop.action === 'toy_bin') {
      world.markPropSearched(prop);
      const roll = Math.random();
      if (roll < 0.75) {
        const added = inventory.addItem('ball', 1);
        soundEngine.playLootFound(true);
        syncHandsAndUI();
        showToast(
          added ? `在${prop.label}中翻出「橡胶小球」×1！（可掷出吸引听声炮塔）` : '背包空间已满，无法装入橡胶小球！',
          2.6
        );
      } else if (roll < 0.9) {
        const added = inventory.addItem('battery', 1);
        soundEngine.playLootFound(true);
        syncHandsAndUI();
        showToast(added ? `在${prop.label}底层摸出「应急电池」×1！` : '背包空间已满！', 2.6);
      } else {
        soundEngine.playLootFound(false);
        showToast(`${prop.label}里只剩些破损塑料积木，一无所获`, 2.0);
      }
      return;
    }

    if (prop.action === 'utility_valve') {
      world.markPropSearched(prop);
      soundEngine.playSterilize();
      roomTransitionCount = Math.max(0, roomTransitionCount - 2);
      let bonus = '';
      if (Math.random() < 0.35) {
        const item = Math.random() < 0.55 ? 'battery' : 'bandage';
        if (inventory.addItem(item, 1)) {
          syncHandsAndUI();
          bonus = `，并在支架旁捡到「${ITEM_CATALOG[item].name}」×1`;
        }
      }
      const curRoom = world.getRoomFromPosition(player.position.x, player.position.z);
      updateRoomHud(curRoom.r, curRoom.c);
      showToast(`管线泄压完成：设施辐射扩散延缓 2 步${bonus}`, 3.0);
      return;
    }

    if (prop.action === 'safe_hepa') {
      layout.cells[prop.r][prop.c].hepaUsed = true;
      world.markPropSearched(prop);
      soundEngine.playSterilize();
      const prevRad = radiationDose;
      const prevHp = playerHp;
      radiationDose = Math.max(0, radiationDose - 12);
      playerHp = Math.min(CONFIG.HP_MAX, playerHp + 12);
      updateBioUI();
      showToast(
        `HEPA 正压净化完成：清除辐射 -${Math.round(prevRad - radiationDose)}%，恢复生命 +${Math.round(playerHp - prevHp)}`,
        2.8
      );
      return;
    }

    if (prop.action === 'vault_open') {
      layout.cells[prop.r][prop.c].vaultOpened = true;
      world.markPropSearched(prop);
      player.triggerCameraImpulse(0.38, 1, -0.02);
      soundEngine.playLootFound(true);
      inventory.addItem('adrenaline', 1);
      inventory.addItem('battery', 1);
      const bonusRoll = Math.random();
      let bonusText = '';
      if (bonusRoll < 0.35 && suitDurability <= 0) {
        suitDurability = CONFIG.SUIT_MAX_DURABILITY;
        soundEngine.playSuitEquip();
        bonusText = ' + 🦺 防护服';
      } else if (bonusRoll < 0.7) {
        inventory.addItem('antirad', 1);
        bonusText = ' + 💉 抗辐射针×1';
      } else {
        inventory.addItem('bandage', 1);
        bonusText = ' + 🩹 绷带×1';
      }
      syncHandsAndUI();
      updateBioUI();
      showToast(`🔓 保险箱已开启！获得 ⚡ 肾上腺素×1 + 🔋 电池×1${bonusText}（已放入背包）`, 3.2);
      return;
    }

    // Default: standard lab prop weighted search
    world.markPropSearched(prop);
    const loot = rollLabPropLoot(prop);
    telemetry.recordSearch(loot === 'battery' || loot === 'antirad' ? loot : null);

    if (loot && ITEM_CATALOG[loot]) {
      const def = ITEM_CATALOG[loot];
      const added = inventory.addItem(loot, 1);
      soundEngine.playLootFound(true);
      syncHandsAndUI();
      showToast(
        added
          ? `${def.icon} 在 ${prop.label} 找到「${def.name}」（已放入空右手栏或背包，按 Tab 管理）`
          : `🎒 发现「${def.name}」，但背包已满无法装入！`,
        2.4
      );
    } else {
      soundEngine.playLootFound(false);
      showToast(`搜索完成：${prop.label} 内空无一物`, 1.5);
    }
  }
}

function renderDualHotbarHUD() {
  const camPct = equipment.getCamcorderBattery();
  const buildHudSlot = (zone, idx, slot, active) => {
    const div = document.createElement('div');
    const isLeft = zone === 'left';
    div.className = `hud-slot${slot ? '' : ' empty'}${active ? (isLeft ? ' active-left' : ' active-right') : ''}`;
    const keyLabel = isLeft ? 'L' : `${idx + 1}`;
    const def = slot ? ITEM_CATALOG[slot.id] : null;

    let html = `<div class="hud-slot-idx">${keyLabel}</div>`;
    if (slot && def) {
      if (def.chargeable && slot.id === 'camcorder') {
        html += `<div class="hud-slot-qty">${Math.ceil(camPct)}%</div>`;
      }
      html += `<div class="hud-slot-icon">${def.svg || def.icon}</div>`;
      html += `<div class="hud-slot-name">${def.short}</div>`;
      if (def.chargeable && slot.id === 'camcorder') {
        const cls = camPct <= 10 ? ' critical' : camPct <= 25 ? ' low' : '';
        html += `<div class="hud-slot-charge"><div class="hud-slot-charge-fill${cls}" style="width:${camPct.toFixed(1)}%"></div></div>`;
      }
    } else {
      html += `<div class="hud-slot-name" style="opacity:0.45">空</div>`;
    }
    div.innerHTML = html;
    return div;
  };

  if (hudLeftSlotsEl) {
    hudLeftSlotsEl.innerHTML = '';
    for (let i = 0; i < inventory.leftSize; i++) {
      hudLeftSlotsEl.appendChild(
        buildHudSlot('left', i, inventory.leftSlots[i], i === inventory.activeLeftIdx)
      );
    }
  }
  if (hudRightSlotsEl) {
    hudRightSlotsEl.innerHTML = '';
    for (let i = 0; i < inventory.rightSize; i++) {
      hudRightSlotsEl.appendChild(
        buildHudSlot('right', i, inventory.rightSlots[i], i === inventory.activeRightIdx)
      );
    }
  }
}

function updateInventoryBioPanel() {
  const hpPct = Math.max(0, Math.min(100, (playerHp / CONFIG.HP_MAX) * 100));
  const radPct = Math.max(0, Math.min(100, radDose));
  const suitPct = Math.max(0, Math.min(100, (suitDurability / CONFIG.SUIT_MAX_DURABILITY) * 100));
  if (invHpVal) invHpVal.textContent = `${Math.ceil(playerHp)} / ${CONFIG.HP_MAX}`;
  if (invHpFill) invHpFill.style.width = `${hpPct.toFixed(1)}%`;
  if (invRadVal) invRadVal.textContent = `${Math.round(radPct)}%`;
  if (invRadFill) invRadFill.style.width = `${radPct.toFixed(1)}%`;
  if (invSuitVal) invSuitVal.textContent = suitDurability > 0 ? `${Math.ceil(suitPct)}%` : '未穿戴';
  if (invSuitFill) invSuitFill.style.width = `${suitPct.toFixed(1)}%`;
  if (invBodyDrop) {
    invBodyDrop.classList.remove('rad-0', 'rad-1', 'rad-2', 'rad-3');
    if (radPct < 35 && playerHp > 60) invBodyDrop.classList.add('rad-0');
    else if (radPct < 70 && playerHp > 30) invBodyDrop.classList.add('rad-1');
    else invBodyDrop.classList.add('rad-2');
  }
  if (invBuffStatus) {
    const buffs = [];
    if (adrenalineTimer > 0) buffs.push(`⚡ 肾上腺素加速 ${adrenalineTimer.toFixed(1)}s`);
    if (suitDurability > 0) buffs.push(`🦺 防护服生效`);
    if (godMode) buffs.push(`🛡️ 无敌模式`);
    invBuffStatus.textContent = buffs.length > 0 ? `当前增益：${buffs.join(' · ')}` : '当前状态：正常';
  }
}

function createInvSlotEl(zone, idx, slot) {
  const isHand = zone === 'left' || zone === 'right';
  const def = slot ? ITEM_CATALOG[slot.id] : null;
  const el = document.createElement('div');
  const isActive =
    (zone === 'left' && idx === inventory.activeLeftIdx) ||
    (zone === 'right' && idx === inventory.activeRightIdx);

  el.className = `inv-slot ${isHand ? 'hand-row-slot' : 'bag-cell-slot'}${slot ? '' : ' empty'}${
    isActive ? (zone === 'left' ? ' active-left-slot' : ' active-hand-slot') : ''
  }`;
  el.draggable = Boolean(slot);

  const keyTag = zone === 'left' ? 'L' : zone === 'right' ? `R${idx + 1}` : '';
  let html = '';
  if (isHand) {
    html += `<span class="inv-slot-key">${keyTag}</span>`;
  }
  if (slot && def) {
    html += `<span class="inv-slot-icon">${def.svg || def.icon}</span>`;
    html += `<span class="inv-slot-label">${isHand ? def.name : def.short}</span>`;
    if (def.chargeable && slot.id === 'camcorder') {
      const pct = equipment.getCamcorderBattery();
      html += `<span class="inv-slot-meta">${Math.ceil(pct)}%</span>`;
      html += `<div class="inv-slot-charge-bar"><div style="width:${pct.toFixed(1)}%"></div></div>`;
    }
  } else if (isHand) {
    html += `<span class="inv-slot-label" style="color:#5f6f7a">空槽位（可拖入道具）</span>`;
  }
  el.innerHTML = html;

  el.addEventListener('mouseenter', () => {
    if (!invInspectorEl) return;
    if (def) {
      invInspectorEl.textContent = `${def.icon} 【${def.name}】 ${def.desc}`;
    } else {
      invInspectorEl.textContent = '空槽位：可从其他栏位拖入任意工具或消耗品。';
    }
  });

  // Left-click hand slot selects it as active hand slot
  el.addEventListener('click', () => {
    if (isHand) {
      inventory.selectHandSlot(zone, idx);
      syncHandsAndUI();
    }
  });

  // Right-click quick-transfers between bag and hand lists
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!slot) return;
    if (inventory.quickTransfer(zone, idx)) {
      syncHandsAndUI();
    }
  });

  // Drag & Drop
  if (slot) {
    el.addEventListener('dragstart', (e) => {
      dragSource = { zone, idx, itemId: slot.id };
      el.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `${zone}:${idx}`);
      if (invBodyDrop && def && def.dragToBody) {
        invBodyDrop.classList.add('drop-valid');
        if (invBodyDropHint) invBodyDropHint.textContent = `松手使用 ${def.name}：${def.bodyActionText}`;
      }
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      dragSource = null;
      if (invBodyDrop) invBodyDrop.classList.remove('drop-valid');
      if (invBodyDropHint) invBodyDropHint.textContent = '拖入药品/针剂立即使用';
    });
  }

  el.addEventListener('dragover', (e) => {
    if (!dragSource) return;
    e.preventDefault();
    const srcDef = ITEM_CATALOG[dragSource.itemId];
    const canCharge = Boolean(srcDef && srcDef.dragToCharge && def && def.chargeable);
    el.classList.toggle('drop-charge', canCharge);
    el.classList.toggle('drop-over', !canCharge);
    if (canCharge && invInspectorEl) {
      invInspectorEl.textContent = `🔋 松手为「${def.name}」充能 +${srcDef.chargeAmount}%！`;
    }
  });

  el.addEventListener('dragleave', () => {
    el.classList.remove('drop-over', 'drop-charge');
  });

  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drop-over', 'drop-charge');
    if (!dragSource) return;
    const { zone: fz, idx: fi, itemId: srcId } = dragSource;
    const srcDef = ITEM_CATALOG[srcId];
    // Battery dragged onto any chargeable item -> recharge directly!
    if (srcDef && srcDef.dragToCharge && def && def.chargeable) {
      applyBatteryToChargeable(def.id, fz, fi);
      return;
    }
    if (inventory.moveOrSwap(fz, fi, zone, idx)) {
      syncHandsAndUI();
    }
  });

  return el;
}

function renderInventoryModal() {
  if (!inventoryOpen) return;
  updateInventoryBioPanel();
  if (invLeftListEl) {
    invLeftListEl.innerHTML = '';
    for (let i = 0; i < inventory.leftSize; i++) {
      invLeftListEl.appendChild(createInvSlotEl('left', i, inventory.leftSlots[i]));
    }
  }
  if (invRightListEl) {
    invRightListEl.innerHTML = '';
    for (let i = 0; i < inventory.rightSize; i++) {
      invRightListEl.appendChild(createInvSlotEl('right', i, inventory.rightSlots[i]));
    }
  }
  if (invBagGridEl) {
    invBagGridEl.innerHTML = '';
    for (let i = 0; i < inventory.bagSize; i++) {
      invBagGridEl.appendChild(createInvSlotEl('bag', i, inventory.bagSlots[i]));
    }
  }
}

function syncHandsAndUI() {
  equipment.setEquippedHands(
    inventory.getActiveItemId('left'),
    inventory.getActiveItemId('right')
  );
  renderDualHotbarHUD();
  if (inventoryOpen) renderInventoryModal();
}

function updateHotbarUI() {
  syncHandsAndUI();
}

function toggleInventory(forceState = null) {
  if (gameOver || exitTriggered) return;
  const next = forceState === null ? !inventoryOpen : Boolean(forceState);
  inventoryOpen = next;
  if (!inventoryModal) return;
  if (inventoryOpen) {
    consoleOpen = false;
    devConsole?.classList.add('hidden');
    overlay.classList.add('hidden');
    inventoryModal.classList.remove('hidden');
    player.unlock();
    renderInventoryModal();
  } else {
    inventoryModal.classList.add('hidden');
    if (!gameOver && !exitTriggered) {
      player.lock();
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
  world.alertTurretsAt(door.cx, door.cz, playerRoom.r, playerRoom.c, () => {
    soundEngine.playTurretAlert();
  });
  if (res.stage === 'both_open' && res.door.hasGlassDoor && layout.cells[playerRoom.r][playerRoom.c].isSafeRoom) {
    soundEngine.playGlassSlide();
  } else {
    soundEngine.playDoorSlide(false);
  }
  equipment.triggerKeycardSwipe(res.opened);
  player.triggerCameraImpulse(res.opened ? 0.22 : 0.14, 0, res.opened ? -0.012 : 0.008);
  updateActiveDoorHud();
  forceRedrawMap();

  if (res.opened) {
    // Count real door opens for telemetry (ignore safe-room glass second tap)
    if (res.stage !== 'both_open' || !layout.cells[playerRoom.r][playerRoom.c].isSafeRoom) {
      doorOpenCount++;
    }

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
          `🛡️ 联通门已开 · 透明隔离门已阻挡 ${targetCell.code} 强辐射！（再刷一次可强行通行）`,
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
      // Door stays OPEN so player can choose to sprint through the radiation chamber!
      soundEngine.playGeigerTick(1.0);
      showToast(`☢ 警告：${targetCell.code} 为强辐射舱室！辐射正向本室缓慢泄漏，请尽快关门或疾跑穿越`, 2.8);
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

let lastHudCamPct = -1;
function updateCamBatteryUI() {
  const pct = Math.ceil(equipment.getCamcorderBattery());
  if (pct !== lastHudCamPct) {
    lastHudCamPct = pct;
    renderDualHotbarHUD();
    if (inventoryOpen) renderInventoryModal();
  }
}

function handleCamcorderDepleted() {
  soundEngine.playBatteryEmpty();
  showToast('录像机电量已耗尽 (0%)，已自动关闭', 2.4);
  lastHudCamPct = -1;
  updateCamBatteryUI();
}

/**
 * Left-Click uses Left Hand item; Right-Click uses Right Hand item.
 * Works for tools AND consumables (bandage / antirad / adrenaline / ball / battery)!
 */
function useHand(hand) {
  if (gameOver) return;
  const slotIdx = hand === 'left' ? inventory.activeLeftIdx : inventory.activeRightIdx;
  const itemId = inventory.getActiveItemId(hand);
  if (!itemId) return;

  if (itemId === 'keycard') {
    trySwipeDoor();
  } else if (itemId === 'crowbar') {
    equipment.triggerCrowbarSwing();
    if (!world) return;
    camera.getWorldDirection(_camLookDir);
    const room = player.getRoomCoords();
    const hit = world.hitTurretWithCrowbar(player.position, _camLookDir, room);
    if (hit) {
      if (hit.destroyed) {
        player.triggerCameraImpulse(0.75, 1, -0.045);
        soundEngine.playTurretDestroy();
        showToast('💥 已用撬棍彻底摧毁自动炮塔！', 2.2);
      } else {
        player.triggerCameraImpulse(0.42, -1, -0.025);
        soundEngine.playCrowbarSwing(true);
        showToast(`🔧 撬棍重击炮塔！（剩余耐久 ${hit.remainingHp}/${CONFIG.TURRET_HP}）`, 1.2);
      }
    } else {
      player.triggerCameraImpulse(0.18, 1, -0.014);
      soundEngine.playCrowbarSwing(false);
    }
  } else if (itemId === 'map' || itemId === 'camcorder') {
    const res = equipment.toggleRaiseHand(hand);
    if (itemId === 'camcorder' && res && res.raised) {
      telemetry.recordCamcorderRaise();
    }
    if (res && res.reason === 'battery_empty') {
      soundEngine.playBatteryEmpty();
      showToast('录像机电量已耗尽 (0%)，无法启动', 1.8);
    }
  } else if (itemId === 'bandage' || itemId === 'antirad' || itemId === 'adrenaline') {
    if (applyBodyConsumable(itemId, hand, slotIdx)) {
      equipment.triggerItemUseAnim(hand);
    }
  } else if (itemId === 'ball') {
    throwBallFromHand(hand);
  } else if (itemId === 'decon_canister') {
    if (!world || !layout) return;
    const room = player.getRoomCoords();
    const cell = layout.cells[room.r][room.c];
    if (cell.hasRadiationSource) {
      soundEngine.playBatteryEmpty();
      showToast(`⛔ ${cell.code} 为原生辐射源，正压封堵罐无法清除原生辐射源！`, 2.6);
      return;
    }
    if (cell.radiationSealed && !cell.radiationContaminated) {
      showToast(`◆ ${cell.code} 已处于正压封堵状态，无需重复释放`, 2.0);
      return;
    }
    const wasContaminated = Boolean(cell.radiationContaminated);
    inventory.consumeFromSlot(hand, slotIdx, 1);
    cell.radiationContaminated = false;
    cell.radiationSealed = true;
    world.setRoomSealedVisual(room.r, room.c, true);
    equipment.triggerItemUseAnim(hand);
    player.triggerCameraImpulse(0.28, 0, -0.015);
    soundEngine.playSterilize();
    syncHandsAndUI();
    forceRedrawMap();
    showToast(
      wasContaminated
        ? `🧪 已在 ${cell.code} 释放正压封堵罐：立即清除蔓延污染，并永久阻断经过本房间的污染路径！`
        : `🧪 已在 ${cell.code} 部署正压封堵：所有经过本房间的辐射蔓延路径已被永久阻断！`,
      3.0
    );
  } else if (itemId === 'battery') {
    const otherHand = hand === 'left' ? 'right' : 'left';
    const otherId = inventory.getActiveItemId(otherHand);
    const otherDef = otherId ? ITEM_CATALOG[otherId] : null;
    if (otherDef && otherDef.chargeable) {
      if (applyBatteryToChargeable(otherId, hand, slotIdx)) {
        equipment.triggerItemUseAnim(hand);
      }
    } else {
      showToast('🔋 请按 Tab 打开背包将电池拖到录像机上充电，或另一只手持录像机后点击使用', 2.4);
    }
  }
}

function appendConsoleLog(msg, cls = '') {
  if (!consoleLog) return;
  const line = document.createElement('div');
  line.className = `console-line ${cls}`.trim();
  line.textContent = msg;
  consoleLog.appendChild(line);
  consoleLog.scrollTop = consoleLog.scrollHeight;
}

function toggleConsole(forceState = null) {
  const next = forceState === null ? !consoleOpen : Boolean(forceState);
  consoleOpen = next;
  if (!devConsole) return;
  if (consoleOpen) {
    inventoryOpen = false;
    inventoryModal?.classList.add('hidden');
    devConsole.classList.remove('hidden');
    overlay.classList.add('hidden');
    player.unlock();
    if (consoleLog && consoleLog.childElementCount === 0) {
      appendConsoleLog('DEV CONSOLE READY. 输入 help 查看全部命令。', 'ok');
    }
    setTimeout(() => consoleInput?.focus(), 30);
  } else {
    devConsole.classList.add('hidden');
    if (!gameOver && !exitTriggered) {
      player.lock();
    }
  }
}

function executeConsoleCommand(rawCmd) {
  const cmdStr = (rawCmd || '').trim();
  if (!cmdStr) return;
  appendConsoleLog(`> ${cmdStr}`);
  const parts = cmdStr.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const arg1 = parts[1];
  const arg2 = parts[2];

  if (!world || !layout) {
    appendConsoleLog('世界尚未初始化。', 'err');
    return;
  }
  const room = player.getRoomCoords();
  const cell = layout.cells[room.r][room.c];

  if (cmd === 'help') {
    appendConsoleLog('可用命令：', 'ok');
    appendConsoleLog('  setroom <SAFE|CCTV|POWER|STERILIZE|VAULT|TOYROOM|BUNKER|STORAGE|UTILITY|BLACKOUT>  改变当前房间类型');
    appendConsoleLog('  god [on|off]                                                                  开启/关闭无敌');
    appendConsoleLog('  radroom [on|off]                                                              当前房间设为/取消辐射源');
    appendConsoleLog('  spawn <crowbar|suit|ball|fragment|turret_sweep|turret_sound>                  在当前房间生成实体');
    appendConsoleLog('  give <battery|antirad|bandage|ball|adrenaline|decon_canister|crowbar|suit|all> [数量]  直接获得道具');
    appendConsoleLog('  tp <房号如 C-07>                                                              传送至指定房间');
    appendConsoleLog('  heal                                                                          满血 + 清辐射 + 满电');
    appendConsoleLog('  reveal                                                                        切换地图全图模式');
    return;
  }

  if (cmd === 'god') {
    if (arg1 === 'on') godMode = true;
    else if (arg1 === 'off') godMode = false;
    else godMode = !godMode;
    if (godBadge) godBadge.classList.toggle('hidden', !godMode);
    appendConsoleLog(`无敌模式已${godMode ? '开启' : '关闭'}`, 'ok');
    return;
  }

  if (cmd === 'setroom') {
    const target = (arg1 || '').toUpperCase();
    if (!ROOM_ARCHETYPES[target]) {
      appendConsoleLog(
        `未知房间类型: ${arg1 || '(空)'}。可选: SAFE, CCTV, POWER, STERILIZE, VAULT, TOYROOM, BUNKER, STORAGE, UTILITY, BLACKOUT`,
        'err'
      );
      return;
    }
    world.setRoomArchetypeLive(room.r, room.c, target);
    const nudged = world.ensurePlayerClearOfColliders(room.r, room.c, player.position);
    updateRoomHud(room.r, room.c);
    forceRedrawMap();
    appendConsoleLog(
      `已将当前房间 ${cell.code} 更改为 ${target}（${ROOM_ARCHETYPES[target].label}）${nudged ? '，已自动移出重叠模型' : ''}`,
      'ok'
    );
    return;
  }

  if (cmd === 'radroom') {
    const targetOn =
      arg1 === 'on' ? true : arg1 === 'off' ? false : !cell.hasRadiationSource;
    if (targetOn && cell.isSafeRoom) {
      appendConsoleLog(`安全屋 ${cell.code} 免疫辐射源，无法设为辐射房。`, 'err');
      return;
    }
    world.setRoomRadiationLive(room.r, room.c, targetOn);
    updateRoomHud(room.r, room.c);
    forceRedrawMap();
    appendConsoleLog(`当前房间 ${cell.code} 已${targetOn ? '变为辐射源' : '清除辐射源'}`, 'ok');
    return;
  }

  if (cmd === 'spawn') {
    const what = (arg1 || '').toLowerCase();
    const ok = world.spawnInRoomLive(room.r, room.c, what, player.position);
    if (ok === 'blocked_safe') {
      appendConsoleLog(`安全屋 / 玩具屋 ${cell.code} 禁止生成炮塔或其他危险实体。`, 'err');
      return;
    }
    if (!ok) {
      appendConsoleLog(
        `未知生成物: ${what || '(空)'}。可选: crowbar, suit, ball, fragment, turret_sweep, turret_sound`,
        'err'
      );
      return;
    }
    appendConsoleLog(`已在当前房间 ${cell.code} 生成 ${what}`, 'ok');
    return;
  }

  if (cmd === 'give') {
    const item = (arg1 || '').toLowerCase();
    const count = Math.max(1, parseInt(arg2 || '1', 10) || 1);
    if (['battery', 'antirad', 'bandage', 'ball', 'adrenaline', 'decon_canister'].includes(item)) {
      inventory.addItem(item, count);
    } else if (item === 'crowbar') {
      inventory.addItem('crowbar', 1);
    } else if (item === 'suit') {
      suitDurability = CONFIG.SUIT_MAX_DURABILITY;
      updateBioUI();
    } else if (item === 'all') {
      inventory.addItem('battery', 2);
      inventory.addItem('antirad', 2);
      inventory.addItem('bandage', 2);
      inventory.addItem('ball', 2);
      inventory.addItem('adrenaline', 2);
      inventory.addItem('decon_canister', 2);
      inventory.addItem('crowbar', 1);
      suitDurability = CONFIG.SUIT_MAX_DURABILITY;
      updateBioUI();
    } else {
      appendConsoleLog(
        `未知道具: ${item || '(空)'}。可选: battery, antirad, bandage, ball, adrenaline, crowbar, suit, all`,
        'err'
      );
      return;
    }
    syncHandsAndUI();
    appendConsoleLog(`已发放道具: ${item}${item === 'all' || item === 'crowbar' || item === 'suit' ? '' : ` ×${count}`}`, 'ok');
    return;
  }

  if (cmd === 'heal') {
    playerHp = CONFIG.HP_MAX;
    radDose = 0;
    equipment.rechargeCamcorderBattery(100);
    updateBioUI();
    updateCamBatteryUI();
    appendConsoleLog('已回满生命值、清空辐射并充满录像机电量', 'ok');
    return;
  }

  if (cmd === 'reveal') {
    const full = equipment.toggleRevealAll();
    hudMapMode.textContent = full
      ? '地图: 全图布局预览 [G 切回迷雾]'
      : '地图: 探索迷雾 [G 切换全图]';
    forceRedrawMap();
    appendConsoleLog(`全图视野已${full ? '开启' : '关闭'}`, 'ok');
    return;
  }

  if (cmd === 'tp' && arg1) {
    const m = arg1.toUpperCase().match(/^([A-H])-?(\d{1,2})$/);
    if (!m) {
      appendConsoleLog('房号格式错误，示例: tp C-07', 'err');
      return;
    }
    const tr = m[1].charCodeAt(0) - 65;
    const tc = parseInt(m[2], 10) - 1;
    if (tr < 0 || tr >= layout.rows || tc < 0 || tc >= layout.cols) {
      appendConsoleLog('房号超出 8×12 范围', 'err');
      return;
    }
    player.teleportToRoom(tr, tc, player.yaw);
    lastRoomKey = `${tr}_${tc}`;
    layout.cells[tr][tc].visited = true;
    updateRoomHud(tr, tc);
    forceRedrawMap();
    appendConsoleLog(`已传送至 ${layout.cells[tr][tc].code}`, 'ok');
    return;
  }

  appendConsoleLog(`未知命令: ${cmd}（输入 help 查看帮助）`, 'err');
}

const player = new PlayerController(camera, canvas, {
  onLockChange(locked) {
    if (locked) {
      consoleOpen = false;
      inventoryOpen = false;
      devConsole?.classList.add('hidden');
      inventoryModal?.classList.add('hidden');
      overlay.classList.add('hidden');
      exitBanner.classList.add('hidden');
      gameoverBanner.classList.add('hidden');
      hud.classList.remove('hidden');
      btnStart.textContent = '继续探索';
    } else {
      if (
        !consoleOpen &&
        !inventoryOpen &&
        exitBanner.classList.contains('hidden') &&
        gameoverBanner.classList.contains('hidden')
      ) {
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
      inventory.swapActiveHands();
      syncHandsAndUI();
    });
  },
  onScrollRightItem(dir) {
    if (gameOver) return;
    inventory.cycleHand('right', dir);
    syncHandsAndUI();
  },
  onSelectHotbarSlot(slotIdx) {
    if (gameOver) return;
    if (inventory.selectHandSlot('right', slotIdx)) {
      syncHandsAndUI();
    }
  },
  onToggleInventory() {
    toggleInventory();
  },
  onEscape() {
    if (inventoryOpen) {
      toggleInventory(false);
      return;
    }
    if (consoleOpen) {
      toggleConsole(false);
      return;
    }
    if (!overlay.classList.contains('hidden') && !gameOver && !exitTriggered) {
      player.lock();
    }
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
    if (!world || gameOver) return;
    const prop = world.getNearestSearchableProp(player.position.x, player.position.z);
    if (prop) {
      startSearchProp(prop);
    }
  },
  onSprintNoise() {
    if (!world || gameOver || exitTriggered) return;
    const room = player.getRoomCoords();
    world.alertTurretsAt(player.position.x, player.position.z, room.r, room.c, () => {
      soundEngine.playTurretAlert();
    });
  },
  onToggleConsole() {
    toggleConsole();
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

btnCloseInventory?.addEventListener('click', () => {
  toggleInventory(false);
});

if (invBodyDrop) {
  invBodyDrop.addEventListener('dragover', (e) => {
    if (!dragSource) return;
    const def = ITEM_CATALOG[dragSource.itemId];
    if (def && def.dragToBody) {
      e.preventDefault();
      invBodyDrop.classList.add('drop-valid');
      if (invBodyDropHint) {
        invBodyDropHint.textContent = `松手使用 ${def.name}：${def.bodyActionText}`;
      }
    }
  });
  invBodyDrop.addEventListener('dragleave', () => {
    invBodyDrop.classList.remove('drop-valid');
    if (invBodyDropHint) invBodyDropHint.textContent = '拖入药品/针剂立即使用';
  });
  invBodyDrop.addEventListener('drop', (e) => {
    e.preventDefault();
    invBodyDrop.classList.remove('drop-valid');
    if (invBodyDropHint) invBodyDropHint.textContent = '拖入药品/针剂立即使用';
    if (!dragSource) return;
    const def = ITEM_CATALOG[dragSource.itemId];
    if (def && def.dragToBody) {
      applyBodyConsumable(dragSource.itemId, dragSource.zone, dragSource.idx);
    }
  });
}

consoleForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!consoleInput) return;
  executeConsoleCommand(consoleInput.value);
  consoleInput.value = '';
});

btnCloseConsole?.addEventListener('click', () => {
  toggleConsole(false);
});

for (const btn of consoleQuickBtns) {
  btn.addEventListener('click', () => {
    const cmd = btn.dataset.cmd;
    if (cmd) executeConsoleCommand(cmd);
  });
}

btnConsoleSetRoom?.addEventListener('click', () => {
  if (consoleSelectRoom && consoleSelectRoom.value) {
    executeConsoleCommand(`setroom ${consoleSelectRoom.value}`);
  }
});

btnConsoleSpawn?.addEventListener('click', () => {
  if (consoleSelectSpawn && consoleSelectSpawn.value) {
    executeConsoleCommand(`spawn ${consoleSelectSpawn.value}`);
  }
});

btnConsoleGive?.addEventListener('click', () => {
  if (consoleSelectGive && consoleSelectGive.value) {
    executeConsoleCommand(`give ${consoleSelectGive.value}`);
  }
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
  world.warmupGpuResources(renderer, camera);
  visitedCount = 1;
  exitTriggered = false;
  gameOver = false;
  playerHp = CONFIG.HP_MAX;
  radDose = 0;
  suitDurability = 0;
  adrenalineTimer = 0;
  player.setSpeedMultiplier(1.0);
  if (adrenalineFx) adrenalineFx.classList.remove('active');
  if (adrenalineBadge) adrenalineBadge.classList.add('hidden');
  doorOpenCount = 0;
  roomTransitionCount = 0;
  dynamicSpreadCount = 0;
  inventory.reset();
  inventoryOpen = false;
  inventoryModal?.classList.add('hidden');
  activeSearch = null;
  geigerCooldown = 0;
  searchBarWrap.classList.add('hidden');
  hurtSnowTimer = 0;
  radFlashTimer = 0;
  radFlash.classList.remove('active');
  hurtSnowCanvas.style.opacity = '0';
  lastRoomKey = `${layout.start.r}_${layout.start.c}`;
  telemetry.reset(layout.seed);
  refreshTelemetryHistorySummary();
  equipment.resetOwnedItems();
  equipment.resetCamcorderBattery();
  lastHudCamPct = -1;
  syncHandsAndUI();
  updateSpreadHud();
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
  overlayStatus.textContent = `当前种子 #${layout.seed} · 入口 ${layout.start.code} · 3 处候选出口（1 真 2 假）· 安全屋 ${layout.safeRooms.length} 间 · 初始辐射源 ${layout.radiationSources.length} 处（每进 ${CONFIG.RAD_SPREAD_EVERY_ROOMS} 房扩散）`;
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

btnExportHistory?.addEventListener('click', exportTelemetryHistory);
btnExportExitTelemetry?.addEventListener('click', exportTelemetryHistory);
btnExportGameoverTelemetry?.addEventListener('click', exportTelemetryHistory);
btnCopyExitTelemetry?.addEventListener('click', () => copyLastTelemetry(btnCopyExitTelemetry));
btnCopyGameoverTelemetry?.addEventListener('click', () => copyLastTelemetry(btnCopyGameoverTelemetry));

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  syncBloomHalfRes(w, h);
  equipment.onResize(w, h);
});

buildNewFacility();

const _camLookDir = new THREE.Vector3();
const clock = new THREE.Clock();
let fpsFrames = 0;
let fpsLastSample = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const nowMs = performance.now();
  fpsFrames++;
  const fpsElapsedMs = nowMs - fpsLastSample;
  if (fpsElapsedMs >= 350) {
    if (hudFps) {
      const fps = Math.round((fpsFrames * 1000) / fpsElapsedMs);
      const frameMs = (fpsElapsedMs / fpsFrames).toFixed(1);
      hudFps.textContent = `${fps} FPS (${frameMs}ms)`;
      hudFps.className = fps >= 50 ? 'fps-good' : fps >= 30 ? 'fps-mid' : 'fps-low';
    }
    fpsFrames = 0;
    fpsLastSample = nowMs;
  }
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
    telemetry.tick(dt, player.isLocked && !gameOver && !exitTriggered);
    player.update(dt, world);
    const room = player.getRoomCoords();
    const roomKey = `${room.r}_${room.c}`;
    const cell = layout.cells[room.r][room.c];
    const radStatus = getRadiationStatus(layout, room.r, room.c);

    if (roomKey !== lastRoomKey) {
      lastRoomKey = roomKey;
      roomTransitionCount++;
      if (!cell.visited) {
        cell.visited = true;
        visitedCount++;
      }
      if (cell.hasRadiationSource) {
        telemetry.recordRadRoom(cell.code);
      }
      // Sterilization room triggers one-time full-room decontamination + HP heal on entry
      if (!gameOver && cell.archetype === 'STERILIZE' && !cell.sterilizedUsed) {
        cell.sterilizedUsed = true;
        const radBefore = radDose;
        const hpBefore = playerHp;
        radDose = Math.max(0, radDose - CONFIG.STERILIZE_RAD_CLEAR);
        playerHp = Math.min(CONFIG.HP_MAX, playerHp + CONFIG.STERILIZE_HP_HEAL);
        world.triggerSterilizeVisual(room.r, room.c);
        soundEngine.playSterilize();
        updateBioUI();
        showToast(
          `✨ 杀菌室自动灭菌完成：辐射 -${Math.round(radBefore - radDose)}% · 生命 +${Math.round(playerHp - hpBefore)}（仅触发一次）`,
          3.2
        );
      }
      if (
        !gameOver &&
        cell.archetype !== 'EXIT' &&
        dynamicSpreadCount < CONFIG.RAD_SPREAD_MAX_EXTRA &&
        roomTransitionCount % CONFIG.RAD_SPREAD_EVERY_ROOMS === 0
      ) {
        const infected = spreadDynamicRadiation(layout, room);
        if (infected && infected.length > 0) {
          dynamicSpreadCount += infected.length;
          for (const c of infected) {
            world.setRoomContaminatedVisual(c.r, c.c, true);
          }
          soundEngine.playRadSpreadAlarm();
          showToast(
            `⚠ 辐射沿气密门蔓延：新增 ${infected.length} 间轻度污染舱室（可用正压封堵罐清除并阻断路径）`,
            3.2
          );
        }
      }
      updateSpreadHud();
      updateRoomHud(room.r, room.c);
      forceRedrawMap();

      if (!gameOver && cell.archetype === 'EXIT' && !exitTriggered) {
        exitTriggered = true;
        activeSearch = null;
        searchBarWrap.classList.add('hidden');
        radFlashTimer = 0;
        hurtSnowTimer = 0;
        radFlash.classList.remove('active');
        hurtSnowCanvas.style.opacity = '0';
        const rec = telemetry.finalize('WIN', getTelemetrySnapshot());
        if (exitTelemetryEl) {
          exitTelemetryEl.innerHTML = telemetry.renderSummaryHtml(rec);
        }
        refreshTelemetryHistorySummary();
        player.unlock();
        exitBanner.classList.remove('hidden');
      } else if (!gameOver && cell.isFalseExit) {
        telemetry.recordFalseExit(cell.code);
        showToast(`⚠ ${cell.code} 出口竖井已坍塌！这里是假出口，请前往其余候选出口`, 3.2);
      }
    } else if (Math.abs(player.yaw - lastMapYaw) > 0.055) {
      forceRedrawMap();
    }

    // Adrenaline countdown
    const isActivePlay = player.isLocked && !gameOver && !exitTriggered;
    if (adrenalineTimer > 0 && isActivePlay) {
      adrenalineTimer = Math.max(0, adrenalineTimer - dt);
      if (adrenalineTimer <= 0) {
        player.setSpeedMultiplier(1.0);
      }
    }
    if (adrenalineFx) adrenalineFx.classList.toggle('active', adrenalineTimer > 0);
    if (adrenalineBadge) {
      if (adrenalineTimer > 0 && player.isLocked) {
        adrenalineBadge.textContent = `⚡ 肾上腺素 ${adrenalineTimer.toFixed(1)}s`;
        adrenalineBadge.classList.remove('hidden');
      } else {
        adrenalineBadge.classList.add('hidden');
      }
    }

    // Continuous radiation exposure, active prop search & auto-turret combat
    applyContinuousRadiation(dt, cell, room);
    updateActiveSearch(dt);
    world.updateTurrets(dt, elapsed, player.position, room, isActivePlay, handleTurretShot);

    if (equipment.hasItemInHands('camcorder')) {
      let camScanStatus = { isSource: false, level: 0, mode: 'NO_DOOR', targetCode: '' };
      if (cell.hasRadiationSource) {
        camScanStatus = { isSource: true, level: 1.0, mode: 'INSIDE_RAD', targetCode: cell.code };
      } else if (cell.radiationContaminated && !cell.radiationSealed) {
        camScanStatus = { isSource: false, level: 0.34, mode: 'INSIDE_CONTAM', targetCode: cell.code };
      } else {
        camera.getWorldDirection(_camLookDir);
        const aimed = world.getAimedDoor(player.position, _camLookDir, room);
        if (aimed && aimed.across) {
          if (aimed.across.hasRadiationSource) {
            const alignRatio = Math.min(1, Math.max(0, (aimed.dot - 0.78) / 0.22));
            camScanStatus = {
              isSource: false,
              level: 0.65 + alignRatio * 0.35,
              mode: 'DOOR_RAD',
              targetCode: aimed.across.code,
            };
          } else if (aimed.across.radiationContaminated && !aimed.across.radiationSealed) {
            camScanStatus = {
              isSource: false,
              level: 0.28,
              mode: 'DOOR_CONTAM',
              targetCode: aimed.across.code,
            };
          } else {
            camScanStatus = {
              isSource: false,
              level: 0,
              mode: 'DOOR_CLEAR',
              targetCode: aimed.across.code,
            };
          }
        }
      }
      equipment.updateCamcorderScreen(elapsed, cell.code, camScanStatus);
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
      const nearProp = world.getNearestSearchableProp(player.position.x, player.position.z);
      const nearDoor = world.getNearestDoor(player.position.x, player.position.z);
      if (toastTimer > 0) {
        interactPrompt.textContent = toastText;
        interactPrompt.classList.remove('hidden');
      } else if (activeSearch) {
        interactPrompt.classList.add('hidden');
      } else if (nearProp) {
        if (nearProp.action === 'map_fragment') {
          interactPrompt.textContent = `[E] 解读 ${nearProp.label}（获取未知房间或出口情报）`;
        } else if (nearProp.action === 'power_charge') {
          interactPrompt.textContent = `[E] 使用 ${nearProp.label}（为当前手持充电道具随机充能一次）`;
        } else if (nearProp.action === 'vault_open') {
          interactPrompt.textContent = inventory.hasItem('crowbar')
            ? `[E] 用撬棍极速撬开 ${nearProp.label}（${CONFIG.VAULT_CROWBAR_SEC}s）`
            : `[E] 徒手破解 ${nearProp.label}（耗时极长 ${CONFIG.VAULT_OPEN_SEC}s，持有撬棍可大幅加速）`;
        } else if (nearProp.action === 'pickup_crowbar') {
          interactPrompt.textContent = `[E] 砸开 ${nearProp.label} 取出撬棍`;
        } else if (nearProp.action === 'pickup_suit') {
          interactPrompt.textContent = `[E] 穿戴 ${nearProp.label}（独立耐久抵挡辐射与减伤）`;
        } else if (nearProp.action === 'cctv_sync') {
          interactPrompt.textContent = `[E] 同步 ${nearProp.label}（将 9 路监控房间的类型与辐射状态更新至地图）`;
        } else if (nearProp.action === 'intel_terminal') {
          interactPrompt.textContent = `[E] 检索 ${nearProp.label}（破译未知房间情报或查询辐射扩散倒计时）`;
        } else if (nearProp.action === 'toy_bin') {
          interactPrompt.textContent = `[E] 翻找 ${nearProp.label}（寻找橡胶诱饵球或遗落电池）`;
        } else if (nearProp.action === 'utility_valve') {
          interactPrompt.textContent = `[E] 旋转 ${nearProp.label}（管线泄压，延缓辐射扩散进度）`;
        } else if (nearProp.action === 'safe_hepa') {
          interactPrompt.textContent = `[E] 启动 ${nearProp.label}（轻度清除辐射并恢复生命，每间安全屋限一次）`;
        } else if (nearProp.action === 'pickup_ball') {
          interactPrompt.textContent = `[E] 拾取 ${nearProp.label}（装备到手上按左/右键掷出，落地后可拾回）`;
        } else {
          interactPrompt.textContent = `[E] 搜索 ${nearProp.label}`;
        }
        interactPrompt.classList.remove('hidden');
      } else if (nearDoor) {
        const eq = equipment.getEquippedState();
        const cardBtn =
          eq.leftItem === 'keycard'
            ? '左键'
            : eq.rightItem === 'keycard'
              ? '右键'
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

    world.update(dt, elapsed, player.position, room, camera);
    world.updateCctvMonitors(dt, elapsed, renderer, room);
    equipment.update(
      dt,
      player.moveSpeedRatio,
      handleCamcorderDepleted,
      player.isLocked && !gameOver && !exitTriggered,
      player.strafeInput,
      player.isSprinting
    );
    updateCamBatteryUI();
  }

  filmVignettePass.uniforms.uTime.value = elapsed;
  renderer.clear();
  composer.render();
  renderer.clearDepth();
  renderer.render(equipment.scene, equipment.camera);
}

animate();
