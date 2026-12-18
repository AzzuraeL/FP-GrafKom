import * as THREE from 'three';
import {
  BATIK_MOTIFS,
  GARMENT_CUTS,
  SIZES,
  formatIDR,
} from './data/batikCatalog.js';
import {
  getBatikCanvas,
  preloadRealBatikTextures,
  createCustomBatikMotif,
  createCustomFashionGarmentMotif,
} from './batik/BatikTextures.js';
import { createBatikRoom } from './scene/BatikRoom.js';
import { createAvatarTryOnStage } from './scene/AvatarTryOn.js';
import { createSmartMirror } from './scene/SmartMirror.js';
import { RoomNavigation } from './controls/RoomNavigation.js';
import { WebcamARTryOn } from './tryon/WebcamARTryOn.js';
import { PhotoTryOnBridge } from './tryon/PhotoTryOnBridge.js';

// --- App State ---
const motifsList = [...BATIK_MOTIFS];
let selectedMotif = motifsList[0];
let selectedCut = GARMENT_CUTS[0];
let selectedSize = 'M';
let personPhotoSource = null;
const cart = [];

// --- Three.js Core Setup ---
const canvas = document.getElementById('three-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x16100c);
scene.fog = new THREE.FogExp2(0x16100c, 0.022);

const camera = new THREE.PerspectiveCamera(
  52,
  window.innerWidth / window.innerHeight,
  0.1,
  60
);

// --- Scene Modules (shared interactiveObjects array supports async GLTF mounts) ---
const interactiveObjects = [];
const batikRoom = createBatikRoom(scene, interactiveObjects);
const avatarStage = createAvatarTryOnStage(scene, selectedMotif, interactiveObjects);
const webcamAR = new WebcamARTryOn();
const photoBridge = new PhotoTryOnBridge();
const smartMirror = createSmartMirror(scene, webcamAR, interactiveObjects);

const hudMirrorCanvas = document.getElementById('hud-mirror-canvas');
smartMirror.setHudMirrorCanvas(hudMirrorCanvas);

const roomColliders = [...batikRoom.colliders, ...smartMirror.colliders];

// --- Core DOM References ---
const tooltipEl = document.getElementById('hover-tooltip');
const crosshairEl = document.getElementById('fpp-crosshair');
const menuTriggerBtn = document.getElementById('menu-trigger-btn');
const menuOverlay = document.getElementById('game-menu-overlay');
const menuBackdrop = document.getElementById('er-backdrop');
const resumeAtelierBtn = document.getElementById('resume-atelier-btn');
const navItems = document.querySelectorAll('.er-nav-item');
const sections = document.querySelectorAll('.er-section');

// SAO Floating Mirror Status Window DOM
const saoHudEl = document.getElementById('sao-mirror-hud');
const saoModeSubEl = document.getElementById('sao-mode-sub');
const saoGarmentNameEl = document.getElementById('sao-garment-name');
const saoEngineLabelEl = document.getElementById('sao-engine-label');
const saoStatusLineEl = document.getElementById('sao-status-line');
const saoOrbs = document.querySelectorAll('[data-sao-tab]');
const saoPanelVideo = document.getElementById('sao-panel-video');
const saoPanelPhoto = document.getElementById('sao-panel-photo');
const saoPanelLive = document.getElementById('sao-panel-live');
const saoCloseBtn = document.getElementById('sao-close-btn');
const saoOpenSettingsBtn = document.getElementById('sao-open-settings-btn');
const saoSettingsLinkBtn = document.getElementById('sao-settings-link');
const saoResetMirrorBtn = document.getElementById('sao-reset-mirror-btn');

const quickEquipBar = document.getElementById('quick-equip-bar');
const quickMotifNameEl = document.getElementById('quick-motif-name');
const quickMetaEl = document.getElementById('quick-meta');
const railMotifNameEl = document.getElementById('rail-motif-name');
const railMotifMetaEl = document.getElementById('rail-motif-meta');

const motifGridEl = document.getElementById('motif-grid');
const motifInfoEl = document.getElementById('motif-info');
const cutPillsEl = document.getElementById('cut-pills');
const sizePillsEl = document.getElementById('size-pills');
const selectedPriceEl = document.getElementById('selected-price');
const mirrorStatusBar = document.getElementById('mirror-status-bar');
const backendBadge = document.getElementById('backend-badge');
const toastEl = document.getElementById('toast');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3000);
}

function setMirrorStatusText(text) {
  if (mirrorStatusBar) mirrorStatusBar.textContent = text;
  if (saoStatusLineEl) saoStatusLineEl.textContent = text;
}

webcamAR.onStatusChange = (text) => {
  setMirrorStatusText(text);
};

// --- SAO Floating Mirror Status Window Controller ---
let saoHudOpen = false;
let saoActiveTab = 'video'; // 'video' | 'photo' | 'live'

const SAO_SUBTITLES = {
  video: 'VIDEO',
  photo: 'PHOTO',
  live: 'LIVE AR',
};

function syncSaoEngineReadout() {
  if (!saoEngineLabelEl) return;
  if (saoActiveTab === 'video') {
    const vEng = document.getElementById('video-engine-select')?.value || 'raft-uv';
    const vQual = document.getElementById('video-quality-select')?.value || 'balanced';
    const labelMap = {
      'raft-uv': 'RAFT-UV Cloth-Locked',
      'wan-vace': 'Wan2.1-VACE 3D DiT',
      'flow-anchor': 'Single-Anchor Flow',
      magichour: 'Magic Hour AI',
    };
    saoEngineLabelEl.textContent = `${labelMap[vEng] || vEng} (${vQual})`;
  } else if (saoActiveTab === 'photo') {
    const pEng = document.getElementById('vton-engine-select')?.value || 'gradio';
    const map = {
      gradio: 'Cloud IDM-VTON',
      magichour: 'Magic Hour Clothes Changer',
      colab: 'Colab CatVTON HD',
      dmvton: 'Local DM-VTON',
      auto: 'Auto VTON',
      browser: 'Browser Pose AR',
    };
    saoEngineLabelEl.textContent = map[pEng] || pEng;
  } else {
    const lMode = document.getElementById('webcam-live-mode')?.value || 'mediapipe';
    const map = {
      mediapipe: 'Cylindrical UV Mask',
      'fluxrt-colab': 'Colab LiveMirror',
      'dmvton-live': 'Live DM-VTON',
      mesh3d: '3D Cloth Shirt Mesh',
    };
    saoEngineLabelEl.textContent = map[lMode] || lMode;
  }
}

function setSaoTab(tab) {
  if (!['video', 'photo', 'live'].includes(tab)) return;
  saoActiveTab = tab;
  saoOrbs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.saoTab === tab);
  });
  saoPanelVideo.classList.toggle('hidden', tab !== 'video');
  saoPanelPhoto.classList.toggle('hidden', tab !== 'photo');
  saoPanelLive.classList.toggle('hidden', tab !== 'live');
  if (saoModeSubEl) saoModeSubEl.textContent = SAO_SUBTITLES[tab];
  syncSaoEngineReadout();
}

function setSaoHudOpen(open, tab = null) {
  saoHudOpen = open;
  if (tab) setSaoTab(tab);
  saoHudEl.classList.toggle('hidden', !saoHudOpen);
  if (saoHudOpen) {
    // Close full settings if open; release pointer lock so user can click buttons while watching 3D Mirror
    if (menuOpen) setMenuOpen(false);
    roomNav.exitPointerLock();
    syncSaoEngineReadout();
  }
}

saoOrbs.forEach((btn) => {
  btn.addEventListener('click', () => setSaoTab(btn.dataset.saoTab));
});
saoCloseBtn.addEventListener('click', () => setSaoHudOpen(false));
saoOpenSettingsBtn.addEventListener('click', () => {
  setSaoHudOpen(false);
  setMenuOpen(true, 'mirror');
});
saoSettingsLinkBtn.addEventListener('click', () => {
  setSaoHudOpen(false);
  setMenuOpen(true, 'mirror');
});
saoResetMirrorBtn.addEventListener('click', () => {
  webcamAR.stop();
  smartMirror.setMode('idle');
  smartMirror.refreshIdle(selectedMotif, selectedCut.id);
  setMirrorStatusText('Mirror Mechanism Idle');
  showToast('Smart Mirror reset');
});

// --- Settings Menu Controller ---
let menuOpen = false;
let activeMenuSection = 'mirror';
const SECTION_ORDER = ['mirror', 'folio', 'avatar', 'travel', 'satchel', 'system'];

function setMenuSection(secKey) {
  if (!SECTION_ORDER.includes(secKey)) return;
  activeMenuSection = secKey;
  navItems.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.section === secKey);
  });
  sections.forEach((sec) => {
    sec.classList.toggle('active', sec.id === `sec-${secKey}`);
  });
}

function setMenuOpen(open, targetSection = null) {
  menuOpen = open;
  if (targetSection) setMenuSection(targetSection);
  if (menuOpen && saoHudOpen) {
    saoHudOpen = false;
    saoHudEl.classList.add('hidden');
  }
  menuOverlay.classList.toggle('hidden', !menuOpen);
  menuTriggerBtn.classList.toggle('open', menuOpen);
  if (crosshairEl) crosshairEl.classList.toggle('menu-open', menuOpen);
  roomNav.setPaused(menuOpen);
  if (menuOpen && tooltipEl) {
    tooltipEl.classList.remove('visible');
  }
}

menuTriggerBtn.addEventListener('click', () => setMenuOpen(!menuOpen));
menuBackdrop.addEventListener('click', () => setMenuOpen(false));
resumeAtelierBtn.addEventListener('click', () => setMenuOpen(false));

navItems.forEach((btn) => {
  btn.addEventListener('click', () => setMenuSection(btn.dataset.section));
});

// --- Mirror Action Helpers ---
async function startLiveMirrorTryOn() {
  webcamAR.setLiveMode(document.getElementById('webcam-live-mode').value);
  await webcamAR.start();
  smartMirror.setMode('webcam');
}

async function runSnapIdmVton() {
  const btn = document.getElementById('webcam-idmvton-btn');
  btn.disabled = true;
  setSaoHudOpen(true, 'live');
  try {
    if (!webcamAR.isRunning) {
      await webcamAR.start();
      smartMirror.setMode('webcam');
    }
    for (let sec = 3; sec >= 1; sec--) {
      setMirrorStatusText(`Hold pose! Capturing for AI Fit in ${sec}...`);
      showToast(`Capturing for AI Fit in ${sec}...`);
      await new Promise((r) => setTimeout(r, 900));
    }
    const cleanFrame =
      webcamAR.captureCleanFrameCanvas(512, 768) || photoBridge.createSamplePersonCanvas();
    setMirrorStatusText('Running Cloud IDM-VTON (~15-25s)...');
    showToast('Generating photorealistic IDM-VTON Batik fit...');
    const result = await photoBridge.runTryOn(
      cleanFrame,
      selectedMotif,
      selectedCut.id,
      'gradio'
    );
    smartMirror.setMode('photo', result.canvas);
    setMirrorStatusText(`Webcam AI Try-On Ready (${result.engineUsed})`);
    showToast(result.warning || 'AI Try-On rendered onto 3D Smart Mirror!');
  } finally {
    btn.disabled = false;
  }
}

let pendingMirrorPhotoRun = false;

async function runPhotoTryOn() {
  if (!personPhotoSource) {
    personPhotoSource = photoBridge.createSamplePersonCanvas();
  }
  if (webcamAR.isRunning) webcamAR.stop();
  const preferredEngine = document.getElementById('vton-engine-select').value;
  const runBtn = document.getElementById('run-photo-tryon-btn');
  if (runBtn) runBtn.disabled = true;
  const waitLabel =
    preferredEngine === 'magichour'
      ? 'Calling Magic Hour AI Clothes Changer...'
      : preferredEngine === 'gradio'
        ? 'Calling Cloud IDM-VTON (15-30s)...'
        : 'Running 2D Try-On...';
  setMirrorStatusText(waitLabel);
  try {
    const result = await photoBridge.runTryOn(
      personPhotoSource,
      selectedMotif,
      selectedCut.id,
      preferredEngine
    );
    smartMirror.setMode('photo', result.canvas);
    setMirrorStatusText(result.warning ? result.warning : `2D Ready (${result.engineUsed})`);
    showToast(result.warning || `2D Try-On ready (${result.engineUsed})`);
  } finally {
    if (runBtn) runBtn.disabled = false;
  }
}

function downloadMirrorSnapshot() {
  const url = smartMirror.captureSnapshotDataURL();
  const a = document.createElement('a');
  a.href = url;
  a.download = `batik-tryon-${selectedMotif.id}.png`;
  a.click();
  showToast('Try-On snapshot downloaded!');
}

// --- 3D World Interaction Dispatcher ---
function handleRoomInteract(payload) {
  if (payload.motifId) {
    const found = motifsList.find((m) => m.id === payload.motifId);
    if (found) {
      selectMotif(found);
      if (payload.cutId) {
        const cutFound = GARMENT_CUTS.find((c) => c.id === payload.cutId);
        if (cutFound) selectCut(cutFound);
      }
      showToast(`Equipped "${found.name}" (${selectedCut.shortName}) on 3D Model & Mirror`);
    }
    return;
  }

  if (payload.type === 'action') {
    switch (payload.action) {
      case 'cycle-cut': {
        const idx = (GARMENT_CUTS.findIndex((c) => c.id === selectedCut.id) + 1) % GARMENT_CUTS.length;
        selectCut(GARMENT_CUTS[idx]);
        showToast(`Cut: ${GARMENT_CUTS[idx].name}`);
        break;
      }
      case 'cycle-size': {
        const keys = Object.keys(SIZES);
        const next = keys[(keys.indexOf(selectedSize) + 1) % keys.length];
        selectSize(next);
        showToast(`Size: ${next}`);
        break;
      }
      case 'cycle-pose': {
        const poses = ['idle', 'runway', 'akimbo', 'walk'];
        const poseSel = document.getElementById('pose-select');
        const nextPose = poses[(poses.indexOf(avatarStage.state.pose) + 1) % poses.length];
        poseSel.value = nextPose;
        avatarStage.applySettings({ pose: nextPose });
        showToast(`Avatar Pose: ${nextPose}`);
        break;
      }
      case 'toggle-spin': {
        const nextSpin = !avatarStage.state.autoRotate;
        document.getElementById('avatar-rotate-toggle').checked = nextSpin;
        avatarStage.applySettings({ autoRotate: nextSpin });
        showToast(nextSpin ? 'Turntable Spinning' : 'Turntable Paused');
        break;
      }
      case 'open-cart': {
        setMenuOpen(true, 'satchel');
        break;
      }
      case 'mirror-open-hud': {
        roomNav.focusStation('mirror');
        setSaoHudOpen(true, saoActiveTab);
        break;
      }
      case 'mirror-toggle-live':
      case 'mirror-live': {
        roomNav.focusStation('mirror');
        setSaoHudOpen(true, 'live');
        if (smartMirror.getMode() === 'webcam' && webcamAR.isRunning && payload.action === 'mirror-toggle-live') {
          webcamAR.stop();
          smartMirror.setMode('idle');
          smartMirror.refreshIdle(selectedMotif, selectedCut.id);
          showToast('Smart Mirror paused');
        } else {
          startLiveMirrorTryOn();
          showToast('Live AR started on Smart Mirror');
        }
        break;
      }
      case 'mirror-snap': {
        roomNav.focusStation('mirror');
        runSnapIdmVton();
        break;
      }
      case 'mirror-photo': {
        roomNav.focusStation('mirror');
        setSaoHudOpen(true, 'photo');
        break;
      }
      case 'mirror-video': {
        roomNav.focusStation('mirror');
        setSaoHudOpen(true, 'video');
        break;
      }
      case 'mirror-reset': {
        webcamAR.stop();
        smartMirror.setMode('idle');
        smartMirror.refreshIdle(selectedMotif, selectedCut.id);
        setMirrorStatusText('Mirror Mechanism Idle');
        showToast('Smart Mirror reset');
        break;
      }
    }
  } else if (payload.type === 'avatar') {
    const poses = ['idle', 'runway', 'akimbo', 'walk'];
    const nextPose = poses[(poses.indexOf(avatarStage.state.pose) + 1) % poses.length];
    document.getElementById('pose-select').value = nextPose;
    avatarStage.applySettings({ pose: nextPose });
    showToast(`3D Model Pose: ${nextPose}`);
  }
}

const fppLockBtn = document.getElementById('fpp-lock-btn');
const roomNav = new RoomNavigation(
  camera,
  canvas,
  interactiveObjects,
  roomColliders,
  handleRoomInteract,
  tooltipEl,
  (locked) => {
    if (fppLockBtn) {
      fppLockBtn.classList.toggle('er-btn-gold', locked);
      fppLockBtn.textContent = locked ? 'Release Pointer Lock (ESC)' : 'Engage Pointer Lock (F)';
    }
  }
);

// --- Global Keyboard Shortcuts ---
window.addEventListener('keydown', (e) => {
  const isTyping =
    e.target.tagName === 'INPUT' ||
    e.target.tagName === 'SELECT' ||
    e.target.tagName === 'TEXTAREA';

  if (e.code === 'Tab') {
    e.preventDefault();
    if (!isTyping) setMenuOpen(!menuOpen);
    return;
  }

  if (e.code === 'Escape') {
    if (menuOpen) {
      e.preventDefault();
      setMenuOpen(false);
    } else if (saoHudOpen) {
      e.preventDefault();
      setSaoHudOpen(false);
    }
    return;
  }

  if (isTyping) return;

  if (e.code === 'KeyM') {
    e.preventDefault();
    setMenuOpen(!menuOpen);
    return;
  }
  if (e.code === 'KeyV') {
    e.preventDefault();
    if (!saoHudOpen) {
      roomNav.focusStation('mirror');
      setSaoHudOpen(true, 'video');
    } else {
      setSaoHudOpen(false);
    }
    return;
  }
  if (e.code === 'KeyH') {
    e.preventDefault();
    setMenuOpen(!menuOpen || activeMenuSection !== 'folio', 'folio');
    return;
  }
  if (e.code === 'KeyB') {
    e.preventDefault();
    setMenuOpen(!menuOpen || activeMenuSection !== 'satchel', 'satchel');
  }
});

// --- Selection & Render Sync ---
function computeSelectedPrice() {
  return Math.round(selectedMotif.priceIDR * selectedCut.priceMultiplier);
}

function selectMotif(motif) {
  selectedMotif = motif;
  avatarStage.applySettings({ motif });
  smartMirror.refreshIdle(selectedMotif, selectedCut.id);
  renderMotifCatalog();
  updateProductDetails();
}

function selectCut(cut) {
  selectedCut = cut;
  avatarStage.applySettings({ cutId: cut.id });
  smartMirror.refreshIdle(selectedMotif, selectedCut.id);
  renderCutAndSizePills();
  updateProductDetails();
}

function selectSize(sizeKey) {
  selectedSize = sizeKey;
  avatarStage.applySettings({ size: sizeKey });
  renderCutAndSizePills();
  updateProductDetails();
}

function updateProductDetails() {
  const sizeInfo = SIZES[selectedSize];
  motifInfoEl.innerHTML = `
    <strong>${selectedMotif.name}</strong>
    <div class="er-mono-dim">${selectedMotif.origin} / ${selectedMotif.fabric}</div>
  `;
  const priceStr = formatIDR(computeSelectedPrice());
  selectedPriceEl.textContent = priceStr;

  const metaLine = `${selectedCut.shortName} / ${sizeInfo.label} / ${priceStr}`;
  if (quickMotifNameEl) quickMotifNameEl.textContent = selectedMotif.name;
  if (quickMetaEl) quickMetaEl.textContent = metaLine;
  if (railMotifNameEl) railMotifNameEl.textContent = selectedMotif.name;
  if (railMotifMetaEl) railMotifMetaEl.textContent = metaLine;
  if (saoGarmentNameEl) saoGarmentNameEl.textContent = `${selectedMotif.name} (${selectedCut.shortName})`;
}

function renderMotifCatalog() {
  motifGridEl.innerHTML = '';
  motifsList.forEach((motif) => {
    const btn = document.createElement('button');
    btn.className = `motif-card ${motif.id === selectedMotif.id ? 'active' : ''}`;
    const thumb = document.createElement('canvas');
    thumb.width = 128;
    thumb.height = 96;
    const tCtx = thumb.getContext('2d');
    if (motif.customGarmentCanvas) {
      tCtx.fillStyle = '#ece7df';
      tCtx.fillRect(0, 0, 128, 96);
      tCtx.drawImage(motif.customGarmentCanvas, 28, 4, 72, 88);
    } else {
      const srcCanvas = getBatikCanvas(motif);
      tCtx.drawImage(srcCanvas, 0, 0, 128, 96);
    }

    const label = document.createElement('span');
    label.textContent = motif.name;

    btn.appendChild(thumb);
    btn.appendChild(label);
    btn.addEventListener('click', () => selectMotif(motif));
    motifGridEl.appendChild(btn);
  });
}

function renderCutAndSizePills() {
  cutPillsEl.innerHTML = '';
  GARMENT_CUTS.forEach((cut) => {
    const btn = document.createElement('button');
    btn.className = `pill-btn ${cut.id === selectedCut.id ? 'active' : ''}`;
    btn.textContent = cut.shortName;
    btn.addEventListener('click', () => selectCut(cut));
    cutPillsEl.appendChild(btn);
  });

  sizePillsEl.innerHTML = '';
  Object.keys(SIZES).forEach((key) => {
    const btn = document.createElement('button');
    btn.className = `pill-btn ${key === selectedSize ? 'active' : ''}`;
    btn.textContent = key;
    btn.addEventListener('click', () => selectSize(key));
    sizePillsEl.appendChild(btn);
  });
}

// --- Custom Batik Swatch & Real Garment Upload ---
document.getElementById('custom-batik-input').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    const customMotif = createCustomBatikMotif(img, file.name);
    const idx = motifsList.findIndex((m) => m.id.startsWith('custom_'));
    if (idx >= 0) motifsList[idx] = customMotif;
    else motifsList.push(customMotif);

    selectMotif(customMotif);
    showToast(`Applied custom Batik pattern: ${customMotif.name}`);
    URL.revokeObjectURL(img.src);
  };
  img.src = URL.createObjectURL(file);
});

function handleFashionPhotoUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    const fashionItem = createCustomFashionGarmentMotif(img, file.name);
    const idx = motifsList.findIndex((m) => m.id.startsWith('fashion_'));
    if (idx >= 0) motifsList[idx] = fashionItem;
    else motifsList.push(fashionItem);

    selectMotif(fashionItem);
    showToast(`Loaded garment photo: ${fashionItem.name} (ready for Video & Photo VTON!)`);
    URL.revokeObjectURL(img.src);
  };
  img.src = URL.createObjectURL(file);
}

document.getElementById('custom-fashion-input').addEventListener('change', handleFashionPhotoUpload);
document.getElementById('custom-fashion-input-2').addEventListener('change', handleFashionPhotoUpload);

// --- 3D Avatar Controls ---
const SKIN_TONES = ['#f2cbb0', '#e0ac84', '#c68d63', '#9d6844', '#69412b'];
const skinSwatchesEl = document.getElementById('skin-swatches');
SKIN_TONES.forEach((tone, i) => {
  const dot = document.createElement('button');
  dot.className = `skin-dot ${i === 2 ? 'active' : ''}`;
  dot.style.background = tone;
  dot.title = `Skin tone ${i + 1}`;
  dot.addEventListener('click', () => {
    skinSwatchesEl.querySelectorAll('.skin-dot').forEach((d) => d.classList.remove('active'));
    dot.classList.add('active');
    avatarStage.applySettings({ skinTone: tone });
  });
  skinSwatchesEl.appendChild(dot);
});

document.getElementById('slider-height').addEventListener('input', (e) => {
  avatarStage.applySettings({ heightScale: parseFloat(e.target.value) });
});
document.getElementById('slider-build').addEventListener('input', (e) => {
  avatarStage.applySettings({ buildScale: parseFloat(e.target.value) });
});
document.getElementById('pose-select').addEventListener('change', (e) => {
  avatarStage.applySettings({ pose: e.target.value });
});
document.getElementById('avatar-rotate-toggle').addEventListener('change', (e) => {
  avatarStage.applySettings({ autoRotate: e.target.checked });
});

// --- Fast Travel Waypoints & System Controls ---
const stationBtns = document.querySelectorAll('.station-btn');
stationBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    stationBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    roomNav.focusStation(btn.dataset.station);
    setMenuOpen(false);
    showToast(`Fast Traveled: ${btn.querySelector('strong')?.textContent || btn.dataset.station}`);
  });
});

fppLockBtn.addEventListener('click', () => {
  if (roomNav.isPointerLocked) {
    roomNav.exitPointerLock();
  } else {
    setMenuOpen(false);
    setSaoHudOpen(false);
    roomNav.requestPointerLock();
  }
});

const navModeBtn = document.getElementById('nav-mode-btn');
navModeBtn.addEventListener('click', () => {
  const next = roomNav.mode === 'fpp' ? 'orbit' : 'fpp';
  roomNav.setMode(next);
  navModeBtn.textContent = next === 'fpp' ? 'First-Person Walk (FPP)' : 'Orbit Camera';
  showToast(next === 'fpp' ? 'First-Person Walk Mode' : 'Orbit Camera Mode');
});

const exposureSlider = document.getElementById('exposure-slider');
if (exposureSlider) {
  exposureSlider.addEventListener('input', (e) => {
    renderer.toneMappingExposure = parseFloat(e.target.value);
  });
}

const showQuickHudToggle = document.getElementById('show-quick-hud-toggle');
if (showQuickHudToggle && quickEquipBar) {
  showQuickHudToggle.addEventListener('change', (e) => {
    quickEquipBar.classList.toggle('hidden', !e.target.checked);
  });
}

document.getElementById('quick-try-mirror-btn')?.addEventListener('click', () => {
  roomNav.focusStation('mirror');
  setSaoHudOpen(true, saoActiveTab);
});

document.getElementById('quick-add-bag-btn')?.addEventListener('click', () => {
  document.getElementById('add-to-cart-btn').click();
});

document.getElementById('view-3d-mirror-btn')?.addEventListener('click', () => {
  roomNav.focusStation('mirror');
  setMenuOpen(false);
  setSaoHudOpen(true, saoActiveTab);
});

// --- Colab Pro Tunnel URL Linking (Settings) ---
const colabUrlInput = document.getElementById('colab-url-input');
const colabConnectBtn = document.getElementById('colab-connect-btn');

async function linkColabTunnel(rawUrl, notify = true) {
  let clean = (rawUrl || '').trim().replace(/\/+$/, '');
  if (clean && !/^https?:\/\//i.test(clean)) clean = `https://${clean}`;
  if (colabUrlInput) colabUrlInput.value = clean;
  try {
    localStorage.setItem('pendopo_colab_url', clean);
  } catch {
    // ignore storage restriction
  }
  webcamAR.setColabUrl(clean);
  photoBridge.setColabUrl(clean);
  if (!clean) {
    if (notify) showToast('Colab Tunnel URL cleared');
    return;
  }

  try {
    const [directRes] = await Promise.all([
      fetch(`${clean}/health`, { signal: AbortSignal.timeout(6000) }),
      fetch('/api/colab-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      }).catch(() => null),
    ]);
    if (directRes.ok) {
      const info = await directRes.json();
      const engLabel = info.raft_uv_ready
        ? 'RAFT-UV Cloth-Locked + VTON'
        : info.wan_vace_ready
          ? 'Wan2.1-VACE 3D + CatVTON'
          : info.video_ready
            ? 'LiveMirror + Video'
            : 'Colab FluxRT';
      backendBadge.textContent = `${engLabel} (${info.gpu || 'GPU'})`;
      backendBadge.classList.add('ok');
      if (notify) showToast(`Linked ${engLabel} (${info.gpu || 'GPU'})!`);
      return;
    }
  } catch {
    // fallback message below
  }
  if (notify) {
    showToast('Saved URL, but /health did not respond. Check Colab Cell 4 output.');
  }
}

if (colabUrlInput && colabConnectBtn) {
  let savedUrl = '';
  try {
    savedUrl = localStorage.getItem('pendopo_colab_url') || '';
  } catch {
    savedUrl = '';
  }
  if (savedUrl) {
    colabUrlInput.value = savedUrl;
    webcamAR.setColabUrl(savedUrl);
    photoBridge.setColabUrl(savedUrl);
  }
  colabConnectBtn.addEventListener('click', () => {
    linkColabTunnel(colabUrlInput.value, true);
  });
}

// --- Settings AI Model Selectors -> Keep SAO Status Readout in Sync ---
document.getElementById('video-engine-select')?.addEventListener('change', syncSaoEngineReadout);
document.getElementById('video-quality-select')?.addEventListener('change', syncSaoEngineReadout);
document.getElementById('vton-engine-select')?.addEventListener('change', syncSaoEngineReadout);
document.getElementById('webcam-live-mode')?.addEventListener('change', (e) => {
  webcamAR.setLiveMode(e.target.value);
  syncSaoEngineReadout();
  if (e.target.value === 'fluxrt-colab' && !webcamAR.colabUrl) {
    showToast('Paste your Colab Pro trycloudflare URL above and click Link');
  }
});

// --- Live Webcam Controls (inside SAO Window) ---
document.getElementById('start-webcam-btn').addEventListener('click', async () => {
  roomNav.focusStation('mirror');
  await startLiveMirrorTryOn();
});

document.getElementById('stop-webcam-btn').addEventListener('click', () => {
  webcamAR.stop();
  smartMirror.setMode('idle');
  smartMirror.refreshIdle(selectedMotif, selectedCut.id);
  setMirrorStatusText('Mirror Mechanism Idle');
});

document.getElementById('webcam-idmvton-btn').addEventListener('click', async () => {
  roomNav.focusStation('mirror');
  await runSnapIdmVton();
});

document.getElementById('snapshot-btn').addEventListener('click', downloadMirrorSnapshot);
document.getElementById('sao-photo-snap-btn')?.addEventListener('click', downloadMirrorSnapshot);
document.getElementById('sao-live-snap-btn')?.addEventListener('click', downloadMirrorSnapshot);

// --- 2D Photo Upload Try-On ---
document.getElementById('person-photo-input').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    personPhotoSource = img;
    setMirrorStatusText(`Loaded: ${file.name}`);
    showToast(`Photo ready: ${file.name}`);
    if (pendingMirrorPhotoRun) {
      pendingMirrorPhotoRun = false;
      runPhotoTryOn();
    }
  };
  img.src = URL.createObjectURL(file);
});

document.getElementById('use-sample-person-btn').addEventListener('click', () => {
  personPhotoSource = photoBridge.createSamplePersonCanvas();
  setMirrorStatusText('Sample Model Ready');
  showToast('Sample model loaded');
});

document.getElementById('run-photo-tryon-btn').addEventListener('click', async () => {
  roomNav.focusStation('mirror');
  await runPhotoTryOn();
});

// --- Recorded Video Virtual Try-On (inside SAO Window; Engine/Quality configured in Settings) ---
let uploadedVideoFile = null;
let lastVideoResultBlob = null;
let showingOriginalVideo = false;

const personVideoInput = document.getElementById('person-video-input');
const videoEngineSelect = document.getElementById('video-engine-select');
const videoQualitySelect = document.getElementById('video-quality-select');
const runVideoTryOnBtn = document.getElementById('run-video-tryon-btn');
const videoPlayPauseBtn = document.getElementById('video-playpause-btn');
const videoCompareBtn = document.getElementById('video-compare-btn');
const downloadVideoBtn = document.getElementById('download-video-btn');
const videoProgressWrap = document.getElementById('video-progress-wrap');
const videoProgressFill = document.getElementById('video-progress-fill');
const videoProgressLabel = document.getElementById('video-progress-label');
const videoProgressPct = document.getElementById('video-progress-pct');

function updateVideoProgress(progress, message) {
  if (!videoProgressWrap) return;
  videoProgressWrap.classList.remove('hidden');
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  if (videoProgressFill) videoProgressFill.style.width = `${pct}%`;
  if (videoProgressPct) videoProgressPct.textContent = `${pct}%`;
  if (videoProgressLabel && message) videoProgressLabel.textContent = message;
  if (message) {
    setMirrorStatusText(`${pct}% ${message}`);
  }
}

if (personVideoInput) {
  personVideoInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    uploadedVideoFile = file;
    lastVideoResultBlob = null;
    showingOriginalVideo = true;
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    if (webcamAR.isRunning) webcamAR.stop();
    smartMirror.setMode('video', file);
    if (videoPlayPauseBtn) {
      videoPlayPauseBtn.disabled = false;
      videoPlayPauseBtn.textContent = 'Pause';
    }
    if (videoCompareBtn) {
      videoCompareBtn.disabled = true;
      videoCompareBtn.textContent = 'Original';
    }
    if (downloadVideoBtn) downloadVideoBtn.disabled = true;
    setMirrorStatusText(`Loaded: ${file.name} (${mb} MB)`);
    showToast(`Video ready: ${file.name}`);
  });
}

if (runVideoTryOnBtn) {
  runVideoTryOnBtn.addEventListener('click', async () => {
    if (!uploadedVideoFile) {
      showToast('Upload a video first.');
      personVideoInput?.click();
      return;
    }
    roomNav.focusStation('mirror');
    if (webcamAR.isRunning) webcamAR.stop();

    const engine = videoEngineSelect?.value || 'raft-uv';
    const quality = videoQualitySelect?.value || 'balanced';
    runVideoTryOnBtn.disabled = true;
    if (downloadVideoBtn) downloadVideoBtn.disabled = true;
    if (videoCompareBtn) videoCompareBtn.disabled = true;

    const engTitleMap = {
      'raft-uv': 'RAFT-UV Cloth-Locked',
      'wan-vace': 'Wan2.1-VACE 3D DiT',
      'flow-anchor': 'Single-Anchor Flow',
      magichour: 'Magic Hour AI',
    };
    const engTitle = engTitleMap[engine] || engine;
    updateVideoProgress(0.02, `Starting ${engTitle} (${quality})...`);
    showToast(`Processing video via ${engTitle}...`);

    try {
      const result = await photoBridge.runVideoTryOn(
        uploadedVideoFile,
        selectedMotif,
        selectedCut.id,
        { engine, quality },
        ({ progress, message }) => updateVideoProgress(progress, message)
      );
      lastVideoResultBlob = result.videoBlob;
      showingOriginalVideo = false;
      smartMirror.setMode('video', result.videoBlob);
      setMirrorStatusText(`Playing (${result.engineUsed})`);
      if (videoPlayPauseBtn) {
        videoPlayPauseBtn.disabled = false;
        videoPlayPauseBtn.textContent = 'Pause';
      }
      if (videoCompareBtn) {
        videoCompareBtn.disabled = false;
        videoCompareBtn.textContent = 'Original';
      }
      if (downloadVideoBtn) downloadVideoBtn.disabled = false;
      showToast('Video Try-On ready on 3D Mirror');
    } catch (err) {
      const msg = err?.message || 'Video Try-On failed';
      setMirrorStatusText(`Error: ${msg}`);
      if (videoProgressWrap) videoProgressWrap.classList.add('hidden');
      showToast(msg);
    } finally {
      runVideoTryOnBtn.disabled = false;
    }
  });
}

if (videoPlayPauseBtn) {
  videoPlayPauseBtn.addEventListener('click', () => {
    const playing = smartMirror.toggleVideoPlayback();
    videoPlayPauseBtn.textContent = playing ? 'Pause' : 'Play';
  });
}

if (videoCompareBtn) {
  videoCompareBtn.addEventListener('click', () => {
    if (!lastVideoResultBlob || !uploadedVideoFile) return;
    showingOriginalVideo = !showingOriginalVideo;
    smartMirror.setMode('video', showingOriginalVideo ? uploadedVideoFile : lastVideoResultBlob);
    videoCompareBtn.textContent = showingOriginalVideo ? 'Try-On' : 'Original';
    setMirrorStatusText(
      showingOriginalVideo
        ? 'Showing: Original Recorded Video'
        : 'Showing: Batik Video Try-On'
    );
  });
}

if (downloadVideoBtn) {
  downloadVideoBtn.addEventListener('click', () => {
    if (!lastVideoResultBlob) return;
    const url = URL.createObjectURL(lastVideoResultBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `batik-video-tryon-${selectedMotif.id}.mp4`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Try-On MP4 downloaded!');
  });
}

// --- Commission Satchel ---
const cartItemsEl = document.getElementById('cart-items');
const cartCountEl = document.getElementById('cart-count');
const cartCountBadgeEl = document.getElementById('cart-count-badge');
const cartTotalEl = document.getElementById('cart-total');

function renderCart() {
  const countStr = String(cart.length);
  if (cartCountEl) cartCountEl.textContent = countStr;
  if (cartCountBadgeEl) cartCountBadgeEl.textContent = countStr;
  cartItemsEl.innerHTML = '';
  let total = 0;

  if (cart.length === 0) {
    cartItemsEl.innerHTML = '<p class="er-helper">Satchel is empty.</p>';
  } else {
    cart.forEach((item, idx) => {
      total += item.price;
      const row = document.createElement('div');
      row.className = 'cart-item';
      row.innerHTML = `
        <div>
          <strong>${item.motifName}</strong>
          <small>${item.cutName} / Size ${item.size}</small>
          <small style="color: var(--er-gold-bright);">${formatIDR(item.price)}</small>
        </div>
        <button class="er-btn" data-remove="${idx}">Remove</button>
      `;
      row.querySelector('[data-remove]').addEventListener('click', () => {
        cart.splice(idx, 1);
        renderCart();
      });
      cartItemsEl.appendChild(row);
    });
  }
  cartTotalEl.textContent = formatIDR(total);
}

document.getElementById('add-to-cart-btn').addEventListener('click', () => {
  cart.push({
    motifId: selectedMotif.id,
    motifName: selectedMotif.name,
    cutName: selectedCut.shortName,
    size: selectedSize,
    price: computeSelectedPrice(),
  });
  renderCart();
  showToast(`Added ${selectedMotif.name} (${selectedCut.shortName}, ${selectedSize}) to Satchel`);
});

document.getElementById('checkout-btn').addEventListener('click', () => {
  if (cart.length === 0) {
    showToast('Add a Batik garment to your satchel first!');
    return;
  }
  const total = cart.reduce((acc, i) => acc + i.price, 0);
  cart.length = 0;
  renderCart();
  setMenuOpen(false);
  showToast(`Order confirmed: ${formatIDR(total)}`);
});

// --- Backend Health Check ---
function applyBackendHealth(info) {
  if (info.colabUrl && colabUrlInput && !colabUrlInput.value) {
    colabUrlInput.value = info.colabUrl;
    webcamAR.setColabUrl(info.colabUrl);
    photoBridge.setColabUrl(info.colabUrl);
  }
  if (info.available) {
    backendBadge.textContent = info.colabReady
      ? 'Colab Pro + Backend Ready'
      : info.magichourReady
        ? 'Cloud IDM-VTON + Magic Hour Ready'
        : info.dmvtonReady
          ? 'Cloud IDM-VTON + GPU Ready'
          : 'Cloud IDM-VTON Ready';
    backendBadge.classList.add('ok');
  } else {
    backendBadge.textContent = photoBridge.colabUrl ? 'Colab Tunnel Saved' : 'Browser AR Ready';
  }
}

function refreshBackendHealth() {
  return photoBridge.checkBackendHealth().then(applyBackendHealth);
}

refreshBackendHealth();
// The dev runner can start Python a moment after Vite/browser startup.
setInterval(() => {
  if (!photoBridge.backendInfo.available) refreshBackendHealth();
}, 5000);

// --- Initial Render & Animation Loop ---
renderMotifCatalog();
renderCutAndSizePills();
updateProductDetails();
renderCart();
syncSaoEngineReadout();
smartMirror.refreshIdle(selectedMotif, selectedCut.id);

preloadRealBatikTextures(motifsList, () => {
  renderMotifCatalog();
  smartMirror.refreshIdle(selectedMotif, selectedCut.id);
  avatarStage.applySettings({ motif: selectedMotif });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  batikRoom.update(elapsed);
  avatarStage.update(elapsed, dt);
  smartMirror.update(elapsed, selectedMotif, selectedCut.id);
  if (!menuOpen) {
    roomNav.update(dt);
  }
  if (crosshairEl) {
    crosshairEl.classList.toggle('active', !menuOpen && Boolean(roomNav.hoveredObject));
  }

  renderer.render(scene, camera);
}
animate();
