import * as THREE from 'three';

const textureCache = new Map();
const canvasCache = new Map();

/**
 * Draws traditional Parang Rusak diagonal wave & mlinjon pattern onto 2D canvas
 * using exact lattice periodicity so tiles wrap seamlessly without any cut.
 */
function drawParang(ctx, size, p) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);

  const period = size / Math.SQRT2;
  const stripeStep = period / 5;
  const waveFreq = (2 * Math.PI * 8) / period;
  const mlinjonStep = period / 8;
  const span = size * 1.6;
  const startV = -Math.ceil(span / stripeStep) * stripeStep;
  const startU = -Math.ceil(span / mlinjonStep) * mlinjonStep;

  for (let y = startV; y <= span; y += stripeStep) {
    // Alternating diagonal band
    ctx.fillStyle = p.primary;
    ctx.beginPath();
    for (let x = startU; x <= span; x += 16) {
      const wave = Math.sin(x * waveFreq) * 14;
      if (x === startU) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    for (let x = span; x >= startU; x -= 16) {
      const wave = Math.sin(x * waveFreq + 0.8) * 14 + stripeStep * 0.48;
      ctx.lineTo(x, y + wave);
    }
    ctx.closePath();
    ctx.fill();

    // Inner soga secondary blade + dot detailing (isen-isen)
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = startU; x <= span; x += 16) {
      const wave = Math.sin(x * waveFreq + 0.4) * 14 + stripeStep * 0.24;
      if (x === startU) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();

    // Mlinjon diamond accents along the cream band
    for (let x = startU; x <= span; x += mlinjonStep) {
      const dy = y + stripeStep * 0.74;
      ctx.fillStyle = p.secondary;
      ctx.beginPath();
      ctx.moveTo(x, dy - 12);
      ctx.lineTo(x + 10, dy);
      ctx.lineTo(x, dy + 12);
      ctx.lineTo(x - 10, dy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(x, dy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws traditional Kawung four-petal geometric palm-fruit symmetry.
 */
function drawKawung(ctx, size, p) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);

  const cells = 8;
  const step = size / cells;

  for (let gx = 0; gx <= cells; gx++) {
    for (let gy = 0; gy <= cells; gy++) {
      const cx = gx * step;
      const cy = gy * step;

      // Subtle connecting lattice
      ctx.strokeStyle = p.secondary;
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - step / 2, cy - step / 2, step, step);

      // Four intersecting ellipses
      for (let a = 0; a < 4; a++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((a * Math.PI) / 2 + Math.PI / 4);
        ctx.beginPath();
        ctx.ellipse(step * 0.26, 0, step * 0.27, step * 0.14, 0, 0, Math.PI * 2);
        ctx.fillStyle = p.primary;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = p.accent;
        ctx.stroke();

        // Inner seed dot
        ctx.beginPath();
        ctx.arc(step * 0.34, 0, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = p.accent;
        ctx.fill();
        ctx.restore();
      }

      // Center diamond star
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 10, cy);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/**
 * Draws Cirebon Mega Mendung layered cloud motif with even-row parity
 * and uniform backdrop so vertical/horizontal tiling has zero seam.
 */
function drawMegaMendung(ctx, size, p) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);

  const rows = 6; // Must be even so row 0 matches row 6 on wrap
  const cols = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = -1; r <= rows + 1; r++) {
    const isOddRow = (((r % 2) + 2) % 2) === 1;
    for (let c = -1; c <= cols + 1; c++) {
      const cx = c * cellW + (isOddRow ? cellW * 0.5 : 0);
      const cy = r * cellH;

      const layers = [
        { scale: 1.0, fill: p.secondary, stroke: p.primary },
        { scale: 0.78, fill: '#276fbf', stroke: p.accent },
        { scale: 0.56, fill: p.primary, stroke: '#90e0ef' },
        { scale: 0.35, fill: p.accent, stroke: '#ffffff' },
      ];

      for (const layer of layers) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(layer.scale, layer.scale);
        ctx.beginPath();
        ctx.moveTo(-cellW * 0.45, cellH * 0.12);
        ctx.bezierCurveTo(
          -cellW * 0.48,
          -cellH * 0.36,
          -cellW * 0.14,
          -cellH * 0.42,
          0,
          -cellH * 0.18
        );
        ctx.bezierCurveTo(
          cellW * 0.14,
          -cellH * 0.42,
          cellW * 0.48,
          -cellH * 0.36,
          cellW * 0.45,
          cellH * 0.12
        );
        ctx.bezierCurveTo(
          cellW * 0.36,
          cellH * 0.38,
          -cellW * 0.36,
          cellH * 0.38,
          -cellW * 0.45,
          cellH * 0.12
        );
        ctx.closePath();
        ctx.fillStyle = layer.fill;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = layer.stroke;
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

/**
 * Draws Sekar Jagad mosaic patchwork floral islands.
 */
function drawSekarJagad(ctx, size, p) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);

  const grid = 6;
  const step = size / grid;
  const tones = [p.bg, p.secondary, '#2e1d36', '#722334', '#264b42'];

  for (let gx = -1; gx <= grid; gx++) {
    for (let gy = -1; gy <= grid; gy++) {
      const wgx = ((gx % grid) + grid) % grid;
      const wgy = ((gy % grid) + grid) % grid;
      const cx = gx * step + step * 0.5;
      const cy = gy * step + step * 0.5;
      const tone = tones[(wgx * 3 + wgy * 2) % tones.length];

      // Organic island patch
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      const pts = 12;
      for (let i = 0; i <= pts; i++) {
        const ang = (i / pts) * Math.PI * 2;
        const rad = step * (0.44 + 0.08 * Math.sin(ang * 3 + wgx + wgy));
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = tone;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = p.primary;
      ctx.stroke();

      // Floral medallion inside island
      for (let k = 0; k < 6; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI) / 3);
        ctx.beginPath();
        ctx.ellipse(step * 0.16, 0, step * 0.12, step * 0.06, 0, 0, Math.PI * 2);
        ctx.fillStyle = k % 2 === 0 ? p.primary : p.accent;
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fillStyle = p.accent;
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Draws Truntum star-blossom motif.
 */
function drawTruntum(ctx, size, p) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);

  const cells = 10;
  const step = size / cells;

  for (let gx = 0; gx < cells; gx++) {
    for (let gy = 0; gy < cells; gy++) {
      const cx = gx * step + step * 0.5;
      const cy = gy * step + step * 0.5;

      // Subtle background stipple dots
      ctx.fillStyle = p.secondary;
      for (let d = 0; d < 4; d++) {
        const ang = (d * Math.PI) / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(ang) * step * 0.36,
          cy + Math.sin(ang) * step * 0.36,
          2.5,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      // 8-petal jasmine star
      for (let k = 0; k < 8; k++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((k * Math.PI) / 4);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(step * 0.14, -step * 0.08, step * 0.32, 0);
        ctx.quadraticCurveTo(step * 0.14, step * 0.08, 0, 0);
        ctx.fillStyle = k % 2 === 0 ? p.primary : p.accent;
        ctx.fill();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = p.accent;
      ctx.fill();
    }
  }
}

/**
 * Returns an HTMLCanvasElement containing the 1024x1024 Batik motif texture.
 */
export function getBatikCanvas(motif) {
  if (motif.customCanvas) return motif.customCanvas;
  if (canvasCache.has(motif.id)) return canvasCache.get(motif.id);

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  switch (motif.id) {
    case 'parang':
      drawParang(ctx, size, motif.palette);
      break;
    case 'kawung':
      drawKawung(ctx, size, motif.palette);
      break;
    case 'megamendung':
      drawMegaMendung(ctx, size, motif.palette);
      break;
    case 'sekarjagad':
    case 'pekalongan':
      drawSekarJagad(ctx, size, motif.palette);
      break;
    case 'truntum':
    default:
      drawTruntum(ctx, size, motif.palette);
      break;
  }

  // Add subtle cotton/silk hand-wax texture noise
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 3200; i++) {
    ctx.fillRect((i * 73) % size, (i * 137) % size, 2, 2);
  }

  canvasCache.set(motif.id, canvas);
  return canvas;
}

/**
 * Loads photographed real Indonesian Batik patterns into each motif's cached canvas
 * in-place so existing 3D textures update seamlessly once loaded.
 */
export function preloadRealBatikTextures(motifs, onUpdate) {
  const jobs = motifs
    .filter((m) => m.textureUrl)
    .map(
      (motif) =>
        new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            const targetCanvas = getBatikCanvas(motif);
            const ctx = targetCanvas.getContext('2d');
            ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
            ctx.drawImage(img, 0, 0, targetCanvas.width, targetCanvas.height);
            motif.realLoaded = true;
            motif.textureVersion = (motif.textureVersion || 0) + 1;
            for (const [key, tex] of textureCache.entries()) {
              if (key.startsWith(`${motif.id}_`)) {
                tex.needsUpdate = true;
              }
            }
            resolve(true);
          };
          img.onerror = () => resolve(false);
          img.src = motif.textureUrl;
        })
    );

  return Promise.all(jobs).then((results) => {
    if (results.some(Boolean) && typeof onUpdate === 'function') {
      onUpdate();
    }
    return results;
  });
}

/**
 * Returns a seamless repeating THREE.CanvasTexture for a Batik motif.
 */
export function getBatikTexture(motif, repeatX = 2.4, repeatY = 2.4, flipY = true) {
  const key = `${motif.id}_${repeatX}_${repeatY}_${flipY}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const canvas = getBatikCanvas(motif);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = flipY;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}

/**
 * Registers a user-uploaded custom Batik fabric image into the texture cache.
 */
export function createCustomBatikMotif(imageElement, fileName = 'Custom Batik') {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(imageElement, 0, 0, size, size);

  const id = `custom_${Date.now()}`;
  // Purge old custom entries if needed
  for (const k of textureCache.keys()) {
    if (k.startsWith('custom_')) textureCache.delete(k);
  }

  return {
    id,
    name: fileName.replace(/\.[^.]+$/, ''),
    origin: 'Custom Upload',
    fabric: 'User Uploaded Textile',
    priceIDR: 750000,
    palette: {
      bg: '#2c1e16',
      primary: '#d4a24c',
      secondary: '#6b4721',
      accent: '#fff0c7',
    },
    roughness: 0.65,
    metalness: 0.06,
    description: 'Your own uploaded Batik fabric pattern tested live in 3D & AR.',
    customCanvas: canvas,
    isFashionPhoto: false,
  };
}

/**
 * Removes uniform outer background via border BFS flood-fill so inner white/cream
 * Batik motifs inside the garment stay 100% intact.
 */
function stripOuterBackground(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Check if already has transparency
  let transparentCount = 0;
  for (let i = 3; i < d.length; i += 16) {
    if (d[i] < 240) transparentCount++;
  }
  if (transparentCount > (w * h) / 80) return;

  // Sample corners for background color
  const corners = [
    0,
    (w - 1) * 4,
    (h - 1) * w * 4,
    ((h - 1) * w + (w - 1)) * 4,
  ];
  let br = 0;
  let bg = 0;
  let bb = 0;
  for (const idx of corners) {
    br += d[idx];
    bg += d[idx + 1];
    bb += d[idx + 2];
  }
  br /= 4;
  bg /= 4;
  bb /= 4;

  // Only strip if corners look reasonably uniform (studio/clean backdrop)
  let maxCornerDiff = 0;
  for (const idx of corners) {
    const diff = Math.hypot(d[idx] - br, d[idx + 1] - bg, d[idx + 2] - bb);
    if (diff > maxCornerDiff) maxCornerDiff = diff;
  }
  if (maxCornerDiff > 55) return;

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const pushIfBg = (x, y) => {
    const p = y * w + x;
    if (visited[p]) return;
    const i = p * 4;
    const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
    if (dist < 58) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfBg(0, y);
    pushIfBg(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const i = p * 4;
    const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
    if (dist < 34) {
      d[i + 3] = 0;
    } else {
      const t = (dist - 34) / 24;
      d[i + 3] = Math.min(d[i + 3], Math.round(t * 255));
    }

    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) pushIfBg(x - 1, y);
    if (x + 1 < w) pushIfBg(x + 1, y);
    if (y > 0) pushIfBg(x, y - 1);
    if (y + 1 < h) pushIfBg(x, y + 1);
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Registers an uploaded photo of a real fashion garment (e.g. Batik shirt/dress photo)
 * for direct use in IDM-VTON, DM-VTON, Live Pose AR, and Smart Mirror.
 */
export function createCustomFashionGarmentMotif(imageElement, fileName = 'Fashion Item') {
  const gw = 384;
  const gh = 512;
  const garmentCanvas = document.createElement('canvas');
  garmentCanvas.width = gw;
  garmentCanvas.height = gh;
  const gCtx = garmentCanvas.getContext('2d');

  // Contain-fit inside 384x512 with generous padding
  const sw = imageElement.naturalWidth || imageElement.width;
  const sh = imageElement.naturalHeight || imageElement.height;
  const padScale = Math.min((gw * 0.9) / sw, (gh * 0.9) / sh);
  const dw = sw * padScale;
  const dh = sh * padScale;
  gCtx.drawImage(imageElement, (gw - dw) / 2, (gh - dh) / 2, dw, dh);
  stripOuterBackground(garmentCanvas);

  // Extract a center fabric swatch for 3D Avatar / thumbnail preview
  const swatchCanvas = document.createElement('canvas');
  swatchCanvas.width = 512;
  swatchCanvas.height = 512;
  const sCtx = swatchCanvas.getContext('2d');
  const cropSide = Math.min(sw, sh) * 0.45;
  sCtx.drawImage(
    imageElement,
    (sw - cropSide) / 2,
    (sh - cropSide) / 2,
    cropSide,
    cropSide,
    0,
    0,
    512,
    512
  );

  const id = `fashion_${Date.now()}`;
  for (const k of textureCache.keys()) {
    if (k.startsWith('fashion_')) textureCache.delete(k);
  }

  return {
    id,
    name: fileName.replace(/\.[^.]+$/, ''),
    origin: 'Fashion Photo Upload',
    fabric: 'Uploaded Garment Photo',
    priceIDR: 850000,
    palette: {
      bg: '#2c1e16',
      primary: '#d4a24c',
      secondary: '#6b4721',
      accent: '#fff0c7',
    },
    roughness: 0.6,
    metalness: 0.05,
    description: 'Uploaded real fashion garment photo — used directly for AI & AR try-on.',
    customCanvas: swatchCanvas,
    customGarmentCanvas: garmentCanvas,
    isFashionPhoto: true,
  };
}

let fabricBumpTex = null;
/**
 * Procedural fine woven cotton/silk bump map for realistic close-up cloth shading.
 */
export function getFabricBumpTexture() {
  if (fabricBumpTex) return fabricBumpTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.15)';
    ctx.fillRect(x, 0, 2, size);
  }

  fabricBumpTex = new THREE.CanvasTexture(canvas);
  fabricBumpTex.wrapS = THREE.RepeatWrapping;
  fabricBumpTex.wrapT = THREE.RepeatWrapping;
  fabricBumpTex.repeat.set(16, 16);
  return fabricBumpTex;
}

/**
 * Procedural Javanese teakwood plank texture for boutique floor & beams.
 */
export function createTeakFloorTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#5a3821';
  ctx.fillRect(0, 0, size, size);

  const plankH = size / 8;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const toneShift = ((row * 17) % 24) - 12;
    ctx.fillStyle = `rgb(${88 + toneShift}, ${54 + Math.floor(toneShift * 0.6)}, ${31 + Math.floor(toneShift * 0.4)})`;
    ctx.fillRect(0, y, size, plankH - 2);

    // Wood grain streaks
    for (let g = 0; g < 18; g++) {
      ctx.strokeStyle = g % 2 === 0 ? 'rgba(32,16,8,0.18)' : 'rgba(155,105,65,0.1)';
      ctx.lineWidth = 1.5 + (g % 3);
      ctx.beginPath();
      const gy = y + ((g + 0.5) / 18) * plankH;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(size * 0.3, gy + 5, size * 0.7, gy - 5, size, gy);
      ctx.stroke();
    }

    // Plank seam
    ctx.fillStyle = '#2b190d';
    ctx.fillRect(0, y + plankH - 2, size, 2);
    const jointX = ((row * 340) + 210) % size;
    ctx.fillRect(jointX, y, 2, plankH);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Procedural woven Javanese rug texture for the central avatar stage.
 */
export function createRugTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#2a1813';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#b9893d';
  ctx.lineWidth = 14;
  ctx.strokeRect(20, 20, size - 40, size - 40);

  ctx.strokeStyle = '#6d3523';
  ctx.lineWidth = 6;
  ctx.strokeRect(42, 42, size - 84, size - 84);

  // Inner geometric diamond lattice
  ctx.strokeStyle = 'rgba(214, 164, 75, 0.35)';
  ctx.lineWidth = 2;
  const step = 48;
  for (let x = 64; x <= size - 64; x += step) {
    for (let y = 64; y <= size - 64; y += step) {
      ctx.beginPath();
      ctx.moveTo(x, y - 16);
      ctx.lineTo(x + 16, y);
      ctx.lineTo(x, y + 16);
      ctx.lineTo(x - 16, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Renders a flat-lay Batik garment PNG canvas (used for 2D/DM-VTON try-on & AR overlay).
 */
export function renderFlatGarmentCanvas(motif, cutId = 'kemeja', width = 384, height = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // If user uploaded a real fashion garment photo, use it directly!
  if (motif.customGarmentCanvas) {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(motif.customGarmentCanvas, 0, 0, width, height);
    return canvas;
  }

  const batikCanvas = getBatikCanvas(motif);
  const pattern = ctx.createPattern(batikCanvas, 'repeat');

  ctx.clearRect(0, 0, width, height);
  ctx.save();

  // Clip silhouette based on garment cut
  ctx.beginPath();
  if (cutId === 'kain') {
    // Draped wrap skirt silhouette
    ctx.moveTo(width * 0.25, height * 0.14);
    ctx.lineTo(width * 0.75, height * 0.14);
    ctx.lineTo(width * 0.84, height * 0.9);
    ctx.lineTo(width * 0.16, height * 0.9);
    ctx.closePath();
  } else if (cutId === 'tunik') {
    // Flared tunik with 3/4 sleeves
    ctx.moveTo(width * 0.36, height * 0.12);
    ctx.quadraticCurveTo(width * 0.5, height * 0.19, width * 0.64, height * 0.12);
    ctx.lineTo(width * 0.86, height * 0.23);
    ctx.lineTo(width * 0.94, height * 0.5);
    ctx.lineTo(width * 0.78, height * 0.54);
    ctx.lineTo(width * 0.73, height * 0.36);
    ctx.lineTo(width * 0.82, height * 0.86);
    ctx.quadraticCurveTo(width * 0.5, height * 0.91, width * 0.18, height * 0.86);
    ctx.lineTo(width * 0.27, height * 0.36);
    ctx.lineTo(width * 0.22, height * 0.54);
    ctx.lineTo(width * 0.06, height * 0.5);
    ctx.lineTo(width * 0.14, height * 0.23);
    ctx.closePath();
  } else {
    // Kemeja / Full Set top silhouette
    ctx.moveTo(width * 0.37, height * 0.12);
    ctx.quadraticCurveTo(width * 0.5, height * 0.21, width * 0.63, height * 0.12);
    ctx.lineTo(width * 0.84, height * 0.22);
    ctx.lineTo(width * 0.94, height * 0.54);
    ctx.lineTo(width * 0.79, height * 0.58);
    ctx.lineTo(width * 0.74, height * 0.37);
    ctx.lineTo(width * 0.75, height * 0.86);
    ctx.lineTo(width * 0.25, height * 0.86);
    ctx.lineTo(width * 0.26, height * 0.37);
    ctx.lineTo(width * 0.21, height * 0.58);
    ctx.lineTo(width * 0.06, height * 0.54);
    ctx.lineTo(width * 0.16, height * 0.22);
    ctx.closePath();
  }

  ctx.clip();
  ctx.scale(0.38, 0.38);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width / 0.38, height / 0.38);
  ctx.restore();

  // Shading folds + collar/placket detail
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const shadeGrad = ctx.createLinearGradient(0, 0, width, 0);
  shadeGrad.addColorStop(0, 'rgba(0,0,0,0.28)');
  shadeGrad.addColorStop(0.25, 'rgba(255,255,255,0.06)');
  shadeGrad.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  shadeGrad.addColorStop(0.75, 'rgba(0,0,0,0.05)');
  shadeGrad.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = shadeGrad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  if (cutId !== 'kain') {
    // Crisp neckline / collar band so AI try-on & AR render a tailored Batik collar
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.37, height * 0.12);
    ctx.quadraticCurveTo(width * 0.5, height * 0.175, width * 0.63, height * 0.12);
    ctx.lineTo(width * 0.59, height * 0.185);
    ctx.quadraticCurveTo(width * 0.5, height * 0.215, width * 0.41, height * 0.185);
    ctx.closePath();
    ctx.fillStyle = motif.palette?.primary || '#2a1d15';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Center placket & buttons
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.5, height * 0.19);
    ctx.lineTo(width * 0.5, height * 0.84);
    ctx.stroke();

    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = '#e7c986';
      ctx.beginPath();
      ctx.arc(width * 0.5, height * (0.24 + i * 0.095), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvas;
}
