import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { computeFittedRect } from '../core/gl-stage.js';

const ORB_ASSETS = {
  env: 'assets/art/orb-env-dawn.webp',
  inner: 'assets/art/orb-inner-refl.webp',
};

/**
 * Exact anchor coordinates inside re-framed `roadmap-spire-base.webp`
 * (`1275×1350`, aspect `0.9444`, normalized 0..1 top-left origin) from `assets-v2`.
 * Orb top = 6.03%, orb bottom = 31.73% resting flush on all 4 spire prong shoulders.
 */
export const ORB_ANCHOR = {
  centerX: 0.4990,
  centerY: 0.1888,
  radiusNormX: 0.1361,
  radiusNormY: 0.1285,
};

/**
 * Warm studio fallback environment map used only if `orb-env-dawn.webp` fails to load.
 */
function buildWarmStudioEnvMap(pmrem) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xf3dfd7);

  const baseRoom = new RoomEnvironment();
  const warmTints = [
    new THREE.Color(0xfcf6f1),
    new THREE.Color(0xe6bfb4),
    new THREE.Color(0xd8a6a0),
    new THREE.Color(0xa6b9cc),
  ];
  let idx = 0;
  baseRoom.traverse((obj) => {
    if (obj.isMesh && obj.material && 'color' in obj.material) {
      const mat = obj.material.clone();
      mat.color.lerp(warmTints[idx % warmTints.length], 0.58);
      if ('emissive' in mat && mat.emissive) {
        mat.emissive.lerp(warmTints[(idx + 1) % warmTints.length], 0.35);
      }
      obj.material = mat;
      idx++;
    }
  });
  envScene.add(baseRoom);

  const envRT = pmrem.fromScene(envScene, 0.04);
  baseRoom.dispose();
  return envRT;
}

/**
 * Delicate warm white lower-left sun-glint specular sprite matching `Section 4.png`.
 */
function createSunGlintTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 118);
  halo.addColorStop(0.0, 'rgba(255, 252, 248, 0.96)');
  halo.addColorStop(0.18, 'rgba(255, 244, 236, 0.72)');
  halo.addColorStop(0.45, 'rgba(246, 214, 202, 0.24)');
  halo.addColorStop(1.0, 'rgba(246, 214, 202, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Crisp subtle diagonal star flare lines
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2; i++) {
    ctx.rotate(i === 0 ? 0 : Math.PI / 2);
    const g = ctx.createLinearGradient(-74, 0, 74, 0);
    g.addColorStop(0, 'rgba(255, 250, 245, 0)');
    g.addColorStop(0.5, 'rgba(255, 252, 248, 0.55)');
    g.addColorStop(1, 'rgba(255, 250, 245, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-74, -2, 148, 4);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
  uniform float uTopBias;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec3 viewDir = normalize(vViewPos);
    vec3 n = normalize(vNormal);
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.55);
    float heightMix = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    float biasMask = mix(1.0, smoothstep(-0.35, 0.72, n.y), uTopBias);
    float pulse = 0.90 + 0.10 * sin(uTime * 2.0);
    vec3 col = mix(uColorA, uColorB, heightMix);
    float alpha = fresnel * biasMask * uIntensity * pulse;
    if (alpha < 0.004) discard;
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
    float core = pow(rim, 1.5);
    float breathe = 0.88 + 0.12 * sin(uTime * 1.9);
    gl_FragColor = vec4(uColor, core * uOpacity * breathe);
  }
`;

// Internal parallax refraction dome — keeps dawn clouds & alpine mountain colors rich & glass-deep
const INNER_DOME_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalDir;
  void main() {
    vUv = uv;
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const INNER_DOME_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uInnerMap;
  uniform sampler2D uEnvMap;
  uniform float uHasInner;
  uniform float uHasEnv;
  uniform vec2 uParallax;
  varying vec2 vUv;
  varying vec3 vLocalDir;

  void main() {
    // Fallback lush blush-copper dawn zenith to cool slate-blue alpine mountains matching Section 4.png
    vec3 fallbackLower = mix(vec3(0.57, 0.65, 0.75), vec3(0.76, 0.81, 0.86), smoothstep(-0.85, -0.05, vLocalDir.y));
    vec3 fallbackUpper = mix(vec3(0.92, 0.83, 0.79), vec3(0.86, 0.69, 0.64), smoothstep(0.05, 0.82, vLocalDir.y));
    vec3 col = mix(fallbackLower, fallbackUpper, smoothstep(-0.18, 0.25, vLocalDir.y));

    if (uHasInner > 0.5) {
      // Front-facing circular crop (orb-inner-refl.webp) projected inside the BackSide dome
      // Scaled to 0.445 radius so outer radial-padding streaks never enter the glass silhouette
      vec2 projUv = vec2(0.5 + vLocalDir.x * 0.445, 0.5 + vLocalDir.y * 0.445);
      projUv += uParallax * 0.042;
      projUv = clamp(projUv, 0.04, 0.96);
      vec3 innerCol = texture2D(uInnerMap, projUv).rgb;
      col = mix(col, innerCol, 0.94);
    } else if (uHasEnv > 0.5) {
      // Seamless equirectangular fallback (orb-env-dawn.webp)
      vec2 eqUv = vec2(fract(vUv.x + uParallax.x * 0.04), clamp(vUv.y + uParallax.y * 0.025, 0.01, 0.99));
      col = mix(col, texture2D(uEnvMap, eqUv).rgb, 0.92);
    }

  // Subtle gentle edge softness + keep real blush-copper zenith and slate-blue base crisp
    float sun = exp(-pow(length(vLocalDir.xy - vec2(-0.36, 0.34)) * 2.5, 2.0));
    col += vec3(0.09, 0.07, 0.05) * sun;
    float edgeFres = pow(clamp(length(vLocalDir.xy), 0.0, 1.0), 2.8);
    col = mix(col, vec3(0.95, 0.89, 0.87), edgeFres * 0.24);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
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

  // Start with warm studio fallback env map, then swap cleanly to real `orb-env-dawn.webp`
  let envRT = buildWarmStudioEnvMap(pmrem);
  scene.environment = envRT.texture;
  let envRawTex = null;
  let innerTex = null;
  let destroyed = false;

  // Lighting tuned for translucent rose-copper dawn crystal
  const hemi = new THREE.HemisphereLight(0xfff7f0, 0x9db0c4, 1.45);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff6ed, 2.6);
  keyLight.position.set(-3.2, 4.2, 5.2);
  scene.add(keyLight);

  const blushFill = new THREE.PointLight(0xe3bdb0, 4.2, 10, 1.5);
  blushFill.position.set(2.4, 1.4, 2.2);
  scene.add(blushFill);

  const goldRim = new THREE.PointLight(0xe2b6a6, 5.0, 12, 1.5);
  goldRim.position.set(-2.2, -1.6, 2.4);
  scene.add(goldRim);

  // Root anchor seated precisely inside the 4-prong spire cradle
  const orbGroup = new THREE.Group();
  scene.add(orbGroup);

  // Sub-group that bobs gently as one cohesive crystal assembly
  const assembly = new THREE.Group();
  orbGroup.add(assembly);

  // ── Internal Parallax Refraction Dome (`BackSide`, r=0.985, flush against crystal shell) ──
  const innerDomeGeo = new THREE.SphereGeometry(0.985, 64, 64);
  const innerDomeMat = new THREE.ShaderMaterial({
    vertexShader: INNER_DOME_VERT,
    fragmentShader: INNER_DOME_FRAG,
    uniforms: {
      uInnerMap: { value: null },
      uEnvMap: { value: null },
      uHasInner: { value: 0.0 },
      uHasEnv: { value: 0.0 },
      uParallax: { value: new THREE.Vector2(0, 0) },
    },
    side: THREE.BackSide,
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });
  const innerDome = new THREE.Mesh(innerDomeGeo, innerDomeMat);
  innerDome.renderOrder = 0;
  assembly.add(innerDome);

  // ── 100% Real Three.js Physical Glass Sphere (`SphereGeometry(1, 96, 96)`) ──
  // Uses clear physical glazing over the Snell-refracted inner dome (zero transmission
  // render-target artifacts across scissored viewports, razor-sharp on all GPUs).
  const orbGeo = new THREE.SphereGeometry(1, 96, 96);
  const orbMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 0.0,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    ior: 1.48,
    roughness: 0.04,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    iridescence: 0.65,
    iridescenceIOR: 1.35,
    envMapIntensity: 1.85,
  });
  const crystalOrb = new THREE.Mesh(orbGeo, orbMat);
  crystalOrb.renderOrder = 3;
  assembly.add(crystalOrb);

  // Subtle warm blush-gold upper rim matching `Section 4.png` (ZERO dark outline!)
  const upperRimGeo = new THREE.SphereGeometry(1.008, 64, 64);
  const upperRimMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: RIM_FLARE_FRAG,
    uniforms: {
      uIntensity: { value: 0.22 },
      uTime: { value: 0 },
      uTopBias: { value: 0.65 },
      uColorA: { value: new THREE.Color(0xf2d5c8) },
      uColorB: { value: new THREE.Color(0xfff4ea) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const upperRimShell = new THREE.Mesh(upperRimGeo, upperRimMat);
  upperRimShell.renderOrder = 4;
  assembly.add(upperRimShell);

  // Crisp delicate lower-left warm white sun-glint specular sprite
  const glintTex = createSunGlintTexture();
  const glintMat = new THREE.SpriteMaterial({
    map: glintTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
  });
  const sunGlint = new THREE.Sprite(glintMat);
  sunGlint.position.set(-0.48, -0.34, 0.88);
  sunGlint.scale.set(0.48, 0.48, 1);
  sunGlint.renderOrder = 6;
  assembly.add(sunGlint);

  // Soft tiny upper-left secondary specular pearl dot
  const miniGlintMat = new THREE.SpriteMaterial({
    map: glintTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
  });
  const miniGlint = new THREE.Sprite(miniGlintMat);
  miniGlint.position.set(-0.32, 0.52, 0.84);
  miniGlint.scale.set(0.24, 0.24, 1);
  miniGlint.renderOrder = 6;
  assembly.add(miniGlint);

  // ── PHASE 1: Blush-rose luminous core pulse + drifting micro data points ──
  const coreGeo = new THREE.SphereGeometry(0.48, 36, 36);
  const coreMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: CORE_GLOW_FRAG,
    uniforms: {
      uOpacity: { value: 0.0 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xe3a8a4) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 1;
  assembly.add(coreMesh);

  const dataCount = 46;
  const dataPos = new Float32Array(dataCount * 3);
  const dataBase = [];
  for (let i = 0; i < dataCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 0.24 + Math.random() * 0.54;
    dataBase.push({ theta, phi, r, speed: 0.24 + Math.random() * 0.42 });
    dataPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    dataPos[i * 3 + 1] = r * Math.cos(phi);
    dataPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const dataGeo = new THREE.BufferGeometry();
  dataGeo.setAttribute('position', new THREE.BufferAttribute(dataPos, 3));
  const dataMat = new THREE.PointsMaterial({
    map: glintTex,
    color: 0xffebd9,
    size: 4.0,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dataPoints = new THREE.Points(dataGeo, dataMat);
  dataPoints.renderOrder = 2;
  assembly.add(dataPoints);

  // ── PHASE 2: Warm golden-blush solar flare rim glow (#E2B6A6) ──
  const flareGeo = new THREE.SphereGeometry(1.06, 64, 64);
  const flareMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: RIM_FLARE_FRAG,
    uniforms: {
      uIntensity: { value: 0.0 },
      uTime: { value: 0 },
      uTopBias: { value: 0.0 },
      uColorA: { value: new THREE.Color(0xe2b6a6) },
      uColorB: { value: new THREE.Color(0xfff1dc) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flareMesh = new THREE.Mesh(flareGeo, flareMat);
  flareMesh.renderOrder = 5;
  assembly.add(flareMesh);

  const solarRingGeo = new THREE.TorusGeometry(1.09, 0.024, 16, 96);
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
  assembly.add(solarRing);

  // ── PHASE 3: Rotating architectural icosahedron wireframe lattice inside glass ──
  const icoBaseGeo = new THREE.IcosahedronGeometry(0.68, 1);
  const icoWireGeo = new THREE.WireframeGeometry(icoBaseGeo);
  const icoMat = new THREE.LineBasicMaterial({
    color: 0xfff0e6,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const lattice = new THREE.LineSegments(icoWireGeo, icoMat);
  lattice.renderOrder = 2;
  assembly.add(lattice);

  const icoInnerGeo = new THREE.OctahedronGeometry(0.35, 0);
  const icoInnerMat = new THREE.MeshStandardMaterial({
    color: 0xe2b6a6,
    emissive: 0xd89d9d,
    emissiveIntensity: 0.35,
    metalness: 0.85,
    roughness: 0.22,
    transparent: true,
    opacity: 0.0,
  });
  const icoCore = new THREE.Mesh(icoInnerGeo, icoInnerMat);
  icoCore.renderOrder = 2;
  assembly.add(icoCore);

  // ── PHASE 4: Sleek closed-loop brushed blush-gold orbital rings outside orb ──
  const orbitGroup = new THREE.Group();
  orbitGroup.rotation.x = Math.PI * 0.35;
  orbitGroup.rotation.z = -Math.PI * 0.14;
  assembly.add(orbitGroup);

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
  loopRing.renderOrder = 7;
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

  const loopHaloGeo = new THREE.TorusGeometry(1.54, 0.009, 10, 128);
  const loopHaloMat = new THREE.MeshBasicMaterial({
    color: 0xd89d9d,
    transparent: true,
    opacity: 0.0,
  });
  const loopHalo = new THREE.Mesh(loopHaloGeo, loopHaloMat);
  loopHalo.rotation.x = -Math.PI * 0.25;
  orbitGroup.add(loopHalo);

  // Load real dawn cloud zenith & slate-blue mountain equirectangular env map
  const loader = new THREE.TextureLoader();

  loader.load(
    ORB_ASSETS.env,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      envRawTex = tex;

      const nextRT = pmrem.fromEquirectangular(tex);
      const prevRT = envRT;
      envRT = nextRT;
      scene.environment = envRT.texture;
      prevRT?.dispose();

      innerDomeMat.uniforms.uEnvMap.value = tex;
      innerDomeMat.uniforms.uHasEnv.value = 1.0;
    },
    undefined,
    () => {
      // Keep warm studio fallback active
    }
  );

  // Load crisp inner reflection crop for parallax refractive interior dome
  loader.load(
    ORB_ASSETS.inner,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      innerTex = tex;
      innerDomeMat.uniforms.uInnerMap.value = tex;
      innerDomeMat.uniforms.uHasInner.value = 1.0;
    },
    undefined,
    () => {
      // Fallback remains `envRawTex` or shader gradient
    }
  );

  // GSAP-tweened phase weights [w1, w2, w3, w4]
  let currentPhase = 1;
  const weights = { w1: 1, w2: 0, w3: 0, w4: 0 };

  const tweenToPhase = (phaseNum) => {
    const n = Math.max(1, Math.min(4, Number(phaseNum) || 1));
    currentPhase = n;
    gsap.to(weights, {
      w1: n === 1 ? 1 : 0,
      w2: n === 2 ? 1 : 0,
      w3: n === 3 ? 1 : 0,
      w4: n === 4 ? 1 : 0,
      duration: 0.68,
      ease: 'power3.out',
      overwrite: true,
    });
  };

  const syncAnchor = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();

    const fitted = computeFittedRect({ width: safeW, height: safeH }, imgEl);
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const visibleH = 2 * Math.tan(vFov / 2) * camera.position.z;
    const visibleW = visibleH * camera.aspect;

    const px = fitted.x + ORB_ANCHOR.centerX * fitted.width;
    const py = fitted.y + ORB_ANCHOR.centerY * fitted.height;

    const ndcX = (px / safeW) * 2 - 1;
    const ndcY = -((py / safeH) * 2 - 1);

    orbGroup.position.x = ndcX * visibleW * 0.5;
    orbGroup.position.y = ndcY * visibleH * 0.5;

    const radiusPxX = ORB_ANCHOR.radiusNormX * fitted.width;
    const radiusPxY = ORB_ANCHOR.radiusNormY * fitted.height;
    const radiusPx = Math.max(radiusPxX, (radiusPxX + radiusPxY) * 0.5);
    const radiusWorld = (radiusPx / safeH) * visibleH;
    orbGroup.scale.setScalar(Math.max(0.45, Math.min(2.1, radiusWorld)));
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
      const { w1, w2, w3, w4 } = weights;

      // Subtle floating levitation inside the 4-prong cradle
      const bob = Math.sin(time * 1.1) * 0.04;
      assembly.position.y = bob;

      // Gentle pointer orbit + counter-rotating internal refraction dome for real glass depth
      orbGroup.rotation.y += (pointer.lx * 0.24 - orbGroup.rotation.y) * 0.06;
      orbGroup.rotation.x += (-pointer.ly * 0.16 - orbGroup.rotation.x) * 0.06;

      innerDome.rotation.y = -pointer.lx * 0.28 + Math.sin(time * 0.22) * 0.06;
      innerDome.rotation.x = pointer.ly * 0.18;
      innerDomeMat.uniforms.uParallax.value.set(-pointer.lx, pointer.ly);

      // Subtle specular shift on lower-left sun glint
      sunGlint.position.x = -0.48 + pointer.lx * 0.08;
      sunGlint.position.y = -0.34 + pointer.ly * 0.06;
      miniGlint.position.x = -0.32 + pointer.lx * 0.05;
      miniGlint.position.y = 0.52 + pointer.ly * 0.04;

      // Upper blush-gold rim
      upperRimMat.uniforms.uTime.value = time;
      upperRimMat.uniforms.uIntensity.value = 0.55 + w2 * 0.35 + w4 * 0.15;

      // Phase 1: blush-rose luminous core pulse + drifting micro data points
      const coreColor = coreMat.uniforms.uColor.value;
      coreColor.setHex(0xe3a8a4).lerp(new THREE.Color(0xe2b6a6), w2 * 0.85);
      coreMat.uniforms.uTime.value = time;
      coreMat.uniforms.uOpacity.value = 0.16 + w1 * 0.52 + w2 * 0.34 + w4 * 0.18;
      coreMesh.scale.setScalar(0.86 + w1 * 0.16 + w2 * 0.20 + Math.sin(time * 1.65) * 0.035);

      const posAttr = dataGeo.attributes.position;
      for (let i = 0; i < dataCount; i++) {
        const b = dataBase[i];
        const th = b.theta + time * b.speed;
        const rr = b.r * (0.94 + 0.06 * Math.sin(time * 1.25 + i));
        posAttr.setXYZ(
          i,
          rr * Math.sin(b.phi) * Math.cos(th),
          rr * Math.cos(b.phi),
          rr * Math.sin(b.phi) * Math.sin(th)
        );
      }
      posAttr.needsUpdate = true;
      dataMat.opacity = 0.08 + w1 * 0.72 + w4 * 0.14;

      // Phase 2: warm golden-blush solar flare rim glow (#E2B6A6)
      flareMat.uniforms.uTime.value = time;
      flareMat.uniforms.uIntensity.value = w2 * 1.05;
      solarRingMat.opacity = w2 * 0.62;
      solarRing.rotation.z = time * 0.52;
      goldRim.intensity = 5.0 + w2 * 9.5;

      // Phase 3: architectural icosahedron wireframe lattice
      lattice.visible = w3 > 0.01;
      icoCore.visible = w3 > 0.01;
      icoMat.opacity = w3 * 0.82;
      icoInnerMat.opacity = w3 * 0.88;
      lattice.rotation.y = time * 0.42;
      lattice.rotation.x = time * 0.24;
      icoCore.rotation.y = -time * 0.58;
      icoCore.rotation.z = time * 0.34;

      // Phase 4: brushed blush-gold exterior orbital rings
      orbitGroup.visible = w4 > 0.01;
      loopMat.opacity = w4 * 0.96;
      cometMat.opacity = w4 * 0.98;
      loopHaloMat.opacity = w4 * 0.58;
      const orbitAngle = time * 1.48;
      comet.position.set(Math.cos(orbitAngle) * 1.38, Math.sin(orbitAngle) * 1.38, 0);
      loopHalo.rotation.z = -time * 0.56;
    },
    dispose() {
      destroyed = true;
      gsap.killTweensOf(weights);
      envRT?.dispose();
      envRawTex?.dispose();
      innerTex?.dispose();
      glintTex.dispose();
      innerDomeGeo.dispose();
      innerDomeMat.dispose();
      orbGeo.dispose();
      orbMat.dispose();
      upperRimGeo.dispose();
      upperRimMat.dispose();
      glintMat.dispose();
      miniGlintMat.dispose();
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
    getPhase() {
      return currentPhase;
    },
    setPhase(phase) {
      tweenToPhase(phase);
    },
    setAnchor({ centerX, centerY, radiusNormX, radiusNormY, radiusNorm }) {
      if (typeof centerX === 'number') ORB_ANCHOR.centerX = centerX;
      if (typeof centerY === 'number') ORB_ANCHOR.centerY = centerY;
      if (typeof radiusNormX === 'number') ORB_ANCHOR.radiusNormX = radiusNormX;
      if (typeof radiusNormY === 'number') ORB_ANCHOR.radiusNormY = radiusNormY;
      if (typeof radiusNorm === 'number') {
        ORB_ANCHOR.radiusNormX = radiusNorm;
        ORB_ANCHOR.radiusNormY = radiusNorm;
      }
      const rect = element.getBoundingClientRect();
      syncAnchor(rect.width, rect.height);
    },
    destroy() {
      stage.remove(record);
    },
  };
}
