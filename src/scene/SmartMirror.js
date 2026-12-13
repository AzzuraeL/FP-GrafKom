import * as THREE from 'three';
import { renderFlatGarmentCanvas } from '../batik/BatikTextures.js';
import { formatIDR } from '../data/batikCatalog.js';

/**
 * Builds the 3D Javanese Carved Teak & Brass Smart Try-On Mirror Kiosk inside the Batik Room.
 * Renders either the Boutique Idle Preview, Live Webcam AR Try-On, or 2D Photo Try-On Result
 * onto the 3D mirror surface using a live CanvasTexture.
 */
export function createSmartMirror(scene, webcamAR, sharedInteractiveObjects = []) {
  const mirrorGroup = new THREE.Group();
  mirrorGroup.name = 'SmartTryOnMirror';
  mirrorGroup.position.set(3.85, 0, -0.55);
  mirrorGroup.rotation.y = -Math.PI / 2.6;

  const darkTeakMat = new THREE.MeshStandardMaterial({
    color: 0x3b2214,
    roughness: 0.48,
    metalness: 0.1,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a64a,
    roughness: 0.28,
    metalness: 0.85,
  });

  // Floor stand & platform
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.12, 0.8), darkTeakMat);
  standBase.position.y = 0.06;
  standBase.castShadow = true;
  standBase.receiveShadow = true;
  mirrorGroup.add(standBase);

  const brassStepTrim = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.03, 0.83), brassMat);
  brassStepTrim.position.y = 0.13;
  mirrorGroup.add(brassStepTrim);

  // Outer carved teak frame
  const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(1.52, 2.32, 0.1), darkTeakMat);
  outerFrame.position.set(0, 1.32, 0);
  outerFrame.castShadow = true;
  mirrorGroup.add(outerFrame);

  // Brass inner bezel
  const brassBezel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 2.16, 0.11), brassMat);
  brassBezel.position.set(0, 1.32, 0);
  mirrorGroup.add(brassBezel);

  // Clean Architectural Stepped Teak & Brass Cornice Header (replaces awkward top pyramid)
  const corniceLower = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.075, 0.14), darkTeakMat);
  corniceLower.position.set(0, 2.51, 0);
  corniceLower.castShadow = true;
  mirrorGroup.add(corniceLower);

  const corniceBrass = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.028, 0.155), brassMat);
  corniceBrass.position.set(0, 2.56, 0);
  mirrorGroup.add(corniceBrass);

  const corniceCap = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.055, 0.12), darkTeakMat);
  corniceCap.position.set(0, 2.60, 0);
  corniceCap.castShadow = true;
  mirrorGroup.add(corniceCap);

  // Subtle Engraved Brass Crest Bar & Twin Finials
  const crestBar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.032, 0.04), brassMat);
  crestBar.position.set(0, 2.642, 0.03);
  mirrorGroup.add(crestBar);

  for (const fx of [-0.66, 0.66]) {
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.06, 12), brassMat);
    finial.position.set(fx, 2.615, 0);
    mirrorGroup.add(finial);
  }

  // Live Mirror CanvasTexture (512 x 768)
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');

  const mirrorTex = new THREE.CanvasTexture(canvas);
  mirrorTex.colorSpace = THREE.SRGBColorSpace;

  const mirrorScreenMat = new THREE.MeshStandardMaterial({
    map: mirrorTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: mirrorTex,
    emissiveIntensity: 0.42,
    roughness: 0.15,
    metalness: 0.12,
  });

  const mirrorScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 2.06), mirrorScreenMat);
  mirrorScreen.position.set(0, 1.32, 0.062);
  mirrorScreen.userData.interactive = {
    type: 'action',
    action: 'mirror-open-hud',
    label: 'Click / [E]: Open Smart Mirror Panel',
    station: 'mirror',
  };
  mirrorGroup.add(mirrorScreen);

  // Physical 3D Interactive Buttons on Smart Mirror Pedestal Bar
  function makeMirrorBtnMat(label) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const bCtx = c.getContext('2d');
    bCtx.fillStyle = '#24160e';
    bCtx.fillRect(0, 0, c.width, c.height);
    bCtx.strokeStyle = '#d4a64a';
    bCtx.lineWidth = 6;
    bCtx.strokeRect(4, 4, c.width - 8, c.height - 8);
    bCtx.fillStyle = '#f8e3b0';
    bCtx.font = 'bold 34px Georgia, serif';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillText(label, c.width / 2, c.height / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.35 });
  }

  const mirrorInteractive = [mirrorScreen];
  const mirrorBtnDefs = [
    { action: 'mirror-live', label: 'LIVE AR', x: -0.58, tip: 'Click / [E]: Start Live UV-Mapped AR' },
    { action: 'mirror-snap', label: 'SNAP AI', x: -0.29, tip: 'Click / [E]: Snap Webcam → IDM-VTON' },
    { action: 'mirror-photo', label: 'PHOTO', x: 0.0, tip: 'Click / [E]: Upload & Fit 2D Photo' },
    { action: 'mirror-video', label: 'VIDEO', x: 0.29, tip: 'Click / [E]: Open Recorded Video VTON' },
    { action: 'mirror-reset', label: 'RESET', x: 0.58, tip: 'Click / [E]: Reset Smart Mirror' },
  ];
  for (const def of mirrorBtnDefs) {
    const btn = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.11, 0.09),
      makeMirrorBtnMat(def.label)
    );
    btn.position.set(def.x, 0.19, 0.32);
    btn.rotation.x = -0.5;
    btn.userData.interactive = {
      type: 'action',
      action: def.action,
      label: def.tip,
    };
    mirrorInteractive.push(btn);
    mirrorGroup.add(btn);
  }
  sharedInteractiveObjects.push(...mirrorInteractive);

  scene.add(mirrorGroup);

  let mode = 'idle'; // 'idle' | 'webcam' | 'photo' | 'video'
  let photoResultCanvas = null;
  let videoEl = null;
  let videoObjectUrl = '';
  let lastIdleKey = '';
  let hudCanvas = null;

  function stopMirrorVideo() {
    if (videoEl) {
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {
        // ignore video cleanup errors
      }
    }
    if (videoObjectUrl) {
      URL.revokeObjectURL(videoObjectUrl);
      videoObjectUrl = '';
    }
  }

  function setHudMirrorCanvas(el) {
    hudCanvas = el;
  }

  function syncHud() {
    if (hudCanvas) {
      const hCtx = hudCanvas.getContext('2d');
      hCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
      hCtx.drawImage(canvas, 0, 0, hudCanvas.width, hudCanvas.height);
    }
  }

  function drawIdleScreen(motif, cutId) {
    const key = `${motif.id}_${cutId}`;
    if (key === lastIdleKey && mode === 'idle') return;
    lastIdleKey = key;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#140f0c';
    ctx.fillRect(0, 0, w, h);

    // Subtle crisp inner brass border
    ctx.strokeStyle = 'rgba(201, 167, 99, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(22, 22, w - 44, h - 44);

    // Minimal Header: "SMART MIRROR" only
    ctx.fillStyle = '#e8cf8e';
    ctx.font = '600 28px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('SMART MIRROR', w / 2, 78);

    // Subtle hairline divider under header
    ctx.strokeStyle = 'rgba(201, 167, 99, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(96, 102);
    ctx.lineTo(w - 96, 102);
    ctx.stroke();

    // Center: Large crisp garment preview
    const flat = renderFlatGarmentCanvas(motif, cutId === 'set' ? 'kemeja' : cutId, 376, 486);
    ctx.drawImage(flat, (w - 376) / 2, 134, 376, 486);

    // Bottom: Garment / Motif Name ONLY
    ctx.strokeStyle = 'rgba(201, 167, 99, 0.35)';
    ctx.beginPath();
    ctx.moveTo(96, 650);
    ctx.lineTo(w - 96, 650);
    ctx.stroke();

    ctx.fillStyle = '#f2e6ce';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.fillText(motif.name, w / 2, 694);

    ctx.textAlign = 'left';
    mirrorTex.needsUpdate = true;
    syncHud();
  }

  function setMode(newMode, payload = null) {
    if (newMode !== 'video') {
      stopMirrorVideo();
    }
    mode = newMode;
    if (newMode === 'photo' && payload) {
      photoResultCanvas = payload;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(photoResultCanvas, 0, 0, canvas.width, canvas.height);
      mirrorTex.needsUpdate = true;
      syncHud();
    } else if (newMode === 'video' && payload) {
      stopMirrorVideo();
      if (!videoEl) {
        videoEl = document.createElement('video');
        videoEl.loop = true;
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.crossOrigin = 'anonymous';
      }
      videoObjectUrl = typeof payload === 'string' ? payload : URL.createObjectURL(payload);
      videoEl.src = videoObjectUrl;
      videoEl.play().catch((err) => console.warn('SmartMirror video play blocked:', err));
    } else if (newMode === 'idle') {
      lastIdleKey = '';
    }
  }

  function update(elapsed, motif, cutId) {
    if (mode === 'webcam' && webcamAR.isRunning) {
      webcamAR.renderFrame(ctx, canvas.width, canvas.height, motif, cutId, elapsed);
      mirrorTex.needsUpdate = true;
      syncHud();
    } else if (mode === 'video' && videoEl && videoEl.readyState >= 2) {
      const vw = videoEl.videoWidth || canvas.width;
      const vh = videoEl.videoHeight || canvas.height;
      const scale = Math.max(canvas.width / vw, canvas.height / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(videoEl, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
      mirrorTex.needsUpdate = true;
      syncHud();
    } else if (mode === 'idle') {
      drawIdleScreen(motif, cutId);
    }
  }

  function captureSnapshotDataURL() {
    return canvas.toDataURL('image/png');
  }

  function toggleVideoPlayback() {
    if (!videoEl || mode !== 'video') return false;
    if (videoEl.paused) {
      videoEl.play().catch(() => {});
      return true;
    }
    videoEl.pause();
    return false;
  }

  function isVideoPlaying() {
    return Boolean(videoEl && mode === 'video' && !videoEl.paused);
  }

  return {
    group: mirrorGroup,
    interactiveObjects: mirrorInteractive,
    colliders: [{ minX: 3.1, maxX: 4.75, minZ: -1.45, maxZ: 0.35 }],
    setMode,
    getMode: () => mode,
    toggleVideoPlayback,
    isVideoPlaying,
    setHudMirrorCanvas,
    update,
    captureSnapshotDataURL,
    refreshIdle: (motif, cutId) => {
      lastIdleKey = '';
      if (mode === 'idle') drawIdleScreen(motif, cutId);
    },
  };
}
