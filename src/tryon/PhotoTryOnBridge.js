import * as THREE from 'three';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { getBatikCanvas, renderFlatGarmentCanvas } from '../batik/BatikTextures.js';
import {
  buildCollaredBatikShirtGroup,
  loadBaseShirtAssets,
} from '../batik/BatikShirtBuilder.js';

/**
 * 2D Photo Virtual Try-On Bridge:
 * 1) Calls /api/tryon (DM-VTON RTX 2050 local backend / Gradio IDM-VTON / Magic Hour / OpenCV TPS)
 * 2) Falls back gracefully to Browser MediaPipe Pose + Shaded Garment Fit when offline.
 */
export class PhotoTryOnBridge {
  constructor() {
    this.backendInfo = { available: false, engine: 'browser-pose-warp', colabUrl: '' };
    this.colabUrl = '';
    this.imagePoseLandmarker = null;
    this.studioRenderer = null;
  }

  /**
   * Renders a photorealistic 3D studio product shot of the collared Batik Kemeja.
   * Supports side='front' (collar + placket + buttons) and side='back' (clean seamless
   * Batik fabric across the back, zero buttons/placket for 360-degree Video VTON!).
   */
  async renderStudioGarmentCanvas(
    motif,
    cutId = 'kemeja',
    width = 512,
    height = 768,
    side = 'front'
  ) {
    if (motif.customGarmentCanvas || cutId === 'kain' || cutId === 'tunik') {
      return renderFlatGarmentCanvas(motif, cutId, width, height);
    }
    try {
      const assets = await loadBaseShirtAssets();
      if (!this.studioRenderer) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
        });
        renderer.setSize(width, height, false);
        renderer.setClearColor(0x000000, 0);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        this.studioRenderer = { canvas, renderer };
      }
      const { canvas, renderer } = this.studioRenderer;
      if (canvas.width !== width || canvas.height !== height) {
        renderer.setSize(width, height, false);
      }

      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-0.44, 0.44, 0.66, -0.66, 0.1, 10);
      camera.position.set(0, 0.02, 3.0);
      camera.lookAt(0, 0.02, 0);

      scene.add(new THREE.HemisphereLight(0xfff6ea, 0x3b2d22, 0.95));
      const key = new THREE.DirectionalLight(0xffffff, 1.25);
      key.position.set(-1.1, 1.8, 2.6);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xf6ead8, 0.55);
      fill.position.set(1.5, 0.5, 2.0);
      scene.add(fill);

      const shirtParts = buildCollaredBatikShirtGroup(assets, motif);
      shirtParts.group.scale.set(1.32, 1.32, 1.32);
      shirtParts.group.position.set(0, 0.02, 0);
      if (side === 'back') {
        shirtParts.group.rotation.y = Math.PI;
      }
      scene.add(shirtParts.group);

      renderer.render(scene, camera);

      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      out.getContext('2d').drawImage(canvas, 0, 0, width, height);

      shirtParts.fabricMat?.dispose?.();
      shirtParts.trimMat?.dispose?.();
      return out;
    } catch (err) {
      console.warn('3D studio Kemeja garment render failed, using flat fallback:', err);
      return renderFlatGarmentCanvas(motif, cutId, width, height);
    }
  }

  setColabUrl(url) {
    this.colabUrl = (url || '').trim().replace(/\/+$/, '');
  }

  async checkBackendHealth() {
    try {
      // The first health request can initialize CUDA/PyTorch; 1.5s caused a
      // false offline state while the backend was still starting.
      const res = await fetch('/api/health', { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error('Backend unhealthy');
      const data = await res.json();
      this.backendInfo = {
        available: true,
        engine: data.active_engine || 'dm-vton',
        dmvtonReady: !!data.dmvton_ready,
        magichourReady: !!data.magichour_ready,
        colabUrl: data.colab_url || '',
        colabReady: !!data.colab_ready,
        gpu: data.gpu || 'Unknown',
      };
    } catch {
      this.backendInfo = {
        available: false,
        engine: 'browser-pose-warp',
        dmvtonReady: false,
        magichourReady: false,
        colabUrl: this.colabUrl,
        colabReady: !!this.colabUrl,
      };
    }
    return this.backendInfo;
  }

  async ensureImagePoseLandmarker() {
    if (this.imagePoseLandmarker) return this.imagePoseLandmarker;
    try {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      this.imagePoseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        numPoses: 1,
      });
      return this.imagePoseLandmarker;
    } catch (err) {
      console.warn('Browser IMAGE pose landmarker unavailable:', err);
      return null;
    }
  }

  /**
   * Creates a clean studio sample person image so users can immediately test 2D try-on.
   */
  createSamplePersonCanvas(w = 512, h = 768) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    // Warm studio backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ded6c8');
    bg.addColorStop(1, '#b8ab96');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle floor shadow
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.91, 110, 18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trousers
    ctx.fillStyle = '#24272d';
    ctx.fillRect(w * 0.37, h * 0.56, 56, h * 0.33);
    ctx.fillRect(w * 0.52, h * 0.56, 56, h * 0.33);

    // Neutral white base t-shirt
    ctx.fillStyle = '#f3f1ed';
    ctx.beginPath();
    ctx.moveTo(w * 0.38, h * 0.25);
    ctx.lineTo(w * 0.62, h * 0.25);
    ctx.lineTo(w * 0.72, h * 0.35);
    ctx.lineTo(w * 0.67, h * 0.45);
    ctx.lineTo(w * 0.64, h * 0.43);
    ctx.lineTo(w * 0.64, h * 0.58);
    ctx.lineTo(w * 0.36, h * 0.58);
    ctx.lineTo(w * 0.36, h * 0.43);
    ctx.lineTo(w * 0.33, h * 0.45);
    ctx.lineTo(w * 0.28, h * 0.35);
    ctx.closePath();
    ctx.fill();

    // Arms (skin)
    ctx.fillStyle = '#cfa07a';
    ctx.fillRect(w * 0.27, h * 0.43, 30, 145);
    ctx.fillRect(w * 0.67, h * 0.43, 30, 145);

    // Neck & Head
    ctx.fillRect(w * 0.46, h * 0.19, 40, 62);
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.14, 42, 52, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hair
    ctx.fillStyle = '#1b1614';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.125, 44, Math.PI, Math.PI * 2);
    ctx.fill();

    // Eyes & smile
    ctx.fillStyle = '#211915';
    ctx.beginPath();
    ctx.arc(w * 0.465, h * 0.14, 3.2, 0, Math.PI * 2);
    ctx.arc(w * 0.535, h * 0.14, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#995c48';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.165, 11, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    return canvas;
  }

  /**
   * Runs Virtual Try-On for a person image (HTMLImageElement | HTMLCanvasElement) + Batik motif.
   * Returns { canvas, engineUsed, message }.
   */
  async runTryOn(personSource, motif, cutId = 'kemeja', preferredEngine = 'gradio') {
    const garmentCanvas = await this.renderStudioGarmentCanvas(motif, cutId, 384, 512);
    let backendError = '';

    // Normalize personSource to canvas
    const personCanvas = document.createElement('canvas');
    personCanvas.width = 512;
    personCanvas.height = 768;
    const pCtx = personCanvas.getContext('2d');

    const srcW = personSource.videoWidth || personSource.naturalWidth || personSource.width;
    const srcH = personSource.videoHeight || personSource.naturalHeight || personSource.height;
    pCtx.fillStyle = '#ece7df';
    pCtx.fillRect(0, 0, 512, 768);
    const scale = Math.min(512 / srcW, 768 / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    pCtx.drawImage(personSource, (512 - dw) / 2, (768 - dh) / 2, dw, dh);

    // 1. Direct Colab Pro FluxRT Tunnel route (works even without local Python backend)
    if (preferredEngine === 'colab' && this.colabUrl) {
      try {
        const personBlob = await new Promise((r) => personCanvas.toBlob(r, 'image/jpeg', 0.92));
        const garmentBlob = await new Promise((r) => garmentCanvas.toBlob(r, 'image/png'));
        const form = new FormData();
        form.append('person_image', personBlob, 'person.jpg');
        form.append('garment_image', garmentBlob, 'garment.png');
        form.append('motif_id', motif.id);
        form.append('cut_id', cutId);
        const res = await fetch(`${this.colabUrl}/tryon`, { method: 'POST', body: form });
        if (res.ok) {
          const resultImg = await createImageBitmap(await res.blob());
          const outCanvas = document.createElement('canvas');
          outCanvas.width = 512;
          outCanvas.height = 768;
          outCanvas.getContext('2d').drawImage(resultImg, 0, 0, 512, 768);
          return {
            canvas: outCanvas,
            engineUsed: 'fluxrt-colab',
            warning: '',
            message: 'Rendered via Colab Pro FluxRT GPU',
          };
        }
      } catch (err) {
        console.warn('Direct Colab /tryon failed:', err);
      }
    }

    // 2. Try Python Backend (Colab proxy / DM-VTON / Gradio / OpenCV TPS) if available
    await this.checkBackendHealth();
    if (this.backendInfo.available && preferredEngine !== 'browser') {
      try {
        const personBlob = await new Promise((r) => personCanvas.toBlob(r, 'image/jpeg', 0.92));
        const garmentBlob = await new Promise((r) => garmentCanvas.toBlob(r, 'image/png'));

        const form = new FormData();
        form.append('person_image', personBlob, 'person.jpg');
        form.append('garment_image', garmentBlob, 'garment.png');
        form.append('motif_id', motif.id);
        form.append('cut_id', cutId);
        form.append('engine', preferredEngine);

        const res = await fetch('/api/tryon', { method: 'POST', body: form });
        if (!res.ok) {
          const errorText = await res.text().catch(() => '');
          throw new Error(errorText || `Backend request failed (HTTP ${res.status})`);
        }
        if (res.ok) {
          const engineHeader = res.headers.get('X-VTON-Engine') || this.backendInfo.engine;
          const errorHeader = res.headers.get('X-VTON-Error') || '';
          const resultBlob = await res.blob();
          const resultImg = await createImageBitmap(resultBlob);
          const outCanvas = document.createElement('canvas');
          outCanvas.width = 512;
          outCanvas.height = 768;
          outCanvas.getContext('2d').drawImage(resultImg, 0, 0, 512, 768);
          let warning = '';
          let msg = `Rendered via ${engineHeader.toUpperCase()} backend`;
          if (preferredEngine === 'magichour' && engineHeader !== 'magichour-clothes-changer') {
            warning = errorHeader
              ? `Magic Hour error (${errorHeader}), used ${engineHeader}`
              : `Magic Hour unavailable, used ${engineHeader}`;
            msg = warning;
          } else if (preferredEngine === 'gradio' && engineHeader !== 'idm-vton-cloud') {
            warning = errorHeader
              ? `Cloud IDM-VTON error (${errorHeader}), used ${engineHeader}`
              : `Cloud IDM-VTON unavailable, used ${engineHeader}`;
            msg = warning;
          } else if (preferredEngine === 'colab' && engineHeader !== 'fluxrt-colab') {
            warning = errorHeader
              ? `Colab FluxRT error (${errorHeader}), used ${engineHeader}`
              : `Colab FluxRT unavailable, used ${engineHeader}`;
            msg = warning;
          }
          return {
            canvas: outCanvas,
            engineUsed: engineHeader,
            warning,
            message: msg,
          };
        }
      } catch (err) {
        backendError = err?.message || String(err);
        console.warn('Backend /api/tryon failed, falling back to browser pose warp:', err);
      }
    }

    const backendMissingReason =
      backendError
        ? `AI backend request failed: ${backendError}`
        : preferredEngine === 'magichour'
          ? 'Local Python backend (port 8000) is offline or MAGIC_HOUR_API_KEY missing.'
          : preferredEngine === 'gradio'
            ? 'Local Python backend (port 8000) is offline.'
            : preferredEngine === 'colab'
              ? 'Colab Tunnel URL is unreachable or missing.'
              : preferredEngine === 'dmvton'
                ? 'Local Python backend (port 8000) is offline.'
                : '';

    // 2. Browser MediaPipe Pose + Shading Composite Fallback
    const outCanvas = document.createElement('canvas');
    outCanvas.width = 512;
    outCanvas.height = 768;
    const ctx = outCanvas.getContext('2d');
    ctx.drawImage(personCanvas, 0, 0);

    let poseAnchors = {
      lShoulder: { x: 512 * 0.65, y: 768 * 0.27 },
      rShoulder: { x: 512 * 0.35, y: 768 * 0.27 },
      lHip: { x: 512 * 0.61, y: 768 * 0.56 },
      rHip: { x: 512 * 0.39, y: 768 * 0.56 },
    };
    let poseDetected = false;

    const landmarker = await this.ensureImagePoseLandmarker();
    if (landmarker) {
      try {
        const res = landmarker.detect(personCanvas);
        if (res?.landmarks?.length > 0) {
          const lm = res.landmarks[0];
          poseAnchors = {
            lShoulder: { x: lm[11].x * 512, y: lm[11].y * 768 },
            rShoulder: { x: lm[12].x * 512, y: lm[12].y * 768 },
            lHip: { x: lm[23].x * 512, y: lm[23].y * 768 },
            rHip: { x: lm[24].x * 512, y: lm[24].y * 768 },
          };
          poseDetected = true;
        }
      } catch (err) {
        console.warn('Pose detection on photo failed:', err);
      }
    }

    const ls = poseAnchors.lShoulder;
    const rs = poseAnchors.rShoulder;
    const lh = poseAnchors.lHip;
    const rh = poseAnchors.rHip;

    const sMidX = (ls.x + rs.x) * 0.5;
    const sMidY = (ls.y + rs.y) * 0.5;
    const hMidX = (lh.x + rh.x) * 0.5;
    const hMidY = (lh.y + rh.y) * 0.5;
    const sDist = Math.max(90, Math.hypot(ls.x - rs.x, ls.y - rs.y));
    const torsoH = Math.max(120, Math.hypot(hMidX - sMidX, hMidY - sMidY));
    const angle = Math.atan2(ls.y - rs.y, ls.x - rs.x);
    const normAngle = Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle;

    ctx.save();
    if (cutId === 'kain') {
      const hipW = Math.max(sDist * 0.9, Math.hypot(lh.x - rh.x, lh.y - rh.y) * 1.45);
      const skirtH = torsoH * 1.35;
      ctx.translate(hMidX, hMidY - skirtH * 0.1);
      ctx.rotate(normAngle * 0.5);
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 14;
      ctx.drawImage(garmentCanvas, -hipW * 0.72, 0, hipW * 1.44, skirtH);
    } else {
      const gW = sDist * 1.88;
      const gH = torsoH * (cutId === 'tunik' ? 1.55 : 1.38);
      ctx.translate(sMidX, sMidY - gH * 0.15);
      ctx.rotate(normAngle);
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 14;
      ctx.drawImage(garmentCanvas, -gW * 0.5, 0, gW, gH);

      if (cutId === 'set') {
        const kainCanvas = renderFlatGarmentCanvas(motif, 'kain', 384, 512);
        ctx.drawImage(kainCanvas, -gW * 0.45, gH * 0.7, gW * 0.9, gH * 0.95);
      }
    }
    ctx.restore();

    return {
      canvas: outCanvas,
      engineUsed: poseDetected ? 'browser-mediapipe-fit' : 'browser-chest-fit',
      warning: backendMissingReason,
      message: backendMissingReason
        ? backendMissingReason
        : poseDetected
          ? 'Browser Pose-Aligned 2D Try-On (start Python backend for DM-VTON neural warp)'
          : 'Browser Centered 2D Try-On (start Python backend for DM-VTON neural warp)',
    };
  }

  /**
   * Temporally Consistent Video Virtual Try-On via Colab Pro or Magic Hour:
   *  - 'raft-uv' (Default): RAFT-UV Cloth-Locked Batik via Colab Pro
   *  - 'wan-vace': Wan2.1-VACE 3D Video DiT + HD CatVTON Anchor Frame 0 (zero flicker)
   *  - 'flow-anchor': Single-Anchor CatVTON + Dense Sequential Optical Flow + Wrinkle Shading (fast)
   *  - 'magichour': Magic Hour Official API (Clothes Changer + Wan-Animate, routes via /api)
   * Uses async job queue (/tryon/video/start -> poll /status -> fetch /result)
   * so Cloudflare Tunnel's 100s HTTP timeout is never triggered.
   */
  async runVideoTryOn(
    videoFile,
    motif,
    cutId = 'kemeja',
    options = {},
    onProgress = null
  ) {
    const quality = typeof options === 'string' ? options : options.quality || 'balanced';
    const engine = typeof options === 'string' ? 'raft-uv' : options.engine || 'raft-uv';

    const emitProgress = (progress, message) => {
      onProgress?.({ progress: Math.max(0, Math.min(1, progress)), message });
    };

    emitProgress(0.02, 'Preparing Batik textile & garment plates...');
    const batikTileCanvas = getBatikCanvas(motif);
    const garmentCanvas = await this.renderStudioGarmentCanvas(motif, cutId, 512, 768, 'front');
    const garmentBackCanvas = await this.renderStudioGarmentCanvas(motif, cutId, 512, 768, 'back');
    const [batikTileBlob, garmentBlob, garmentBackBlob] = await Promise.all([
      new Promise((r) => batikTileCanvas.toBlob(r, 'image/png')),
      new Promise((r) => garmentCanvas.toBlob(r, 'image/png')),
      new Promise((r) => garmentBackCanvas.toBlob(r, 'image/png')),
    ]);

    const buildForm = () => {
      const form = new FormData();
      form.append('person_video', videoFile, videoFile.name || 'person.mp4');
      form.append('garment_image', garmentBlob, 'garment_front.png');
      form.append('garment_back_image', garmentBackBlob, 'garment_back.png');
      if (batikTileBlob) {
        form.append('batik_tile_image', batikTileBlob, 'batik_tile.png');
      }
      form.append('is_fashion_photo', motif.isFashionPhoto ? '1' : '0');
      form.append('motif_id', motif.id);
      form.append('motif_name', motif.name || motif.id);
      form.append('cut_id', cutId);
      form.append('quality', quality);
      form.append('engine', engine);
      return form;
    };

    if (engine !== 'magichour') {
      if (!this.colabUrl) {
        await this.checkBackendHealth();
        if (this.backendInfo.colabUrl) {
          this.colabUrl = this.backendInfo.colabUrl;
        }
      }

      if (!this.colabUrl) {
        throw new Error(
          'Colab Pro Tunnel URL not linked. Run colab/BatikVTON_Colab_Pro_Server.ipynb, paste the trycloudflare URL in Optical Mirror, and click Link.'
        );
      }
    }

    // Magic Hour routes via the local backend; Colab engines prefer their direct endpoint.
    let apiBase = engine === 'magichour' ? '/api' : this.colabUrl;
    emitProgress(
      0.04,
      engine === 'magichour'
        ? 'Starting Magic Hour AI Video Try-On...'
        : 'Uploading recorded video to Colab GPU...'
    );
    let startRes = null;
    if (engine === 'magichour') {
      startRes = await fetch('/api/tryon/video/start', {
        method: 'POST',
        body: buildForm(),
      });
    } else {
      try {
        startRes = await fetch(`${apiBase}/tryon/video/start`, {
          method: 'POST',
          body: buildForm(),
        });
      } catch {
        apiBase = '/api';
        startRes = await fetch(`${apiBase}/tryon/video/start`, {
          method: 'POST',
          body: buildForm(),
        });
      }
    }

    if (startRes.ok) {
      const { job_id: jobId, engine: initialEngine } = await startRes.json();
      let engineUsed = initialEngine || `${engine}-${quality}`;

      // 2. Poll job status every 1.5s until done
      while (true) {
        await new Promise((r) => setTimeout(r, 1500));
        const stRes = await fetch(`${apiBase}/tryon/video/status/${jobId}`);
        if (!stRes.ok) {
          throw new Error(`Status check failed (HTTP ${stRes.status})`);
        }
        const st = await stRes.json();
        const prog =
          typeof st.progress === 'number'
            ? st.progress
            : st.total_kf > 0
              ? Math.min(0.95, 0.1 + 0.85 * (st.done_kf / st.total_kf))
              : 0.2;
        if (st.message) emitProgress(prog, st.message);
        if (st.status === 'error') {
          throw new Error(st.error || 'Colab Video VTON error');
        }
        if (st.status === 'done') {
          engineUsed = st.engine || engineUsed;
          break;
        }
      }

      // 3. Download finished MP4
      emitProgress(0.97, 'Downloading zero-flicker MP4...');
      const vidRes = await fetch(`${apiBase}/tryon/video/result/${jobId}`);
      if (!vidRes.ok) {
        throw new Error(`Video download failed (HTTP ${vidRes.status})`);
      }
      const videoBlob = await vidRes.blob();
      const videoUrl = URL.createObjectURL(videoBlob);
      emitProgress(1.0, `Video Try-On Ready (${engineUsed})`);
      return {
        videoUrl,
        videoBlob,
        engineUsed,
        message: `Video Try-On ready (${engineUsed})`,
      };
    }

    // Fallback: older notebook without /tryon/video/start
    if (startRes.status === 404) {
      emitProgress(0.15, 'Running sync /tryon/video (re-run Cell 3 in Colab for Wan2.1-VACE async progress)...');
      const res = await fetch(`${apiBase}/tryon/video`, {
        method: 'POST',
        body: buildForm(),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(res.headers.get('X-VTON-Error') || errText || `HTTP ${res.status}`);
      }
      const videoBlob = await res.blob();
      const videoUrl = URL.createObjectURL(videoBlob);
      const engineUsed = res.headers.get('X-VTON-Engine') || `${engine}-${quality}`;
      emitProgress(1.0, `Video Try-On Ready (${engineUsed})`);
      return {
        videoUrl,
        videoBlob,
        engineUsed,
        message: `Video Try-On ready (${engineUsed})`,
      };
    }

    const errText = await startRes.text().catch(() => '');
    throw new Error(errText || `Colab error (HTTP ${startRes.status})`);
  }
}
