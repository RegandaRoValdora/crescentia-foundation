import * as THREE from 'three';

const ASSETS = {
  spire: 'assets/art/updates-spire.webp',
  spireDepth: 'assets/art/updates-spire-depth.webp',
  spireMask: 'assets/art/updates-spire-window-mask.png',
  clouds: 'assets/art/updates-clouds.webp',
};

const CAM_FOV = 34;
const BASE_CAM_Z = 8.4;
const DEPTH_SCALE = 0.46; // Moderate displacement keeps vertical marble columns razor-straight
const MOTES_COUNT = 96;

// Exact normalized UV measured on Web/assets/art/updates-spire-window-mask.png (v=0 bottom, v=1 top)
const BELFRY_TOP_UV = { x: 0.499, y: 0.793 };

const CATEGORY_MOODS = {
  all: {
    colorA: new THREE.Color(0xe2b6a6), // warm blush-gold
    colorB: new THREE.Color(0xfcf9f6), // ivory
    pulse: new THREE.Color(0xebd1b5),  // champagne halo
    opacity: 0.68,
    speed: 1.0,
    sway: 1.0,
    radiate: 0.0,
    cadence: 0.0,
  },
  foundation: {
    colorA: new THREE.Color(0xd89d9d), // soft rose-petal
    colorB: new THREE.Color(0xc48888), // muted rose
    pulse: new THREE.Color(0xdfa5a2),
    opacity: 0.64,
    speed: 0.85,
    sway: 1.45,
    radiate: 0.0,
    cadence: 0.0,
  },
  ana: {
    colorA: new THREE.Color(0xe89086), // airy coral
    colorB: new THREE.Color(0x8a567e), // muted plum-indigo (kept quiet & translucent)
    pulse: new THREE.Color(0xe0a29c),
    opacity: 0.48,
    speed: 1.22,
    sway: 0.72,
    radiate: 0.0,
    cadence: 1.0,
  },
  social: {
    colorA: new THREE.Color(0xebd1b5), // luminous champagne-gold
    colorB: new THREE.Color(0xffffff), // pearl white
    pulse: new THREE.Color(0xf3e0c9),
    opacity: 0.74,
    speed: 1.06,
    sway: 0.88,
    radiate: 1.0,
    cadence: 0.0,
  },
};

function createEmptyTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft circular radial glow sprite texture for THREE.Points.
 * Ensures zero un-mapped or hard-edged square particles ever appear.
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
  grad.addColorStop(0.22, 'rgba(255, 244, 236, 0.88)');
  grad.addColorStop(0.50, 'rgba(235, 200, 188, 0.36)');
  grad.addColorStop(0.80, 'rgba(216, 157, 157, 0.08)');
  grad.addColorStop(1.0, 'rgba(216, 157, 157, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function frustumSizeAt(z, camZ, fovDeg, aspect) {
  const dist = Math.max(0.5, camZ - z);
  const h = 2 * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * dist;
  return { w: h * aspect, h };
}

/* -------------------------------------------------------------------------- */
/*  Layer 1 & 4: Cloud Stratum Shaders (Simplex wisps + soft ivory dissolve)   */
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
  uniform float uWispStrength;
  uniform float uContrast;
  uniform float uFlipX;
  uniform float uBottomFadeStart;
  uniform float uBottomFadeEnd;
  uniform float uTopSoft;
  uniform vec3 uTintColor;
  uniform float uTintMix;
  uniform float uPulseFlash;

  varying vec2 vUv;

  // Compact 2D simplex noise for delicate drifting cloud wisps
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
    if (uFlipX > 0.5) {
      baseUv.x = 1.0 - baseUv.x;
    }

    // Subtle organic UV breath near the lower trough so wisps feel alive
    float troughZone = smoothstep(0.62, 0.06, baseUv.y);
    float wispA = snoise(vec2(baseUv.x * 4.6 + uTime * 0.045 * uDriftSpeed, baseUv.y * 3.2 - uTime * 0.018));
    float wispB = snoise(vec2(baseUv.x * 9.2 - uTime * 0.032 * uDriftSpeed, baseUv.y * 5.8 + uTime * 0.024));
    float wisp = wispA * 0.65 + wispB * 0.35;

    vec2 uv = clamp(
      baseUv + vec2(wisp * 0.010 * troughZone * uWispStrength, wisp * 0.005 * troughZone * uWispStrength),
      0.001,
      0.999
    );

    vec4 tex = texture2D(uMap, uv);
    float alpha = tex.a;
    if (alpha < 0.003) discard;

    // Gentle tonal polish keeping light-only Warm Ivory (#F9F5F0) harmony
    vec3 color = tex.rgb;
    color = mix(vec3(0.976, 0.961, 0.941), color, uContrast);
    color = mix(color, uTintColor, uTintMix);

    // Subtle luminous blush-ivory crest bounce during beacon pulse
    float crestLift = smoothstep(0.28, 0.78, baseUv.y) * uPulseFlash * 0.085;
    color = mix(color, vec3(0.995, 0.972, 0.948), crestLift);

    // Delicate wisp opacity modulation near lower cloud ridge
    float wispMod = 1.0 + wisp * 0.14 * troughZone * uWispStrength;

    // Zero hard rectangular edges on all 4 borders + seamless bottom dissolve into #F9F5F0
    float edgeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    float edgeBottom = smoothstep(uBottomFadeStart, uBottomFadeEnd, vUv.y);
    float edgeTop = smoothstep(1.0, 1.0 - uTopSoft, vUv.y);

    float finalAlpha = clamp(alpha * edgeX * edgeBottom * edgeTop * wispMod * uOpacity, 0.0, 1.0);
    if (finalAlpha < 0.003) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 2 & 3: Alabaster Beacon Spire + Lancet Arch Lantern Glow             */
/* -------------------------------------------------------------------------- */

const SPIRE_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float fallbackSpireDepth(vec2 uv) {
    // Smooth fluted cylindrical spine keeps vertical columns straight
    float spine = exp(-pow((uv.x - 0.5) / 0.22, 2.0));
    float taper = mix(1.0, 0.78, smoothstep(0.18, 0.94, uv.y));
    return clamp(0.18 + spine * 0.78 * taper, 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 pUv = clamp(uv, 0.002, 0.998);
    float d = fallbackSpireDepth(pUv);
    if (uHasDepth > 0.5) {
      // 3-tap horizontal smoothing ensures zero column bowing or wobble
      float dC = texture2D(uDepth, pUv).r;
      float dL = texture2D(uDepth, clamp(pUv - vec2(0.018, 0.0), 0.002, 0.998)).r;
      float dR = texture2D(uDepth, clamp(pUv + vec2(0.018, 0.0), 0.002, 0.998)).r;
      d = dC * 0.5 + (dL + dR) * 0.25;
    }

    float edgePin =
      smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x) *
      smoothstep(0.0, 0.05, uv.y) * smoothstep(1.0, 0.96, uv.y);

    float zOffset = (d - 0.35) * uDepthScale * mix(0.22, 1.0, edgePin);
    vec3 displaced = position + vec3(0.0, 0.0, zOffset);

    vDepth = d;
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SPIRE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform sampler2D uWindowMask;
  uniform float uHasDepth;
  uniform float uHasMask;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uLanternBoost;
  uniform float uPulseIntensity;
  uniform vec3 uLanternColor;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float ellipseGlow(vec2 uv, vec2 center, vec2 radii) {
    vec2 q = (uv - center) / radii;
    return exp(-dot(q, q) * 1.35);
  }

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float baseAlpha = tex.a;
    vec3 color = tex.rgb;

    // Fallback Gaussian lancet ellipses aligned to exact measured spire openings
    float gTop = ellipseGlow(uv, vec2(0.499, 0.793), vec2(0.048, 0.028));
    float gMid = ellipseGlow(uv, vec2(0.499, 0.692), vec2(0.055, 0.040));
    float gLow = ellipseGlow(uv, vec2(0.499, 0.285), vec2(0.058, 0.068));
    float fallbackMask = clamp(gTop * 1.0 + gMid * 0.78 + gLow * 0.66, 0.0, 1.0);

    float winMask = fallbackMask;
    if (uHasMask > 0.5) {
      float texMask = texture2D(uWindowMask, uv).r;
      // Use authored mask primarily while preserving faint feathered core inside apertures
      winMask = clamp(max(texMask, fallbackMask * 0.14), 0.0, 1.0);
    }

    // Subtle calm lantern breath + row-hover boost + beacon pulse sweep
    float breath = 0.88 + 0.12 * sin(uTime * 0.95);
    float sweepY = mix(0.24, 0.92, clamp(1.0 - uPulseIntensity * 0.55, 0.0, 1.0));
    float sweepBand = exp(-pow((uv.y - sweepY) * 6.5, 2.0)) * uPulseIntensity * 0.45;
    float glowPower = (0.34 * breath + uLanternBoost * 0.54 + uPulseIntensity * 0.78 + sweepBand);

    // Smooth bottom feather so the tower base melts organically into the foreground clouds
    float baseFade = smoothstep(0.03, 0.24, uv.y);
    float sideFade = smoothstep(0.0, 0.05, uv.x) * smoothstep(1.0, 0.95, uv.x);
    float topFade = smoothstep(1.0, 0.97, uv.y);
    float spireMaskAlpha = baseFade * sideFade * topFade;

    float lanternAlpha = winMask * clamp(glowPower * 0.72, 0.0, 0.92) * spireMaskAlpha;
    float outAlpha = max(baseAlpha * spireMaskAlpha, lanternAlpha * 0.88);
    if (outAlpha < 0.004) discard;

    // Gentle pseudo-normal dawn relief shading biased warm ivory & blush
    if (uHasDepth > 0.5 && baseAlpha > 0.02) {
      vec2 e = vec2(0.009, 0.004);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 3.0, (dD - dU) * 1.8, 1.0));
      vec3 keyDir = normalize(vec3(-0.38 + uMouse.x * 0.42, 0.52 + uMouse.y * 0.20, 0.76));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.52) * 0.12;
      color += mix(vec3(0.95, 0.87, 0.85), vec3(1.0, 0.978, 0.956), ndl) * relief;
    }

    // Soft atmospheric dawn wash across lower base so clouds embrace the marble smoothly
    float mistWash = smoothstep(0.32, 0.06, uv.y) * 0.36;
    color = mix(color, vec3(0.976, 0.956, 0.938), mistWash);

    // Subtle stone spill halo flanking the open lancet windows
    float stoneSpill = (
      ellipseGlow(uv, vec2(0.499, 0.793), vec2(0.16, 0.072)) * 0.42 +
      ellipseGlow(uv, vec2(0.499, 0.692), vec2(0.16, 0.082)) * 0.34 +
      ellipseGlow(uv, vec2(0.499, 0.285), vec2(0.16, 0.115)) * 0.26
    ) * baseAlpha * clamp(glowPower * 0.55, 0.0, 1.0);

    vec3 ivoryPeak = vec3(1.0, 0.986, 0.962);
    vec3 lanternCore = mix(uLanternColor, ivoryPeak, clamp(winMask * 0.72 + uLanternBoost * 0.22, 0.0, 1.0));

    // Inside open lancet aperture emit pure sunlit ivory/blush-gold lantern glow
    float apertureMix = clamp(winMask * (0.48 + glowPower * 0.52) * (1.0 - baseAlpha * 0.38), 0.0, 1.0);
    color = mix(color, lanternCore, clamp(apertureMix + stoneSpill * 0.46, 0.0, 0.95));

    // Soft upward glow boost when beacon pulses
    color += uLanternColor * (winMask * uPulseIntensity * 0.16);

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), clamp(outAlpha, 0.0, 1.0));
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 5: Summit Beacon Pulse Wave (Additive Blush-Gold Expanding Halo)     */
/* -------------------------------------------------------------------------- */

const PULSE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PULSE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uPulseProgress; // 0 -> 1 expanding wave, >= 1 idle
  uniform float uLanternBoost;
  uniform vec3 uColor;

  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r >= 1.0) discard;

    // Gentle idle ambient corona right inside the upper belfry lantern
    float idleBreath = 0.85 + 0.15 * sin(uTime * 1.15);
    float corona = exp(-r * r * 30.0) * (0.14 + uLanternBoost * 0.14) * idleBreath;

    // Expanding primary blush-gold halo ring on filter click / triggerBeaconPulse()
    float wave = 0.0;
    if (uPulseProgress < 0.999) {
      float ease = 1.0 - pow(max(1.0 - uPulseProgress, 0.0), 2.4);
      float fade = (1.0 - smoothstep(0.0, 1.0, uPulseProgress)) * smoothstep(0.0, 0.06, uPulseProgress);

      float ringR1 = mix(0.05, 0.86, ease);
      float ring1 = exp(-pow((r - ringR1) / mix(0.036, 0.088, ease), 2.0));

      // Delicate echo ring trailing softly behind
      float ringR2 = max(0.0, ringR1 - 0.14);
      float ring2 = exp(-pow((r - ringR2) / 0.055, 2.0)) * 0.42 * smoothstep(0.14, 0.34, uPulseProgress);

      float burst = exp(-r * r * 14.0) * (1.0 - smoothstep(0.0, 0.42, uPulseProgress)) * 0.36;
      wave = (ring1 * 0.42 + ring2 + burst) * fade;
    }

    // Strict soft circular cutoff so zero rectangular edges ever appear
    float rimFade = smoothstep(1.0, 0.72, r);
    float alpha = (corona + wave) * rimFade;
    if (alpha < 0.002) discard;

    vec3 col = mix(uColor, vec3(1.0, 0.985, 0.960), clamp(exp(-r * r * 16.0) * 0.68, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.62));
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 6: 96 Category-Synced Dispatch Motes                                 */
/* -------------------------------------------------------------------------- */

function createDispatchMotes(glowTex) {
  const positions = new Float32Array(MOTES_COUNT * 3);
  const colors = new Float32Array(MOTES_COUNT * 3);
  const seeds = [];

  const mood = CATEGORY_MOODS.all;
  const tmp = new THREE.Color();

  for (let i = 0; i < MOTES_COUNT; i++) {
    const u = Math.random();
    const bx = (Math.random() - 0.5) * 9.4;
    const by = -2.3 + Math.random() * 4.9;
    const bz = -0.8 + Math.random() * 2.4;

    positions[i * 3] = bx;
    positions[i * 3 + 1] = by;
    positions[i * 3 + 2] = bz;

    const mixWeight = (i % 7) / 6;
    tmp.copy(mood.colorA).lerp(mood.colorB, mixWeight);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;

    const angle = Math.atan2(by - 0.9, bx);
    seeds.push({
      bx,
      by,
      bz,
      mixWeight,
      phase: Math.random() * Math.PI * 2,
      speed: 0.20 + Math.random() * 0.28,
      driftY: 0.14 + Math.random() * 0.22,
      ampX: 0.12 + Math.random() * 0.26,
      ampZ: 0.05 + Math.random() * 0.10,
      radPhase: u,
      radAngle: angle,
      radSpeed: 0.14 + Math.random() * 0.16,
      cadenceOffset: Math.random() * Math.PI * 2,
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    map: glowTex,
    size: 5.2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: mood.opacity,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 6;
  return { points, geo, mat, seeds };
}

/* -------------------------------------------------------------------------- */
/*  Public Scene Factory                                                       */
/* -------------------------------------------------------------------------- */

export function initUpdatesSanctuary(glStage) {
  const element = document.querySelector('[data-gl-scene="updates-sanctuary"]');
  if (!glStage?.isSupported?.() || !element) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 40);
  camera.position.set(0, 0, BASE_CAM_Z);

  const placeholderSpire = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const placeholderMask = createEmptyTexture();
  const placeholderClouds = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();

  // Layer 1: Back Cloud Stratum (z = -1.6)
  const backCloudGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const backCloudUniforms = {
    uMap: { value: placeholderClouds },
    uTime: { value: 0 },
    uOpacity: { value: 0.78 },
    uDriftSpeed: { value: 0.8 },
    uWispStrength: { value: 1.0 },
    uContrast: { value: 0.76 },
    uFlipX: { value: 1.0 },
    uBottomFadeStart: { value: 0.02 },
    uBottomFadeEnd: { value: 0.24 },
    uTopSoft: { value: 0.08 },
    uTintColor: { value: new THREE.Color(0xf6eae5) }, // warm blush-ivory
    uTintMix: { value: 0.28 },
    uPulseFlash: { value: 0.0 },
  };
  const backCloudMat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: backCloudUniforms,
    transparent: true,
    depthWrite: false,
  });
  const backCloudMesh = new THREE.Mesh(backCloudGeo, backCloudMat);
  backCloudMesh.position.set(0, -0.4, -1.6);
  backCloudMesh.renderOrder = 1;
  scene.add(backCloudMesh);

  // Layer 2 & 3: Alabaster Beacon Spire Group (pivoted at base so zoom rises upward)
  const spireGroup = new THREE.Group();
  scene.add(spireGroup);

  const spireGeo = new THREE.PlaneGeometry(1, 1, 48, 72);
  const spireUniforms = {
    uColor: { value: placeholderSpire },
    uDepth: { value: placeholderDepth },
    uWindowMask: { value: placeholderMask },
    uHasDepth: { value: 0.0 },
    uHasMask: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uLanternBoost: { value: 0.0 },
    uPulseIntensity: { value: 0.0 },
    uLanternColor: { value: new THREE.Color(0xebd1b5) },
  };
  const spireMat = new THREE.ShaderMaterial({
    vertexShader: SPIRE_VERTEX,
    fragmentShader: SPIRE_FRAGMENT,
    uniforms: spireUniforms,
    transparent: true,
    depthWrite: false,
  });
  const spireMesh = new THREE.Mesh(spireGeo, spireMat);
  spireMesh.renderOrder = 2;
  spireGroup.add(spireMesh);

  // Layer 5: Summit Beacon Pulse Wave (z = 0.35, follows belfry summit)
  const pulseGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const pulseUniforms = {
    uTime: { value: 0 },
    uPulseProgress: { value: 1.0 }, // idle until triggered
    uLanternBoost: { value: 0.0 },
    uColor: { value: new THREE.Color(0xebd1b5) },
  };
  const pulseMat = new THREE.ShaderMaterial({
    vertexShader: PULSE_VERTEX,
    fragmentShader: PULSE_FRAGMENT,
    uniforms: pulseUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
  pulseMesh.renderOrder = 5;
  spireGroup.add(pulseMesh);

  // Layer 4: Foreground Cloud Crest (z = 0.95)
  const frontCloudGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const frontCloudUniforms = {
    uMap: { value: placeholderClouds },
    uTime: { value: 0 },
    uOpacity: { value: 0.94 },
    uDriftSpeed: { value: 1.15 },
    uWispStrength: { value: 0.85 },
    uContrast: { value: 1.02 },
    uFlipX: { value: 0.0 },
    uBottomFadeStart: { value: 0.0 },
    uBottomFadeEnd: { value: 0.28 },
    uTopSoft: { value: 0.05 },
    uTintColor: { value: new THREE.Color(0xfaefe8) },
    uTintMix: { value: 0.08 },
    uPulseFlash: { value: 0.0 },
  };
  const frontCloudMat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: frontCloudUniforms,
    transparent: true,
    depthWrite: false,
  });
  const frontCloudMesh = new THREE.Mesh(frontCloudGeo, frontCloudMat);
  frontCloudMesh.position.set(0, -0.8, 0.95);
  frontCloudMesh.renderOrder = 4;
  scene.add(frontCloudMesh);

  // Layer 6: 96 Category-Synced Dispatch Motes
  const motes = createDispatchMotes(glowTex);
  scene.add(motes.points);

  // Runtime state
  let spireTex = null;
  let depthTex = null;
  let maskTex = null;
  let cloudTex = null;
  let spireReady = false;
  let cloudsReady = false;
  let readyFired = false;
  let destroyed = false;

  let spireAspect = 382 / 1280;
  let cloudAspect = 1600 / 686;

  let viewW0 = 8.9;
  let viewH0 = 5.0;
  let baseBackY = -0.35;
  let baseFrontY = -0.92;
  let baseSpireGroupY = -1.9;
  let summitWorldY = 1.0;

  let targetZoom = 1.0;
  let currentZoom = 1.0;
  let targetScroll = 0.0;
  let currentScroll = 0.0;
  let targetLantern = 0.0;
  let currentLantern = 0.0;

  let pulseProgress = 1.0;
  let activeCategory = 'all';
  const curColorA = CATEGORY_MOODS.all.colorA.clone();
  const curColorB = CATEGORY_MOODS.all.colorB.clone();
  const curPulseColor = CATEGORY_MOODS.all.pulse.clone();
  let curOpacity = CATEGORY_MOODS.all.opacity;
  let curSpeed = CATEGORY_MOODS.all.speed;
  let curSway = CATEGORY_MOODS.all.sway;
  let curRadiate = CATEGORY_MOODS.all.radiate;
  let curCadence = CATEGORY_MOODS.all.cadence;
  const tmpColor = new THREE.Color();

  const updateFraming = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    const aspect = safeW / safeH;

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    const f0 = frustumSizeAt(0, BASE_CAM_Z, CAM_FOV, aspect);
    const fBack = frustumSizeAt(-1.6, BASE_CAM_Z, CAM_FOV, aspect);
    const fFront = frustumSizeAt(0.95, BASE_CAM_Z, CAM_FOV, aspect);
    viewW0 = f0.w;
    viewH0 = f0.h;

    // Layer 1: Back Cloud Stratum (oversized horizontally for drift + parallax margin)
    const backW = Math.max(fBack.w * 1.28, fBack.h * cloudAspect * 0.62);
    const backH = backW / Math.max(cloudAspect, 0.5);
    backCloudMesh.scale.set(backW, backH, 1);
    baseBackY = -fBack.h * 0.08;
    backCloudMesh.position.y = baseBackY;

    // Layer 2: Alabaster Beacon Spire (anchored at base inside foreground clouds, tip below navbar)
    const maxSpireH = f0.h * 0.78;
    const minWidthFactor = Math.min(1.0, (f0.w * 0.34) / Math.max(maxSpireH * spireAspect, 0.01));
    const spireH = maxSpireH * Math.max(0.72, minWidthFactor);
    const spireW = spireH * spireAspect;

    // Pivot spireGroup at bottom ~14% of spire so zoom (1.0 -> 1.06) rises gracefully upward
    const spireTopY = f0.h * 0.335;
    const spireBottomY = spireTopY - spireH;
    baseSpireGroupY = spireBottomY + spireH * 0.14;
    spireGroup.position.set(0, baseSpireGroupY, 0);

    spireMesh.scale.set(spireW, spireH, 1);
    spireMesh.position.set(0, spireH * 0.36, 0);

    // Layer 5: Summit Beacon Pulse centered at the spire's upper belfry lantern
    const pulseLocalY = spireMesh.position.y + spireH * (BELFRY_TOP_UV.y - 0.5);
    const pulseSize = Math.max(f0.h * 0.82, Math.min(f0.w * 0.62, f0.h * 1.08));
    pulseMesh.position.set(0, pulseLocalY, 0.35);
    pulseMesh.scale.set(pulseSize, pulseSize, 1);
    summitWorldY = baseSpireGroupY + pulseLocalY;

    // Layer 4: Foreground Cloud Crest (opaque cloud body v ∈ [0.165, 0.819] fills lower ~56% of hero)
    const frontW = Math.max(fFront.w * 1.24, fFront.h * cloudAspect * 0.62);
    const frontH = Math.min(fFront.h * 0.74, frontW / Math.max(cloudAspect, 0.5));
    const fittedFrontW = Math.max(frontW, frontH * cloudAspect);
    frontCloudMesh.scale.set(fittedFrontW, frontH, 1);
    baseFrontY = -fFront.h * 0.5 + frontH * 0.36;
    frontCloudMesh.position.y = baseFrontY;

    // Visibility gating until both primary assets finish loading
    const bothReady = spireReady && cloudsReady;
    backCloudMesh.visible = bothReady;
    spireMesh.visible = bothReady;
    pulseMesh.visible = bothReady;
    frontCloudMesh.visible = bothReady;
    motes.points.visible = bothReady;
  };

  const checkReady = () => {
    if (destroyed || readyFired || !spireReady || !cloudsReady) return;
    readyFired = true;
    const rect = element.getBoundingClientRect();
    updateFraming(rect.width, rect.height);
    // Wait one frame so WebGL draws both primary textures before hiding static fallback <img>s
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
    tex.colorSpace = THREE.NoColorSpace; // 1:1 sRGB match with fallback <img>
    tex.premultiplyAlpha = false;
  };

  const configureHelperTex = (tex) => {
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
  };

  loader.load(
    ASSETS.spire,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      if (tex.image?.width && tex.image?.height) {
        spireAspect = tex.image.width / tex.image.height;
      }
      configurePrimaryTex(tex);
      spireTex = tex;
      spireUniforms.uColor.value = tex;
      spireReady = true;
      checkReady();
    },
    undefined,
    () => {
      delete element.dataset.glReady;
    }
  );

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
      frontCloudUniforms.uMap.value = tex;
      cloudsReady = true;
      checkReady();
    },
    undefined,
    () => {
      delete element.dataset.glReady;
    }
  );

  // Optional depth map (graceful fallback to smooth cylindrical spine)
  loader.load(
    ASSETS.spireDepth,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      configureHelperTex(tex);
      depthTex = tex;
      spireUniforms.uDepth.value = tex;
      spireUniforms.uHasDepth.value = 1.0;
    },
    undefined,
    () => {
      spireUniforms.uHasDepth.value = 0.0;
    }
  );

  // Optional lancet arch window mask (graceful fallback to Gaussian ellipses)
  loader.load(
    ASSETS.spireMask,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      configureHelperTex(tex);
      maskTex = tex;
      spireUniforms.uWindowMask.value = tex;
      spireUniforms.uHasMask.value = 1.0;
    },
    undefined,
    () => {
      spireUniforms.uHasMask.value = 0.0;
    }
  );

  const record = glStage.add({
    id: 'updates-sanctuary',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      const dt = Math.min(pointer.dt || 0.016, 0.05);
      const damp = 1 - Math.exp(-5.5 * dt);
      const moodDamp = 1 - Math.exp(-3.2 * dt);

      currentZoom += (targetZoom - currentZoom) * damp;
      currentScroll += (targetScroll - currentScroll) * damp;
      currentLantern += (targetLantern - currentLantern) * damp;

      // Subtle weighted pointer parallax from SharedGLStage damped lx / ly
      const mx = THREE.MathUtils.clamp(pointer.lx ?? pointer.x ?? 0, -1, 1);
      const my = THREE.MathUtils.clamp(pointer.ly ?? pointer.y ?? 0, -1, 1);

      camera.position.x = mx * 0.24;
      camera.position.y = my * 0.11;
      camera.position.z = BASE_CAM_Z;
      camera.lookAt(0, 0.02, 0);

      // Advance summit beacon pulse wave
      if (pulseProgress < 1.0) {
        pulseProgress = Math.min(1.0, pulseProgress + dt * 0.56);
      }
      const pulseFlash = pulseProgress < 1.0
        ? Math.sin(pulseProgress * Math.PI) * (1.0 - pulseProgress * 0.4)
        : 0.0;

      // Layer 1: Back cloud gentle horizontal drift + slow scroll parallax
      backCloudUniforms.uTime.value = time;
      backCloudUniforms.uPulseFlash.value = pulseFlash;
      backCloudMesh.position.x = Math.sin(time * 0.08) * 0.26 - mx * 0.10;
      backCloudMesh.position.y = baseBackY + currentScroll * 0.14 - my * 0.04;

      // Layer 2 & 3: Spire gentle zoom (1.0 -> 1.06) + lantern glow response
      spireGroup.scale.setScalar(currentZoom);
      spireGroup.position.x = mx * 0.04;
      spireGroup.position.y = baseSpireGroupY - currentScroll * 0.08;

      spireUniforms.uTime.value = time;
      spireUniforms.uMouse.value.set(mx, my);
      spireUniforms.uLanternBoost.value = currentLantern;
      spireUniforms.uPulseIntensity.value = pulseFlash;

      // Layer 5: Pulse wave uniform updates
      pulseUniforms.uTime.value = time;
      pulseUniforms.uPulseProgress.value = pulseProgress;
      pulseUniforms.uLanternBoost.value = currentLantern;

      // Layer 4: Foreground cloud crest with genuine depth parallax separation
      frontCloudUniforms.uTime.value = time;
      frontCloudUniforms.uPulseFlash.value = pulseFlash;
      frontCloudMesh.position.x = Math.sin(time * 0.08 + 1.4) * 0.16 + mx * 0.22;
      frontCloudMesh.position.y = baseFrontY - currentScroll * 0.24 + my * 0.06;

      // Layer 6: Smoothly lerp category mood & update 96 dispatch motes
      const targetMood = CATEGORY_MOODS[activeCategory] || CATEGORY_MOODS.all;
      curColorA.lerp(targetMood.colorA, moodDamp);
      curColorB.lerp(targetMood.colorB, moodDamp);
      curPulseColor.lerp(targetMood.pulse, moodDamp);
      curOpacity += (targetMood.opacity - curOpacity) * moodDamp;
      curSpeed += (targetMood.speed - curSpeed) * moodDamp;
      curSway += (targetMood.sway - curSway) * moodDamp;
      curRadiate += (targetMood.radiate - curRadiate) * moodDamp;
      curCadence += (targetMood.cadence - curCadence) * moodDamp;

      spireUniforms.uLanternColor.value.copy(curPulseColor);
      pulseUniforms.uColor.value.copy(curPulseColor);
      motes.mat.opacity = curOpacity;

      if (motes.points.visible) {
        const posAttr = motes.geo.attributes.position;
        const colAttr = motes.geo.attributes.color;
        const halfW = Math.max(viewW0 * 0.56, 3.2);
        const minY = -viewH0 * 0.48;
        const spanY = Math.max(viewH0 * 0.96, 4.2);

        for (let i = 0; i < MOTES_COUNT; i++) {
          const s = motes.seeds[i];
          const t = time * s.speed * curSpeed + s.phase;

          // Base calm upward rise wrapped gracefully across the hero sky
          const rawRise = (s.by - minY + time * s.driftY * curSpeed) % spanY;
          const riseY = minY + (rawRise < 0 ? rawRise + spanY : rawRise);

          // Harmonic sway (enhanced on 'foundation') + subtle crisper vertical cadence ('ana')
          const swayX = Math.sin(t * 0.78) * s.ampX * curSway;
          const cadenceY = Math.sin(time * 2.1 + s.cadenceOffset) * 0.06 * curCadence;

          // Gentle radiating float outward from spire summit (active on 'social')
          const radT = (s.radPhase + time * s.radSpeed * 0.35) % 1.0;
          const radR = radT * Math.min(halfW * 0.78, 3.2);
          const radX = Math.cos(s.radAngle + Math.sin(t * 0.25) * 0.12) * radR;
          const radY = summitWorldY + Math.sin(s.radAngle) * radR * 0.62 + radT * 0.35;

          const baseX = THREE.MathUtils.clamp((s.bx / 4.7) * halfW, -halfW, halfW) + swayX;
          const x = THREE.MathUtils.lerp(baseX, radX, curRadiate * 0.68) + mx * 0.09;
          const y = THREE.MathUtils.lerp(riseY + cadenceY, radY, curRadiate * 0.52) + currentScroll * 0.18;
          const z = s.bz + Math.sin(t * 0.55 + s.phase) * s.ampZ;

          posAttr.setXYZ(i, x, y, z);

          tmpColor.copy(curColorA).lerp(curColorB, s.mixWeight);
          colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
        }

        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }
    },
    dispose() {
      destroyed = true;
      backCloudGeo.dispose();
      backCloudMat.dispose();
      frontCloudGeo.dispose();
      frontCloudMat.dispose();
      spireGeo.dispose();
      spireMat.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      motes.geo.dispose();
      motes.mat.dispose();
      glowTex.dispose();
      placeholderSpire.dispose();
      placeholderDepth.dispose();
      placeholderMask.dispose();
      placeholderClouds.dispose();
      spireTex?.dispose();
      depthTex?.dispose();
      maskTex?.dispose();
      cloudTex?.dispose();
    },
  });

  if (!record) return null;

  return {
    setZoom(scale) {
      targetZoom = THREE.MathUtils.clamp(Number(scale) || 1.0, 1.0, 1.06);
    },
    setScrollProgress(p) {
      targetScroll = THREE.MathUtils.clamp(Number(p) || 0.0, 0.0, 1.0);
    },
    setCategory(category) {
      const key = String(category || 'all').toLowerCase();
      activeCategory = CATEGORY_MOODS[key] ? key : 'all';
    },
    triggerBeaconPulse() {
      pulseProgress = 0.0;
    },
    setLanternBoost(value) {
      targetLantern = THREE.MathUtils.clamp(Number(value) || 0.0, 0.0, 1.0);
    },
    dispose() {
      glStage.remove(record);
    },
  };
}
