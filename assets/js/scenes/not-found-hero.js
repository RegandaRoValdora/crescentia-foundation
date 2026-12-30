import * as THREE from 'three';

/**
 * 100% root-relative asset paths so nested unknown URLs (e.g. /docs/old/page)
 * always resolve cleanly from the domain root.
 */
const ASSETS = {
  island: '/assets/art/404-hero-island.webp',
  islandDepth: '/assets/art/404-hero-island-depth.webp',
  clouds: '/assets/art/updates-clouds.webp',
  envDawn: '/assets/art/orb-env-dawn.webp',
};

const CAM_FOV = 34;
const BASE_CAM_Z = 8.4;
const BACK_CLOUD_Z = -1.85;
const ISLAND_Z = 0.0;
const DEPTH_SCALE = 0.24; // Subtle relief + 3-tap horizontal smoothing keeps fluted pillar razor-straight
const MOTES_COUNT = 48;
const IDLE_TIMEOUT_MS = 2500;
const COMPASS_RING_RADIUS = 0.24;
const COMPASS_RING_TUBE = 0.008;

/**
 * Exact measured flat circular marble pillar cap bounds inside `404-hero-island.webp`
 * (`820×695`, aspect `1.17986`; WebGL bottom-up UV: v=0 bottom, v=1 top) from `p7-assets` (#59).
 * Depth map value at cap center is flat `217/255 = 0.8510` -> displaced Z = `+0.1226`.
 */
const DEFAULT_CAP_UV = {
  uCap: 0.49887,
  vCapTop: 0.98178,
  vCapCenter: 0.95862,
  capWidthFrac: 0.15293,
  capHeightFrac: 0.04632,
};

const NEEDLE_PALETTE = {
  idleColor: new THREE.Color(0xe2b6a6),     // brushed blush-gold
  warmColor: new THREE.Color(0xd89d9d),     // soft rose-pearl
  idleEmissive: new THREE.Color(0x9e5e5e),  // dusty rose
  warmEmissive: new THREE.Color(0xc97b7f),  // warm rose-pearl glow
  idleEmissiveInt: 0.08,
  warmEmissiveInt: 0.36,
  moteA: new THREE.Color(0xfcf9f6),         // warm ivory
  moteB: new THREE.Color(0xe2b6a6),         // blush-gold
  moteWarmB: new THREE.Color(0xd89d9d),     // rose-pearl
};

function createEmptyTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft 128×128 radial CanvasTexture for THREE.Points and subtle ambient cap glow.
 * Guarantees zero un-mapped or hard-edged square sprites.
 */
function createGlowSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size * 0.5;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 253, 250, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 245, 236, 0.84)');
  grad.addColorStop(0.54, 'rgba(232, 194, 180, 0.32)');
  grad.addColorStop(0.82, 'rgba(216, 157, 157, 0.07)');
  grad.addColorStop(1.0, 'rgba(216, 157, 157, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft warm-ivory / blush-gold radial glow disc for the marble pillar cap surface.
 */
function createCapGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size * 0.5;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 251, 245, 0.92)');
  grad.addColorStop(0.28, 'rgba(244, 214, 198, 0.58)');
  grad.addColorStop(0.60, 'rgba(226, 182, 166, 0.20)');
  grad.addColorStop(1.0, 'rgba(226, 182, 166, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight self-contained procedural dawn PMREM environment fallback
 * used until/unless `/assets/art/orb-env-dawn.webp` finishes loading.
 */
function buildProceduralDawnEnvMap(pmrem) {
  if (!pmrem) return null;
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xf6ede7);

  const disposables = [];
  const addBouncePanel = (color, pos, rot, size) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1]);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Warm upper-left key sky panel, soft blush horizon wrap, warm alabaster floor bounce
  addBouncePanel(0xfffaf3, [-4.5, 5.2, 4.0], [Math.PI * 0.24, Math.PI * 0.22, 0], [8, 6]);
  addBouncePanel(0xefd1c6, [5.0, 1.4, 2.0], [0, -Math.PI * 0.42, 0], [9, 6]);
  addBouncePanel(0xe2b6a6, [0.0, 0.6, -6.0], [0, 0, 0], [12, 5]);
  addBouncePanel(0xe8dcd6, [0.0, -4.5, 0.0], [-Math.PI * 0.5, 0, 0], [14, 14]);
  addBouncePanel(0xffffff, [2.2, 4.6, 5.2], [Math.PI * 0.28, -Math.PI * 0.16, 0], [3.6, 2.2]);

  const rt = pmrem.fromScene(envScene, 0.04);
  for (const item of disposables) {
    item.dispose();
  }
  return rt;
}

function frustumSizeAt(z, camZ, fovDeg, aspect) {
  const dist = Math.max(0.5, camZ - z);
  const h = 2 * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * dist;
  return { w: h * aspect, h };
}

function shortestAngleDelta(target, current) {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

/* -------------------------------------------------------------------------- */
/*  Layer 1: Back Cloud Bank (z = -1.85, 4-edge dissolve into #F9F5F0)        */
/* -------------------------------------------------------------------------- */

const CLOUD_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUD_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDriftSpeed;

  varying vec2 vUv;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(
      0.211324865405187,
      0.366025403784439,
     -0.577350269189626,
      0.024390243902439
    );
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(i);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  void main() {
    vec2 baseUv = vUv;

    // Gentle organic wisp breathing across distant cloud crests
    float wispA = snoise(vec2(baseUv.x * 4.2 + uTime * 0.036 * uDriftSpeed, baseUv.y * 2.8 - uTime * 0.014));
    float wispB = snoise(vec2(baseUv.x * 8.4 - uTime * 0.024 * uDriftSpeed, baseUv.y * 4.9 + uTime * 0.018));
    float wisp = wispA * 0.65 + wispB * 0.35;

    vec2 uv = clamp(baseUv + vec2(wisp * 0.006, wisp * 0.003), 0.001, 0.999);
    vec4 tex = texture2D(uMap, uv);
    float alpha = tex.a;
    if (alpha < 0.003) discard;

    // Warm Ivory (#F9F5F0) and quiet blush sky harmony
    vec3 ivoryBg = vec3(0.976, 0.961, 0.941);
    vec3 color = mix(ivoryBg, tex.rgb, 0.80);
    color = mix(color, vec3(0.965, 0.922, 0.905), 0.18);

    // Subtle serene dawn warmth centered softly behind the sundial island
    float centerGlow = exp(-pow((vUv.x - 0.5) / 0.28, 2.0)) * smoothstep(0.15, 0.82, vUv.y);
    color = mix(color, vec3(0.996, 0.978, 0.958), clamp(centerGlow * 0.18, 0.0, 0.20));

    // Smooth 4-edge dissolve into #F9F5F0 — zero hard rectangular boundaries
    float edgeX = smoothstep(0.0, 0.11, vUv.x) * smoothstep(1.0, 0.89, vUv.x);
    float edgeBottom = smoothstep(0.0, 0.26, vUv.y);
    float edgeTop = smoothstep(1.0, 0.78, vUv.y);

    float wispMod = 1.0 + wisp * 0.10;
    float finalAlpha = clamp(alpha * edgeX * edgeBottom * edgeTop * wispMod * uOpacity, 0.0, 1.0);
    if (finalAlpha < 0.003) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 2: 2.5D Alabaster Sundial Island (z = 0.0, straight central pillar) */
/* -------------------------------------------------------------------------- */

const ISLAND_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;

  varying vec2 vUv;

  float fallbackIslandDepth(vec2 uv) {
    // Central vertical fluted pillar spine stays razor-straight along x = 0.5
    float pillar = exp(-pow((uv.x - 0.5) / 0.095, 2.0)) *
                   smoothstep(0.36, 0.44, uv.y) *
                   (1.0 - smoothstep(0.80, 0.88, uv.y));
    // Front-left stone stairs gently closer
    float stairs = smoothstep(0.56, 0.22, uv.x) *
                   smoothstep(0.18, 0.42, uv.y) *
                   (1.0 - smoothstep(0.52, 0.66, uv.y));
    // Lower rocky crags mid depth
    float crags = exp(-pow((uv.x - 0.5) / 0.34, 2.0)) *
                  smoothstep(0.04, 0.24, uv.y) *
                  (1.0 - smoothstep(0.42, 0.58, uv.y));

    return clamp(0.18 + max(pillar * 0.70, max(stairs * 0.56, crags * 0.40)), 0.0, 1.0);
  }

  void main() {
    vUv = uv;
    vec2 pUv = clamp(uv, 0.002, 0.998);
    float d = fallbackIslandDepth(pUv);

    if (uHasDepth > 0.5) {
      // 3-tap horizontal smoothing ensures the central fluted sundial pillar stays razor-straight
      float dC = texture2D(uDepth, pUv).r;
      float dL = texture2D(uDepth, clamp(pUv - vec2(0.015, 0.0), 0.002, 0.998)).r;
      float dR = texture2D(uDepth, clamp(pUv + vec2(0.015, 0.0), 0.002, 0.998)).r;
      d = dC * 0.5 + (dL + dR) * 0.25;
    }

    float edgePin =
      smoothstep(0.0, 0.05, uv.x) * smoothstep(1.0, 0.95, uv.x) *
      smoothstep(0.0, 0.05, uv.y) * smoothstep(1.0, 0.95, uv.y);

    float zOffset = (d - 0.34) * uDepthScale * mix(0.18, 1.0, edgePin);
    vec3 displaced = position + vec3(0.0, 0.0, zOffset);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const ISLAND_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform vec2 uMouse;
  uniform float uWarmTint;
  uniform vec2 uCapUv;

  varying vec2 vUv;

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float alpha = tex.a;

    // Gentle edge feather only at extreme outer borders so detached pebbles remain crisp
    float edgeFade =
      smoothstep(0.0, 0.022, uv.x) * smoothstep(1.0, 0.978, uv.x) *
      smoothstep(0.0, 0.022, uv.y) * smoothstep(1.0, 0.978, uv.y);
    alpha *= edgeFade;
    if (alpha < 0.004) discard;

    vec3 color = tex.rgb;

    // Soft pseudo-normal dawn relief shading reacting quietly to cursor position
    if (uHasDepth > 0.5) {
      vec2 e = vec2(0.008, 0.008);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 2.5, (dD - dU) * 1.9, 1.0));
      vec3 keyDir = normalize(vec3(-0.36 + uMouse.x * 0.42, 0.56 + uMouse.y * 0.24, 0.78));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.52) * 0.10;
      color += mix(vec3(0.95, 0.87, 0.84), vec3(1.0, 0.985, 0.964), ndl) * relief;
    }

    // Subtle warm rose-pearl bounce on the top of the marble pillar cap beneath the floating needle
    vec2 capQ = (uv - uCapUv) / vec2(0.11, 0.075);
    float capSpill = exp(-dot(capQ, capQ) * 1.8);
    vec3 spillColor = mix(vec3(0.985, 0.925, 0.892), vec3(0.92, 0.76, 0.75), uWarmTint);
    color = mix(color, spillColor, capSpill * (0.12 + uWarmTint * 0.14));

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 3: Sculpted 3D Blush-Gold Compass Assembly                           */
/* -------------------------------------------------------------------------- */

function createCompassAssembly() {
  const compassRoot = new THREE.Group();
  const compassTilt = new THREE.Group();
  compassRoot.add(compassTilt);

  // Materials — brushed blush-gold & warm matte alabaster-ivory (ZERO transmission)
  const northMat = new THREE.MeshStandardMaterial({
    color: NEEDLE_PALETTE.idleColor.clone(),
    metalness: 0.82,
    roughness: 0.24,
    emissive: NEEDLE_PALETTE.idleEmissive.clone(),
    emissiveIntensity: NEEDLE_PALETTE.idleEmissiveInt,
    envMapIntensity: 1.45,
    flatShading: true,
  });

  const southMat = new THREE.MeshStandardMaterial({
    color: 0xf4ece6,
    metalness: 0.28,
    roughness: 0.44,
    envMapIntensity: 0.92,
    flatShading: true,
  });

  const pivotMat = new THREE.MeshStandardMaterial({
    color: 0xe6beae,
    metalness: 0.86,
    roughness: 0.20,
    emissive: 0x9e5e5e,
    emissiveIntensity: 0.06,
    envMapIntensity: 1.55,
  });

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xe8c7b6,
    metalness: 0.84,
    roughness: 0.22,
    emissive: 0xa67468,
    emissiveIntensity: 0.05,
    envMapIntensity: 1.6,
  });

  const northPipMat = new THREE.MeshStandardMaterial({
    color: 0xdda29d,
    metalness: 0.85,
    roughness: 0.22,
    emissive: 0x9e5e5e,
    emissiveIntensity: 0.14,
    envMapIntensity: 1.5,
  });

  const cardinalPipMat = new THREE.MeshStandardMaterial({
    color: 0xead0c2,
    metalness: 0.78,
    roughness: 0.26,
    envMapIntensity: 1.4,
  });

  // Floating equatorial dial ring + 4 cardinal jewel pips
  const dialGroup = new THREE.Group();
  dialGroup.renderOrder = 4;
  compassTilt.add(dialGroup);

  const ringGeo = new THREE.TorusGeometry(COMPASS_RING_RADIUS, COMPASS_RING_TUBE, 16, 64);
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.renderOrder = 4;
  dialGroup.add(ringMesh);

  // Subtle inner hairline accent ring tilted orthogonally? Keep single serene equatorial ring per quiet-luxury restraint
  const northPipGeo = new THREE.OctahedronGeometry(0.017, 0);
  const cardinalPipGeo = new THREE.OctahedronGeometry(0.012, 0);
  const pipSpecs = [
    { x: 0, y: COMPASS_RING_RADIUS, geo: northPipGeo, mat: northPipMat },
    { x: 0, y: -COMPASS_RING_RADIUS, geo: cardinalPipGeo, mat: cardinalPipMat },
    { x: COMPASS_RING_RADIUS, y: 0, geo: cardinalPipGeo, mat: cardinalPipMat },
    { x: -COMPASS_RING_RADIUS, y: 0, geo: cardinalPipGeo, mat: cardinalPipMat },
  ];
  for (const spec of pipSpecs) {
    const pip = new THREE.Mesh(spec.geo, spec.mat);
    pip.position.set(spec.x, spec.y, 0);
    pip.renderOrder = 5;
    dialGroup.add(pip);
  }

  // Needle Assembly (rotates around Z so angle = 0 is +Y North, angle = PI is -Y Return Home)
  const needleGroup = new THREE.Group();
  needleGroup.rotation.z = Math.PI; // Calmly point down toward Return Home from frame 1
  compassTilt.add(needleGroup);

  // North Pointer — 4-faceted brushed blush-gold diamond cone
  const northLen = 0.205;
  const needleHalfW = 0.044;
  const northGeo = new THREE.ConeGeometry(needleHalfW, northLen, 4);
  const northMesh = new THREE.Mesh(northGeo, northMat);
  northMesh.position.set(0, northLen * 0.5, 0);
  northMesh.rotation.y = Math.PI * 0.25; // Flat beveled ridges catch upper-left dawn key light cleanly
  northMesh.scale.set(1.0, 1.0, 0.52);
  northMesh.renderOrder = 5;
  needleGroup.add(northMesh);

  // South Counterweight — 4-faceted warm matte alabaster-ivory cone
  const southLen = 0.175;
  const southGeo = new THREE.ConeGeometry(needleHalfW, southLen, 4);
  const southMesh = new THREE.Mesh(southGeo, southMat);
  southMesh.position.set(0, -southLen * 0.5, 0);
  southMesh.rotation.set(0, Math.PI * 0.25, Math.PI);
  southMesh.scale.set(1.0, 1.0, 0.52);
  southMesh.renderOrder = 5;
  needleGroup.add(southMesh);

  // Turned Pivot Cap Pin — brushed blush-gold jewel cap
  const pivotGeo = new THREE.SphereGeometry(0.032, 24, 24);
  const pivotMesh = new THREE.Mesh(pivotGeo, pivotMat);
  pivotMesh.position.set(0, 0, 0.018);
  pivotMesh.scale.set(1.0, 1.0, 0.72);
  pivotMesh.renderOrder = 6;
  needleGroup.add(pivotMesh);

  // Subtle back pivot cap so tilt reveals finished solid jewelry craftsmanship
  const pivotBackMesh = new THREE.Mesh(pivotGeo, pivotMat);
  pivotBackMesh.position.set(0, 0, -0.014);
  pivotBackMesh.scale.set(0.92, 0.92, 0.60);
  pivotBackMesh.renderOrder = 4;
  needleGroup.add(pivotBackMesh);

  return {
    root: compassRoot,
    tilt: compassTilt,
    dialGroup,
    needleGroup,
    northMat,
    ringMat,
    northPipMat,
    dispose() {
      ringGeo.dispose();
      northPipGeo.dispose();
      cardinalPipGeo.dispose();
      northGeo.dispose();
      southGeo.dispose();
      pivotGeo.dispose();
      northMat.dispose();
      southMat.dispose();
      pivotMat.dispose();
      ringMat.dispose();
      northPipMat.dispose();
      cardinalPipMat.dispose();
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Layer 4: 48 Radial-Textured Dawn Motes                                    */
/* -------------------------------------------------------------------------- */

function createDawnMotes(glowTex) {
  const positions = new Float32Array(MOTES_COUNT * 3);
  const colors = new Float32Array(MOTES_COUNT * 3);
  const seeds = [];
  const tmp = new THREE.Color();

  for (let i = 0; i < MOTES_COUNT; i++) {
    const nearPillar = i < Math.floor(MOTES_COUNT * 0.45);
    const phase = Math.random() * Math.PI * 2;
    const progress = Math.random();
    const spreadX = nearPillar
      ? (Math.random() - 0.5) * 1.4
      : (Math.random() - 0.5) * 7.6;

    positions[i * 3] = spreadX;
    positions[i * 3 + 1] = -0.6 + progress * 2.4;
    positions[i * 3 + 2] = -0.45 + Math.random() * 1.45;

    const mixWeight = (i % 7) / 6;
    tmp.copy(NEEDLE_PALETTE.moteA).lerp(NEEDLE_PALETTE.moteB, mixWeight);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;

    seeds.push({
      nearPillar,
      baseX: spreadX,
      baseZ: positions[i * 3 + 2],
      mixWeight,
      phase,
      progress,
      riseSpeed: 0.06 + Math.random() * 0.075,
      ampX: 0.06 + Math.random() * 0.16,
      ampZ: 0.03 + Math.random() * 0.07,
      swayFreq: 0.30 + Math.random() * 0.38,
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    map: glowTex,
    size: 5.0,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 7;
  return { points, geo, mat, seeds };
}

/* -------------------------------------------------------------------------- */
/*  Public Scene Factory                                                       */
/* -------------------------------------------------------------------------- */

export function initNotFoundHero(glStage) {
  const element =
    document.querySelector('#not-found-hero [data-gl-scene="not-found-hero"]') ||
    document.querySelector('[data-gl-scene="not-found-hero"]');
  if (!glStage?.isSupported?.() || !element) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 40);
  camera.position.set(0, 0, BASE_CAM_Z);

  // Soft dawn lighting for the brushed blush-gold compass assembly
  const hemiLight = new THREE.HemisphereLight(0xfcf9f6, 0xe8dcd6, 1.35);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff5ec, 1.85);
  keyLight.position.set(-3.2, 4.4, 5.2);
  scene.add(keyLight);

  const roseLight = new THREE.DirectionalLight(0xe2b6a6, 0.95);
  roseLight.position.set(3.2, -1.6, 3.6);
  scene.add(roseLight);

  const pmrem = glStage.getPMREMGenerator?.() || null;
  let envRT = buildProceduralDawnEnvMap(pmrem);
  if (envRT) {
    scene.environment = envRT.texture;
  }

  // Placeholders & procedural radial textures
  const placeholderIsland = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const placeholderClouds = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();
  const capGlowTex = createCapGlowTexture();

  // Layer 1: Back Cloud Bank (z = -1.85)
  const backCloudGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const backCloudUniforms = {
    uMap: { value: placeholderClouds },
    uTime: { value: 0 },
    uOpacity: { value: 0.78 },
    uDriftSpeed: { value: 0.72 },
  };
  const backCloudMat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: backCloudUniforms,
    transparent: true,
    depthWrite: false,
  });
  const backCloudMesh = new THREE.Mesh(backCloudGeo, backCloudMat);
  backCloudMesh.position.set(0, -0.1, BACK_CLOUD_Z);
  backCloudMesh.renderOrder = 1;
  scene.add(backCloudMesh);

  // Island Assembly Group — pivoted right at the flat circular marble pillar cap
  const islandGroup = new THREE.Group();
  islandGroup.position.set(0, 0, ISLAND_Z);
  scene.add(islandGroup);

  // Layer 2: 2.5D Alabaster Sundial Island (z = 0.0 inside islandGroup)
  const islandGeo = new THREE.PlaneGeometry(1, 1, 48, 48);
  const islandUniforms = {
    uColor: { value: placeholderIsland },
    uDepth: { value: placeholderDepth },
    uHasDepth: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uWarmTint: { value: 0.0 },
    uCapUv: { value: new THREE.Vector2(DEFAULT_CAP_UV.uCap, DEFAULT_CAP_UV.vCapCenter) },
  };
  const islandMat = new THREE.ShaderMaterial({
    vertexShader: ISLAND_VERTEX,
    fragmentShader: ISLAND_FRAGMENT,
    uniforms: islandUniforms,
    transparent: true,
    depthWrite: false,
  });
  const islandMesh = new THREE.Mesh(islandGeo, islandMat);
  islandMesh.renderOrder = 2;
  islandGroup.add(islandMesh);

  // Ambient Marble Cap Glow — soft additive radial disc resting right on top of the flat circular cap
  const capGlowGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const capGlowMat = new THREE.MeshBasicMaterial({
    map: capGlowTex,
    color: new THREE.Color(0xf8dfd2),
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const capGlowMesh = new THREE.Mesh(capGlowGeo, capGlowMat);
  capGlowMesh.position.set(0, 0.008, 0.155); // Just ahead of pillar cap depth (+0.123)
  capGlowMesh.renderOrder = 3;
  islandGroup.add(capGlowMesh);

  // Layer 3: Sculpted 3D Blush-Gold Compass Assembly floating above the pillar cap
  const compass = createCompassAssembly();
  compass.root.position.set(0, 0.34, 0.23);
  islandGroup.add(compass.root);

  // Layer 4: 48 Radial-Textured Dawn Motes
  const motes = createDawnMotes(glowTex);
  scene.add(motes.points);

  // Start hidden until BOTH primary textures finish loading cleanly
  const setLayersVisible = (visible) => {
    backCloudMesh.visible = visible;
    islandMesh.visible = visible;
    capGlowMesh.visible = visible;
    compass.root.visible = visible;
    motes.points.visible = visible;
  };
  setLayersVisible(false);

  // Runtime state
  let islandTex = null;
  let depthTex = null;
  let cloudTex = null;
  let envRawTex = null;
  let islandReady = false;
  let cloudsReady = false;
  let readyFired = false;
  let destroyed = false;

  let islandAspect = 820 / 695;
  let cloudAspect = 1600 / 686;

  let viewW0 = 9.1;
  let viewH0 = 5.1;
  let baseBackY = -0.2;
  let baseCapWorldY = 0.72;
  let baseCompassLocalY = 0.34;
  let capWorldW = 0.32;

  let forcedTargetEl = null;
  let warmTintActive = false;
  let currentWarmTint = 0.0;
  let currentAngle = Math.PI; // Start calmly pointing straight down toward Return Home
  let dampedMX = 0;
  let dampedMY = 0;

  let lastPointerMoveMs = 0;
  let pointerInside = false;
  let lastClientX = 0;
  let lastClientY = 0;

  const tmpColor = new THREE.Color();
  const tmpMoteColor = new THREE.Color();
  const tmpProjVec = new THREE.Vector3();

  const onPointerMove = (event) => {
    lastPointerMoveMs = performance.now();
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    pointerInside = true;
  };

  const onPointerLeave = () => {
    pointerInside = false;
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerleave', onPointerLeave, { passive: true });

  const updateFraming = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    const aspect = safeW / safeH;

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    const f0 = frustumSizeAt(ISLAND_Z, BASE_CAM_Z, CAM_FOV, aspect);
    const fBack = frustumSizeAt(BACK_CLOUD_Z, BASE_CAM_Z, CAM_FOV, aspect);
    viewW0 = f0.w;
    viewH0 = f0.h;

    // Layer 1: Full-width gently oversized back cloud bank for horizontal drift + parallax
    const backW = Math.max(fBack.w * 1.28, fBack.h * cloudAspect * 0.62);
    const backH = backW / Math.max(cloudAspect, 0.5);
    backCloudMesh.scale.set(backW, backH, 1);
    baseBackY = -fBack.h * 0.04;
    backCloudMesh.position.y = baseBackY;

    // Align pillar cap & floating compass cleanly inside the `0` of the giant `404` watermark
    const elRect = element.getBoundingClientRect();
    const watermarkEl = document.querySelector('#not-found-hero .nf-watermark');
    const contentEl = document.querySelector('#not-found-hero .nf-content');

    let wmCenterFrac = 0.285;
    if (watermarkEl && elRect.height > 200) {
      const wmRect = watermarkEl.getBoundingClientRect();
      if (wmRect.height > 40) {
        const rawCenterFrac = (wmRect.top + wmRect.height * 0.48 - elRect.top) / elRect.height;
        wmCenterFrac = THREE.MathUtils.clamp(rawCenterFrac, 0.22, 0.42);
      }
    }

    let contentTopFrac = 0.64;
    if (contentEl && elRect.height > 200) {
      const cRect = contentEl.getBoundingClientRect();
      if (cRect.height > 40) {
        contentTopFrac = THREE.MathUtils.clamp((cRect.top - elRect.top) / elRect.height, 0.55, 0.80);
      }
    }

    // Compass floats near the upper-center bowl of the `0`; flat pillar cap rests just beneath it
    const capFrac = wmCenterFrac + 0.056;
    baseCapWorldY = (0.5 - capFrac) * f0.h;

    const maxBottomFrac = contentTopFrac - 0.015;
    const availBelowCap = Math.max(0.14, maxBottomFrac - capFrac) * f0.h;
    const desiredIslandH = Math.min(
      f0.h * 0.40,
      availBelowCap / Math.max(DEFAULT_CAP_UV.vCapCenter, 0.55)
    );
    const widthClamp = Math.min(
      1.0,
      (f0.w * 0.46) / Math.max(desiredIslandH * islandAspect, 0.01)
    );
    const islandH = Math.max(f0.h * 0.24, desiredIslandH * Math.max(0.70, widthClamp));
    const islandW = islandH * islandAspect;

    islandMesh.scale.set(islandW, islandH, 1);
    // Offset islandMesh inside islandGroup so the flat circular marble pillar cap sits at local (0, 0)
    islandMesh.position.set(
      -(DEFAULT_CAP_UV.uCap - 0.5) * islandW,
      -(DEFAULT_CAP_UV.vCapCenter - 0.5) * islandH,
      0
    );

    islandGroup.position.set(0, baseCapWorldY, ISLAND_Z);

    // Ambient marble cap glow disc hugging the exact elliptical marble plinth top
    capWorldW = Math.max(islandW * DEFAULT_CAP_UV.capWidthFrac, 0.24);
    const capWorldH = Math.max(islandH * DEFAULT_CAP_UV.capHeightFrac, capWorldW * 0.26);
    capGlowMesh.scale.set(capWorldW * 1.18, capWorldH * 1.28, 1);
    capGlowMesh.position.set(0, 0.008, 0.155);

    // Sculpted 3D compass hovering cleanly inside the `0` right above the marble cap
    const compassHoverGap = capWorldW * 0.56;
    baseCompassLocalY = Math.min(compassHoverGap, f0.h * 0.068);
    const compassScale = THREE.MathUtils.clamp(capWorldW / 0.36, 0.72, 1.16);
    compass.root.position.set(0, baseCompassLocalY, 0.23);
    compass.root.scale.setScalar(compassScale);

    setLayersVisible(islandReady && cloudsReady);
  };

  const checkReady = () => {
    if (destroyed || readyFired || !islandReady || !cloudsReady) return;
    readyFired = true;
    const rect = element.getBoundingClientRect();
    updateFraming(rect.width, rect.height);
    // Gate data-gl-ready on one rAF so WebGL paints cleanly before static fallback fades
    requestAnimationFrame(() => {
      if (destroyed) return;
      element.dataset.glReady = 'true';
    });
  };

  const loader = new THREE.TextureLoader();

  const configurePrimaryTex = (tex) => {
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace; // 1:1 sRGB match with static fallback <img>
    tex.premultiplyAlpha = false;
  };

  const configureHelperTex = (tex) => {
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
  };

  // Primary Texture 1: Alabaster Sundial Island
  loader.load(
    ASSETS.island,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      if (tex.image?.width && tex.image?.height) {
        islandAspect = tex.image.width / tex.image.height;
      }
      configurePrimaryTex(tex);
      islandTex = tex;
      islandUniforms.uColor.value = tex;
      islandReady = true;
      checkReady();
    },
    undefined,
    () => {
      delete element.dataset.glReady;
    }
  );

  // Primary Texture 2: Illuminated Dawn Cloud Bank (reused from browser cache)
  loader.load(
    ASSETS.clouds,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      if (tex.image?.width && tex.image?.height) {
        cloudAspect = tex.image.width / tex.image.height;
      }
      configurePrimaryTex(tex);
      cloudTex = tex;
      backCloudUniforms.uMap.value = tex;
      cloudsReady = true;
      checkReady();
    },
    undefined,
    () => {
      delete element.dataset.glReady;
    }
  );

  // Optional Helper Texture: Architectural Relief Depth Map (graceful procedural fallback)
  loader.load(
    ASSETS.islandDepth,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      configureHelperTex(tex);
      depthTex = tex;
      islandUniforms.uDepth.value = tex;
      islandUniforms.uHasDepth.value = 1.0;
    },
    undefined,
    () => {
      islandUniforms.uHasDepth.value = 0.0;
    }
  );

  // Optional Helper Texture: Dawn Equirectangular PMREM Env Map for metallic blush-gold reflections
  if (pmrem) {
    loader.load(
      ASSETS.envDawn,
      (tex) => {
        if (destroyed) {
          tex.dispose();
          return;
        }
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        const nextRT = pmrem.fromEquirectangular(tex);
        const prevRT = envRT;
        envRawTex = tex;
        envRT = nextRT;
        scene.environment = envRT.texture;
        prevRT?.dispose();
      },
      undefined,
      () => {
        // Keep safe procedural dawn env map active
      }
    );
  }

  const computeDesiredAngle = (rect, time) => {
    // Project floating compass center into viewport pixel coordinates
    compass.root.getWorldPosition(tmpProjVec);
    tmpProjVec.project(camera);
    const compassScreenX = rect.left + (tmpProjVec.x * 0.5 + 0.5) * rect.width;
    const compassScreenY = rect.top + (-tmpProjVec.y * 0.5 + 0.5) * rect.height;

    let targetEl = null;
    if (forcedTargetEl && forcedTargetEl.isConnected) {
      targetEl = forcedTargetEl;
    }

    const now = performance.now();
    const cursorRecent = pointerInside && lastPointerMoveMs > 0 && (now - lastPointerMoveMs) < IDLE_TIMEOUT_MS;

    let tx = null;
    let ty = null;
    let isIdle = false;

    if (targetEl) {
      const tRect = targetEl.getBoundingClientRect();
      if (tRect.width > 0 && tRect.height > 0) {
        tx = tRect.left + tRect.width * 0.5;
        ty = tRect.top + tRect.height * 0.5;
      }
    } else if (cursorRecent) {
      tx = lastClientX;
      ty = lastClientY;
    } else {
      isIdle = true;
      const homeEl = document.querySelector('[data-cta-home]');
      if (homeEl) {
        const hRect = homeEl.getBoundingClientRect();
        if (hRect.width > 0 && hRect.height > 0) {
          tx = hRect.left + hRect.width * 0.5;
          ty = hRect.top + hRect.height * 0.5;
        }
      }
    }

    if (tx === null || ty === null) {
      return Math.PI + Math.sin(time * 0.85) * 0.028;
    }

    const dx = tx - compassScreenX;
    const dy = -(ty - compassScreenY); // Flip DOM Y-down into WebGL Y-up
    const dist = Math.hypot(dx, dy);

    if (dist < 10) {
      return currentAngle;
    }

    // 0 = +Y (up), PI = -Y (down toward Return Home), -PI/2 = +X (right), +PI/2 = -X (left)
    let angle = Math.atan2(-dx, dy);
    if (isIdle) {
      // Quiet living breath when resting toward Return Home
      angle += Math.sin(time * 0.85) * 0.028;
    }
    return angle;
  };

  const record = glStage.add({
    id: 'not-found-hero',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      const dt = Math.min(pointer.dt || 0.016, 0.05);
      const damp06 = 1 - Math.exp(-3.8 * dt); // ~lerp 0.06 at 60fps for calm parallax
      const warmDamp = 1 - Math.exp(-5.0 * dt);
      const angleDamp = 1 - Math.exp(-6.8 * dt);

      const rawMX = THREE.MathUtils.clamp(pointer.lx ?? pointer.x ?? 0, -1, 1);
      const rawMY = THREE.MathUtils.clamp(pointer.ly ?? pointer.y ?? 0, -1, 1);
      dampedMX += (rawMX - dampedMX) * damp06;
      dampedMY += (rawMY - dampedMY) * damp06;

      // Subtle camera parallax framing
      camera.position.x = dampedMX * 0.14;
      camera.position.y = dampedMY * 0.08;
      camera.position.z = BASE_CAM_Z;
      camera.lookAt(0, 0.04, 0);

      // Layer 1: Back Cloud Bank gentle horizontal drift + opposite cursor parallax
      backCloudUniforms.uTime.value = time;
      backCloudMesh.position.x = Math.sin(time * 0.072) * 0.28 - dampedMX * 0.12;
      backCloudMesh.position.y = baseBackY + Math.cos(time * 0.054) * 0.04 - dampedMY * 0.04;

      // Layer 2: 2.5D Sundial Island serene sinusoidal levitation (±0.030 units) + damped cursor parallax
      const levitation = Math.sin(time * 1.12) * 0.030;
      islandGroup.position.x = dampedMX * 0.055;
      islandGroup.position.y = baseCapWorldY + levitation + dampedMY * 0.030;
      islandGroup.rotation.y = dampedMX * 0.028;
      islandGroup.rotation.x = -dampedMY * 0.016;

      // Warm rose-pearl tint transition (Explore Ana hover)
      const targetWarm = warmTintActive ? 1.0 : 0.0;
      currentWarmTint += (targetWarm - currentWarmTint) * warmDamp;

      islandUniforms.uMouse.value.set(dampedMX, dampedMY);
      islandUniforms.uWarmTint.value = currentWarmTint;

      // Ambient marble cap glow breathes softly in sync with levitation
      const glowBreath = 0.5 + 0.5 * Math.sin(time * 1.12 + 0.35);
      capGlowMat.opacity = 0.28 + glowBreath * 0.10 + currentWarmTint * 0.12;
      tmpColor.setHex(0xf8dfd2).lerp(NEEDLE_PALETTE.warmColor, currentWarmTint * 0.48);
      capGlowMat.color.copy(tmpColor);

      // Layer 3: Sculpted 3D Blush-Gold Compass Assembly
      // Subtle magnetic float lag above the plinth
      compass.root.position.y = baseCompassLocalY + Math.sin(time * 1.12 - 0.55) * 0.012;

      // Smooth rose-pearl blush warmth on the North pointer
      compass.northMat.color.copy(NEEDLE_PALETTE.idleColor).lerp(NEEDLE_PALETTE.warmColor, currentWarmTint);
      compass.northMat.emissive.copy(NEEDLE_PALETTE.idleEmissive).lerp(NEEDLE_PALETTE.warmEmissive, currentWarmTint);
      compass.northMat.emissiveIntensity = THREE.MathUtils.lerp(
        NEEDLE_PALETTE.idleEmissiveInt,
        NEEDLE_PALETTE.warmEmissiveInt,
        currentWarmTint
      );
      compass.northPipMat.emissiveIntensity = 0.14 + currentWarmTint * 0.24;

      // Shortest-angle smart tracking (forcedTargetEl -> active cursor <2.5s -> Return Home)
      const targetAngle = computeDesiredAngle(pointer.rect || element.getBoundingClientRect(), time);
      const delta = shortestAngleDelta(targetAngle, currentAngle);
      currentAngle += delta * angleDamp;
      compass.needleGroup.rotation.z = currentAngle;

      // Subtle perspective tilt so metallic blush-gold highlights ripple across facets
      compass.tilt.rotation.x = THREE.MathUtils.clamp(-dampedMY * 0.18 + Math.sin(time * 0.65) * 0.04, -0.24, 0.24);
      compass.tilt.rotation.y = THREE.MathUtils.clamp(dampedMX * 0.22 + Math.cos(time * 0.52) * 0.05, -0.28, 0.28);

      // Gently counter-tilt the floating equatorial dial ring for live specular rim shimmer
      compass.dialGroup.rotation.x = 0.16 + dampedMY * 0.16 + Math.sin(time * 0.78) * 0.05;
      compass.dialGroup.rotation.y = -dampedMX * 0.20 + Math.cos(time * 0.62) * 0.06;

      // Layer 4: 48 Radial-Textured Dawn Motes
      if (motes.points.visible) {
        const posAttr = motes.geo.attributes.position;
        const colAttr = motes.geo.attributes.color;
        const halfW = Math.max(viewW0 * 0.52, 2.8);

        tmpColor.copy(NEEDLE_PALETTE.moteB).lerp(NEEDLE_PALETTE.moteWarmB, currentWarmTint);

        for (let i = 0; i < MOTES_COUNT; i++) {
          const s = motes.seeds[i];
          const t = (s.progress + time * s.riseSpeed) % 1.0;
          const swayPhase = time * s.swayFreq + s.phase;

          let x;
          let y;
          if (s.nearPillar) {
            x = s.baseX * 0.68 + Math.sin(swayPhase) * s.ampX + dampedMX * 0.08;
            y = baseCapWorldY - 0.18 + t * (viewH0 * 0.42);
          } else {
            const baseSkyX = THREE.MathUtils.clamp((s.baseX / 3.8) * halfW, -halfW, halfW);
            x = baseSkyX + Math.sin(swayPhase * 0.85) * s.ampX * 1.3 + dampedMX * 0.05;
            y = -viewH0 * 0.28 + t * (viewH0 * 0.76);
          }

          const z = s.baseZ + Math.sin(swayPhase * 0.7) * s.ampZ;
          posAttr.setXYZ(i, x, y, z);

          tmpMoteColor.copy(NEEDLE_PALETTE.moteA).lerp(tmpColor, s.mixWeight);
          colAttr.setXYZ(i, tmpMoteColor.r, tmpMoteColor.g, tmpMoteColor.b);
        }

        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }
    },
    dispose() {
      destroyed = true;
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);

      backCloudGeo.dispose();
      backCloudMat.dispose();
      islandGeo.dispose();
      islandMat.dispose();
      capGlowGeo.dispose();
      capGlowMat.dispose();
      compass.dispose();
      motes.geo.dispose();
      motes.mat.dispose();

      glowTex.dispose();
      capGlowTex.dispose();
      placeholderIsland.dispose();
      placeholderDepth.dispose();
      placeholderClouds.dispose();
      islandTex?.dispose();
      depthTex?.dispose();
      cloudTex?.dispose();
      envRawTex?.dispose();
      envRT?.dispose();
      if (scene.environment) {
        scene.environment = null;
      }
    },
  });

  if (!record) {
    // SharedGLStage rejected entry (e.g. context lost): clean up listeners & resources
    window.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerleave', onPointerLeave);
    backCloudGeo.dispose();
    backCloudMat.dispose();
    islandGeo.dispose();
    islandMat.dispose();
    capGlowGeo.dispose();
    capGlowMat.dispose();
    compass.dispose();
    motes.geo.dispose();
    motes.mat.dispose();
    glowTex.dispose();
    capGlowTex.dispose();
    placeholderIsland.dispose();
    placeholderDepth.dispose();
    placeholderClouds.dispose();
    envRT?.dispose();
    return null;
  }

  return {
    setForcedTarget(el) {
      forcedTargetEl = el instanceof HTMLElement ? el : null;
    },
    setWarmTint(active) {
      warmTintActive = Boolean(active);
    },
    dispose() {
      glStage.remove(record);
    },
  };
}
