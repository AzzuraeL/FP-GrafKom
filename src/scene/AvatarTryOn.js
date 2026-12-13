import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getBatikTexture, getFabricBumpTexture } from '../batik/BatikTextures.js';
import { getFabricPbrMaps } from '../batik/BatikShirtBuilder.js';

const MODEL_URL = '/models/readyplayer.me.glb';

/**
 * Creates a realistic open-source 3D Human Avatar (ReadyPlayerMe rig) on a turntable
 * pedestal. All four cuts (Kemeja, Tunik, Kain Wrap, Full Set) are tailored directly
 * onto the rigged, skeletal-skinned top & bottom meshes via rest-pose Y shader masking
 * so there are zero floating cylinders, zero waist gaps, and zero pose clipping.
 */
export function createAvatarTryOnStage(scene, initialMotif, sharedInteractiveObjects = []) {
  const stageGroup = new THREE.Group();
  stageGroup.name = 'AvatarTryOnStage';

  // Pedestal
  const pedestalGroup = new THREE.Group();
  const baseDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.05, 0.14, 48),
    new THREE.MeshStandardMaterial({ color: 0x2f1b10, roughness: 0.45, metalness: 0.1 })
  );
  baseDisc.position.y = 0.07;
  baseDisc.receiveShadow = true;
  baseDisc.castShadow = true;
  pedestalGroup.add(baseDisc);

  const brassRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.96, 0.022, 12, 64),
    new THREE.MeshStandardMaterial({ color: 0xd4a64a, roughness: 0.28, metalness: 0.85 })
  );
  brassRing.rotation.x = Math.PI / 2;
  brassRing.position.y = 0.14;
  pedestalGroup.add(brassRing);

  const stageTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 0.92, 0.02, 48),
    new THREE.MeshStandardMaterial({ color: 0x191614, roughness: 0.3, metalness: 0.2 })
  );
  stageTop.position.y = 0.15;
  stageTop.receiveShadow = true;
  pedestalGroup.add(stageTop);
  stageGroup.add(pedestalGroup);

  // Turntable Root
  const turntable = new THREE.Group();
  turntable.position.y = 0.16;
  stageGroup.add(turntable);

  const avatarRoot = new THREE.Group();
  turntable.add(avatarRoot);

  // Interactive hit area on avatar
  const hitProxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 1.85, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = 0.94;
  hitProxy.userData.interactive = {
    type: 'avatar',
    label: 'Inspect 3D Batik Fit on Human Model',
    station: 'avatar',
  };
  turntable.add(hitProxy);
  sharedInteractiveObjects.push(hitProxy);

  // Shared shader uniforms across rigged top & bottom garments
  const clothUniforms = {
    uTime: { value: 0 },
    uEase: { value: 0.004 },
    // 0 = dark trousers (kemeja), 1 = mid-thigh batik tunik + dark trousers, 2 = full batik + sabuk waistband (kain / set)
    uBottomMode: { value: 0 },
  };

  function injectTopFitShader(mat, swayWeight = 0.7) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = clothUniforms.uTime;
      shader.uniforms.uEase = clothUniforms.uEase;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           uniform float uEase;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           transformed += normal * uEase;
           float swayMask = clamp((1.15 - transformed.y) * 0.85, 0.0, 1.0) * ${swayWeight.toFixed(2)};
           transformed.z += sin(uTime * 1.8 + transformed.x * 8.0 + transformed.y * 4.0) * 0.0025 * swayMask;`
        );
    };
  }

  /**
   * Tailors the rigged Wolf3D_Outfit_Bottom mesh (rest-pose Y in [0.08, 1.09]):
   *  - Mode 0 (kemeja): clean tailored dark charcoal trousers
   *  - Mode 1 (tunik): seamless Batik tunic extension down to mid-thigh (Y >= 0.56)
   *    with subtle ease inflation and piped gold hem border over dark trousers
   *  - Mode 2 (kain / set): full Batik bottom with fitted Javanese dark-gold sabuk
   *    waistband painted cleanly at Y in [0.97, 1.05] (0 mm air gap, bends with skeleton)
   */
  function injectTailoredBottomShader(mat) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uEase = clothUniforms.uEase;
      shader.uniforms.uBottomMode = clothUniforms.uBottomMode;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uEase;
           uniform float uBottomMode;
           varying float vRestY;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vRestY = position.y;
           float tunikRegion = step(0.5, uBottomMode) * step(uBottomMode, 1.5) * smoothstep(0.54, 0.60, position.y);
           float fullRegion = step(1.5, uBottomMode);
           float extraEase = tunikRegion * 0.008 + fullRegion * 0.004;
           transformed += normal * (uEase * 0.7 + extraEase);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uBottomMode;
           varying float vRestY;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           vec3 trouserCol = vec3(0.065, 0.068, 0.078);
           vec3 sabukDark = vec3(0.085, 0.052, 0.032);
           vec3 sabukGold = vec3(0.76, 0.62, 0.34);

           if (uBottomMode < 0.5) {
             // Kemeja: tailored dark formal trousers
             diffuseColor.rgb = trouserCol;
           } else if (uBottomMode < 1.5) {
             // Tunik: Batik down to mid-thigh (0.56) with tailored hem + dark trousers below
             float isTunik = smoothstep(0.555, 0.57, vRestY);
             float hemPipe = smoothstep(0.012, 0.002, abs(vRestY - 0.568));
             float hemShadow = smoothstep(0.558, 0.515, vRestY) * (1.0 - isTunik);
             vec3 lowerCol = trouserCol * mix(0.62, 1.0, hemShadow);
             vec3 upperCol = mix(diffuseColor.rgb, sabukGold * 0.85, hemPipe * 0.65);
             diffuseColor.rgb = mix(lowerCol, upperCol, isTunik);
           } else {
             // Kain Wrap / Full Set: full Batik with fitted Javanese sabuk waistband at waist
             float inSabuk = smoothstep(0.955, 0.965, vRestY) * (1.0 - smoothstep(1.035, 1.045, vRestY));
             float goldEdge = smoothstep(0.009, 0.002, abs(vRestY - 0.962)) +
                              smoothstep(0.009, 0.002, abs(vRestY - 1.038));
             vec3 batikWithSabuk = mix(diffuseColor.rgb, sabukDark, inSabuk);
             batikWithSabuk = mix(batikWithSabuk, sabukGold, clamp(goldEdge, 0.0, 1.0) * 0.85);
             diffuseColor.rgb = batikWithSabuk;
           }`
        );
    };
  }

  // References populated when GLB loads
  let loadedModel = null;
  let topMesh = null;
  let bottomMesh = null;
  let skinMaterials = [];
  let topBatikMat = null;
  let topPlainWhiteMat = null;
  let bottomTailoredMat = null;

  const bones = {};
  const restQuats = {};
  const targetQuat = new THREE.Quaternion();
  const deltaQuat = new THREE.Quaternion();
  const tempEuler = new THREE.Euler();

  // State
  const state = {
    motif: initialMotif,
    cutId: 'kemeja',
    size: 'M',
    heightScale: 1.0,
    buildScale: 1.0,
    skinTone: '#d29d76',
    pose: 'idle',
    autoRotate: true,
  };

  function computeSkinTint(hex) {
    const base = new THREE.Color(hex);
    return new THREE.Color(
      Math.min(1, 0.56 + base.r * 0.56),
      Math.min(1, 0.52 + base.g * 0.56),
      Math.min(1, 0.5 + base.b * 0.54)
    );
  }

  function applySettings(partial = {}) {
    Object.assign(state, partial);

    avatarRoot.scale.set(state.buildScale, state.heightScale, state.buildScale);

    const easeMap = { S: 0.0, M: 0.004, L: 0.009, XL: 0.015 };
    clothUniforms.uEase.value = easeMap[state.size] ?? 0.004;

    const gltfTex = getBatikTexture(state.motif, 4.2, 4.2, false);
    const pbr = getFabricPbrMaps(state.motif);

    if (topBatikMat) {
      topBatikMat.color.setHex(0xeee8df);
      topBatikMat.map = gltfTex;
      topBatikMat.roughness = pbr.roughness;
      topBatikMat.metalness = pbr.metalness;
      topBatikMat.needsUpdate = true;
    }
    if (bottomTailoredMat) {
      bottomTailoredMat.color.setHex(0xeee8df);
      bottomTailoredMat.map = gltfTex;
      bottomTailoredMat.roughness = pbr.roughness;
      bottomTailoredMat.metalness = pbr.metalness;
      bottomTailoredMat.needsUpdate = true;
    }

    const tint = computeSkinTint(state.skinTone);
    for (const sm of skinMaterials) {
      sm.color.copy(tint);
    }

    const isKainOnly = state.cutId === 'kain';
    const isSet = state.cutId === 'set';
    const isTunik = state.cutId === 'tunik';

    if (topMesh && topBatikMat && topPlainWhiteMat) {
      topMesh.material = isKainOnly ? topPlainWhiteMat : topBatikMat;
    }

    if (isKainOnly || isSet) {
      clothUniforms.uBottomMode.value = 2;
    } else if (isTunik) {
      clothUniforms.uBottomMode.value = 1;
    } else {
      clothUniforms.uBottomMode.value = 0;
    }
  }

  // Load Open-Source ReadyPlayerMe Human Model
  const loader = new GLTFLoader();
  loader.load(
    MODEL_URL,
    (gltf) => {
      loadedModel = gltf.scene;
      loadedModel.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;

          const mat = obj.material;
          if (obj.name === 'Wolf3D_Outfit_Top') {
            topMesh = obj;
            topBatikMat = new THREE.MeshStandardMaterial({
              map: getBatikTexture(state.motif, 4.2, 4.2, false),
              normalMap: mat.normalMap || null,
              normalScale: new THREE.Vector2(1.1, 1.1),
              roughnessMap: mat.roughnessMap || null,
              bumpMap: getFabricBumpTexture(),
              bumpScale: 0.004,
              roughness: state.motif.roughness ?? 0.65,
              metalness: state.motif.metalness ?? 0.06,
            });
            injectTopFitShader(topBatikMat, 0.7);

            topPlainWhiteMat = new THREE.MeshStandardMaterial({
              color: 0xf2ece1,
              normalMap: mat.normalMap || null,
              roughnessMap: mat.roughnessMap || null,
              roughness: 0.75,
              metalness: 0.02,
            });
            injectTopFitShader(topPlainWhiteMat, 0.4);
          } else if (obj.name === 'Wolf3D_Outfit_Bottom') {
            bottomMesh = obj;
            bottomTailoredMat = new THREE.MeshStandardMaterial({
              map: getBatikTexture(state.motif, 4.2, 4.2, false),
              normalMap: mat.normalMap || null,
              normalScale: new THREE.Vector2(1.05, 1.05),
              roughnessMap: mat.roughnessMap || null,
              bumpMap: getFabricBumpTexture(),
              bumpScale: 0.004,
              roughness: state.motif.roughness ?? 0.72,
              metalness: state.motif.metalness ?? 0.05,
            });
            injectTailoredBottomShader(bottomTailoredMat);
            bottomMesh.material = bottomTailoredMat;
          } else if (obj.name === 'Wolf3D_Head' || obj.name === 'Wolf3D_Body') {
            if (mat && !skinMaterials.includes(mat)) {
              skinMaterials.push(mat);
            }
          }
        }

        if (obj.isBone) {
          bones[obj.name] = obj;
          restQuats[obj.name] = obj.quaternion.clone();
        }
      });

      avatarRoot.add(loadedModel);
      applySettings();
    },
    undefined,
    (err) => {
      console.error('Failed to load human GLB model:', err);
    }
  );

  scene.add(stageGroup);

  function poseBone(name, ex, ey, ez, lerpFactor) {
    const bone = bones[name];
    const rest = restQuats[name];
    if (!bone || !rest) return;
    tempEuler.set(ex, ey, ez, 'XYZ');
    deltaQuat.setFromEuler(tempEuler);
    targetQuat.copy(rest).multiply(deltaQuat);
    bone.quaternion.slerp(targetQuat, lerpFactor);
  }

  function update(elapsed, dt) {
    clothUniforms.uTime.value = elapsed;

    if (state.autoRotate) {
      turntable.rotation.y += dt * 0.45;
    }

    if (!loadedModel) return;
    const lerpAmt = Math.min(1, dt * 7.5);

    const breathe = Math.sin(elapsed * 1.6) * 0.015;
    let lArm = [0.16, 0, 0];
    let rArm = [0.16, 0, 0];
    let lFore = [0, 0, 0.12];
    let rFore = [0, 0, -0.12];
    let lLeg = [0, 0, 0];
    let rLeg = [0, 0, 0];
    let lKnee = [0, 0, 0];
    let rKnee = [0, 0, 0];
    let spine = [breathe, 0, 0];
    let head = [-breathe * 0.5, Math.sin(elapsed * 0.55) * 0.04, 0];

    if (state.pose === 'akimbo') {
      lArm = [-0.15, 0.1, -0.25];
      rArm = [-0.15, -0.1, 0.25];
      lFore = [0.15, 0.15, 0.92];
      rFore = [0.15, -0.15, -0.92];
      spine = [-0.03, 0.04, 0];
    } else if (state.pose === 'runway') {
      lArm = [0.18, 0, -0.12];
      rArm = [-0.08, -0.08, 0.22];
      lFore = [0, 0, 0.22];
      rFore = [0.12, -0.1, -0.82];
      lLeg = [-0.08, 0, 0.04];
      rLeg = [0.06, 0, -0.04];
      spine = [0, Math.sin(elapsed * 1.2) * 0.07, 0.02];
    } else if (state.pose === 'walk') {
      const s = Math.sin(elapsed * 3.1);
      lArm = [0.15, 0, -s * 0.28];
      rArm = [0.15, 0, -s * 0.28];
      lFore = [0, 0, 0.2 + Math.max(0, s) * 0.25];
      rFore = [0, 0, -0.2 - Math.max(0, -s) * 0.25];
      lLeg = [s * 0.26, 0, 0];
      rLeg = [-s * 0.26, 0, 0];
      lKnee = [-Math.max(0, -s) * 0.35, 0, 0];
      rKnee = [-Math.max(0, s) * 0.35, 0, 0];
      spine = [0.02, Math.cos(elapsed * 3.1) * 0.06, 0];
    }

    poseBone('LeftArm', lArm[0], lArm[1], lArm[2], lerpAmt);
    poseBone('RightArm', rArm[0], rArm[1], rArm[2], lerpAmt);
    poseBone('LeftForeArm', lFore[0], lFore[1], lFore[2], lerpAmt);
    poseBone('RightForeArm', rFore[0], rFore[1], rFore[2], lerpAmt);
    poseBone('LeftUpLeg', lLeg[0], lLeg[1], lLeg[2], lerpAmt);
    poseBone('RightUpLeg', rLeg[0], rLeg[1], rLeg[2], lerpAmt);
    poseBone('LeftLeg', lKnee[0], lKnee[1], lKnee[2], lerpAmt);
    poseBone('RightLeg', rKnee[0], rKnee[1], rKnee[2], lerpAmt);
    poseBone('Spine1', spine[0], spine[1], spine[2], lerpAmt);
    poseBone('Head', head[0], head[1], head[2], lerpAmt);
  }

  return {
    group: stageGroup,
    interactiveObjects: [hitProxy],
    state,
    applySettings,
    update,
    resetRotation: () => {
      turntable.rotation.y = 0;
    },
  };
}
