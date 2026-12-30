import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeFittedRect } from '../core/gl-stage.js';

/**
 * Exact measured anchor coordinates inside `roadmap-spire-base.webp`
 * (`1100×1467`, aspect `3:4`, normalized 0..1 top-left origin) from assets-worker.
 * Seats the crystal sphere cleanly at y=0.256..0.456, resting on the 4 spire
 * prong shoulders (y=0.458..0.464) with the 4 slender rods rising symmetrically inside.
 */
export const ORB_ANCHOR = {
  centerX: 0.499,
  centerY: 0.356,
  radiusNorm: 0.133,
};

/**
 * Builds a warm-ivory, blush-rose, and brushed blush-gold studio environment
 * map using Three.js `RoomEnvironment` + `PMREMGenerator` so the crystal orb
 * refracts photorealistically with zero external HDR dependencies.
 */
function buildWarmStudioEnvMap(pmrem) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xf9f5f0);

  const baseRoom = new RoomEnvironment();
  // Tint RoomEnvironment panels toward warm ivory / soft blush / champagne gold
  const warmTints = [
    new THREE.Color(0xfcf9f6),
    new THREE.Color(0xf4e6e6),
    new THREE.Color(0xe2b6a6),
    new THREE.Color(0xd89d9d),
  ];
  let idx = 0;
  baseRoom.traverse((obj) => {
    if (obj.isMesh && obj.material && 'color' in obj.material) {
      const mat = obj.material.clone();
      mat.color.lerp(warmTints[idx % warmTints.length], 0.52);
      if ('emissive' in mat && mat.emissive) {
        mat.emissive.lerp(warmTints[(idx + 1) % warmTints.length], 0.35);
      }
      obj.material = mat;
      idx++;
    }
  });
  envScene.add(baseRoom);

  // Add soft studio light cards to produce crisp quiet-luxury specular ribbons
  const cardGeo = new THREE.PlaneGeometry(8, 5);
  const ivoryCard = new THREE.Mesh(
    cardGeo,
    new THREE.MeshBasicMaterial({ color: 0xfff8f2, side: THREE.DoubleSide })
  );
  ivoryCard.position.set(4, 6, 4);
  ivoryCard.lookAt(0, 0, 0);
  envScene.add(ivoryCard);

  const blushCard = new THREE.Mesh(
    cardGeo,
    new THREE.MeshBasicMaterial({ color: 0xf4d8d8, side: THREE.DoubleSide })
  );
  blushCard.position.set(-5, 2, -2);
  blushCard.lookAt(0, 0, 0);
  envScene.add(blushCard);

  const goldCard = new THREE.Mesh(
    cardGeo,
    new THREE.MeshBasicMaterial({ color: 0xefd0bd, side: THREE.DoubleSide })
  );
  goldCard.position.set(0, -5, 3);
  goldCard.lookAt(0, 0, 0);
  envScene.add(goldCard);

  const envRT = pmrem.fromScene(envScene, 0.045);

  // Clean up temporary geometry/materials
  cardGeo.dispose();
  ivoryCard.material.dispose();
  blushCard.material.dispose();
  goldCard.material.dispose();
  baseRoom.dispose();

  return envRT;
}

const RIM_FLARE_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RIM_FLARE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uIntensity;
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec3 viewDir = normalize(vViewPos);
    float fresnel = pow(1.0 - max(dot(normalize(vNormal), viewDir), 0.0), 2.35);
    float pulse = 0.85 + 0.15 * sin(uTime * 2.2);
    vec3 col = mix(uColorA, uColorB, clamp(vNormal.y * 0.5 + 0.5, 0.0, 1.0));
    float alpha = fresnel * uIntensity * pulse;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const CORE_GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform float uOpacity;
  uniform float uTime;
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec3 viewDir = normalize(vViewPos);
    float rim = max(dot(normalize(vNormal), viewDir), 0.0);
    float core = pow(rim, 1.35);
    float breathe = 0.88 + 0.12 * sin(uTime * 1.9);
    gl_FragColor = vec4(uColor, core * uOpacity * breathe);
  }
`;

export function initRoadmapOrb(stage) {
  const element = document.querySelector('[data-gl-scene="roadmap-orb"]');
  if (!element || !stage?.isSupported()) return null;

  const imgEl = element.querySelector('img');
  const pmrem = stage.getPMREMGenerator();
  if (!pmrem) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 0.75, 0.1, 40);
  camera.position.set(0, 0, 7.6);

  const envRT = buildWarmStudioEnvMap(pmrem);
  scene.environment = envRT.texture;

  // Lighting tailored for warm crystal & rose-gold interior accents
  const hemi = new THREE.HemisphereLight(0xfcf9f6, 0xf4e6e6, 1.35);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff5ec, 2.8);
  keyLight.position.set(3.5, 4.5, 5.0);
  scene.add(keyLight);

  const blushFill = new THREE.PointLight(0xd89d9d, 4.5, 10, 1.6);
  blushFill.position.set(-2.2, 0.6, 2.2);
  scene.add(blushFill);

  const goldRim = new THREE.PointLight(0xe2b6a6, 5.5, 12, 1.5);
  goldRim.position.set(2.0, 2.2, -1.5);
  scene.add(goldRim);

  // Root anchor positioned dynamically inside the 4-prong spire cradle
  const orbGroup = new THREE.Group();
  scene.add(orbGroup);

  // Subtle ambient dawn-sky disc behind the glass (blush-gold zenith, mist-blue horizon)
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 256;
  haloCanvas.height = 256;
  const hctx = haloCanvas.getContext('2d');
  const skyGrad = hctx.createLinearGradient(0, 16, 0, 240);
  skyGrad.addColorStop(0.0, 'rgba(235, 200, 190, 0.88)');
  skyGrad.addColorStop(0.45, 'rgba(222, 188, 186, 0.68)');
  skyGrad.addColorStop(0.75, 'rgba(182, 196, 212, 0.56)');
  skyGrad.addColorStop(1.0, 'rgba(155, 172, 194, 0.42)');
  hctx.fillStyle = skyGrad;
  hctx.beginPath();
  hctx.arc(128, 128, 114, 0, Math.PI * 2);
  hctx.fill();
  // Soft inner warm sun reflection
  const sunGrad = hctx.createRadialGradient(92, 82, 8, 92, 82, 88);
  sunGrad.addColorStop(0.0, 'rgba(255, 246, 240, 0.92)');
  sunGrad.addColorStop(0.6, 'rgba(242, 208, 198, 0.25)');
  sunGrad.addColorStop(1.0, 'rgba(249, 245, 240, 0.0)');
  hctx.fillStyle = sunGrad;
  hctx.fillRect(0, 0, 256, 256);
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  const haloGeo = new THREE.PlaneGeometry(2.15, 2.15);
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.z = -1.08;
  orbGroup.add(haloMesh);

  // ── Outer Crystal Glass Sphere (exact required MeshPhysicalMaterial specs) ──
  const orbGeo = new THREE.SphereGeometry(1, 64, 64);
  const orbMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7ecea,
    transmission: 0.96,
    ior: 1.45,
    thickness: 1.8,
    roughness: 0.06,
    metalness: 0.0,
    iridescence: 0.42,
    iridescenceIOR: 1.32,
    attenuationColor: new THREE.Color(0xdfb1ad),
    attenuationDistance: 1.55,
    envMapIntensity: 1.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const crystalOrb = new THREE.Mesh(orbGeo, orbMat);
  crystalOrb.renderOrder = 3;
  orbGroup.add(crystalOrb);

  // Delicate outer fresnel pearl sheen so the orb reads cleanly on bright ivory
  const pearlGeo = new THREE.SphereGeometry(1.012, 48, 48);
  const pearlMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: RIM_FLARE_FRAG,
    uniforms: {
      uIntensity: { value: 0.58 },
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0x9e5e5e) },
      uColorB: { value: new THREE.Color(0xe2b6a6) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const pearlShell = new THREE.Mesh(pearlGeo, pearlMat);
  pearlShell.renderOrder = 4;
  orbGroup.add(pearlShell);

  // ── PHASE 1: Blush-rose luminous core + floating micro data points ──
  const coreGeo = new THREE.SphereGeometry(0.46, 36, 36);
  const coreMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: CORE_GLOW_FRAG,
    uniforms: {
      uOpacity: { value: 0.92 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xd89d9d) },
    },
    transparent: true,
    depthWrite: false,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 1;
  orbGroup.add(coreMesh);

  const dataCount = 42;
  const dataPos = new Float32Array(dataCount * 3);
  const dataBase = [];
  for (let i = 0; i < dataCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 0.24 + Math.random() * 0.52;
    dataBase.push({ theta, phi, r, speed: 0.25 + Math.random() * 0.45 });
    dataPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    dataPos[i * 3 + 1] = r * Math.cos(phi);
    dataPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const dataGeo = new THREE.BufferGeometry();
  dataGeo.setAttribute('position', new THREE.BufferAttribute(dataPos, 3));
  const dataMat = new THREE.PointsMaterial({
    color: 0x9e5e5e,
    size: 0.055,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const dataPoints = new THREE.Points(dataGeo, dataMat);
  dataPoints.renderOrder = 2;
  orbGroup.add(dataPoints);

  // ── PHASE 2: Warm golden-blush solar flare rim light (#E2B6A6) ──
  const flareGeo = new THREE.SphereGeometry(1.06, 48, 48);
  const flareMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: RIM_FLARE_FRAG,
    uniforms: {
      uIntensity: { value: 0.0 },
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0xe2b6a6) },
      uColorB: { value: new THREE.Color(0xfff1dc) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flareMesh = new THREE.Mesh(flareGeo, flareMat);
  flareMesh.renderOrder = 5;
  orbGroup.add(flareMesh);

  const solarRingGeo = new THREE.TorusGeometry(1.08, 0.024, 16, 96);
  const solarRingMat = new THREE.MeshBasicMaterial({
    color: 0xe2b6a6,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const solarRing = new THREE.Mesh(solarRingGeo, solarRingMat);
  solarRing.rotation.x = Math.PI * 0.42;
  solarRing.renderOrder = 5;
  orbGroup.add(solarRing);

  // ── PHASE 3: Rotating architectural icosahedron wireframe lattice ──
  const icoBaseGeo = new THREE.IcosahedronGeometry(0.68, 1);
  const icoWireGeo = new THREE.WireframeGeometry(icoBaseGeo);
  const icoMat = new THREE.LineBasicMaterial({
    color: 0x9e5e5e,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const lattice = new THREE.LineSegments(icoWireGeo, icoMat);
  lattice.renderOrder = 2;
  orbGroup.add(lattice);

  const icoInnerGeo = new THREE.OctahedronGeometry(0.36, 0);
  const icoInnerMat = new THREE.MeshStandardMaterial({
    color: 0xe2b6a6,
    emissive: 0xd89d9d,
    emissiveIntensity: 0.3,
    metalness: 0.85,
    roughness: 0.25,
    transparent: true,
    opacity: 0.0,
  });
  const icoCore = new THREE.Mesh(icoInnerGeo, icoInnerMat);
  icoCore.renderOrder = 2;
  orbGroup.add(icoCore);

  // ── PHASE 4: Sleek closed-loop orbital light ring circling exterior ──
  const orbitGroup = new THREE.Group();
  orbitGroup.rotation.x = Math.PI * 0.35;
  orbitGroup.rotation.z = -Math.PI * 0.14;
  orbGroup.add(orbitGroup);

  const loopGeo = new THREE.TorusGeometry(1.38, 0.022, 20, 128);
  const loopMat = new THREE.MeshStandardMaterial({
    color: 0xe2b6a6,
    emissive: 0xe2b6a6,
    emissiveIntensity: 0.55,
    metalness: 0.9,
    roughness: 0.18,
    transparent: true,
    opacity: 0.0,
  });
  const loopRing = new THREE.Mesh(loopGeo, loopMat);
  loopRing.renderOrder = 6;
  orbitGroup.add(loopRing);

  const cometGeo = new THREE.SphereGeometry(0.068, 20, 20);
  const cometMat = new THREE.MeshBasicMaterial({
    color: 0xfff8f0,
    transparent: true,
    opacity: 0.0,
  });
  const comet = new THREE.Mesh(cometGeo, cometMat);
  comet.position.set(1.38, 0, 0);
  orbitGroup.add(comet);

  const loopHaloGeo = new THREE.TorusGeometry(1.52, 0.008, 10, 128);
  const loopHaloMat = new THREE.MeshBasicMaterial({
    color: 0xd89d9d,
    transparent: true,
    opacity: 0.0,
  });
  const loopHalo = new THREE.Mesh(loopHaloGeo, loopHaloMat);
  loopHalo.rotation.x = -Math.PI * 0.25;
  orbitGroup.add(loopHalo);

  // Phase interpolation weights [1, 2, 3, 4]
  let targetPhase = 1;
  const weights = [1, 0, 0, 0];

  const syncAnchor = (width, height) => {
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();

    const fitted = computeFittedRect({ width, height }, imgEl);
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const visibleH = 2 * Math.tan(vFov / 2) * camera.position.z;
    const visibleW = visibleH * camera.aspect;

    // Anchor coordinates inside the element's box
    const px = fitted.x + ORB_ANCHOR.centerX * fitted.width;
    const py = fitted.y + ORB_ANCHOR.centerY * fitted.height;

    const ndcX = (px / Math.max(width, 1)) * 2 - 1;
    const ndcY = -((py / Math.max(height, 1)) * 2 - 1);

    orbGroup.position.x = (ndcX * visibleW) * 0.5;
    orbGroup.position.y = (ndcY * visibleH) * 0.5;

    const desiredRadiusPx = ORB_ANCHOR.radiusNorm * fitted.width;
    const radiusWorld = (desiredRadiusPx / Math.max(height, 1)) * visibleH;
    orbGroup.scale.setScalar(Math.max(0.45, Math.min(1.65, radiusWorld)));
  };

  if (imgEl && !imgEl.complete) {
    imgEl.addEventListener(
      'load',
      () => {
        const rect = element.getBoundingClientRect();
        syncAnchor(rect.width, rect.height);
      },
      { once: true }
    );
  }

  element.setAttribute('data-gl-ready', 'true');

  const record = stage.add({
    id: 'roadmap-orb',
    element,
    scene,
    camera,
    usesTransmission: true,
    onResize(w, h) {
      syncAnchor(w, h);
    },
    update(time, pointer) {
      // Smoothly interpolate phase weights
      for (let i = 0; i < 4; i++) {
        const target = targetPhase === i + 1 ? 1 : 0;
        weights[i] += (target - weights[i]) * 0.08;
      }

      const [w1, w2, w3, w4] = weights;

      // Subtle levitation bob & gentle pointer response
      const bob = Math.sin(time * 1.15) * 0.055;
      orbGroup.position.z = bob * 0.5;
      crystalOrb.position.y = bob;
      pearlShell.position.y = bob;
      coreMesh.position.y = bob;
      dataPoints.position.y = bob;
      flareMesh.position.y = bob;
      solarRing.position.y = bob;
      lattice.position.y = bob;
      icoCore.position.y = bob;
      orbitGroup.position.y = bob;

      orbGroup.rotation.y += (pointer.lx * 0.28 - orbGroup.rotation.y) * 0.06;
      orbGroup.rotation.x += (-pointer.ly * 0.18 - orbGroup.rotation.x) * 0.06;

      // Tint core subtly toward warm gold during Phase 2
      const coreColor = coreMat.uniforms.uColor.value;
      coreColor.setHex(0xd89d9d).lerp(new THREE.Color(0xe2b6a6), w2 * 0.85);
      coreMat.uniforms.uTime.value = time;
      coreMat.uniforms.uOpacity.value = 0.22 + w1 * 0.72 + w2 * 0.45 + w4 * 0.24;
      coreMesh.scale.setScalar(0.86 + w1 * 0.16 + w2 * 0.22 + Math.sin(time * 1.6) * 0.03);

      // Phase 1: floating micro data points inside crystal
      const posAttr = dataGeo.attributes.position;
      for (let i = 0; i < dataCount; i++) {
        const b = dataBase[i];
        const th = b.theta + time * b.speed;
        const rr = b.r * (0.94 + 0.06 * Math.sin(time * 1.2 + i));
        posAttr.setXYZ(
          i,
          rr * Math.sin(b.phi) * Math.cos(th),
          rr * Math.cos(b.phi),
          rr * Math.sin(b.phi) * Math.sin(th)
        );
      }
      posAttr.needsUpdate = true;
      dataMat.opacity = 0.15 + w1 * 0.78 + w4 * 0.15;

      // Phase 2: golden-blush solar flare rim light
      flareMat.uniforms.uTime.value = time;
      flareMat.uniforms.uIntensity.value = w2 * 0.95;
      solarRingMat.opacity = w2 * 0.58;
      solarRing.rotation.z = time * 0.5;
      goldRim.intensity = 5.5 + w2 * 10.0;

      // Phase 3: architectural icosahedron wireframe lattice
      lattice.visible = w3 > 0.015;
      icoCore.visible = w3 > 0.015;
      icoMat.opacity = w3 * 0.72;
      icoInnerMat.opacity = w3 * 0.82;
      lattice.rotation.y = time * 0.38;
      lattice.rotation.x = time * 0.22;
      icoCore.rotation.y = -time * 0.55;
      icoCore.rotation.z = time * 0.32;

      // Phase 4: closed-loop exterior orbital light ring
      orbitGroup.visible = w4 > 0.015;
      loopMat.opacity = w4 * 0.96;
      cometMat.opacity = w4 * 0.98;
      loopHaloMat.opacity = w4 * 0.55;
      const orbitAngle = time * 1.45;
      comet.position.set(Math.cos(orbitAngle) * 1.38, Math.sin(orbitAngle) * 1.38, 0);
      loopHalo.rotation.z = -time * 0.55;

      pearlMat.uniforms.uTime.value = time;
      haloMat.opacity = 0.65 + w2 * 0.2 + w4 * 0.12;
    },
    dispose() {
      envRT.dispose();
      haloTex.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      orbGeo.dispose();
      orbMat.dispose();
      pearlGeo.dispose();
      pearlMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      dataGeo.dispose();
      dataMat.dispose();
      flareGeo.dispose();
      flareMat.dispose();
      solarRingGeo.dispose();
      solarRingMat.dispose();
      icoBaseGeo.dispose();
      icoWireGeo.dispose();
      icoMat.dispose();
      icoInnerGeo.dispose();
      icoInnerMat.dispose();
      loopGeo.dispose();
      loopMat.dispose();
      cometGeo.dispose();
      cometMat.dispose();
      loopHaloGeo.dispose();
      loopHaloMat.dispose();
    },
  });

  if (!record) return null;

  return {
    setPhase(phase) {
      const n = Number(phase);
      if (n >= 1 && n <= 4) {
        targetPhase = n;
      }
    },
    setAnchor({ centerX, centerY, radiusNorm }) {
      if (typeof centerX === 'number') ORB_ANCHOR.centerX = centerX;
      if (typeof centerY === 'number') ORB_ANCHOR.centerY = centerY;
      if (typeof radiusNorm === 'number') ORB_ANCHOR.radiusNorm = radiusNorm;
      const rect = element.getBoundingClientRect();
      syncAnchor(rect.width, rect.height);
    },
    destroy() {
      stage.remove(record);
    },
  };
}
