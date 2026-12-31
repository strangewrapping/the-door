import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * First-person controller with Pointer Lock, WASD + Shift sprint,
 * Left-Click = use Left-Hand item, Right-Click = use Right-Hand item,
 * F = swap hands, Wheel = cycle right-hand item, T = flashlight.
 */
export class PlayerController {
  constructor(camera, domElement, callbacks = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;

    this.position = new THREE.Vector3(0, CONFIG.PLAYER_EYE_HEIGHT, 0);
    this.yaw = 0;
    this.pitch = 0;

    this.sensitivityMult = CONFIG.DEFAULT_SENSITIVITY_MULT;
    this.baseFov = CONFIG.DEFAULT_FOV;
    this.currentFov = CONFIG.DEFAULT_FOV;

    this.keys = new Set();
    this.isLocked = false;
    this.lastUnlockTs = 0;
    this.isSprinting = false;
    this.speedMult = 1.0;
    this.sprintNoiseTimer = 0;
    this.headBobTimer = 0;
    this.moveSpeedRatio = 0;
    this.strafeInput = 0;
    this.strafeRoll = 0;
    this.lastWheelTs = 0;

    // Lightweight tactile camera impulse (door thump, crowbar swing, turret flinch, vault unlock)
    this.impulseStrength = 0;
    this.impulseRoll = 0;
    this.impulsePitch = 0;
    this.impulsePhase = 0;

    // Radiation injury stagger / recoil animation state
    this.hurtTimer = 0;
    this.hurtDuration = 1.45;
    this.hurtRollDir = 1;
    this.knockbackVx = 0;
    this.knockbackVz = 0;

    // Wasteland flashlight scaled for 16m x 16m chambers (toggle with T)
    this.flashlightOn = true;
    this.flashlight = new THREE.SpotLight(0xffe7c2, 30, 28, Math.PI / 4.0, 0.5, 1.4);
    this.flashlight.position.set(0.16, -0.08, 0);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, -0.05, -6);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    this._bindEvents();
  }

  setSpeedMultiplier(mult) {
    this.speedMult = THREE.MathUtils.clamp(Number(mult) || 1.0, 0.4, 2.5);
  }

  setSensitivityMultiplier(mult) {
    this.sensitivityMult = THREE.MathUtils.clamp(Number(mult) || 1.0, 0.2, 3.0);
  }

  setBaseFov(fov) {
    this.baseFov = THREE.MathUtils.clamp(Number(fov) || CONFIG.DEFAULT_FOV, 60, 100);
    if (!this.isSprinting) {
      this.currentFov = this.baseFov;
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  _bindEvents() {
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.isLocked;
      this.isLocked = document.pointerLockElement === this.domElement;
      if (!this.isLocked) {
        if (wasLocked) {
          this.lastUnlockTs = performance.now();
        }
        this.keys.clear();
        this.isSprinting = false;
      }
      if (this.callbacks.onLockChange) {
        this.callbacks.onLockChange(this.isLocked);
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isLocked || this.isHurtLocked()) return;
      const sens = CONFIG.BASE_MOUSE_SENSITIVITY * this.sensitivityMult;
      this.yaw -= e.movementX * sens;
      this.pitch -= e.movementY * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.45, Math.PI * 0.45);
      if (this.callbacks.onMouseMove) {
        this.callbacks.onMouseMove(e.movementX, e.movementY);
      }
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.isLocked) return;
        e.preventDefault();
        const now = performance.now();
        if (now - this.lastWheelTs < 120) return;
        this.lastWheelTs = now;
        const dir = e.deltaY > 0 ? 1 : -1;
        if (this.callbacks.onScrollRightItem) this.callbacks.onScrollRightItem(dir);
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      const typingInInput = tag === 'INPUT' || tag === 'TEXTAREA';

      if (e.code === 'Escape') {
        if (!this.isLocked && performance.now() - this.lastUnlockTs > 250) {
          e.preventDefault();
          if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
          }
          if (this.callbacks.onEscape) this.callbacks.onEscape();
        }
        return;
      }

      if (e.code === 'F9' || (e.code === 'Backquote' && !typingInInput)) {
        e.preventDefault();
        if (this.callbacks.onToggleConsole) this.callbacks.onToggleConsole();
        return;
      }

      if ((e.code === 'Tab' || e.code === 'KeyI') && !typingInInput) {
        e.preventDefault();
        if (this.callbacks.onToggleInventory) this.callbacks.onToggleInventory();
        return;
      }

      if (typingInInput) return;

      this.keys.add(e.code);
      if (!this.isLocked) return;

      if (e.code === 'KeyF') {
        if (this.callbacks.onSwapHands) this.callbacks.onSwapHands();
      } else if (e.code === 'KeyT') {
        this.flashlightOn = !this.flashlightOn;
        this.flashlight.visible = this.flashlightOn;
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        if (this.callbacks.onToggleMap) this.callbacks.onToggleMap();
      } else if (e.code === 'KeyE') {
        if (this.callbacks.onInteract) this.callbacks.onInteract();
      } else if (e.code === 'KeyG') {
        if (this.callbacks.onToggleMapReveal) this.callbacks.onToggleMapReveal();
      } else if (e.code === 'KeyR') {
        if (this.callbacks.onRegenerate) this.callbacks.onRegenerate();
      } else if (e.code === 'Digit1') {
        if (this.callbacks.onSelectHotbarSlot) this.callbacks.onSelectHotbarSlot(0);
      } else if (e.code === 'Digit2') {
        if (this.callbacks.onSelectHotbarSlot) this.callbacks.onSelectHotbarSlot(1);
      } else if (e.code === 'Digit3') {
        if (this.callbacks.onSelectHotbarSlot) this.callbacks.onSelectHotbarSlot(2);
      } else if (e.code === 'Digit4') {
        if (this.callbacks.onSelectHotbarSlot) this.callbacks.onSelectHotbarSlot(3);
      } else if (e.code === 'Digit5') {
        if (this.callbacks.onSelectHotbarSlot) this.callbacks.onSelectHotbarSlot(4);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isLocked) return;
      if (e.button === 0) {
        // Left-click uses Left-Hand item
        if (this.callbacks.onUseLeftHand) this.callbacks.onUseLeftHand();
      } else if (e.button === 2) {
        // Right-click uses Right-Hand item
        e.preventDefault();
        if (this.callbacks.onUseRightHand) this.callbacks.onUseRightHand();
      }
    });

    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
  }

  lock() {
    try {
      const maybePromise = this.domElement.requestPointerLock();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Ignore browser pointer lock cooldown rejections
    }
  }

  unlock() {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  teleportToRoom(r, c, facingYaw = -Math.PI * 0.5) {
    const x = (c + 0.5) * CONFIG.ROOM_SIZE;
    const z = (r + 0.5) * CONFIG.ROOM_SIZE;
    this.position.set(x, CONFIG.PLAYER_EYE_HEIGHT, z);
    this.yaw = facingYaw;
    this.pitch = 0;
    this.hurtTimer = 0;
    this.knockbackVx = 0;
    this.knockbackVz = 0;
    this.impulseStrength = 0;
    this.impulseRoll = 0;
    this.impulsePitch = 0;
    this.strafeInput = 0;
    this.strafeRoll = 0;
    this._syncCamera(0);
  }

  /**
   * Triggers a non-blocking tactile camera jolt/tilt (door depressurization,
   * crowbar impact, turret shot flinch, or vault mechanism unlock).
   */
  triggerCameraImpulse(strength = 0.3, rollSign = 0, pitchKick = 0) {
    this.impulseStrength = Math.min(1.2, Math.max(this.impulseStrength, strength));
    if (rollSign !== 0) {
      this.impulseRoll = rollSign * Math.min(0.08, strength * 0.065);
    } else {
      this.impulseRoll = (Math.random() < 0.5 ? -1 : 1) * Math.min(0.045, strength * 0.032);
    }
    this.impulsePitch = THREE.MathUtils.clamp(this.impulsePitch + pitchKick, -0.09, 0.09);
  }

  /**
   * Triggers a visceral radiation injury stagger: recoil away from doorway,
   * camera jolt/roll/shake, and brief input lock.
   */
  triggerHurtRecoil(fromX, fromZ, duration = 1.45) {
    this.hurtDuration = duration;
    this.hurtTimer = duration;
    this.hurtRollDir = Math.random() < 0.5 ? -1 : 1;

    let dx = this.position.x - fromX;
    let dz = this.position.z - fromZ;
    const len = Math.hypot(dx, dz);
    if (len > 0.001) {
      dx /= len;
      dz /= len;
    } else {
      dx = Math.sin(this.yaw);
      dz = Math.cos(this.yaw);
    }
    this.knockbackVx = dx * 5.2;
    this.knockbackVz = dz * 5.2;
  }

  isHurtLocked() {
    return this.hurtTimer > this.hurtDuration * 0.35;
  }

  getRoomCoords() {
    const c = THREE.MathUtils.clamp(
      Math.floor(this.position.x / CONFIG.ROOM_SIZE),
      0,
      CONFIG.GRID_COLS - 1
    );
    const r = THREE.MathUtils.clamp(
      Math.floor(this.position.z / CONFIG.ROOM_SIZE),
      0,
      CONFIG.GRID_ROWS - 1
    );
    return { r, c };
  }

  update(dt, world) {
    if (this.hurtTimer > 0) {
      this.hurtTimer = Math.max(0, this.hurtTimer - dt);
      // Apply decaying knockback away from the radiation door
      if (Math.abs(this.knockbackVx) > 0.02 || Math.abs(this.knockbackVz) > 0.02) {
        this._moveWithCollision(this.knockbackVx * dt, this.knockbackVz * dt, world);
        const damp = Math.exp(-dt * 4.8);
        this.knockbackVx *= damp;
        this.knockbackVz *= damp;
      }
    }

    if (!this.isLocked) {
      this.moveSpeedRatio = 0;
      this.strafeInput = 0;
      this.strafeRoll += (0 - this.strafeRoll) * Math.min(1, dt * 8);
      this.impulseStrength = Math.max(0, this.impulseStrength - dt * 4.5);
      this.isSprinting = false;
      this._updateFov(dt);
      this._syncCamera(0);
      return;
    }

    const lockedByHurt = this.isHurtLocked();

    let forward = 0;
    let strafe = 0;
    if (!lockedByHurt) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
    }

    const moving = forward !== 0 || strafe !== 0;
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    this.isSprinting = moving && shiftHeld;
    const speed = (this.isSprinting ? CONFIG.SPRINT_SPEED : CONFIG.WALK_SPEED) * this.speedMult;

    if (this.isSprinting) {
      this.sprintNoiseTimer -= dt;
      if (this.sprintNoiseTimer <= 0) {
        this.sprintNoiseTimer = 0.42;
        if (this.callbacks.onSprintNoise) this.callbacks.onSprintNoise();
      }
    } else {
      this.sprintNoiseTimer = 0;
    }

    if (moving) {
      const len = Math.hypot(forward, strafe);
      forward /= len;
      strafe /= len;

      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      const dx = (-sinY * forward + cosY * strafe) * speed * dt;
      const dz = (-cosY * forward - sinY * strafe) * speed * dt;

      this._moveWithCollision(dx, dz, world);
      this.moveSpeedRatio = this.isSprinting ? 1.15 : 0.65;
      this.headBobTimer += dt * (this.isSprinting ? 14.0 : 8.5);
    } else {
      this.moveSpeedRatio = 0;
    }

    this.strafeInput = strafe;
    const targetStrafeRoll = -strafe * (this.isSprinting ? 0.022 : 0.013);
    this.strafeRoll += (targetStrafeRoll - this.strafeRoll) * Math.min(1, dt * 9.5);

    if (this.impulseStrength > 0.001) {
      this.impulsePhase += dt * 46;
      const damp = Math.exp(-dt * 7.2);
      this.impulseStrength *= damp;
      this.impulseRoll *= damp;
      this.impulsePitch *= damp;
      if (this.impulseStrength < 0.004) {
        this.impulseStrength = 0;
        this.impulseRoll = 0;
        this.impulsePitch = 0;
      }
    }

    this._updateFov(dt);
    const bobOffset = moving ? Math.sin(this.headBobTimer) * (this.isSprinting ? 0.056 : 0.038) : 0;
    this._syncCamera(bobOffset);
  }

  _updateFov(dt) {
    const hurtBoost = this.hurtTimer > 0 ? Math.sin((this.hurtTimer / this.hurtDuration) * Math.PI) * 10 : 0;
    const targetFov =
      (this.isSprinting ? this.baseFov + CONFIG.SPRINT_FOV_BOOST : this.baseFov) + hurtBoost;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 10);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  _moveWithCollision(dx, dz, world) {
    const r = CONFIG.PLAYER_RADIUS;

    const nextX = this.position.x + dx;
    if (!world.collidesCircle(nextX, this.position.z, r, this.position.x, this.position.z)) {
      this.position.x = nextX;
    }

    const nextZ = this.position.z + dz;
    if (!world.collidesCircle(this.position.x, nextZ, r, this.position.x, this.position.z)) {
      this.position.z = nextZ;
    }
  }

  _syncCamera(bobOffset) {
    let shakeX = 0;
    let shakeY = 0;
    let pitchJolt = 0;
    let rollTilt = this.strafeRoll;

    if (this.impulseStrength > 0) {
      const s = this.impulseStrength;
      shakeX += Math.sin(this.impulsePhase * 1.3) * 0.028 * s;
      shakeY += Math.cos(this.impulsePhase * 1.7) * 0.024 * s;
      pitchJolt += this.impulsePitch;
      rollTilt += this.impulseRoll;
    }

    if (this.hurtTimer > 0) {
      const p = this.hurtTimer / this.hurtDuration; // 1 -> 0
      const env = p * p;
      const t = (this.hurtDuration - this.hurtTimer) * 32;
      shakeX += (Math.sin(t * 1.7) + Math.cos(t * 2.9)) * 0.055 * env;
      shakeY += Math.sin(t * 2.3) * 0.065 * env - Math.sin(p * Math.PI) * 0.16;
      pitchJolt += Math.sin(p * Math.PI) * 0.17 + Math.sin(t * 1.9) * 0.045 * env;
      rollTilt += this.hurtRollDir * (Math.sin(p * Math.PI) * 0.24 + Math.cos(t * 2.1) * 0.06 * env);
    }

    this.camera.position.set(
      this.position.x + shakeX,
      this.position.y + bobOffset + shakeY,
      this.position.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = THREE.MathUtils.clamp(
      this.pitch + pitchJolt,
      -Math.PI * 0.48,
      Math.PI * 0.48
    );
    this.camera.rotation.z = rollTilt;
  }
}
