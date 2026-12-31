import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * First-person controller with Pointer Lock, WASD + Shift movement,
 * head-bob, flashlight, and smooth circle-vs-AABB collision sliding.
 */
export class PlayerController {
  constructor(camera, domElement, callbacks = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;

    this.position = new THREE.Vector3(0, CONFIG.PLAYER_EYE_HEIGHT, 0);
    this.yaw = 0;
    this.pitch = 0;

    this.keys = new Set();
    this.isLocked = false;
    this.headBobTimer = 0;
    this.moveSpeedRatio = 0;

    // Personal wasteland flashlight attached to camera
    this.flashlightOn = true;
    this.flashlight = new THREE.SpotLight(0xffe7c2, 16, 17, Math.PI / 4.2, 0.52, 1.5);
    this.flashlight.position.set(0.16, -0.08, 0);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, -0.05, -5);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    this._bindEvents();
  }

  _bindEvents() {
    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.domElement;
      if (!this.isLocked) {
        this.keys.clear();
      }
      if (this.callbacks.onLockChange) {
        this.callbacks.onLockChange(this.isLocked);
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isLocked) return;
      this.yaw -= e.movementX * CONFIG.MOUSE_SENSITIVITY;
      this.pitch -= e.movementY * CONFIG.MOUSE_SENSITIVITY;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.45, Math.PI * 0.45);
      if (this.callbacks.onMouseMove) {
        this.callbacks.onMouseMove(e.movementX, e.movementY);
      }
    });

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (!this.isLocked) return;

      if (e.code === 'KeyM' || e.code === 'Tab') {
        e.preventDefault();
        if (this.callbacks.onToggleMap) this.callbacks.onToggleMap();
      } else if (e.code === 'KeyF') {
        this.flashlightOn = !this.flashlightOn;
        this.flashlight.visible = this.flashlightOn;
      } else if (e.code === 'KeyE') {
        if (this.callbacks.onInteract) this.callbacks.onInteract();
      } else if (e.code === 'KeyG') {
        if (this.callbacks.onToggleMapReveal) this.callbacks.onToggleMapReveal();
      } else if (e.code === 'KeyR') {
        if (this.callbacks.onRegenerate) this.callbacks.onRegenerate();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isLocked) return;
      if (e.button === 2) {
        e.preventDefault();
        if (this.callbacks.onToggleMap) this.callbacks.onToggleMap();
      }
    });

    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
  }

  lock() {
    this.domElement.requestPointerLock();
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
    this._syncCamera(0);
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
    if (!this.isLocked) {
      this.moveSpeedRatio = 0;
      this._syncCamera(0);
      return;
    }

    let forward = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;

    const moving = forward !== 0 || strafe !== 0;
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = sprinting ? CONFIG.SPRINT_SPEED : CONFIG.WALK_SPEED;

    if (moving) {
      const len = Math.hypot(forward, strafe);
      forward /= len;
      strafe /= len;

      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      // Forward direction is (-sinY, -cosY), right direction is (cosY, -sinY)
      const dx = (-sinY * forward + cosY * strafe) * speed * dt;
      const dz = (-cosY * forward - sinY * strafe) * speed * dt;

      this._moveWithCollision(dx, dz, world);
      this.moveSpeedRatio = sprinting ? 1.0 : 0.65;
      this.headBobTimer += dt * (sprinting ? 12.5 : 8.5);
    } else {
      this.moveSpeedRatio = 0;
    }

    const bobOffset = moving ? Math.sin(this.headBobTimer) * 0.042 : 0;
    this._syncCamera(bobOffset);
  }

  _moveWithCollision(dx, dz, world) {
    const r = CONFIG.PLAYER_RADIUS;

    // Separate-axis resolution for smooth sliding along concrete walls
    const nextX = this.position.x + dx;
    if (!world.collidesCircle(nextX, this.position.z, r)) {
      this.position.x = nextX;
    }

    const nextZ = this.position.z + dz;
    if (!world.collidesCircle(this.position.x, nextZ, r)) {
      this.position.z = nextZ;
    }
  }

  _syncCamera(bobOffset) {
    this.camera.position.set(this.position.x, this.position.y + bobOffset, this.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }
}
