import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getBatikTexture } from './BatikTextures.js';

const texLoader = new THREE.TextureLoader();
const pbrMapsCache = {};
let baseShirtPromise = null;

function loadPbrTex(url, repeatX = 10, repeatY = 10) {
  const key = `${url}_${repeatX}_${repeatY}`;
  if (pbrMapsCache[key]) return pbrMapsCache[key];
  const t = texLoader.load(url);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  pbrMapsCache[key] = t;
  return t;
}

export function getFabricPbrMaps(motif) {
  const isSilk =
    motif.id === 'kawung' || motif.id === 'sekarjagad' || motif.id === 'truntum';
  if (isSilk) {
    return {
      normalMap: loadPbrTex('/textures/fabric/satin_nor.jpg', 9, 9),
      roughnessMap: loadPbrTex('/textures/fabric/satin_rough.jpg', 9, 9),
      roughness: 0.78,
      metalness: 0.02,
      normalScale: 0.5,
    };
  }
  return {
    normalMap: loadPbrTex('/textures/fabric/poplin_nor.jpg', 10, 10),
    roughnessMap: loadPbrTex('/textures/fabric/poplin_rough.jpg', 10, 10),
    roughness: 0.9,
    metalness: 0.0,
    normalScale: 0.55,
  };
}

export function loadBaseShirtAssets() {
  if (baseShirtPromise) return baseShirtPromise;
  baseShirtPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      '/models/shirt_baked.glb',
      (gltf) => {
        let baseMesh = null;
        gltf.scene.traverse((c) => {
          if (c.isMesh && !baseMesh) baseMesh = c;
        });
        if (!baseMesh) {
          reject(new Error('No mesh in shirt_baked.glb'));
          return;
        }
        resolve({
          geometry: baseMesh.geometry,
          origNormalMap: baseMesh.material?.normalMap || null,
          origAoMap: baseMesh.material?.aoMap || null,
        });
      },
      undefined,
      reject
    );
  });
  return baseShirtPromise;
}

/**
 * Builds a tailored 3D folded dress-shirt collar (kerah lipat kemeja)
 * with exact proportional UVs matching shirt_baked.glb's chest pattern scale.
 */
function createCollarGeometry() {
  const segs = 40;
  const positions = [];
  const uvs = [];
  const indices = [];

  const startTheta = -Math.PI * 0.91;
  const endTheta = Math.PI * 0.91;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const theta = startTheta + (endTheta - startTheta) * t;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta); // +1=back, -1=front

    const frontFactor = (1 - cosT) * 0.5;
    const baseY = 0.256 - frontFactor * 0.072;
    const baseRx = 0.084;
    const baseRz = 0.074;

    const x0 = sinT * baseRx;
    const z0 = -cosT * baseRz + 0.011;
    const y0 = baseY - 0.008;

    const standH = 0.038 - frontFactor * 0.01;
    const x1 = sinT * (baseRx + 0.004);
    const z1 = -cosT * (baseRz + 0.004) + 0.011;
    const y1 = baseY + standH;

    // Tapered collar leaf — crisp pointed front tips, smooth wrap around back
    const leafOut = 0.028 + Math.pow(frontFactor, 1.5) * 0.016;
    const x2 = sinT * (baseRx + leafOut);
    const z2 = -cosT * (baseRz + leafOut * 0.92) + 0.014;
    const y2 = y1 - (0.036 + Math.pow(frontFactor, 1.7) * 0.032);

    positions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    // Proportional UV span matching 3.0x repeat (~0.22m/tile) so motif isn't squashed
    const uCoord = t * 0.68;
    uvs.push(uCoord, 0.0, uCoord, 0.055, uCoord, 0.12);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    indices.push(a, a + 1, b, b, a + 1, b + 1);
    indices.push(a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds curved front button placket strip hugging shirt_baked.glb's chest centerline.
 */
function createPlacketGeometry() {
  const spinePts = [
    [0.186, 0.088],
    [0.135, 0.112],
    [0.067, 0.134],
    [-0.005, 0.139],
    [-0.085, 0.141],
    [-0.168, 0.143],
    [-0.25, 0.133],
    [-0.335, 0.123],
  ];

  const halfW = 0.013;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < spinePts.length; i++) {
    const [y, z] = spinePts[i];
    const v = (i / (spinePts.length - 1)) * 0.78;
    positions.push(-halfW, y, z + 0.003, halfW, y, z + 0.003);
    uvs.push(0.48, v, 0.52, v);
  }

  for (let i = 0; i < spinePts.length - 1; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

let sharedCollarGeo = null;
let sharedPlacketGeo = null;
let sharedButtonGeo = null;

export function createBatikFabricMaterial(motif, aoMap = null) {
  const pbr = getFabricPbrMaps(motif);
  let mapTex;
  if (motif.isFashionPhoto && motif.customCanvas) {
    mapTex = new THREE.CanvasTexture(motif.customCanvas);
    mapTex.flipY = false;
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.repeat.set(2.4, 2.4);
    mapTex.colorSpace = THREE.SRGBColorSpace;
  } else {
    mapTex = getBatikTexture(motif, 3.0, 3.0, false);
  }

  return new THREE.MeshStandardMaterial({
    color: 0xeae3d8,
    map: mapTex,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(pbr.normalScale, pbr.normalScale),
    roughnessMap: pbr.roughnessMap,
    aoMap: aoMap || null,
    aoMapIntensity: aoMap ? 1.0 : 0,
    roughness: pbr.roughness,
    metalness: pbr.metalness,
    envMapIntensity: 0.25,
    side: THREE.DoubleSide,
  });
}

/**
 * Creates a complete 3D Collared Batik Shirt (Baju Berkerah) group using shirt_baked.glb
 * + sculpted folded dress collar + front button placket + 6 buttons.
 */
export function buildCollaredBatikShirtGroup(baseAssets, motif) {
  if (!sharedCollarGeo) sharedCollarGeo = createCollarGeometry();
  if (!sharedPlacketGeo) sharedPlacketGeo = createPlacketGeometry();
  if (!sharedButtonGeo) sharedButtonGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.004, 14);

  const group = new THREE.Group();
  const fabricMat = createBatikFabricMaterial(motif, baseAssets.origAoMap);

  // Subtle solid matching Batik accent trim for collar & placket so it looks crisp & tailored
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(motif.palette?.primary || '#3b2416').lerp(
      new THREE.Color(motif.palette?.bg || '#241812'),
      0.35
    ),
    normalMap: fabricMat.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const bodyMesh = new THREE.Mesh(baseAssets.geometry, fabricMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const collarMesh = new THREE.Mesh(sharedCollarGeo, fabricMat);
  collarMesh.castShadow = true;
  collarMesh.receiveShadow = true;
  group.add(collarMesh);

  const placketMesh = new THREE.Mesh(sharedPlacketGeo, fabricMat);
  placketMesh.castShadow = true;
  group.add(placketMesh);

  const buttonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(motif.palette?.primary || '#3b2416').lerp(
      new THREE.Color(motif.palette?.accent || '#c9a763'),
      0.35
    ),
    roughness: 0.52,
    metalness: 0.15,
  });

  const btnPositions = [
    [0.145, 0.11],
    [0.068, 0.136],
    [-0.015, 0.142],
    [-0.1, 0.144],
    [-0.185, 0.144],
    [-0.27, 0.133],
  ];
  for (const [by, bz] of btnPositions) {
    const btn = new THREE.Mesh(sharedButtonGeo, buttonMat);
    btn.rotation.x = Math.PI / 2;
    btn.position.set(0, by, bz + 0.0045);
    group.add(btn);
  }

  return {
    group,
    fabricMat,
    trimMat,
    meshes: [bodyMesh, collarMesh, placketMesh],
  };
}
