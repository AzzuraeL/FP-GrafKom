import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const FPP_EYE_Y = 1.62;
const PLAYER_RADIUS = 0.34;

export const ROOM_STATIONS = {
  overview: {
    label: 'Boutique Entrance',
    pos: new THREE.Vector3(0, FPP_EYE_Y, 4.45),
    target: new THREE.Vector3(0, 1.4, -0.5),
  },
  avatar: {
    label: '3D Model Stage',
    pos: new THREE.Vector3(0.35, FPP_EYE_Y, 2.35),
    target: new THREE.Vector3(0, 1.25, 0),
  },
  racks: {
    label: 'Batik Racks',
    pos: new THREE.Vector3(-2.35, FPP_EYE_Y, -0.45),
    target: new THREE.Vector3(-4.45, 1.32, -0.5),
  },
  mirror: {
    label: 'Smart Try-On Mirror',
    pos: new THREE.Vector3(1.85, FPP_EYE_Y, 0.35),
    target: new THREE.Vector3(3.85, 1.34, -0.55),
  },
  gallery: {
    label: 'Heritage Wall',
    pos: new THREE.Vector3(0, FPP_EYE_Y, -2.1),
    target: new THREE.Vector3(0, 2.1, -5.5),
  },
};

export class RoomNavigation {
  constructor(
    camera,
    domElement,
    interactiveObjects,
    colliders,
    onInteract,
    tooltipEl,
    onPointerLockChange = null
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.interactiveObjects = interactiveObjects;
    this.colliders = colliders || [];
    this.onInteract = onInteract;
    this.tooltipEl = tooltipEl;
    this.onPointerLockChange = onPointerLockChange;

    this.mode = 'fpp'; // 'fpp' | 'orbit'
    this.isPointerLocked = false;
    this.paused = false;

    // FPP orientation (YXZ order prevents gimbal roll)
    this.camera.rotation.order = 'YXZ';
    this.yaw = 0;
    this.pitch = -0.04;
    this.walkPhase = 0;

    // Optional OrbitControls (only active when user switches to 'orbit')
    this.orbitControls = new OrbitControls(camera, domElement);
    this.orbitControls.enabled = false;
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.maxPolarAngle = Math.PI * 0.52;
    this.orbitControls.minPolarAngle = Math.PI * 0.12;
    this.orbitControls.minDistance = 1.2;
    this.orbitControls.maxDistance = 8.8;

    this.transition = null;
    this.keys = new Set();
    this.isDragging = false;
    this.lastPointer = new THREE.Vector2();
    this.pointerDownPos = new THREE.Vector2();
    this.pointerNdc = new THREE.Vector2(0, 0);
    this.raycaster = new THREE.Raycaster();
    this.hoveredObject = null;

    // Start in FPP standing at entrance facing the central avatar & racks/mirror
    this.setFppPose(ROOM_STATIONS.overview.pos, ROOM_STATIONS.overview.target);
    this.bindEvents();
  }

  setFppPose(pos, lookAtTarget) {
    this.camera.position.copy(pos);
    const dir = new THREE.Vector3().subVectors(lookAtTarget, pos).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9));
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  requestPointerLock() {
    if (this.mode !== 'fpp') this.setMode('fpp');
    this.domElement.requestPointerLock?.();
  }

  exitPointerLock() {
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  setMode(newMode) {
    this.mode = newMode;
    this.transition = null;
    if (newMode === 'orbit') {
      this.exitPointerLock();
      this.orbitControls.enabled = true;
      const forward = new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation);
      this.orbitControls.target
        .copy(this.camera.position)
        .addScaledVector(forward, 2.5);
      this.orbitControls.target.y = 1.2;
      this.orbitControls.update();
    } else {
      this.orbitControls.enabled = false;
      this.camera.position.y = FPP_EYE_Y;
      // Sync yaw/pitch from current camera direction
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9));
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this.keys.clear();
      this.isDragging = false;
      this.exitPointerLock();
    }
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (this.paused) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      this.keys.add(e.code);
      if (e.code === 'KeyE') {
        this.handleInteract(true);
      }
      if (e.code === 'KeyF') {
        if (this.isPointerLocked) this.exitPointerLock();
        else this.requestPointerLock();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.domElement;
      if (this.isPointerLocked) {
        this.pointerNdc.set(0, 0);
      }
      if (this.onPointerLockChange) {
        this.onPointerLockChange(this.isPointerLocked);
      }
    });

    this.domElement.addEventListener('pointerdown', (e) => {
      if (this.paused) return;
      this.isDragging = true;
      this.lastPointer.set(e.clientX, e.clientY);
      this.pointerDownPos.set(e.clientX, e.clientY);
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    this.domElement.addEventListener('pointermove', (e) => {
      if (this.paused) return;
      if (this.isPointerLocked && this.mode === 'fpp') {
        this.transition = null;
        this.yaw -= e.movementX * 0.0022;
        this.pitch = THREE.MathUtils.clamp(
          this.pitch - e.movementY * 0.0022,
          -Math.PI * 0.42,
          Math.PI * 0.42
        );
        this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
        this.pointerNdc.set(0, 0);
        this.updateHover(window.innerWidth * 0.5, window.innerHeight * 0.5);
        return;
      }

      if (this.mode === 'fpp' && this.isDragging) {
        this.transition = null;
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.yaw += dx * 0.0032;
        this.pitch = THREE.MathUtils.clamp(
          this.pitch + dy * 0.0032,
          -Math.PI * 0.42,
          Math.PI * 0.42
        );
        this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
        this.lastPointer.set(e.clientX, e.clientY);
      }

      const rect = this.domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.updateHover(e.clientX, e.clientY);
    });

    this.domElement.addEventListener('pointerup', (e) => {
      if (this.isPointerLocked) {
        this.handleInteract(true);
        return;
      }
      const moved = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (moved < 6) {
        this.handleInteract(false);
      }
    });
  }

  focusStation(stationKey, duration = 0.75) {
    const st = ROOM_STATIONS[stationKey];
    if (!st) return;

    if (this.mode === 'orbit') {
      this.transition = {
        mode: 'orbit',
        startPos: this.camera.position.clone(),
        endPos: st.pos.clone(),
        startTarget: this.orbitControls.target.clone(),
        endTarget: st.target.clone(),
        elapsed: 0,
        duration,
      };
      return;
    }

    const dir = new THREE.Vector3().subVectors(st.target, st.pos).normalize();
    const endYaw = Math.atan2(-dir.x, -dir.z);
    const endPitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9));

    this.transition = {
      mode: 'fpp',
      startPos: this.camera.position.clone(),
      endPos: st.pos.clone(),
      startYaw: this.yaw,
      endYaw,
      startPitch: this.pitch,
      endPitch,
      elapsed: 0,
      duration,
    };
  }

  /**
   * Shortest angular interpolation helper so camera never spins 300 degrees.
   */
  lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  updateHover(clientX, clientY) {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveObjects, false);

    if (hits.length > 0 && hits[0].object.userData.interactive && hits[0].distance < 7.5) {
      const hitObj = hits[0].object;
      this.hoveredObject = hitObj;
      if (!this.isPointerLocked) this.domElement.style.cursor = 'pointer';
      if (this.tooltipEl) {
        this.tooltipEl.textContent = hitObj.userData.interactive.label;
        this.tooltipEl.style.left = `${clientX + 16}px`;
        this.tooltipEl.style.top = `${clientY + 16}px`;
        this.tooltipEl.classList.add('visible');
      }
    } else {
      this.hoveredObject = null;
      if (!this.isPointerLocked) {
        this.domElement.style.cursor = this.isDragging ? 'grabbing' : 'grab';
      }
      if (this.tooltipEl) {
        this.tooltipEl.classList.remove('visible');
      }
    }
  }

  handleInteract(fromCenterReticle = false) {
    if (fromCenterReticle) {
      this.pointerNdc.set(0, 0);
    }
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveObjects, false);
    if (hits.length > 0 && hits[0].object.userData.interactive && hits[0].distance < 8.5) {
      const payload = hits[0].object.userData.interactive;
      if (payload.station && !this.isPointerLocked) {
        this.focusStation(payload.station);
      }
      if (this.onInteract) {
        this.onInteract(payload);
      }
    }
  }

  isBlocked(x, z) {
    // Outer wall bounds
    if (x < -5.8 || x > 5.8 || z < -5.15 || z > 5.15) return true;
    for (const box of this.colliders) {
      if (
        x > box.minX - PLAYER_RADIUS &&
        x < box.maxX + PLAYER_RADIUS &&
        z > box.minZ - PLAYER_RADIUS &&
        z < box.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }

  update(dt) {
    // Refresh center reticle hover every frame in pointer-lock FPP mode
    if (this.isPointerLocked && this.mode === 'fpp') {
      this.updateHover(window.innerWidth * 0.5, window.innerHeight * 0.5);
    }

    // 1. Station transition
    if (this.transition) {
      this.transition.elapsed += dt;
      const t = Math.min(1, this.transition.elapsed / this.transition.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(
        this.transition.startPos,
        this.transition.endPos,
        ease
      );

      if (this.transition.mode === 'orbit') {
        this.orbitControls.target.lerpVectors(
          this.transition.startTarget,
          this.transition.endTarget,
          ease
        );
      } else {
        this.yaw = this.lerpAngle(this.transition.startYaw, this.transition.endYaw, ease);
        this.pitch = THREE.MathUtils.lerp(
          this.transition.startPitch,
          this.transition.endPitch,
          ease
        );
        this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      }
      if (t >= 1) this.transition = null;
    }

    // 2. WASD / Arrow walk with wall & furniture sliding collision
    const speed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4.4 : 2.9) * dt;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();

    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const move = new THREE.Vector3();

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.sub(forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.add(right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.sub(right);

    if (move.lengthSq() > 0) {
      this.transition = null;
      move.normalize().multiplyScalar(speed);

      const curX = this.camera.position.x;
      const curZ = this.camera.position.z;
      const nextX = curX + move.x;
      const nextZ = curZ + move.z;

      // Slide cleanly along X and Z independently
      if (!this.isBlocked(nextX, curZ)) {
        this.camera.position.x = nextX;
        if (this.mode === 'orbit') this.orbitControls.target.x += move.x;
      }
      if (!this.isBlocked(this.camera.position.x, nextZ)) {
        this.camera.position.z = nextZ;
        if (this.mode === 'orbit') this.orbitControls.target.z += move.z;
      }

      if (this.mode === 'fpp') {
        this.walkPhase += dt * 9.5;
        this.camera.position.y = FPP_EYE_Y + Math.sin(this.walkPhase) * 0.018;
      }
    } else if (this.mode === 'fpp' && !this.transition) {
      this.camera.position.y = THREE.MathUtils.lerp(
        this.camera.position.y,
        FPP_EYE_Y,
        Math.min(1, dt * 8)
      );
    }

    if (this.mode === 'orbit') {
      this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, -5.8, 5.8);
      this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z, -5.1, 5.2);
      this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 0.75, 3.85);
      this.orbitControls.update();
    }
  }
}
