import * as THREE from 'three';
import {
  FilesetResolver,
  ImageSegmenter,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import {
  getBatikCanvas,
  getFabricBumpTexture,
  renderFlatGarmentCanvas,
} from '../batik/BatikTextures.js';
import {
  buildCollaredBatikShirtGroup,
  createBatikFabricMaterial,
  loadBaseShirtAssets,
} from '../batik/BatikShirtBuilder.js';

const SEG_W = 256;
const SEG_H = 384;
const RENDER_W = 512;
const RENDER_H = 768;

/**
 * Offscreen Three.js 3D Collared Batik Shirt Overlay Renderer (Baju Berkerah):
 * Uses shirt_baked.glb + 3D folded collar + front button placket + chest pocket
 * + Poly Haven scanned fabric normal/roughness PBR maps + dynamic room light matching.
 */
class Shirt3DARRenderer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = RENDER_W;
    this.canvas.height = RENDER_H;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
    });
    this.renderer.setSize(RENDER_W, RENDER_H, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.75, -0.75, 0.1, 10);
    this.camera.position.set(0, 0, 4);
    this.camera.lookAt(0, 0, 0);

    // Calibrated lighting (dynamically scaled to webcam room brightness)
    this.hemi = new THREE.HemisphereLight(0xfff1dc, 0x261810, 0.68);
    this.scene.add(this.hemi);

    this.key = new THREE.DirectionalLight(0xfff5e4, 1.15);
    this.key.position.set(-1.3, 1.9, 2.8);
    this.scene.add(this.key);

    this.rim = new THREE.DirectionalLight(0xffd296, 0.42);
    this.rim.position.set(1.6, 0.4, -1.5);
    this.scene.add(this.rim);

    this.shirtRoot = new THREE.Group();
    this.scene.add(this.shirtRoot);

    this.baseAssets = null;
    this.shirtParts = null;
    this.appliedKey = '';
    this.prevCenterX = null;
    this.prevYaw = 0;
    this.swayX = 0;
    this.swayVelX = 0;
    this.swayYaw = 0;
    this.swayVelYaw = 0;
    this.clothUniforms = {
      uClothTime: { value: 0 },
      uClothSwayX: { value: 0 },
      uClothSwayYaw: { value: 0 },
    };

    loadBaseShirtAssets()
      .then((assets) => {
        this.baseAssets = assets;
        const placeholderMotif = { id: 'parang', roughness: 0.78, metalness: 0.04 };
        this.shirtParts = buildCollaredBatikShirtGroup(assets, placeholderMotif);
        this.attachClothShader(this.shirtParts.fabricMat);
        this.shirtRoot.add(this.shirtParts.group);
      })
      .catch((err) => console.warn('3D collared shirt load failed:', err));
  }

  attachClothShader(mat) {
    if (!mat) return;
    const u = this.clothUniforms;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uClothTime = u.uClothTime;
      shader.uniforms.uClothSwayX = u.uClothSwayX;
      shader.uniforms.uClothSwayYaw = u.uClothSwayYaw;
      shader.vertexShader =
        `uniform float uClothTime;\nuniform float uClothSwayX;\nuniform float uClothSwayYaw;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          // Hem-weighted spring-inertia & micro-ripple cloth deformation
          float hemWeight = smoothstep(0.18, -0.36, transformed.y);
          float ripple = sin(uClothTime * 4.2 + transformed.x * 11.0 + transformed.z * 7.0) * 0.008 * hemWeight;
          transformed.x += uClothSwayX * hemWeight * hemWeight + ripple;
          transformed.z += (uClothSwayYaw * transformed.x + cos(uClothTime * 3.4 + transformed.y * 9.0) * 0.006) * hemWeight;`
        );
    };
    mat.needsUpdate = true;
  }

  get ready() {
    return Boolean(this.baseAssets && this.shirtParts);
  }

  syncMaterial(motif) {
    if (!this.ready) return;
    const key = `${motif.id}_${motif.textureVersion || 0}`;
    if (this.appliedKey === key) return;
    this.appliedKey = key;

    const newMat = createBatikFabricMaterial(motif, this.baseAssets.origAoMap);
    this.attachClothShader(newMat);
    for (const m of this.shirtParts.meshes) {
      m.material = newMat;
    }
    this.shirtParts.fabricMat?.dispose?.();
    this.shirtParts.fabricMat = newMat;
  }

  render({ pose, torsoYaw, motif, cutId, elapsed, roomGain = 1.0 }) {
    if (!this.ready) return false;
    this.syncMaterial(motif);

    // Match webcam room brightness naturally so whites never blow out
    this.hemi.intensity = 0.68 * roomGain;
    this.key.intensity = 1.15 * roomGain;
    this.rim.intensity = 0.42 * roomGain;

    const ls = pose.lShoulder;
    const rs = pose.rShoulder;
    const lh = pose.lHip;
    const rh = pose.rHip;

    const sMidX = ((ls.x + rs.x) * 0.5) / RENDER_W;
    const sMidY = ((ls.y + rs.y) * 0.5) / RENDER_H;
    const hMidX = ((lh.x + rh.x) * 0.5) / RENDER_W;
    const hMidY = ((lh.y + rh.y) * 0.5) / RENDER_H;

    const shoulderDistW = Math.hypot((ls.x - rs.x) / RENDER_W, ((ls.y - rs.y) / RENDER_H) * 1.5);
    const torsoHW = Math.hypot(hMidX - sMidX, (hMidY - sMidY) * 1.5);

    const sx = Math.max(0.45, shoulderDistW / 0.33);
    const sy = Math.max(0.45, torsoHW / 0.46) * (cutId === 'tunik' ? 1.2 : 1.04);

    // Align collar cleanly below chin/neck base (never over mouth/chin)
    const centerX = ((sMidX * 0.65 + hMidX * 0.35) - 0.5) * 1.0;
    const centerY = (0.5 - (sMidY * 0.55 + hMidY * 0.45)) * 1.5 - 0.015 * sy;

    let tilt = Math.atan2((ls.y - rs.y) * 1.5, ls.x - rs.x);
    if (Math.abs(tilt) > Math.PI / 2) tilt += Math.PI;

    // Spring-damper cloth inertia driven by live horizontal & yaw velocity
    if (this.prevCenterX !== null) {
      const dx = THREE.MathUtils.clamp(centerX - this.prevCenterX, -0.08, 0.08);
      const dyaw = THREE.MathUtils.clamp(torsoYaw - this.prevYaw, -0.2, 0.2);
      this.swayVelX += -dx * 2.4;
      this.swayVelYaw += -dyaw * 1.6;
    }
    this.prevCenterX = centerX;
    this.prevYaw = torsoYaw;

    this.swayVelX = (this.swayVelX - this.swayX * 0.22) * 0.82;
    this.swayX = THREE.MathUtils.clamp(this.swayX + this.swayVelX, -0.14, 0.14);
    this.swayVelYaw = (this.swayVelYaw - this.swayYaw * 0.22) * 0.82;
    this.swayYaw = THREE.MathUtils.clamp(this.swayYaw + this.swayVelYaw, -0.25, 0.25);

    this.clothUniforms.uClothTime.value = elapsed;
    this.clothUniforms.uClothSwayX.value = this.swayX;
    this.clothUniforms.uClothSwayYaw.value = this.swayYaw;

    this.shirtRoot.position.set(centerX, centerY, 0);
    this.shirtRoot.scale.set(sx, sy, sx * 1.06);
    this.shirtRoot.rotation.set(
      0.05 + Math.sin(elapsed * 1.8) * 0.012,
      -torsoYaw * 1.15,
      -tilt
    );

    this.renderer.render(this.scene, this.camera);
    return true;
  }
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uVideoTex;
uniform sampler2D uMaskTex;
uniform sampler2D uBatikTex;
uniform sampler2D uGarmentTex;
uniform sampler2D uBumpTex;

uniform vec2 uLShoulder;
uniform vec2 uRShoulder;
uniform vec2 uLElbow;
uniform vec2 uRElbow;
uniform vec2 uLHip;
uniform vec2 uRHip;
uniform float uTorsoYaw;
uniform float uPatternScale;
uniform float uTime;
uniform float uIsFashionPhoto;
uniform float uIsKain;

float segmentDist(vec2 p, vec2 a, vec2 b, out float along, out float across) {
  vec2 ab = b - a;
  float len = max(length(ab), 0.001);
  vec2 dir = ab / len;
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 ap = p - a;
  along = clamp(dot(ap, dir) / len, 0.0, 1.0);
  across = dot(ap, perp);
  vec2 proj = a + dir * (along * len);
  return length(p - proj);
}

void main() {
  vec3 vidCol = texture(uVideoTex, vUv).rgb;
  vec4 maskSample = texture(uMaskTex, vUv);
  float clothesMask = maskSample.r;
  float fgSkinHair = maskSample.g;

  if (clothesMask < 0.02 && uIsFashionPhoto < 0.5) {
    outColor = vec4(vidCol, 1.0);
    return;
  }

  float aspect = ${RENDER_W}.0 / ${RENDER_H}.0;
  vec2 aspectVec = vec2(aspect, 1.0);

  vec2 sMid = 0.5 * (uLShoulder + uRShoulder);
  vec2 hMid = 0.5 * (uLHip + uRHip);

  vec2 torsoVec = (hMid - sMid) * aspectVec;
  float torsoH = max(length(torsoVec), 0.14);
  vec2 torsoDown = torsoVec / torsoH;
  vec2 torsoRight = vec2(-torsoDown.y, torsoDown.x);

  vec2 sSpan = (uLShoulder - uRShoulder) * aspectVec;
  if (dot(torsoRight, sSpan) < 0.0) {
    torsoRight = -torsoRight;
  }
  float shoulderHalfW = max(length(sSpan) * 0.62, 0.09);
  float hipHalfW = max(length((uLHip - uRHip) * aspectVec) * 0.62, shoulderHalfW * 0.84);

  vec2 pAspect = (vUv - sMid) * aspectVec;
  float px = dot(pAspect, torsoRight);
  float py = dot(pAspect, torsoDown);
  float ny = py / torsoH;

  float chestBoost = exp(-pow((ny - 0.25) / 0.25, 2.0)) * 0.08 * shoulderHalfW;
  float halfW = mix(shoulderHalfW, hipHalfW, clamp(ny, 0.0, 1.1)) + chestBoost;
  float nx = px / max(halfW, 0.05);

  float nxClamped = clamp(nx, -0.96, 0.96);
  float cylU = asin(nxClamped) / 3.14159265 + 0.5 + uTorsoYaw * 0.22;
  float cylV = ny + 0.032 * (1.0 - nxClamped * nxClamped);

  float lAlong, lAcross, rAlong, rAcross;
  float dLeft = segmentDist(vUv * aspectVec, uLShoulder * aspectVec, uLElbow * aspectVec, lAlong, lAcross);
  float dRight = segmentDist(vUv * aspectVec, uRShoulder * aspectVec, uRElbow * aspectVec, rAlong, rAcross);

  float armRadius = max(shoulderHalfW * 0.32, 0.045);
  float sleeveWeightL = smoothstep(armRadius * 1.45, armRadius * 0.55, dLeft) * smoothstep(0.75, 1.05, abs(nx));
  float sleeveWeightR = smoothstep(armRadius * 1.45, armRadius * 0.55, dRight) * smoothstep(0.75, 1.05, abs(nx));

  vec2 uvPattern = vec2(cylU, cylV);
  if (sleeveWeightL > 0.01 && dLeft <= dRight) {
    float armCyl = asin(clamp(lAcross / armRadius, -0.92, 0.92)) / 3.14159 + 0.5;
    vec2 sleeveUv = vec2(armCyl * 0.55 + 0.2, lAlong * 0.65);
    uvPattern = mix(uvPattern, sleeveUv, sleeveWeightL);
  } else if (sleeveWeightR > 0.01) {
    float armCyl = asin(clamp(rAcross / armRadius, -0.92, 0.92)) / 3.14159 + 0.5;
    vec2 sleeveUv = vec2(armCyl * 0.55 + 0.2, rAlong * 0.65);
    uvPattern = mix(uvPattern, sleeveUv, sleeveWeightR);
  }

  vec2 bumpSample = texture(uBumpTex, uvPattern * 3.5).rg - 0.5;
  float microWave = sin(uTime * 2.0 + uvPattern.x * 12.0 + uvPattern.y * 8.0) * 0.004;
  vec2 finalTileUv = (uvPattern + bumpSample * 0.012 + vec2(microWave, 0.0)) * uPatternScale;

  vec3 fabricColor;
  float finalAlpha = clothesMask;

  if (uIsFashionPhoto > 0.5) {
    vec2 gUv = vec2(cylU * 0.92 + 0.04, clamp((ny + 0.14) / 1.18, 0.0, 1.0));
    vec4 gSample = texture(uGarmentTex, gUv);
    fabricColor = gSample.rgb;
    float inBox = step(0.0, gUv.x) * step(gUv.x, 1.0) * step(0.0, gUv.y) * step(gUv.y, 1.0);
    finalAlpha = gSample.a * inBox * (1.0 - fgSkinHair * 0.92);
  } else {
    fabricColor = texture(uBatikTex, finalTileUv).rgb;
    // Subtle natural fabric albedo range (real dyed cloth isn't 100% pure #000/#fff)
    fabricColor = mix(vec3(0.045, 0.04, 0.038), vec3(0.92, 0.9, 0.87), fabricColor);

    if (uIsKain < 0.5 && ny > 0.02 && ny < 0.98) {
      // Tailored collar lapel V-shadow near neckline (ny ~ 0.0..0.18)
      float vLine = abs(abs(nx) - max(0.02, (0.2 - ny) * 1.15));
      float collarEdge = smoothstep(0.045, 0.01, vLine) * step(ny, 0.2);
      fabricColor *= mix(1.0, 0.72, collarEdge * 0.75);

      // Center button placket & warm brass/tortoise buttons
      float placketMask = smoothstep(0.042, 0.014, abs(nx)) * step(0.14, ny);
      fabricColor *= mix(1.0, 0.82, placketMask * 0.6);
      float btnGrid = fract(ny * 6.2) - 0.5;
      float btnDist = length(vec2(nx * 2.7, btnGrid * 0.65));
      float btnMask = smoothstep(0.055, 0.03, btnDist) * step(0.15, ny);
      fabricColor = mix(fabricColor, vec3(0.84, 0.71, 0.45), btnMask * 0.88);
    }
    finalAlpha = clothesMask * (1.0 - fgSkinHair * 0.92);
  }

  // 3D Cylindrical Normal + Side-Torso Ambient Occlusion + Multi-Scale Fold Shading
  float nz = sqrt(max(0.08, 1.0 - nxClamped * nxClamped * 0.75));
  vec3 N = normalize(vec3(nxClamped * 0.85 + bumpSample.x * 0.3, 0.08 + bumpSample.y * 0.3, nz));
  vec3 L = normalize(vec3(-0.32, -0.4, 0.86));
  float sideAO = mix(1.0, 0.68, smoothstep(0.45, 1.0, abs(nxClamped)));
  float diff = clamp((dot(N, L) * 0.7 + 0.38) * sideAO, 0.35, 1.06);

  // Two-scale high-pass real shirt wrinkle preservation from webcam feed
  float vidLuma = dot(vidCol, vec3(0.299, 0.587, 0.114));
  float fineAvg = (
    dot(texture(uVideoTex, vUv + vec2(0.016, 0.0)).rgb, vec3(0.299, 0.587, 0.114)) +
    dot(texture(uVideoTex, vUv - vec2(0.016, 0.0)).rgb, vec3(0.299, 0.587, 0.114)) +
    dot(texture(uVideoTex, vUv + vec2(0.0, 0.016)).rgb, vec3(0.299, 0.587, 0.114)) +
    dot(texture(uVideoTex, vUv - vec2(0.0, 0.016)).rgb, vec3(0.299, 0.587, 0.114))
  ) * 0.25;
  float broadAvg = (
    dot(texture(uVideoTex, vUv + vec2(0.055, 0.0)).rgb, vec3(0.299, 0.587, 0.114)) +
    dot(texture(uVideoTex, vUv - vec2(0.055, 0.0)).rgb, vec3(0.299, 0.587, 0.114)) +
    dot(texture(uVideoTex, vUv + vec2(0.0, 0.055)).rgb, vec3(0.299, 0.587, 0.114)) +
    dot(texture(uVideoTex, vUv - vec2(0.0, 0.055)).rgb, vec3(0.299, 0.587, 0.114))
  ) * 0.25;
  float fineFold = clamp(vidLuma / max(0.06, fineAvg), 0.72, 1.24);
  float broadFold = clamp(vidLuma / max(0.06, broadAvg), 0.65, 1.28);
  float foldDetail = mix(fineFold, broadFold, 0.58);

  // Subtle room brightness adaptation so cloth matches user's room lighting
  float roomBright = clamp(broadAvg * 1.45, 0.62, 1.08);
  vec3 shadedFabric = clamp(fabricColor * diff * foldDetail * roomBright, 0.0, 1.0);
  vec3 finalRgb = mix(vidCol, shadedFabric, clamp(finalAlpha * 0.96, 0.0, 1.0));
  outColor = vec4(finalRgb, 1.0);
}`;

class ClothUVRenderer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = RENDER_W;
    this.canvas.height = RENDER_H;
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: true });
    this.gl = gl;
    this.ready = false;
    if (!gl) return;

    const vs = this.compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    this.prog = prog;
    gl.useProgram(prog);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.videoTex = this.makeTex(gl.CLAMP_TO_EDGE);
    this.maskTex = this.makeTex(gl.CLAMP_TO_EDGE);
    this.batikTex = this.makeTex(gl.REPEAT);
    this.garmentTex = this.makeTex(gl.CLAMP_TO_EDGE);
    this.bumpTex = this.makeTex(gl.REPEAT);

    const bumpCanvas = getFabricBumpTexture().image;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.bumpTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bumpCanvas);

    ['uVideoTex', 'uMaskTex', 'uBatikTex', 'uGarmentTex', 'uBumpTex'].forEach((u, idx) => {
      gl.uniform1i(gl.getUniformLocation(prog, u), idx);
    });

    this.uLoc = {
      lShoulder: gl.getUniformLocation(prog, 'uLShoulder'),
      rShoulder: gl.getUniformLocation(prog, 'uRShoulder'),
      lElbow: gl.getUniformLocation(prog, 'uLElbow'),
      rElbow: gl.getUniformLocation(prog, 'uRElbow'),
      lHip: gl.getUniformLocation(prog, 'uLHip'),
      rHip: gl.getUniformLocation(prog, 'uRHip'),
      torsoYaw: gl.getUniformLocation(prog, 'uTorsoYaw'),
      patternScale: gl.getUniformLocation(prog, 'uPatternScale'),
      time: gl.getUniformLocation(prog, 'uTime'),
      isFashionPhoto: gl.getUniformLocation(prog, 'uIsFashionPhoto'),
      isKain: gl.getUniformLocation(prog, 'uIsKain'),
    };

    this.uploadedMotifKey = '';
    this.uploadedGarmentKey = '';
    this.ready = true;
  }

  compile(type, src) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }

  makeTex(wrapMode) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  render({ videoCanvas, maskCanvas, motif, garmentCanvas, cutId, pose, torsoYaw, elapsed }) {
    if (!this.ready) return false;
    const gl = this.gl;
    gl.viewport(0, 0, RENDER_W, RENDER_H);
    gl.useProgram(this.prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, videoCanvas);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);

    const mKey = `${motif.id}_${motif.textureVersion || 0}`;
    if (this.uploadedMotifKey !== mKey) {
      this.uploadedMotifKey = mKey;
      const batikCanvas = getBatikCanvas(motif);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.batikTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, batikCanvas);
    }

    const gKey = `${mKey}_${cutId}`;
    if (this.uploadedGarmentKey !== gKey && garmentCanvas) {
      this.uploadedGarmentKey = gKey;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.garmentTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, garmentCanvas);
    }

    gl.uniform2f(this.uLoc.lShoulder, pose.lShoulder.x / RENDER_W, pose.lShoulder.y / RENDER_H);
    gl.uniform2f(this.uLoc.rShoulder, pose.rShoulder.x / RENDER_W, pose.rShoulder.y / RENDER_H);
    gl.uniform2f(this.uLoc.lElbow, pose.lElbow.x / RENDER_W, pose.lElbow.y / RENDER_H);
    gl.uniform2f(this.uLoc.rElbow, pose.rElbow.x / RENDER_W, pose.rElbow.y / RENDER_H);
    gl.uniform2f(this.uLoc.lHip, pose.lHip.x / RENDER_W, pose.lHip.y / RENDER_H);
    gl.uniform2f(this.uLoc.rHip, pose.rHip.x / RENDER_W, pose.rHip.y / RENDER_H);
    gl.uniform1f(this.uLoc.torsoYaw, torsoYaw);
    gl.uniform1f(this.uLoc.patternScale, 1.55);
    gl.uniform1f(this.uLoc.time, elapsed);
    gl.uniform1f(this.uLoc.isFashionPhoto, motif.isFashionPhoto ? 1.0 : 0.0);
    gl.uniform1f(this.uLoc.isKain, cutId === 'kain' ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}

/**
 * Real-time Browser AR Virtual Try-On supporting:
 *  - 'mesh3d' (Default): Real 3D shirt_baked.glb overlay tracked to Pose + Skin/Head occlusion
 *  - 'mediapipe': WebGL2 Cylindrical UV Clothes-Mask Shader
 *  - 'dmvton-live': RTX 2050 DM-VTON neural live stream
 */
export class WebcamARTryOn {
  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;

    this.poseLandmarker = null;
    this.imageSegmenter = null;
    this.clothesClassIdx = 4;
    this.stream = null;
    this.isRunning = false;
    this.isInitializing = false;
    this.demoMode = false;
    this.lastVideoTime = -1;
    this.smoothedPose = null;
    this.torsoYaw = 0;

    this.garmentCanvas = null;
    this.garmentKey = '';
    this.onStatusChange = null;

    this.rawMirrorCanvas = document.createElement('canvas');
    this.rawMirrorCanvas.width = RENDER_W;
    this.rawMirrorCanvas.height = RENDER_H;
    this.rawMirrorCtx = this.rawMirrorCanvas.getContext('2d');

    this.feedCanvas = document.createElement('canvas');
    this.feedCanvas.width = SEG_W;
    this.feedCanvas.height = SEG_H;
    this.feedCtx = this.feedCanvas.getContext('2d', { willReadFrequently: true });

    // Packed RGBA mask texture: R = clothesMask, G = fgSkinHairMask
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = SEG_W;
    this.maskCanvas.height = SEG_H;
    this.maskCtx = this.maskCanvas.getContext('2d');
    this.maskImgData = this.maskCtx.createImageData(SEG_W, SEG_H);

    // Foreground occlusion canvas for 3D Mesh mode (head, neck, hair, hands in front of 3D shirt)
    this.fgOccCanvas = document.createElement('canvas');
    this.fgOccCanvas.width = SEG_W;
    this.fgOccCanvas.height = SEG_H;
    this.fgOccCtx = this.fgOccCanvas.getContext('2d');
    this.fgOccImgData = this.fgOccCtx.createImageData(SEG_W, SEG_H);

    this.fgLayerCanvas = document.createElement('canvas');
    this.fgLayerCanvas.width = SEG_W;
    this.fgLayerCanvas.height = SEG_H;
    this.fgLayerCtx = this.fgLayerCanvas.getContext('2d');

    this.shirt3D = new Shirt3DARRenderer();
    this.clothUV = new ClothUVRenderer();
    this.clothesCoverage = 0;
    this.roomGain = 0.95;

    this.liveMode = 'mediapipe'; // 'mediapipe' | 'mesh3d' | 'dmvton-live' | 'fluxrt-colab'
    this.liveInFlight = false;
    this.liveFrameBitmap = null;
    this.liveEngineLabel = '';
    this.liveFps = 0;
    this.lastLiveSuccessMs = 0;
    this.sentGarmentKeys = new Set();

    this.colabUrl = '';
    this.colabWs = null;
    this.colabWsState = 'disconnected';
    this.colabInFlight = false;
    this.colabFrameBitmap = null;
    this.colabSentGarmentKey = '';
    this.colabFps = 0;
    this.lastColabSuccessMs = 0;
  }

  setColabUrl(url) {
    const clean = (url || '').trim().replace(/\/+$/, '');
    if (clean === this.colabUrl) return;
    this.colabUrl = clean;
    this.colabSentGarmentKey = '';
    this.closeColabWs();
    if (clean && this.liveMode === 'fluxrt-colab' && this.isRunning) {
      this.ensureColabWs();
    }
  }

  closeColabWs() {
    this.colabInFlight = false;
    this.colabWsState = 'disconnected';
    if (this.colabWs) {
      try {
        this.colabWs.close();
      } catch {
        // ignore close errors
      }
      this.colabWs = null;
    }
  }

  ensureColabWs() {
    if (!this.colabUrl) {
      this.colabWsState = 'missing-url';
      return null;
    }
    if (
      this.colabWs &&
      (this.colabWs.readyState === WebSocket.OPEN ||
        this.colabWs.readyState === WebSocket.CONNECTING)
    ) {
      return this.colabWs;
    }

    const wsBase = this.colabUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const ws = new WebSocket(`${wsBase}/ws/live`);
    ws.binaryType = 'arraybuffer';
    this.colabWsState = 'connecting';
    this.colabWs = ws;

    ws.onopen = () => {
      if (this.colabWs !== ws) return;
      this.colabWsState = 'connected';
      this.colabSentGarmentKey = '';
      this.colabInFlight = false;
      this.setStatus('Colab LiveMirror (CatVTON + Flow) Connected!', 'ok');
    };

    ws.onmessage = async (evt) => {
      if (this.colabWs !== ws) return;
      try {
        const blob = new Blob([evt.data], { type: 'image/jpeg' });
        const bmp = await createImageBitmap(blob);
        if (this.colabFrameBitmap) this.colabFrameBitmap.close?.();
        this.colabFrameBitmap = bmp;
        const now = performance.now();
        if (this.lastColabSuccessMs > 0) {
          const inst = 1000 / Math.max(1, now - this.lastColabSuccessMs);
          this.colabFps = this.colabFps ? this.colabFps * 0.72 + inst * 0.28 : inst;
        }
        this.lastColabSuccessMs = now;
      } catch (err) {
        console.warn('Colab WS frame decode error:', err);
      } finally {
        this.colabInFlight = false;
      }
    };

    ws.onerror = () => {
      if (this.colabWs !== ws) return;
      this.colabWsState = 'error';
      this.colabInFlight = false;
    };

    ws.onclose = () => {
      if (this.colabWs !== ws) return;
      this.colabWsState = 'closed';
      this.colabInFlight = false;
      this.colabWs = null;
    };

    return ws;
  }

  pumpLiveColabFrame(motif, cutId) {
    if (!this.isRunning || this.liveMode !== 'fluxrt-colab') return;
    const ws = this.ensureColabWs();
    if (!ws || ws.readyState !== WebSocket.OPEN || this.colabInFlight) return;

    const gKey = `${motif.id}_${motif.textureVersion || 0}_${cutId}`;
    if (this.colabSentGarmentKey !== gKey && this.garmentCanvas) {
      this.colabSentGarmentKey = gKey;
      ws.send(
        JSON.stringify({
          motif_id: motif.id,
          cut_id: cutId,
          image_b64: this.garmentCanvas.toDataURL('image/png'),
        })
      );
    }

    const frameCanvas = this.captureCleanFrameCanvas(384, 512);
    if (!frameCanvas) return;

    this.colabInFlight = true;
    frameCanvas.toBlob(
      (blob) => {
        if (!blob || ws.readyState !== WebSocket.OPEN || this.liveMode !== 'fluxrt-colab') {
          this.colabInFlight = false;
          return;
        }
        ws.send(blob);
      },
      'image/jpeg',
      0.78
    );
  }

  setLiveMode(mode) {
    this.liveMode = mode;
    this.liveInFlight = false;
    if (mode !== 'dmvton-live' && this.liveFrameBitmap) {
      this.liveFrameBitmap.close?.();
      this.liveFrameBitmap = null;
    }
    if (mode !== 'fluxrt-colab') {
      this.closeColabWs();
      if (this.colabFrameBitmap) {
        this.colabFrameBitmap.close?.();
        this.colabFrameBitmap = null;
      }
    }
    if (this.isRunning) {
      const label =
        mode === 'fluxrt-colab'
          ? this.colabUrl
            ? 'Connecting Colab LiveMirror (CatVTON + Flow)...'
            : 'Paste Colab Tunnel URL to stream ~25 FPS'
          : mode === 'dmvton-live'
          ? 'Live DM-VTON Stream Active (RTX 2050)'
          : mode === 'mesh3d'
          ? '3D Cloth-Motion Shirt Mesh + Occlusion AR Active'
          : 'UV Clothes-Mask AR Active (30 FPS, Free)';
      this.setStatus(label, 'ok');
    }
  }

  setStatus(text, level = 'info') {
    if (this.onStatusChange) this.onStatusChange(text, level);
  }

  async initVisionModels() {
    if (this.poseLandmarker && this.imageSegmenter) return true;
    this.setStatus('Loading MediaPipe 3D Shirt & Pose AR...', 'loading');

    try {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );

      if (!this.imageSegmenter) {
        try {
          this.imageSegmenter = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/models/selfie_multiclass_256x256.tflite',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            outputConfidenceMasks: true,
            outputCategoryMask: false,
          });
          const labels = this.imageSegmenter.getLabels?.() || [];
          const idx = labels.indexOf('clothes');
          this.clothesClassIdx = idx >= 0 ? idx : 4;
        } catch {
          try {
            this.imageSegmenter = await ImageSegmenter.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: '/models/selfie_multiclass_256x256.tflite',
                delegate: 'CPU',
              },
              runningMode: 'VIDEO',
              outputConfidenceMasks: true,
              outputCategoryMask: false,
            });
          } catch (segCpuErr) {
            console.warn('ImageSegmenter unavailable:', segCpuErr);
          }
        }
      }

      if (!this.poseLandmarker) {
        try {
          this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.45,
            minPosePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        } catch {
          this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        }
      }
      return Boolean(this.imageSegmenter || this.poseLandmarker);
    } catch (err) {
      console.warn('MediaPipe vision init failed:', err);
      return false;
    }
  }

  async start() {
    if (this.isRunning || this.isInitializing) return;
    this.isInitializing = true;
    this.demoMode = false;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam API unavailable');
      }
      this.setStatus('Requesting webcam access...', 'loading');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();

      await this.initVisionModels();
      this.isRunning = true;
      this.isInitializing = false;
      this.setLiveMode(this.liveMode);
    } catch (err) {
      console.warn('Webcam error, falling back to Simulated AR Demo:', err);
      this.demoMode = true;
      this.isRunning = true;
      this.isInitializing = false;
      this.setStatus('Demo AR Mode (No webcam detected — simulated pose)', 'warn');
    }
  }

  stop() {
    this.isRunning = false;
    this.demoMode = false;
    this.smoothedPose = null;
    this.liveInFlight = false;
    this.closeColabWs();
    this.clothesCoverage = 0;
    if (this.liveFrameBitmap) {
      this.liveFrameBitmap.close?.();
      this.liveFrameBitmap = null;
    }
    if (this.colabFrameBitmap) {
      this.colabFrameBitmap.close?.();
      this.colabFrameBitmap = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
    this.setStatus('Smart Mirror Idle', 'info');
  }

  ensureGarmentTexture(motif, cutId) {
    const key = `${motif.id}_${motif.textureVersion || 0}_${cutId}`;
    if (key !== this.garmentKey || !this.garmentCanvas) {
      this.garmentKey = key;
      this.garmentCanvas = renderFlatGarmentCanvas(motif, cutId, 384, 512);
    }
  }

  captureCleanFrameCanvas(w = 512, h = 768) {
    if (this.demoMode || this.video.readyState < 2) return null;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');

    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    const scale = Math.max(w / vw, h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;

    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, dx, dy, dw, dh);
    return out;
  }

  async pumpLiveDmvtonFrame(motif, cutId) {
    if (!this.isRunning || this.liveMode !== 'dmvton-live' || this.liveInFlight) return;
    const frameCanvas = this.captureCleanFrameCanvas(192, 256);
    if (!frameCanvas) return;

    this.liveInFlight = true;
    try {
      const cacheKey = `${motif.id}_${motif.textureVersion || 0}_${cutId}`;
      const personBlob = await new Promise((r) => frameCanvas.toBlob(r, 'image/jpeg', 0.8));
      const form = new FormData();
      form.append('person_image', personBlob, 'frame.jpg');
      form.append('motif_id', motif.id);
      form.append('cut_id', cutId);

      if (!this.sentGarmentKeys.has(cacheKey)) {
        const garmentBlob = await new Promise((r) => this.garmentCanvas.toBlob(r, 'image/png'));
        form.append('garment_image', garmentBlob, 'garment.png');
      }

      let res = await fetch('/api/tryon/live', { method: 'POST', body: form });
      if (res.status === 409) {
        this.sentGarmentKeys.delete(cacheKey);
        const garmentBlob = await new Promise((r) => this.garmentCanvas.toBlob(r, 'image/png'));
        form.append('garment_image', garmentBlob, 'garment.png');
        res = await fetch('/api/tryon/live', { method: 'POST', body: form });
      }

      if (res.ok) {
        this.sentGarmentKeys.add(cacheKey);
        this.liveEngineLabel = res.headers.get('X-VTON-Engine') || 'dm-vton-live';
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        if (this.liveFrameBitmap) this.liveFrameBitmap.close?.();
        this.liveFrameBitmap = bmp;

        const now = performance.now();
        if (this.lastLiveSuccessMs > 0) {
          const instFps = 1000 / Math.max(1, now - this.lastLiveSuccessMs);
          this.liveFps = this.liveFps ? this.liveFps * 0.7 + instFps * 0.3 : instFps;
        }
        this.lastLiveSuccessMs = now;
      } else {
        this.liveEngineLabel = 'backend-offline';
      }
    } catch {
      this.liveEngineLabel = 'backend-offline';
    } finally {
      this.liveInFlight = false;
    }
  }

  updatePackedMasks(nowMs, cutId) {
    if (!this.imageSegmenter) return false;
    let updated = false;

    let hipRatioY = 1.0;
    if (this.smoothedPose?.lHip?.v > 0.45 && this.smoothedPose?.rHip?.v > 0.45) {
      hipRatioY = ((this.smoothedPose.lHip.y + this.smoothedPose.rHip.y) * 0.5) / RENDER_H;
    }
    let shoulderRatioY = 0.38;
    let shoulderMidNormX = 0.5;
    let shoulderHalfNormW = 0.22;
    if (this.smoothedPose?.lShoulder?.v > 0.45 && this.smoothedPose?.rShoulder?.v > 0.45) {
      shoulderRatioY =
        ((this.smoothedPose.lShoulder.y + this.smoothedPose.rShoulder.y) * 0.5) / RENDER_H;
      shoulderMidNormX =
        ((this.smoothedPose.lShoulder.x + this.smoothedPose.rShoulder.x) * 0.5) / RENDER_W;
      shoulderHalfNormW =
        Math.abs(this.smoothedPose.lShoulder.x - this.smoothedPose.rShoulder.x) / (2 * RENDER_W);
    }

    // Measure average webcam room brightness for natural 3D shirt lighting match
    const feedBytes = this.feedCtx.getImageData(0, 0, SEG_W, SEG_H).data;
    let lumaSum = 0;
    let lumaCount = 0;
    for (let k = 0; k < feedBytes.length; k += 64) {
      lumaSum +=
        (0.299 * feedBytes[k] + 0.587 * feedBytes[k + 1] + 0.114 * feedBytes[k + 2]) / 255;
      lumaCount++;
    }
    const avgLuma = lumaCount > 0 ? lumaSum / lumaCount : 0.55;
    this.roomGain = this.roomGain * 0.8 + Math.max(0.55, Math.min(1.12, avgLuma * 1.55)) * 0.2;

    this.imageSegmenter.segmentForVideo(this.feedCanvas, nowMs, (result) => {
      const masks = result?.confidenceMasks;
      if (!masks || masks.length === 0) return;
      const clothesMask = masks[Math.min(this.clothesClassIdx, masks.length - 1)];
      if (!clothesMask) return;

      const conf = clothesMask.getAsFloat32Array();
      const hairConf = masks[1]?.getAsFloat32Array();
      const bodySkinConf = masks[2]?.getAsFloat32Array();
      const faceSkinConf = masks[3]?.getAsFloat32Array();
      const data = this.maskImgData.data;
      const occData = this.fgOccImgData.data;
      let activePixels = 0;

      for (let y = 0; y < SEG_H; y++) {
        const yNorm = y / SEG_H;
        let cutGain = 1.0;
        if (cutId === 'kain' && hipRatioY < 0.92) {
          cutGain = yNorm >= hipRatioY - 0.06 ? 1.0 : 0.0;
        } else if ((cutId === 'kemeja' || cutId === 'tunik') && hipRatioY < 0.85) {
          cutGain = yNorm <= hipRatioY + 0.09 ? 1.0 : 0.0;
        }

        // Smooth vertical neck feather above 3D collar line (no hard chin cutoff!)
        const neckEnd = shoulderRatioY - 0.01;
        const neckStart = shoulderRatioY - 0.085;
        let neckWeight = 1.0;
        if (yNorm > neckStart) {
          neckWeight = 1.0 - Math.min(1, (yNorm - neckStart) / Math.max(0.02, neckEnd - neckStart));
        }
        // Forearms & hands lower down on torso/waist
        const lowerArmWeight = yNorm > shoulderRatioY + 0.24 ? Math.min(1, (yNorm - (shoulderRatioY + 0.24)) / 0.08) : 0.0;

        const rowOffset = y * SEG_W;
        for (let x = 0; x < SEG_W; x++) {
          const xNorm = x / SEG_W;
          const i = rowOffset + x;
          const p = conf[i] * cutGain;
          let r = 0;
          if (p > 0.2) {
            const t = Math.min(1, (p - 0.2) / 0.42);
            r = Math.round(t * t * (3 - 2 * t) * 255);
            if (r > 60) activePixels++;
          }

          const fgP = Math.max(
            hairConf ? hairConf[i] : 0,
            bodySkinConf ? bodySkinConf[i] : 0,
            faceSkinConf ? faceSkinConf[i] : 0
          );
          let g = 0;
          if (fgP > 0.34) {
            const ft = Math.min(1, (fgP - 0.34) / 0.34);
            g = Math.round(ft * ft * (3 - 2 * ft) * 255);
          }

          const sideArmWeight =
            Math.abs(xNorm - shoulderMidNormX) > shoulderHalfNormW * 0.9 ? 1.0 : 0.0;
          const bodySkinWeight = Math.max(neckWeight, lowerArmWeight, sideArmWeight);

          const occP = Math.max(
            hairConf ? hairConf[i] : 0,
            faceSkinConf ? faceSkinConf[i] : 0,
            bodySkinConf ? bodySkinConf[i] * bodySkinWeight : 0
          );
          let occA = 0;
          if (occP > 0.35) {
            const ot = Math.min(1, (occP - 0.35) / 0.3);
            occA = Math.round(ot * ot * (3 - 2 * ot) * 255);
          }

          const px = i * 4;
          data[px] = r;
          data[px + 1] = g;
          data[px + 2] = 0;
          data[px + 3] = 255;

          occData[px] = 255;
          occData[px + 1] = 255;
          occData[px + 2] = 255;
          occData[px + 3] = occA;
        }
      }

      this.maskCtx.putImageData(this.maskImgData, 0, 0);
      this.fgOccCtx.putImageData(this.fgOccImgData, 0, 0);
      this.clothesCoverage = activePixels / (SEG_W * SEG_H);
      updated = true;
    });

    return updated;
  }

  getResolvedPose(w, h) {
    const p = this.smoothedPose;
    if (!p || p.lShoulder.v < 0.45 || p.rShoulder.v < 0.45) {
      return {
        lShoulder: { x: w * 0.67, y: h * 0.34 },
        rShoulder: { x: w * 0.33, y: h * 0.34 },
        lElbow: { x: w * 0.78, y: h * 0.54 },
        rElbow: { x: w * 0.22, y: h * 0.54 },
        lHip: { x: w * 0.62, y: h * 0.72 },
        rHip: { x: w * 0.38, y: h * 0.72 },
      };
    }

    const ls = p.lShoulder;
    const rs = p.rShoulder;
    const sDist = Math.max(80, Math.hypot(ls.x - rs.x, ls.y - rs.y));
    const sMidX = (ls.x + rs.x) * 0.5;
    const sMidY = (ls.y + rs.y) * 0.5;

    let ang = Math.atan2(ls.y - rs.y, ls.x - rs.x);
    if (Math.abs(ang) > Math.PI / 2) ang += Math.PI;
    const downX = -Math.sin(ang);
    const downY = Math.cos(ang);
    const synthH = sDist * 1.42;

    const lHip =
      p.lHip?.v > 0.45
        ? p.lHip
        : { x: sMidX + (ls.x - sMidX) * 0.86 + downX * synthH, y: sMidY + downY * synthH };
    const rHip =
      p.rHip?.v > 0.45
        ? p.rHip
        : { x: sMidX + (rs.x - sMidX) * 0.86 + downX * synthH, y: sMidY + downY * synthH };

    const lElbow =
      p.lElbow?.v > 0.4
        ? p.lElbow
        : { x: ls.x + sDist * 0.2, y: ls.y + sDist * 0.65 };
    const rElbow =
      p.rElbow?.v > 0.4
        ? p.rElbow
        : { x: rs.x - sDist * 0.2, y: rs.y + sDist * 0.65 };

    return { lShoulder: ls, rShoulder: rs, lElbow, rElbow, lHip, rHip };
  }

  renderFrame(ctx, w, h, motif, cutId, elapsed) {
    this.ensureGarmentTexture(motif, cutId);

    // 0. Live Colab Pro FluxRT WebSocket Stream (~20-40 FPS on A100 / L4)
    if (this.liveMode === 'fluxrt-colab' && !this.demoMode && this.video.readyState >= 2) {
      this.pumpLiveColabFrame(motif, cutId);
      if (this.colabFrameBitmap) {
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(this.colabFrameBitmap, 0, 0, w, h);
        this.drawMirrorBanner(
          ctx,
          w,
          `FLUXRT COLAB LIVE: ${motif.name}`,
          `Colab Pro Stream • ${this.colabFps.toFixed(1)} FPS`,
          true
        );
        ctx.restore();
        return;
      }
    }

    // 1. Live DM-VTON Stream mode (RTX 2050 neural cloth replacement + HD face/hair preservation)
    if (this.liveMode === 'dmvton-live' && !this.demoMode && this.video.readyState >= 2) {
      this.pumpLiveDmvtonFrame(motif, cutId);
      if (this.liveFrameBitmap) {
        const vw = this.video.videoWidth || 640;
        const vh = this.video.videoHeight || 480;
        const scale = Math.max(RENDER_W / vw, RENDER_H / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        const dx = (RENDER_W - dw) / 2;
        const dy = (RENDER_H - dh) / 2;

        this.rawMirrorCtx.save();
        this.rawMirrorCtx.clearRect(0, 0, RENDER_W, RENDER_H);
        this.rawMirrorCtx.translate(RENDER_W, 0);
        this.rawMirrorCtx.scale(-1, 1);
        this.rawMirrorCtx.drawImage(this.video, dx, dy, dw, dh);
        this.rawMirrorCtx.restore();

        if (this.video.currentTime !== this.lastVideoTime) {
          this.lastVideoTime = this.video.currentTime;
          this.feedCtx.clearRect(0, 0, SEG_W, SEG_H);
          this.feedCtx.drawImage(this.rawMirrorCanvas, 0, 0, RENDER_W, RENDER_H, 0, 0, SEG_W, SEG_H);
          this.updatePackedMasks(performance.now(), cutId);
        }

        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(this.liveFrameBitmap, 0, 0, w, h);
        if (this.imageSegmenter) {
          const fgCtx = this.fgLayerCtx;
          fgCtx.save();
          fgCtx.clearRect(0, 0, SEG_W, SEG_H);
          fgCtx.drawImage(this.fgOccCanvas, 0, 0);
          fgCtx.globalCompositeOperation = 'source-in';
          fgCtx.drawImage(this.feedCanvas, 0, 0);
          fgCtx.restore();
          ctx.drawImage(this.fgLayerCanvas, 0, 0, w, h);
        }
        this.drawMirrorBanner(
          ctx,
          w,
          `DM-VTON LIVE: ${motif.name}`,
          this.liveEngineLabel === 'dmvton-weights-missing'
            ? `Weights missing • ${this.liveFps.toFixed(1)} FPS`
            : this.liveEngineLabel === 'backend-offline'
            ? 'Start backend/server.py for DM-VTON Live'
            : `RTX 2050 Neural Stream + HD Face • ${this.liveFps.toFixed(1)} FPS`,
          this.liveEngineLabel === 'dm-vton-live'
        );
        ctx.restore();
        return;
      }
    }

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    if (!this.demoMode && this.video.readyState >= 2) {
      const vw = this.video.videoWidth || 640;
      const vh = this.video.videoHeight || 480;
      const scale = Math.max(RENDER_W / vw, RENDER_H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (RENDER_W - dw) / 2;
      const dy = (RENDER_H - dh) / 2;

      this.rawMirrorCtx.save();
      this.rawMirrorCtx.clearRect(0, 0, RENDER_W, RENDER_H);
      this.rawMirrorCtx.translate(RENDER_W, 0);
      this.rawMirrorCtx.scale(-1, 1);
      this.rawMirrorCtx.drawImage(this.video, dx, dy, dw, dh);
      this.rawMirrorCtx.restore();

      if (this.video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = this.video.currentTime;
        const nowMs = performance.now();

        this.feedCtx.clearRect(0, 0, SEG_W, SEG_H);
        this.feedCtx.drawImage(this.rawMirrorCanvas, 0, 0, RENDER_W, RENDER_H, 0, 0, SEG_W, SEG_H);

        if (this.poseLandmarker) {
          const result = this.poseLandmarker.detectForVideo(this.video, nowMs);
          if (result?.landmarks?.length > 0) {
            const lm = result.landmarks[0];
            const mapPt = (p) => ({
              x: RENDER_W - (dx + p.x * dw),
              y: dy + p.y * dh,
              v: p.visibility ?? 1,
            });
            this.updateSmoothedPose({
              lShoulder: mapPt(lm[11]),
              rShoulder: mapPt(lm[12]),
              lElbow: mapPt(lm[13]),
              rElbow: mapPt(lm[14]),
              lHip: mapPt(lm[23]),
              rHip: mapPt(lm[24]),
            });
            const rawYaw = (lm[11].z - lm[12].z) * 1.4;
            this.torsoYaw = this.torsoYaw * 0.7 + Math.max(-0.65, Math.min(0.65, rawYaw)) * 0.3;
          }
        }

        this.updatePackedMasks(nowMs, cutId);
      }

      const shouldersVisible =
        this.smoothedPose &&
        this.smoothedPose.lShoulder.v > 0.5 &&
        this.smoothedPose.rShoulder.v > 0.5 &&
        this.smoothedPose.lShoulder.y < RENDER_H * 0.9;

      const resolvedPose = this.getResolvedPose(RENDER_W, RENDER_H);

      // 2. Real 3D Shirt Mesh Overlay + Head/Neck/Hand Occlusion (Default Free 30 FPS)
      if (this.liveMode === 'mesh3d' && shouldersVisible && this.shirt3D.ready && cutId !== 'kain') {
        ctx.drawImage(this.rawMirrorCanvas, 0, 0, w, h);

        this.shirt3D.render({
          pose: resolvedPose,
          torsoYaw: this.torsoYaw,
          motif,
          cutId,
          elapsed,
          roomGain: this.roomGain,
        });

        ctx.drawImage(this.shirt3D.canvas, 0, 0, w, h);

        // Keep face, hair, neck & hands naturally in front of the 3D collared shirt
        if (this.imageSegmenter) {
          const fgCtx = this.fgLayerCtx;
          fgCtx.save();
          fgCtx.clearRect(0, 0, SEG_W, SEG_H);
          fgCtx.drawImage(this.fgOccCanvas, 0, 0);
          fgCtx.globalCompositeOperation = 'source-in';
          fgCtx.drawImage(this.feedCanvas, 0, 0);
          fgCtx.restore();
          ctx.drawImage(this.fgLayerCanvas, 0, 0, w, h);
        }

        this.drawMirrorBanner(
          ctx,
          w,
          `KEMEJA 3D FIT: ${motif.name}`,
          'Collared 3D Shirt + PBR Weave + Neck/Hand Occlusion',
          true
        );
      } else if (
        (this.imageSegmenter && this.clothesCoverage > 0.015) ||
        (motif.isFashionPhoto && shouldersVisible)
      ) {
        // 3. Fallback / UV Clothes-Mask Shader mode
        if (this.clothUV.ready) {
          this.clothUV.render({
            videoCanvas: this.rawMirrorCanvas,
            maskCanvas: this.maskCanvas,
            motif,
            garmentCanvas: this.garmentCanvas,
            cutId,
            pose: resolvedPose,
            torsoYaw: this.torsoYaw,
            elapsed,
          });
          ctx.drawImage(this.clothUV.canvas, 0, 0, w, h);
          this.drawMirrorBanner(
            ctx,
            w,
            `3D UV CLOTH FIT: ${motif.name}`,
            'Cylindrical UV + Sleeve Wrap + Fold Shading',
            true
          );
        }
      } else {
        ctx.drawImage(this.rawMirrorCanvas, 0, 0, w, h);
        this.drawMirrorBanner(
          ctx,
          w,
          `READY: ${motif.name}`,
          'Step back ~1m so shoulders & torso appear in the mirror',
          false
        );
      }
    } else {
      // Demo mirror with real 3D shirt_baked.glb when no physical webcam is attached
      this.drawSimulatedMirrorBackdrop(ctx, w, h, elapsed);
      const sway = Math.sin(elapsed * 1.4) * 8;
      const demoPose = {
        lShoulder: { x: RENDER_W * 0.65 + sway, y: RENDER_H * 0.34, v: 1 },
        rShoulder: { x: RENDER_W * 0.35 + sway, y: RENDER_H * 0.34, v: 1 },
        lElbow: { x: RENDER_W * 0.76 + sway, y: RENDER_H * 0.54, v: 1 },
        rElbow: { x: RENDER_W * 0.24 + sway, y: RENDER_H * 0.54, v: 1 },
        lHip: { x: RENDER_W * 0.61 + sway * 0.5, y: RENDER_H * 0.66, v: 1 },
        rHip: { x: RENDER_W * 0.39 + sway * 0.5, y: RENDER_H * 0.66, v: 1 },
      };
      if (this.shirt3D.ready && cutId !== 'kain') {
        this.shirt3D.render({
          pose: demoPose,
          torsoYaw: Math.sin(elapsed * 0.8) * 0.22,
          motif,
          cutId,
          elapsed,
        });
        ctx.drawImage(this.shirt3D.canvas, 0, 0, w, h);
      } else {
        this.drawAnchoredGarment(ctx, w, h, demoPose, motif, cutId);
      }
      this.drawMirrorBanner(
        ctx,
        w,
        `DEMO 3D FIT: ${motif.name}`,
        'No webcam detected — live 3D shirt model preview',
        false
      );
    }

    ctx.restore();
  }

  drawMirrorBanner(ctx, w, title, subtitle, isOk) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 11, 9, 0.72)';
    ctx.fillRect(14, 14, w - 28, 44);
    ctx.strokeStyle = 'rgba(212, 166, 74, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(14, 14, w - 28, 44);

    ctx.fillStyle = '#f4d58d';
    ctx.font = 'bold 14px Inter, sans-serif';
    ctx.fillText(title, 26, 35);
    ctx.fillStyle = isOk ? '#9fe2b4' : '#ffd18c';
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText(subtitle, 26, 50);
    ctx.restore();
  }

  updateSmoothedPose(raw) {
    if (!this.smoothedPose) {
      this.smoothedPose = raw;
      return;
    }
    const alpha = 0.35;
    for (const key of Object.keys(raw)) {
      if (!this.smoothedPose[key]) {
        this.smoothedPose[key] = raw[key];
      } else {
        this.smoothedPose[key].x =
          this.smoothedPose[key].x * (1 - alpha) + raw[key].x * alpha;
        this.smoothedPose[key].y =
          this.smoothedPose[key].y * (1 - alpha) + raw[key].y * alpha;
        this.smoothedPose[key].v = raw[key].v;
      }
    }
  }

  drawAnchoredGarment(ctx, w, h, pose, motif, cutId) {
    const ls = pose.lShoulder;
    const rs = pose.rShoulder;
    const lh = pose.lHip;
    const rh = pose.rHip;

    const shoulderMidX = (ls.x + rs.x) * 0.5;
    const shoulderMidY = (ls.y + rs.y) * 0.5;
    const hipMidX = (lh.x + rh.x) * 0.5;
    const hipMidY = (lh.y + rh.y) * 0.5;

    const shoulderDist = Math.hypot(ls.x - rs.x, ls.y - rs.y);
    const torsoH = Math.max(80, Math.hypot(hipMidX - shoulderMidX, hipMidY - shoulderMidY));

    const angle = Math.atan2(ls.y - rs.y, ls.x - rs.x);
    const normalizedAngle = Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle;

    ctx.save();
    ctx.globalAlpha = 0.92;

    if (cutId === 'kain') {
      const hipW = Math.max(shoulderDist * 0.9, Math.hypot(lh.x - rh.x, lh.y - rh.y) * 1.45);
      const skirtH = torsoH * 1.35;
      ctx.translate(hipMidX, hipMidY - skirtH * 0.12);
      ctx.rotate(normalizedAngle * 0.5);
      ctx.drawImage(this.garmentCanvas, -hipW * 0.72, 0, hipW * 1.44, skirtH);
    } else {
      const garmentW = Math.max(120, shoulderDist * 1.85);
      const garmentH = torsoH * (cutId === 'tunik' ? 1.55 : 1.38);

      ctx.translate(shoulderMidX, shoulderMidY - garmentH * 0.15);
      ctx.rotate(normalizedAngle);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 16;
      ctx.drawImage(this.garmentCanvas, -garmentW * 0.5, 0, garmentW, garmentH);
    }
    ctx.restore();
  }

  drawSimulatedMirrorBackdrop(ctx, w, h, elapsed) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1f1814');
    bg.addColorStop(1, '#0e0b09');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(212,166,74,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 70, w - 48, h - 94);

    const sway = Math.sin(elapsed * 1.4) * 8;
    ctx.fillStyle = '#3b2e26';
    ctx.beginPath();
    ctx.ellipse(w * 0.5 + sway, h * 0.21, 34, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w * 0.5 - 14 + sway, h * 0.25, 28, 34);
    ctx.beginPath();
    ctx.moveTo(w * 0.34 + sway, h * 0.33);
    ctx.lineTo(w * 0.66 + sway, h * 0.33);
    ctx.lineTo(w * 0.61 + sway * 0.5, h * 0.65);
    ctx.lineTo(w * 0.39 + sway * 0.5, h * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(w * 0.4 + sway * 0.4, h * 0.65, 34, 180);
    ctx.fillRect(w * 0.53 + sway * 0.4, h * 0.65, 34, 180);
  }
}
