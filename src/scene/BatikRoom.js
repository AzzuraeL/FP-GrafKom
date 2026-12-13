import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  createTeakFloorTexture,
  createRugTexture,
  getBatikTexture,
  getFabricBumpTexture,
} from '../batik/BatikTextures.js';
import {
  buildCollaredBatikShirtGroup,
  getFabricPbrMaps,
  loadBaseShirtAssets,
} from '../batik/BatikShirtBuilder.js';
import { BATIK_MOTIFS } from '../data/batikCatalog.js';

/**
 * Builds the Traditional-Modern Javanese Pendopo Batik Boutique with real
 * open-source / CC0 3D display garments, mannequins, furniture, and accessories.
 */
export function createBatikRoom(scene, sharedInteractiveObjects = []) {
  const roomGroup = new THREE.Group();
  roomGroup.name = 'BatikBoutiqueRoom';

  const interactiveObjects = sharedInteractiveObjects;
  const hangerMeshes = [];
  const colliders = [];
  const gltfLoader = new GLTFLoader();

  function addCollider(minX, maxX, minZ, maxZ) {
    colliders.push({ minX, maxX, minZ, maxZ });
  }

  function enableShadows(obj) {
    obj.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }

  function groundToY(obj, targetY = 0) {
    const box = new THREE.Box3().setFromObject(obj);
    if (isFinite(box.min.y)) {
      obj.position.y += targetY - box.min.y;
    }
  }

  // Shared materials
  const teakFloorTex = createTeakFloorTexture();
  const floorMat = new THREE.MeshStandardMaterial({
    map: teakFloorTex,
    roughness: 0.42,
    metalness: 0.08,
  });

  const darkTeakMat = new THREE.MeshStandardMaterial({
    color: 0x3b2214,
    roughness: 0.52,
    metalness: 0.08,
  });

  const warmTeakMat = new THREE.MeshStandardMaterial({
    color: 0x623b22,
    roughness: 0.5,
    metalness: 0.06,
  });

  const warmPlasterMat = new THREE.MeshStandardMaterial({
    color: 0xeae0cf,
    roughness: 0.88,
    metalness: 0.02,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a64a,
    roughness: 0.28,
    metalness: 0.85,
  });

  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x1a1817,
    roughness: 0.6,
    metalness: 0.4,
  });

  function makePlaqueMaterial(text, bg = '#24160e', fg = '#f4d58d', aspect = 2.67) {
    const h = 192;
    const w = Math.max(256, Math.round(h * aspect));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d4a64a';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Auto-fit font size so long titles like "PENDOPO BATIK ATELIER" never clip or stretch
    const maxTextW = w - 64;
    let fontSize = Math.round(h * 0.42);
    ctx.font = `bold ${fontSize}px Georgia, serif`;
    while (ctx.measureText(text).width > maxTextW && fontSize > 18) {
      fontSize -= 2;
      ctx.font = `bold ${fontSize}px Georgia, serif`;
    }
    ctx.fillText(text, w / 2, h / 2 + 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.45,
      metalness: 0.25,
    });
  }

  // 1. Floor & Javanese Rugs
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(13, 12), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  roomGroup.add(floor);

  const rugMat = new THREE.MeshStandardMaterial({
    map: createRugTexture(),
    roughness: 0.92,
    metalness: 0.02,
  });
  const mainRug = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.02, 4.6), rugMat);
  mainRug.position.set(0, 0.01, 0);
  mainRug.receiveShadow = true;
  roomGroup.add(mainRug);

  const runnerRug = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.018, 3.2), rugMat);
  runnerRug.position.set(0, 0.009, 3.8);
  runnerRug.receiveShadow = true;
  roomGroup.add(runnerRug);

  const loungeRug = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.018, 2.8), rugMat);
  loungeRug.position.set(4.5, 0.009, 1.5);
  loungeRug.receiveShadow = true;
  roomGroup.add(loungeRug);

  addCollider(-1.15, 1.15, -1.15, 1.15);

  // 2. Walls, Wainscoting & Entrance
  const roomW = 12.6;
  const roomD = 11.4;
  const roomH = 4.4;

  const wallConfigs = [
    { w: roomW, h: roomH, x: 0, y: roomH / 2, z: -roomD / 2, ry: 0 },
    { w: roomW, h: roomH, x: 0, y: roomH / 2, z: roomD / 2, ry: Math.PI },
    { w: roomD, h: roomH, x: -roomW / 2, y: roomH / 2, z: 0, ry: Math.PI / 2 },
    { w: roomD, h: roomH, x: roomW / 2, y: roomH / 2, z: 0, ry: -Math.PI / 2 },
  ];

  for (const wc of wallConfigs) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(wc.w, wc.h), warmPlasterMat);
    wall.position.set(wc.x, wc.y, wc.z);
    wall.rotation.y = wc.ry;
    wall.receiveShadow = true;
    roomGroup.add(wall);

    const wainscot = new THREE.Mesh(new THREE.BoxGeometry(wc.w, 1.05, 0.06), darkTeakMat);
    wainscot.position.set(wc.x, 0.525, wc.z);
    wainscot.rotation.y = wc.ry;
    wainscot.receiveShadow = true;
    roomGroup.add(wainscot);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(wc.w, 0.04, 0.08), brassMat);
    trim.position.set(wc.x, 1.06, wc.z);
    trim.rotation.y = wc.ry;
    roomGroup.add(trim);
  }

  const entranceFrame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.0, 0.12), darkTeakMat);
  entranceFrame.position.set(0, 1.5, roomD / 2 - 0.04);
  roomGroup.add(entranceFrame);

  const entranceGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.7),
    new THREE.MeshPhysicalMaterial({
      color: 0x16222c,
      roughness: 0.1,
      metalness: 0.1,
      transmission: 0.5,
      transparent: true,
      opacity: 0.55,
    })
  );
  entranceGlass.position.set(0, 1.5, roomD / 2 - 0.11);
  entranceGlass.rotation.y = Math.PI;
  roomGroup.add(entranceGlass);

  const welcomeSign = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 0.48, 0.06),
    makePlaqueMaterial('PENDOPO BATIK ATELIER', '#1e130c', '#f4d58d', 2.8 / 0.48)
  );
  welcomeSign.position.set(0, 3.35, roomD / 2 - 0.08);
  welcomeSign.rotation.y = Math.PI;
  roomGroup.add(welcomeSign);

  // 3. Ceiling, Pendopo Beams & 4 Soko Guru Pillars
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(roomW, roomD),
    new THREE.MeshStandardMaterial({ color: 0x26170f, roughness: 0.9 })
  );
  ceiling.position.set(0, roomH, 0);
  ceiling.rotation.x = Math.PI / 2;
  roomGroup.add(ceiling);

  for (let bz = -4.2; bz <= 4.2; bz += 2.1) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.22, 0.18), darkTeakMat);
    beam.position.set(0, roomH - 0.12, bz);
    beam.castShadow = true;
    roomGroup.add(beam);
  }
  for (let bx = -4.4; bx <= 4.4; bx += 4.4) {
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, roomD), darkTeakMat);
    crossBeam.position.set(bx, roomH - 0.15, 0);
    roomGroup.add(crossBeam);
  }

  const pillarCoords = [
    [-2.7, -2.7],
    [2.7, -2.7],
    [-2.7, 2.7],
    [2.7, 2.7],
  ];
  for (const [px, pz] of pillarCoords) {
    const pillarGroup = new THREE.Group();
    pillarGroup.position.set(px, 0, pz);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.42), matteBlackMat);
    plinth.position.y = 0.16;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    pillarGroup.add(plinth);

    const brassCollar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.36), brassMat);
    brassCollar.position.y = 0.35;
    pillarGroup.add(brassCollar);

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.26, roomH - 0.5, 0.26), darkTeakMat);
    shaft.position.y = 0.38 + (roomH - 0.5) / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pillarGroup.add(shaft);

    const topCollar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.38), brassMat);
    topCollar.position.y = roomH - 0.22;
    pillarGroup.add(topCollar);

    roomGroup.add(pillarGroup);
    addCollider(px - 0.32, px + 0.32, pz - 0.32, pz + 0.32);
  }

  // 4. Brass Pendant Lamps
  const lampPositions = [
    [0, 3.35, 0],
    [-3.9, 3.45, -0.8],
    [-3.9, 3.45, 2.2],
    [3.7, 3.45, -0.5],
    [0, 3.45, -3.5],
  ];
  for (const [lx, ly, lz] of lampPositions) {
    const lamp = new THREE.Group();
    lamp.position.set(lx, ly, lz);

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 8), matteBlackMat);
    cord.position.y = 0.5;
    lamp.add(cord);

    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.24, 12, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0xd4a64a,
        roughness: 0.3,
        metalness: 0.85,
        side: THREE.DoubleSide,
      })
    );
    lamp.add(shade);

    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe4b2 })
    );
    bulb.position.y = -0.05;
    lamp.add(bulb);

    roomGroup.add(lamp);
  }

  // 5. Back Wall Framed Batik Gallery (Clickable!)
  const galleryMotifs = [BATIK_MOTIFS[0], BATIK_MOTIFS[2], BATIK_MOTIFS[3]];
  galleryMotifs.forEach((motif, idx) => {
    const gx = (idx - 1) * 2.55;
    const gy = 2.25;
    const gz = -roomD / 2 + 0.08;

    const frameGroup = new THREE.Group();
    frameGroup.position.set(gx, gy, gz);

    const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 2.15, 0.08), darkTeakMat);
    outerFrame.castShadow = true;
    frameGroup.add(outerFrame);

    const brassInner = new THREE.Mesh(new THREE.BoxGeometry(1.54, 1.97, 0.09), brassMat);
    frameGroup.add(brassInner);

    const artMat = new THREE.MeshStandardMaterial({
      map: getBatikTexture(motif, 1.4, 1.8),
      bumpMap: getFabricBumpTexture(),
      bumpScale: 0.008,
      roughness: 0.72,
    });
    const artMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.86), artMat);
    artMesh.position.z = 0.055;
    artMesh.userData.interactive = {
      type: 'motif',
      motifId: motif.id,
      label: `Click / [E]: Equip "${motif.name}" (${motif.origin})`,
      station: 'gallery',
    };
    interactiveObjects.push(artMesh);
    frameGroup.add(artMesh);

    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.24, 0.03),
      makePlaqueMaterial(motif.name.split(' ')[0].toUpperCase(), '#24160e', '#f4d58d', 1.15 / 0.24)
    );
    plaque.position.set(0, -1.24, 0.02);
    frameGroup.add(plaque);

    roomGroup.add(frameGroup);
  });

  // 6. Real Open-Source 3D Shirt Display Racks & Dressed Mannequins (/models/shirt_baked.glb)
  const pendingRackMounts = [];
  const pendingMannequinMounts = [];

  function buildGarmentRack(x, z, rotY, rackEntries) {
    const rack = new THREE.Group();
    rack.position.set(x, 0, z);
    rack.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.08, 0.65), darkTeakMat);
    base.position.y = 0.04;
    base.castShadow = true;
    base.receiveShadow = true;
    rack.add(base);

    for (const sx of [-1.18, 1.18]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.82, 12), matteBlackMat);
      post.position.set(sx, 0.92, 0);
      post.castShadow = true;
      rack.add(post);
    }

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 2.42, 12), brassMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.82;
    bar.castShadow = true;
    rack.add(bar);

    rackEntries.forEach(({ motif, cutId }, i) => {
      const hx = (i - (rackEntries.length - 1) / 2) * 0.72;
      const hangerGroup = new THREE.Group();
      hangerGroup.position.set(hx, 1.82, 0);

      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 8, 16, Math.PI), brassMat);
      hook.position.y = 0.01;
      hangerGroup.add(hook);

      const hookStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 8), brassMat);
      hookStem.position.y = -0.07;
      hangerGroup.add(hookStem);

      const shoulderBar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.024, 0.022), warmTeakMat);
      shoulderBar.position.y = -0.15;
      hangerGroup.add(shoulderBar);

      const payload = {
        type: 'garment',
        motifId: motif.id,
        cutId,
        label: `Click / [E]: Equip "${motif.name}" (${cutId.toUpperCase()})`,
      };

      if (cutId === 'kain') {
        // Folded draped Kain panel over brass hanger
        const kainMat = new THREE.MeshStandardMaterial({
          map: getBatikTexture(motif, 1.8, 1.8),
          bumpMap: getFabricBumpTexture(),
          bumpScale: 0.014,
          roughness: motif.roughness,
          metalness: motif.metalness,
          side: THREE.DoubleSide,
        });
        const kainGeo = new THREE.CylinderGeometry(0.16, 0.21, 0.8, 28, 10, true, -0.9, Math.PI * 1.6);
        const kPos = kainGeo.attributes.position;
        for (let v = 0; v < kPos.count; v++) {
          const vx = kPos.getX(v);
          const vy = kPos.getY(v);
          kPos.setZ(v, kPos.getZ(v) + Math.sin(vx * 24) * 0.012 * (0.45 - vy));
        }
        kainGeo.computeVertexNormals();
        const kainMesh = new THREE.Mesh(kainGeo, kainMat);
        kainMesh.position.y = -0.5;
        kainMesh.scale.set(1.1, 1, 0.42);
        kainMesh.castShadow = true;
        kainMesh.userData.interactive = payload;
        interactiveObjects.push(kainMesh);
        hangerGroup.add(kainMesh);
      } else {
        // Real 3D shirt_baked.glb will be mounted here once loaded
        pendingRackMounts.push({ parent: hangerGroup, motif, cutId, payload });
      }

      hangerMeshes.push({ group: hangerGroup, phase: i * 1.4 + x });
      rack.add(hangerGroup);
    });

    roomGroup.add(rack);
    const hw = Math.abs(Math.cos(rotY)) * 1.28 + Math.abs(Math.sin(rotY)) * 0.45;
    const hd = Math.abs(Math.sin(rotY)) * 1.28 + Math.abs(Math.cos(rotY)) * 0.45;
    addCollider(x - hw, x + hw, z - hd, z + hd);
  }

  buildGarmentRack(-4.5, -2.1, Math.PI / 2.15, [
    { motif: BATIK_MOTIFS[0], cutId: 'kemeja' },
    { motif: BATIK_MOTIFS[1], cutId: 'kemeja' },
    { motif: BATIK_MOTIFS[2], cutId: 'tunik' },
  ]);
  buildGarmentRack(-4.5, 0.9, Math.PI / 1.9, [
    { motif: BATIK_MOTIFS[3], cutId: 'tunik' },
    { motif: BATIK_MOTIFS[4], cutId: 'kemeja' },
    { motif: BATIK_MOTIFS[0], cutId: 'kain' },
  ]);
  buildGarmentRack(-2.1, -4.6, 0.12, [
    { motif: BATIK_MOTIFS[2], cutId: 'kemeja' },
    { motif: BATIK_MOTIFS[3], cutId: 'kain' },
    { motif: BATIK_MOTIFS[1], cutId: 'set' },
  ]);

  // Mannequins wearing real 3D shirt_baked.glb + Kain wrap
  function buildBoutiqueMannequin(x, z, rotY, motif, cutId) {
    const mq = new THREE.Group();
    mq.position.set(x, 0, z);
    mq.rotation.y = rotY;

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 24), brassMat);
    stand.position.y = 0.03;
    mq.add(stand);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 12), matteBlackMat);
    pole.position.y = 0.56;
    mq.add(pole);

    const payload = {
      type: 'garment',
      motifId: motif.id,
      cutId,
      label: `Click / [E]: Equip "${motif.name}" (${cutId.toUpperCase()}) from Mannequin`,
    };

    const skirtMat =
      cutId === 'set'
        ? new THREE.MeshStandardMaterial({
            map: getBatikTexture(motif, 1.8, 1.8),
            bumpMap: getFabricBumpTexture(),
            bumpScale: 0.012,
            roughness: motif.roughness,
            metalness: motif.metalness,
          })
        : matteBlackMat;

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.21, 0.58, 24), skirtMat);
    skirt.position.y = 0.78;
    skirt.scale.set(1.06, 1, 0.76);
    skirt.castShadow = true;
    skirt.userData.interactive = payload;
    interactiveObjects.push(skirt);
    mq.add(skirt);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), brassMat);
    finial.position.y = 1.66;
    mq.add(finial);

    pendingMannequinMounts.push({ parent: mq, motif, cutId, payload });
    roomGroup.add(mq);
    addCollider(x - 0.38, x + 0.38, z - 0.38, z + 0.38);
  }

  buildBoutiqueMannequin(2.25, -4.45, -0.35, BATIK_MOTIFS[1], 'set');
  buildBoutiqueMannequin(4.55, -3.75, -0.65, BATIK_MOTIFS[4], 'tunik');

  // Load real 3D Collared Batik Shirt (Baju Berkerah) onto every rack hanger & mannequin!
  loadBaseShirtAssets().then((assets) => {
    const mountCollaredShirt = (motif, cutId, payload) => {
      const { group, meshes } = buildCollaredBatikShirtGroup(assets, motif);
      for (const m of meshes) {
        m.userData.interactive = payload;
        interactiveObjects.push(m);
      }
      group.scale.set(1.12, cutId === 'tunik' ? 1.28 : 1.12, 1.12);
      return group;
    };

    for (const mount of pendingRackMounts) {
      const shirtGroup = mountCollaredShirt(mount.motif, mount.cutId, mount.payload);
      shirtGroup.position.set(0, mount.cutId === 'tunik' ? -0.44 : -0.4, 0);
      mount.parent.add(shirtGroup);
    }

    for (const mqMount of pendingMannequinMounts) {
      const shirtGroup = mountCollaredShirt(mqMount.motif, mqMount.cutId, mqMount.payload);
      shirtGroup.position.set(0, 1.32, 0);
      mqMount.parent.add(shirtGroup);
    }
  });

  // 7. Back-Left Corner: Teak Textile Roll Shelf (Clickable Batik Bolts)
  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(-5.15, 0, -4.55);
  shelfGroup.rotation.y = Math.PI / 5;

  const shelfFrame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.1, 0.55), darkTeakMat);
  shelfFrame.position.y = 1.05;
  shelfFrame.castShadow = true;
  shelfFrame.receiveShadow = true;
  shelfGroup.add(shelfFrame);

  for (let sy = 0; sy < 3; sy++) {
    const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.05, 0.58), warmTeakMat);
    shelfBoard.position.set(0, 0.45 + sy * 0.62, 0.03);
    shelfGroup.add(shelfBoard);

    BATIK_MOTIFS.slice(sy, sy + 3).forEach((motif, ri) => {
      const pbr = getFabricPbrMaps(motif);
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.44, 18),
        new THREE.MeshStandardMaterial({
          color: 0xeee8df,
          map: getBatikTexture(motif, 1.5, 1.5),
          normalMap: pbr.normalMap,
          roughnessMap: pbr.roughnessMap,
          roughness: pbr.roughness,
        })
      );
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(-0.46 + ri * 0.46, 0.59 + sy * 0.62, 0.1);
      bolt.castShadow = true;
      bolt.userData.interactive = {
        type: 'motif',
        motifId: motif.id,
        cutId: 'kain',
        label: `Click / [E]: Equip "${motif.name}" Kain Roll`,
      };
      interactiveObjects.push(bolt);
      shelfGroup.add(bolt);
    });
  }
  roomGroup.add(shelfGroup);
  addCollider(-5.8, -4.3, -5.3, -3.7);

  // 8. Front-Left Corner: Canting Heritage Worktable & Draped Batik
  const heritageTable = new THREE.Group();
  heritageTable.position.set(-4.35, 0, 3.85);
  heritageTable.rotation.y = Math.PI / 4;

  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.9), warmTeakMat);
  tableTop.position.y = 0.82;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  heritageTable.add(tableTop);

  for (const [lx, lz] of [[-0.68, -0.34], [0.68, -0.34], [-0.68, 0.34], [0.68, 0.34]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.08), darkTeakMat);
    leg.position.set(lx, 0.41, lz);
    leg.castShadow = true;
    heritageTable.add(leg);
  }

  const waxPot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 0.16, 18), brassMat);
  waxPot.position.set(-0.42, 0.94, 0);
  heritageTable.add(waxPot);

  const drapedCloth = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.02, 0.95),
    new THREE.MeshStandardMaterial({
      map: getBatikTexture(BATIK_MOTIFS[0], 1.3, 1.5),
      roughness: 0.78,
    })
  );
  drapedCloth.position.set(0.24, 0.87, 0.06);
  drapedCloth.rotation.y = 0.08;
  drapedCloth.userData.interactive = {
    type: 'motif',
    motifId: BATIK_MOTIFS[0].id,
    label: `Click / [E]: Equip "${BATIK_MOTIFS[0].name}" Heritage Cloth`,
  };
  interactiveObjects.push(drapedCloth);
  heritageTable.add(drapedCloth);

  roomGroup.add(heritageTable);
  addCollider(-5.4, -3.3, 2.9, 4.9);

  // 9. Selendang / Batik Scarf Ladder on Right-Back Wall
  const ladder = new THREE.Group();
  ladder.position.set(5.72, 0, -2.35);
  ladder.rotation.y = -Math.PI / 2.2;
  for (const sx of [-0.36, 0.36]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.15, 10), darkTeakMat);
    rail.position.set(sx, 1.05, 0);
    rail.rotation.x = -0.14;
    ladder.add(rail);
  }
  BATIK_MOTIFS.slice(1, 4).forEach((motif, idx) => {
    const scarf = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.42, 0.04),
      new THREE.MeshStandardMaterial({ map: getBatikTexture(motif, 1.3, 1.3), roughness: 0.75 })
    );
    scarf.position.set(0, 0.62 + idx * 0.48, 0.02);
    scarf.userData.interactive = {
      type: 'motif',
      motifId: motif.id,
      label: `Click / [E]: Equip "${motif.name}" Scarf`,
    };
    interactiveObjects.push(scarf);
    ladder.add(scarf);
  });
  roomGroup.add(ladder);
  addCollider(5.1, 6.1, -2.9, -1.8);

  // 10. Boutique Checkout Counter + Folded Batik Stacks + Checkout Kiosk
  const counterGroup = new THREE.Group();
  counterGroup.position.set(3.55, 0, 3.65);
  counterGroup.rotation.y = -Math.PI / 5;

  const counterBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.96, 0.72), darkTeakMat);
  counterBody.position.y = 0.48;
  counterBody.castShadow = true;
  counterBody.receiveShadow = true;
  counterGroup.add(counterBody);

  const counterTop = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.06, 0.8),
    new THREE.MeshStandardMaterial({ color: 0xf0e7d8, roughness: 0.22, metalness: 0.05 })
  );
  counterTop.position.y = 0.99;
  counterTop.receiveShadow = true;
  counterGroup.add(counterTop);

  BATIK_MOTIFS.slice(0, 3).forEach((motif, i) => {
    const folded = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.08, 0.28),
      new THREE.MeshStandardMaterial({
        map: getBatikTexture(motif, 1.2, 1.2),
        roughness: 0.75,
      })
    );
    folded.position.set(-0.55 + i * 0.42, 1.06 + (i % 2) * 0.02, 0);
    folded.rotation.y = (i - 1) * 0.14;
    folded.castShadow = true;
    folded.userData.interactive = {
      type: 'motif',
      motifId: motif.id,
      label: `Click / [E]: Equip "${motif.name}"`,
    };
    interactiveObjects.push(folded);
    counterGroup.add(folded);
  });

  const checkoutKiosk = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.28, 0.06),
    makePlaqueMaterial('OPEN BAG')
  );
  checkoutKiosk.position.set(0.68, 1.16, 0.06);
  checkoutKiosk.rotation.x = -0.35;
  checkoutKiosk.userData.interactive = {
    type: 'action',
    action: 'open-cart',
    label: 'Click / [E]: Open Shopping Bag & Checkout',
  };
  interactiveObjects.push(checkoutKiosk);
  counterGroup.add(checkoutKiosk);

  roomGroup.add(counterGroup);
  addCollider(2.4, 4.7, 2.75, 4.55);

  // 11. Central Avatar Pedestal In-World Interactive Brass Controls
  const pedestalControlDefs = [
    { action: 'cycle-cut', label: 'CUT', x: -0.45, tip: 'Click / [E]: Switch Garment Cut' },
    { action: 'cycle-size', label: 'SIZE', x: -0.15, tip: 'Click / [E]: Cycle Size (S/M/L/XL)' },
    { action: 'cycle-pose', label: 'POSE', x: 0.15, tip: 'Click / [E]: Change Avatar Pose' },
    { action: 'toggle-spin', label: 'SPIN', x: 0.45, tip: 'Click / [E]: Toggle 360° Turntable' },
  ];
  for (const def of pedestalControlDefs) {
    const btnMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.09, 0.08),
      makePlaqueMaterial(def.label, '#2b1a10', '#ffe49e')
    );
    btnMesh.position.set(def.x, 0.18, 0.98);
    btnMesh.rotation.x = -0.45;
    btnMesh.userData.interactive = {
      type: 'action',
      action: def.action,
      label: def.tip,
    };
    interactiveObjects.push(btnMesh);
    roomGroup.add(btnMesh);
  }

  // 12. Real Open-Source CC0 Furniture & Botanical Accessories (Khronos + Poly Haven)
  // a) Velvet Boutique Armchairs (SheenChair.glb) in Fitting Lounge
  gltfLoader.load('/models/SheenChair.glb', (gltf) => {
    const placements = [
      { x: 5.25, z: 0.65, ry: -Math.PI / 1.7 },
      { x: 5.25, z: 2.35, ry: -Math.PI / 1.35 },
    ];
    for (const p of placements) {
      const chair = gltf.scene.clone(true);
      chair.scale.setScalar(1.08);
      chair.position.set(p.x, 0, p.z);
      chair.rotation.y = p.ry;
      enableShadows(chair);
      groundToY(chair, 0);
      roomGroup.add(chair);
    }
  });
  addCollider(4.6, 5.8, 0.2, 2.75);

  // b) Carved Wood Coffee Table + Brass Vase in Fitting Lounge
  gltfLoader.load('/models/ph/CoffeeTable_01/CoffeeTable_01_1k.gltf', (gltf) => {
    const table = gltf.scene;
    table.scale.setScalar(0.95);
    table.position.set(4.15, 0, 1.5);
    table.rotation.y = Math.PI / 2;
    enableShadows(table);
    groundToY(table, 0);
    roomGroup.add(table);

    const tableBox = new THREE.Box3().setFromObject(table);
    const tableSurfaceY = tableBox.max.y;

    // Load Brass Vase onto the Coffee Table
    gltfLoader.load('/models/ph/brass_vase_01/brass_vase_01_1k.gltf', (vaseGltf) => {
      const vase = vaseGltf.scene;
      vase.scale.setScalar(0.55);
      vase.position.set(4.15, tableSurfaceY, 1.3);
      enableShadows(vase);
      groundToY(vase, tableSurfaceY);
      roomGroup.add(vase);
    });

    // Folded Batik Lookbook on Coffee Table
    const lookbook = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.04, 0.24),
      new THREE.MeshStandardMaterial({ map: getBatikTexture(BATIK_MOTIFS[3], 1, 1), roughness: 0.7 })
    );
    lookbook.position.set(4.15, tableSurfaceY + 0.02, 1.72);
    lookbook.rotation.y = 0.22;
    lookbook.userData.interactive = {
      type: 'motif',
      motifId: BATIK_MOTIFS[3].id,
      label: `Click / [E]: Equip "${BATIK_MOTIFS[3].name}" from Lookbook`,
    };
    interactiveObjects.push(lookbook);
    roomGroup.add(lookbook);
  });
  addCollider(3.6, 4.7, 0.7, 2.3);

  // c) Wooden Fitting Stools near Smart Mirror & Heritage Worktable
  gltfLoader.load('/models/ph/wooden_stool_01/wooden_stool_01_1k.gltf', (gltf) => {
    const stoolPositions = [
      { x: 2.65, z: -2.1, ry: 0.3 },
      { x: -3.55, z: 4.55, ry: 0.7 },
    ];
    for (const sp of stoolPositions) {
      const stool = gltf.scene.clone(true);
      stool.scale.setScalar(1.05);
      stool.position.set(sp.x, 0, sp.z);
      stool.rotation.y = sp.ry;
      enableShadows(stool);
      groundToY(stool, 0);
      roomGroup.add(stool);
    }
  });
  addCollider(2.3, 3.0, -2.45, -1.75);

  // d) Real Photorealistic Potted Plants in Corners & Entrance
  gltfLoader.load('/models/ph/potted_plant_01/potted_plant_01_1k.gltf', (gltf) => {
    const plantCoords = [
      { x: 5.35, z: -4.85, s: 1.15 },
      { x: -5.45, z: 4.85, s: 1.15 },
      { x: 5.35, z: 4.85, s: 1.15 },
      { x: -1.95, z: 4.85, s: 0.92 },
      { x: 1.95, z: 4.85, s: 0.92 },
    ];
    for (const pc of plantCoords) {
      const plant = gltf.scene.clone(true);
      plant.scale.setScalar(pc.s);
      plant.position.set(pc.x, 0, pc.z);
      plant.rotation.y = pc.x * 0.7;
      enableShadows(plant);
      groundToY(plant, 0);
      roomGroup.add(plant);
      addCollider(pc.x - 0.35, pc.x + 0.35, pc.z - 0.35, pc.z + 0.35);
    }
  });

  // 13. Lighting
  const hemiLight = new THREE.HemisphereLight(0xfff1d6, 0x3b2618, 0.88);
  roomGroup.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0xffe7c2, 0.42);
  roomGroup.add(ambientLight);

  const stageSpot = new THREE.SpotLight(0xfff2dc, 44, 14, Math.PI / 5, 0.45, 1.5);
  stageSpot.position.set(1.2, 4.1, 1.8);
  stageSpot.target.position.set(0, 1.1, 0);
  stageSpot.castShadow = true;
  stageSpot.shadow.mapSize.set(1024, 1024);
  stageSpot.shadow.bias = -0.0004;
  roomGroup.add(stageSpot);
  roomGroup.add(stageSpot.target);

  const rimLight = new THREE.PointLight(0xffcb85, 14, 9, 1.5);
  rimLight.position.set(-1.5, 2.5, -2.0);
  roomGroup.add(rimLight);

  const rackSpot = new THREE.SpotLight(0xffe8c2, 28, 11, Math.PI / 4, 0.5, 1.5);
  rackSpot.position.set(-2.0, 3.9, -0.2);
  rackSpot.target.position.set(-4.3, 1.2, -0.4);
  roomGroup.add(rackSpot);
  roomGroup.add(rackSpot.target);

  const mirrorSpot = new THREE.SpotLight(0xfff5e4, 30, 10, Math.PI / 4, 0.45, 1.5);
  mirrorSpot.position.set(1.8, 3.8, 0.8);
  mirrorSpot.target.position.set(3.8, 1.35, -0.5);
  roomGroup.add(mirrorSpot);
  roomGroup.add(mirrorSpot.target);

  const galleryLight = new THREE.PointLight(0xffdfb0, 18, 11, 1.5);
  galleryLight.position.set(0, 3.4, -3.5);
  roomGroup.add(galleryLight);

  // 14. Floating Golden Dust Motes
  const moteCount = 90;
  const moteGeo = new THREE.BufferGeometry();
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 9.5;
    motePositions[i * 3 + 1] = 0.4 + Math.random() * 3.2;
    motePositions[i * 3 + 2] = (Math.random() - 0.5) * 8.5;
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({
      color: 0xffdc96,
      size: 0.025,
      transparent: true,
      opacity: 0.45,
    })
  );
  roomGroup.add(motes);

  scene.add(roomGroup);

  function update(elapsed) {
    hangerMeshes.forEach((h) => {
      h.group.rotation.z = Math.sin(elapsed * 1.1 + h.phase) * 0.014;
    });
    motes.rotation.y = elapsed * 0.02;
  }

  return {
    group: roomGroup,
    interactiveObjects,
    colliders,
    update,
  };
}
