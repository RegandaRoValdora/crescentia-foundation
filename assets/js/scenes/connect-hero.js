import * as THREE from 'three';

const ASSETS = {
  arch: 'assets/art/connect-hero-arch.webp',
  archDepth: 'assets/art/connect-hero-arch-depth.webp',
  portalMask: 'assets/art/connect-arch-portal-mask.png',
  clouds: 'assets/art/connect-clouds.webp',
};

const CAM_FOV = 34;
const BASE_CAM_Z = 8.4;
const BACK_CLOUD_Z = -1.65;
const PORTAL_Z = -0.55;
const RIPPLE_Z = 0.35;
const FRONT_CLOUD_Z = 0.92;
const DEPTH_SCALE = 0.44; // Kept moderate with 3-tap horizontal smoothing so pilasters stay razor-straight
const MOTES_COUNT = 68;

// Exact normalized UV bounds measured on Web/assets/art/connect-arch-portal-mask.png (v = 0 bottom, v = 1 top)
const DEFAULT_PORTAL_UV = {
  uCenter: 0.4994,
  halfWidth: 0.1783,
  vBottom: 0.1125,
  vArchCenter: 0.5188,
  vTop: 0.6558,
};

const CHANNEL_MOODS = {
  idle: {
    colorA: new THREE.Color(0xfcf9f6), // warm ivory
    colorB: new THREE.Color(0xe2b6a6), // blush-gold
    portalColor: new THREE.Color(0xe2b6a6),
    portalGlow: 1.0,
    rippleColor: new THREE.Color(0xe5b9a8),
    opacity: 0.66,
    speed: 1.0,
    sway: 1.0,
  },
  email: {
    colorA: new THREE.Color(0xf4dfc8), // warm luminous champagne bloom
    colorB: new THREE.Color(0xe2b6a6), // blush-gold
    portalColor: new THREE.Color(0xf0d2b6),
    portalGlow: 1.45,
    rippleColor: new THREE.Color(0xedd0b6),
    opacity: 0.78,
    speed: 1.35,
    sway: 0.92,
  },
  x: {
    colorA: new THREE.Color(0xfff5ee), // soft sunlit ivory rose
    colorB: new THREE.Color(0xdca6a2), // muted rose
    portalColor: new THREE.Color(0xeac7b8),
    portalGlow: 1.12,
    rippleColor: new THREE.Color(0xe3b1a8),
    opacity: 0.70,
    speed: 1.12,
    sway: 1.08,
  },
  github: {
    colorA: new THREE.Color(0xfaf0ec), // crisp blush-rose-ivory
    colorB: new THREE.Color(0xd89d9d), // soft blush
    portalColor: new THREE.Color(0xe4b8b0),
    portalGlow: 1.06,
    rippleColor: new THREE.Color(0xdda4a4),
    opacity: 0.68,
    speed: 1.04,
    sway: 0.86,
  },
  ana: {
    colorA: new THREE.Color(0xe89086), // airy quiet coral
    colorB: new THREE.Color(0x8a567e), // muted plum-indigo (kept quiet & translucent)
    portalColor: new THREE.Color(0xdfa39d),
    portalGlow: 0.94,
    rippleColor: new THREE.Color(0xc98a92),
    opacity: 0.46,
    speed: 1.18,
    sway: 0.78,
  },
  bluesky: {
    colorA: new THREE.Color(0xf9f3ef), // hushed pale blush-ivory
    colorB: new THREE.Color(0xdcc2bc), // soft veil rose
    portalColor: new THREE.Color(0xe6d4cc),
    portalGlow: 0.84,
    rippleColor: new THREE.Color(0xdec0b8),
    opacity: 0.56,
    speed: 0.78,
    sway: 1.16,
  },
};

function createEmptyTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft 128x128 radial CanvasTexture for THREE.Points.
 * Guarantees zero un-mapped or hard-edged square particles.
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
  grad.addColorStop(0.24, 'rgba(255, 245, 236, 0.86)');
  grad.addColorStop(0.52, 'rgba(235, 198, 186, 0.34)');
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
/*  Layer 1 & 6: Cloud Bank & Foreground Wisps (4-edge dissolve + drift)      */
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
  uniform float uGlowBounce;
  uniform float uCenterStepFade;

  varying vec2 vUv;

  // Compact 2D simplex noise for quiet organic cloud breath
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

    // Subtle organic wisp modulation concentrated in the lower trough
    float troughZone = smoothstep(0.66, 0.08, baseUv.y);
    float wispA = snoise(vec2(baseUv.x * 4.4 + uTime * 0.042 * uDriftSpeed, baseUv.y * 3.0 - uTime * 0.016));
    float wispB = snoise(vec2(baseUv.x * 8.6 - uTime * 0.028 * uDriftSpeed, baseUv.y * 5.2 + uTime * 0.021));
    float wisp = wispA * 0.65 + wispB * 0.35;

    vec2 uv = clamp(
      baseUv + vec2(wisp * 0.008 * troughZone * uWispStrength, wisp * 0.004 * troughZone * uWispStrength),
      0.001,
      0.999
    );

    vec4 tex = texture2D(uMap, uv);
    float alpha = tex.a;
    if (alpha < 0.003) discard;

    // Warm Ivory (#F9F5F0) harmony
    vec3 ivoryBg = vec3(0.976, 0.961, 0.941);
    vec3 color = mix(ivoryBg, tex.rgb, uContrast);
    color = mix(color, uTintColor, uTintMix);

    // Subtle warm bounce in the parted center directly beneath the archway portal
    float centerGlow = exp(-pow((vUv.x - 0.5) / 0.24, 2.0)) * smoothstep(0.18, 0.72, vUv.y);
    color = mix(color, vec3(0.996, 0.976, 0.952), clamp(centerGlow * uGlowBounce, 0.0, 0.24));

    float wispMod = 1.0 + wisp * 0.12 * troughZone * uWispStrength;

    // Strict 4-edge smooth fade so zero rectangular boundaries ever appear
    float edgeX = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
    float edgeBottom = smoothstep(uBottomFadeStart, uBottomFadeEnd, vUv.y);
    float edgeTop = smoothstep(1.0, 1.0 - uTopSoft, vUv.y);

    // Gently dissolve the baked center cloud-stairs so the crisp 3D archway marble steps never double-stack
    float stepX = 1.0 - smoothstep(0.072, 0.115, abs(vUv.x - 0.5));
    float stepY = smoothstep(0.39, 0.29, vUv.y);
    float centerStepCut = stepX * stepY * uCenterStepFade;

    // Soften into warm ivory mist rather than a harsh cutout hole
    color = mix(color, ivoryBg, centerStepCut * 0.42);
    float stepAlphaKeep = 1.0 - centerStepCut * 0.88;

    float finalAlpha = clamp(alpha * edgeX * edgeBottom * edgeTop * wispMod * stepAlphaKeep * uOpacity, 0.0, 1.0);
    if (finalAlpha < 0.003) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 2: Threshold Volumetric Dawn Portal (z = -0.55)                     */
/* -------------------------------------------------------------------------- */

const PORTAL_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PORTAL_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uMask;
  uniform float uHasMask;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uGlowIntensity;
  uniform float uRippleBoost;
  uniform vec3 uPortalColor;
  uniform vec4 uPortalBounds; // (uCenter, vBottom, vArchCenter, vTop)
  uniform float uPortalHalfW;

  varying vec2 vUv;

  // Procedural rounded-arch SDF fallback matching the hollow doorway interior
  float roundedArchMask(vec2 uv) {
    float cx = uPortalBounds.x;
    float vBot = uPortalBounds.y;
    float vArch = uPortalBounds.z;
    float vTop = uPortalBounds.w;
    float hw = max(uPortalHalfW, 0.06);
    float ry = max(vTop - vArch, 0.05);

    float dx = abs(uv.x - cx);
    float inRect = (1.0 - smoothstep(hw - 0.025, hw + 0.02, dx)) *
                   smoothstep(vBot - 0.02, vBot + 0.03, uv.y) *
                   (1.0 - smoothstep(vArch - 0.01, vArch + 0.025, uv.y));

    vec2 q = vec2((uv.x - cx) / hw, (uv.y - vArch) / ry);
    float inDome = (1.0 - smoothstep(0.84, 1.06, length(q))) * smoothstep(vArch - 0.03, vArch + 0.01, uv.y);

    return clamp(max(inRect, inDome), 0.0, 1.0);
  }

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    float procMask = roundedArchMask(uv);
    float mask = procMask;

    if (uHasMask > 0.5) {
      float texMask = texture2D(uMask, uv).r;
      // Rely primarily on authored border-flood-fill mask with soft interior core floor
      mask = clamp(max(texMask, procMask * 0.08), 0.0, 1.0);
    }

    // Strict inner margin fade so no edge can ever clip against plane border
    float planeEdge =
      smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x) *
      smoothstep(0.0, 0.05, uv.y) * smoothstep(1.0, 0.95, uv.y);
    mask *= planeEdge;
    if (mask < 0.004) discard;

    // Origin sits behind the upper crown of the archway opening, tilting softly with mouse X
    vec2 origin = vec2(uPortalBounds.x + uMouse.x * 0.065, uPortalBounds.w - 0.055);
    vec2 delta = uv - origin;
    float dist = length(delta * vec2(1.15, 0.95));
    float angle = atan(delta.x, -delta.y); // 0 straight down, fans left/right

    // Soft fanning volumetric dawn sunbeams
    float tilt = uMouse.x * 0.24 + sin(uTime * 0.22) * 0.05;
    float a = angle - tilt;
    float beam1 = pow(max(0.0, 0.5 + 0.5 * cos(a * 7.5 + sin(uTime * 0.31) * 0.35)), 3.2);
    float beam2 = pow(max(0.0, 0.5 + 0.5 * cos(a * 13.0 - uTime * 0.14)), 4.6);
    float beamFan = smoothstep(1.25, 0.12, abs(a)) * smoothstep(0.02, 0.18, dist);
    float rays = (beam1 * 0.65 + beam2 * 0.35) * beamFan * exp(-dist * 2.15);

    // Serene warm ivory crown -> champagne-gold vertical wash
    float verticalGrad = smoothstep(uPortalBounds.y - 0.03, uPortalBounds.w + 0.02, uv.y);
    float coreBloom = exp(-dist * dist * 13.5);
    float breath = 0.92 + 0.08 * sin(uTime * 0.85);

    vec3 warmIvory = vec3(1.0, 0.988, 0.968);
    vec3 champagneGold = mix(uPortalColor, vec3(0.953, 0.847, 0.749), 0.38);

    vec3 col = mix(champagneGold, warmIvory, clamp(verticalGrad * 0.58 + coreBloom * 0.55 + rays * 0.40, 0.0, 1.0));
    col += vec3(0.99, 0.95, 0.89) * rays * 0.22;

    float intensity = clamp((0.58 + verticalGrad * 0.26 + coreBloom * 0.48 + rays * 0.52) * breath, 0.0, 1.45);
    float alpha = clamp(mask * intensity * (0.64 * uGlowIntensity + uRippleBoost * 0.22), 0.0, 0.96);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 3: 2.5D Straight-Pilaster Archway (pediment sweep + step pulse)     */
/* -------------------------------------------------------------------------- */

const ARCH_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;

  varying vec2 vUv;
  varying float vDepth;

  float fallbackArchDepth(vec2 uv) {
    // Symmetric architectural relief: paired pilasters + upper pediment + recessed doorway
    float leftPilaster = exp(-pow((uv.x - 0.24) / 0.11, 2.0));
    float rightPilaster = exp(-pow((uv.x - 0.76) / 0.11, 2.0));
    float pilasters = max(leftPilaster, rightPilaster) * smoothstep(0.08, 0.18, uv.y) * smoothstep(0.84, 0.68, uv.y);

    float pediment = smoothstep(0.62, 0.74, uv.y) * (1.0 - smoothstep(0.88, 0.98, uv.y)) *
                     exp(-pow((uv.x - 0.5) / 0.34, 2.0));
    float steps = smoothstep(0.19, 0.06, uv.y) * exp(-pow((uv.x - 0.5) / 0.38, 2.0));

    return clamp(0.12 + max(pilasters * 0.76, max(pediment * 0.80, steps * 0.42)), 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 pUv = clamp(uv, 0.002, 0.998);
    float d = fallbackArchDepth(pUv);
    if (uHasDepth > 0.5) {
      // 3-tap horizontal smoothing ensures fluted Ionic pilasters displace razor-straight (zero bowing)
      float dC = texture2D(uDepth, pUv).r;
      float dL = texture2D(uDepth, clamp(pUv - vec2(0.016, 0.0), 0.002, 0.998)).r;
      float dR = texture2D(uDepth, clamp(pUv + vec2(0.016, 0.0), 0.002, 0.998)).r;
      d = dC * 0.5 + (dL + dR) * 0.25;
    }

    float edgePin =
      smoothstep(0.0, 0.05, uv.x) * smoothstep(1.0, 0.95, uv.x) *
      smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y);

    float zOffset = (d - 0.32) * uDepthScale * mix(0.20, 1.0, edgePin);
    vec3 displaced = position + vec3(0.0, 0.0, zOffset);

    vDepth = d;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const ARCH_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform vec2 uMouse;
  uniform float uGlowIntensity;
  uniform float uPedimentSweep; // 0 -> 1 sweeping sheen on X/Twitter hover
  uniform float uStepPulse;     // 0 -> 1 shimmer sweep on GitHub hover
  uniform vec3 uPortalColor;
  uniform vec4 uPortalBounds;   // (uCenter, vBottom, vArchCenter, vTop)

  varying vec2 vUv;
  varying float vDepth;

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float alpha = tex.a;

    // Gentle edge feather only along extreme outer borders so marble steps stay razor-crisp
    float edgeFade =
      smoothstep(0.0, 0.025, uv.x) * smoothstep(1.0, 0.975, uv.x) *
      smoothstep(0.0, 0.022, uv.y) * smoothstep(1.0, 0.98, uv.y);
    alpha *= edgeFade;
    if (alpha < 0.004) discard;

    vec3 color = tex.rgb;

    // Quiet pseudo-normal dawn relief shading biased warm ivory & soft blush
    if (uHasDepth > 0.5) {
      vec2 e = vec2(0.008, 0.006);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 2.8, (dD - dU) * 1.9, 1.0));
      vec3 keyDir = normalize(vec3(-0.34 + uMouse.x * 0.44, 0.54 + uMouse.y * 0.22, 0.78));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.52) * 0.11;
      color += mix(vec3(0.94, 0.87, 0.85), vec3(1.0, 0.982, 0.960), ndl) * relief;
    }

    // Subtle warm bounce from the hollow dawn portal onto inner marble jambs & steps
    vec2 jambCenter = vec2(uPortalBounds.x, (uPortalBounds.y + uPortalBounds.w) * 0.52);
    vec2 jQ = (uv - jambCenter) / vec2(0.24, 0.30);
    float jambSpill = exp(-dot(jQ, jQ) * 1.65) * clamp((uGlowIntensity - 0.45) * 0.22, 0.04, 0.30);
    color = mix(color, mix(uPortalColor, vec3(1.0, 0.984, 0.962), 0.55), jambSpill);

    // 1. Pediment Specular Sweep (vUv.y > 0.65) — X / TWITTER hover
    if (uPedimentSweep > 0.001 && uPedimentSweep < 0.999 && uv.y > 0.60) {
      float pMask = smoothstep(0.65, 0.72, uv.y) * smoothstep(0.04, 0.25, alpha);
      float sweepEnv = sin(uPedimentSweep * 3.14159265);
      float diag = uv.x * 0.88 + (uv.y - 0.65) * 0.72;
      float bandPos = mix(0.02, 1.18, uPedimentSweep);
      float band = exp(-pow((diag - bandPos) / 0.095, 2.0));
      float glint = exp(-pow((diag - bandPos) / 0.032, 2.0));
      vec3 sheenCol = mix(vec3(0.955, 0.855, 0.765), vec3(1.0, 0.992, 0.972), glint);
      color += sheenCol * (band * 0.22 + glint * 0.14) * pMask * sweepEnv;
    }

    // 2. Threshold Step Pulse (vUv.y < 0.16) — GITHUB hover
    if (uStepPulse > 0.001 && uStepPulse < 0.999 && uv.y < 0.20) {
      float sMask = smoothstep(0.16, 0.10, uv.y) * smoothstep(0.04, 0.25, alpha);
      float stepEnv = sin(uStepPulse * 3.14159265);
      float distX = abs(uv.x - 0.5);
      float wavePos = mix(0.0, 0.52, uStepPulse);
      float wave = exp(-pow((distX - wavePos) / 0.085, 2.0));
      float stepCrest = exp(-pow((uv.y - 0.085) / 0.048, 2.0));
      vec3 pulseCol = mix(vec3(0.92, 0.78, 0.77), vec3(1.0, 0.985, 0.975), stepCrest);
      color += pulseCol * (wave * 0.24 + stepCrest * 0.08) * sMask * stepEnv;
    }

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 4: Doorway Threshold Ripple (z = 0.35, additive)                    */
/* -------------------------------------------------------------------------- */

const RIPPLE_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIPPLE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform float uRippleProgress; // 0 -> 1 expanding wave, >= 1 idle
  uniform vec3 uColor;

  varying vec2 vUv;

  void main() {
    if (uRippleProgress >= 0.999) discard;

    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r >= 1.0) discard;

    float ease = 1.0 - pow(max(1.0 - uRippleProgress, 0.0), 2.35);
    float fade = (1.0 - smoothstep(0.0, 1.0, uRippleProgress)) * smoothstep(0.0, 0.05, uRippleProgress);

    // Primary delicate blush-gold expanding ring
    float ringR1 = mix(0.05, 0.88, ease);
    float ring1 = exp(-pow((r - ringR1) / mix(0.032, 0.078, ease), 2.0));

    // Soft trailing echo ring
    float ringR2 = max(0.0, ringR1 - 0.14);
    float ring2 = exp(-pow((r - ringR2) / 0.048, 2.0)) * 0.42 * smoothstep(0.14, 0.34, uRippleProgress);

    // Quiet luminous core flash right at doorway center
    float core = exp(-r * r * 16.0) * (1.0 - smoothstep(0.0, 0.38, uRippleProgress)) * 0.34;

    float rimFade = smoothstep(1.0, 0.72, r);
    float alpha = (ring1 * 0.46 + ring2 + core) * fade * rimFade;
    if (alpha < 0.002) discard;

    vec3 col = mix(uColor, vec3(1.0, 0.986, 0.962), clamp(exp(-r * r * 14.0) * 0.65, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.64));
  }
`;

/* -------------------------------------------------------------------------- */
/*  Layer 5: 68 Radial-Textured Dawn Motes                                    */
/* -------------------------------------------------------------------------- */

function createDawnMotes(glowTex) {
  const positions = new Float32Array(MOTES_COUNT * 3);
  const colors = new Float32Array(MOTES_COUNT * 3);
  const seeds = [];

  const mood = CHANNEL_MOODS.idle;
  const tmp = new THREE.Color();

  for (let i = 0; i < MOTES_COUNT; i++) {
    // Bias ~60% near the doorway threshold fanning outward, ~40% gently across the sky
    const nearPortal = i < Math.floor(MOTES_COUNT * 0.60);
    const phase = Math.random() * Math.PI * 2;
    const progress = Math.random();
    const spreadX = nearPortal
      ? (Math.random() - 0.5) * 2.1
      : (Math.random() - 0.5) * 7.8;

    positions[i * 3] = spreadX;
    positions[i * 3 + 1] = -0.8 + progress * 2.6;
    positions[i * 3 + 2] = -0.35 + Math.random() * 1.45;

    const mixWeight = (i % 7) / 6;
    tmp.copy(mood.colorA).lerp(mood.colorB, mixWeight);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;

    seeds.push({
      nearPortal,
      baseX: spreadX,
      baseZ: positions[i * 3 + 2],
      mixWeight,
      phase,
      progress,
      riseSpeed: 0.08 + Math.random() * 0.09,
      fanDir: (Math.random() - 0.5) * 2.0,
      ampX: 0.08 + Math.random() * 0.18,
      ampZ: 0.04 + Math.random() * 0.08,
      swayFreq: 0.35 + Math.random() * 0.42,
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

export function initConnectHero(glStage) {
  const element =
    document.querySelector('#connect-hero [data-gl-scene="connect-hero"]') ||
    document.querySelector('[data-gl-scene="connect-hero"]');
  if (!glStage?.isSupported?.() || !element) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 40);
  camera.position.set(0, 0, BASE_CAM_Z);

  const placeholderArch = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const placeholderMask = createEmptyTexture();
  const placeholderClouds = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();

  const portalBoundsVec = new THREE.Vector4(
    DEFAULT_PORTAL_UV.uCenter,
    DEFAULT_PORTAL_UV.vBottom,
    DEFAULT_PORTAL_UV.vArchCenter,
    DEFAULT_PORTAL_UV.vTop
  );

  // Layer 1: Back Cloud Bank (z = -1.65)
  const backCloudGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const backCloudUniforms = {
    uMap: { value: placeholderClouds },
    uTime: { value: 0 },
    uOpacity: { value: 0.78 },
    uDriftSpeed: { value: 0.78 },
    uWispStrength: { value: 1.0 },
    uContrast: { value: 0.76 },
    uFlipX: { value: 1.0 },
    uBottomFadeStart: { value: 0.02 },
    uBottomFadeEnd: { value: 0.24 },
    uTopSoft: { value: 0.10 },
    uTintColor: { value: new THREE.Color(0xf6eae5) },
    uTintMix: { value: 0.26 },
    uGlowBounce: { value: 0.16 },
    uCenterStepFade: { value: 0.72 },
  };
  const backCloudMat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: backCloudUniforms,
    transparent: true,
    depthWrite: false,
  });
  const backCloudMesh = new THREE.Mesh(backCloudGeo, backCloudMat);
  backCloudMesh.position.set(0, -0.35, BACK_CLOUD_Z);
  backCloudMesh.renderOrder = 1;
  scene.add(backCloudMesh);

  // Archway Assembly Group (keeps portal, archway & ripple locked together on zoom)
  const archGroup = new THREE.Group();
  scene.add(archGroup);

  // Layer 2: Threshold Volumetric Dawn Portal (z = -0.55)
  const portalGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const portalUniforms = {
    uMask: { value: placeholderMask },
    uHasMask: { value: 0.0 },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uGlowIntensity: { value: CHANNEL_MOODS.idle.portalGlow },
    uRippleBoost: { value: 0.0 },
    uPortalColor: { value: CHANNEL_MOODS.idle.portalColor.clone() },
    uPortalBounds: { value: portalBoundsVec.clone() },
    uPortalHalfW: { value: DEFAULT_PORTAL_UV.halfWidth },
  };
  const portalMat = new THREE.ShaderMaterial({
    vertexShader: PORTAL_VERTEX,
    fragmentShader: PORTAL_FRAGMENT,
    uniforms: portalUniforms,
    transparent: true,
    depthWrite: false,
  });
  const portalMesh = new THREE.Mesh(portalGeo, portalMat);
  portalMesh.renderOrder = 2;
  archGroup.add(portalMesh);

  // Layer 3: 2.5D Straight-Pilaster Archway (z = 0.0)
  const archGeo = new THREE.PlaneGeometry(1, 1, 48, 64);
  const archUniforms = {
    uColor: { value: placeholderArch },
    uDepth: { value: placeholderDepth },
    uHasDepth: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uGlowIntensity: { value: CHANNEL_MOODS.idle.portalGlow },
    uPedimentSweep: { value: 0.0 },
    uStepPulse: { value: 0.0 },
    uPortalColor: { value: CHANNEL_MOODS.idle.portalColor.clone() },
    uPortalBounds: { value: portalBoundsVec.clone() },
  };
  const archMat = new THREE.ShaderMaterial({
    vertexShader: ARCH_VERTEX,
    fragmentShader: ARCH_FRAGMENT,
    uniforms: archUniforms,
    transparent: true,
    depthWrite: false,
  });
  const archMesh = new THREE.Mesh(archGeo, archMat);
  archMesh.renderOrder = 3;
  archGroup.add(archMesh);

  // Layer 6: Foreground Cloud Wisps (z = 0.92, wraps lowest marble threshold steps)
  const frontCloudGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const frontCloudUniforms = {
    uMap: { value: placeholderClouds },
    uTime: { value: 0 },
    uOpacity: { value: 0.94 },
    uDriftSpeed: { value: 1.12 },
    uWispStrength: { value: 0.85 },
    uContrast: { value: 1.02 },
    uFlipX: { value: 0.0 },
    uBottomFadeStart: { value: 0.0 },
    uBottomFadeEnd: { value: 0.28 },
    uTopSoft: { value: 0.06 },
    uTintColor: { value: new THREE.Color(0xfaefe8) },
    uTintMix: { value: 0.08 },
    uGlowBounce: { value: 0.12 },
    uCenterStepFade: { value: 0.88 },
  };
  const frontCloudMat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: frontCloudUniforms,
    transparent: true,
    depthWrite: false,
  });
  const frontCloudMesh = new THREE.Mesh(frontCloudGeo, frontCloudMat);
  frontCloudMesh.position.set(0, -0.8, FRONT_CLOUD_Z);
  frontCloudMesh.renderOrder = 4;
  scene.add(frontCloudMesh);

  // Layer 4: Doorway Threshold Ripple (z = 0.35, additive)
  const rippleGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
  const rippleUniforms = {
    uRippleProgress: { value: 1.0 },
    uColor: { value: CHANNEL_MOODS.idle.rippleColor.clone() },
  };
  const rippleMat = new THREE.ShaderMaterial({
    vertexShader: RIPPLE_VERTEX,
    fragmentShader: RIPPLE_FRAGMENT,
    uniforms: rippleUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat);
  rippleMesh.renderOrder = 5;
  archGroup.add(rippleMesh);

  // Layer 5: 68 Radial-Textured Dawn Motes
  const motes = createDawnMotes(glowTex);
  scene.add(motes.points);

  // Runtime state
  let archTex = null;
  let depthTex = null;
  let maskTex = null;
  let cloudTex = null;
  let archReady = false;
  let cloudsReady = false;
  let readyFired = false;
  let destroyed = false;

  let archAspect = 799 / 1040;
  let cloudAspect = 1600 / 686;

  let viewW0 = 8.9;
  let viewH0 = 5.0;
  let baseBackY = -0.35;
  let baseFrontY = -0.92;
  let baseArchGroupY = -1.1;
  let doorwayWorldX = 0;
  let doorwayWorldY = 0;
  let doorwayWorldW = 1.0;

  let targetZoom = 1.0;
  let currentZoom = 1.0;
  let targetScroll = 0.0;
  let currentScroll = 0.0;

  let rippleProgress = 1.0;
  let pedimentSweep = 1.0;
  let stepPulse = 1.0;

  let activeChannel = 'idle';
  const curColorA = CHANNEL_MOODS.idle.colorA.clone();
  const curColorB = CHANNEL_MOODS.idle.colorB.clone();
  const curPortalColor = CHANNEL_MOODS.idle.portalColor.clone();
  const curRippleColor = CHANNEL_MOODS.idle.rippleColor.clone();
  let curPortalGlow = CHANNEL_MOODS.idle.portalGlow;
  let curOpacity = CHANNEL_MOODS.idle.opacity;
  let curSpeed = CHANNEL_MOODS.idle.speed;
  let curSway = CHANNEL_MOODS.idle.sway;
  const tmpColor = new THREE.Color();

  const updateFraming = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    const aspect = safeW / safeH;

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    const f0 = frustumSizeAt(0, BASE_CAM_Z, CAM_FOV, aspect);
    const fBack = frustumSizeAt(BACK_CLOUD_Z, BASE_CAM_Z, CAM_FOV, aspect);
    const fFront = frustumSizeAt(FRONT_CLOUD_Z, BASE_CAM_Z, CAM_FOV, aspect);
    viewW0 = f0.w;
    viewH0 = f0.h;

    // Layer 1: Back Cloud Bank (oversized horizontally for serene drift + parallax margin)
    const backW = Math.max(fBack.w * 1.28, fBack.h * cloudAspect * 0.62);
    const backH = backW / Math.max(cloudAspect, 0.5);
    backCloudMesh.scale.set(backW, backH, 1);
    baseBackY = -fBack.h * 0.09;
    backCloudMesh.position.y = baseBackY;

    // Layer 3: Classical Archway framed with generous Warm Ivory sky above pediment (below navbar)
    const maxArchH = f0.h * 0.56;
    const widthClamp = Math.min(1.0, (f0.w * 0.58) / Math.max(maxArchH * archAspect, 0.01));
    const archH = maxArchH * Math.max(0.72, widthClamp);
    const archW = archH * archAspect;

    const archTopY = f0.h * 0.30;
    const archBottomY = archTopY - archH;

    // Pivot archGroup near lower threshold steps so scroll zoom rises gently upward
    baseArchGroupY = archBottomY + archH * 0.14;
    archGroup.position.set(0, baseArchGroupY, 0);

    const archLocalY = archH * 0.36;
    archMesh.scale.set(archW, archH, 1);
    archMesh.position.set(0, archLocalY, 0);

    // Layer 2: Projectively aligned Portal Plane at z = -0.55 behind pilasters
    const portalRatio = (BASE_CAM_Z - PORTAL_Z) / BASE_CAM_Z;
    const portalLocalY = baseArchGroupY * (portalRatio - 1.0) + archLocalY * portalRatio;
    portalMesh.position.set(0, portalLocalY, PORTAL_Z);
    portalMesh.scale.set(archW * portalRatio, archH * portalRatio, 1);

    // Doorway center in arch local coordinates (and world coords for rising motes)
    const portalCenterU = portalBoundsVec.x;
    const portalCenterV = (portalBoundsVec.y + portalBoundsVec.z) * 0.52;
    const doorLocalX = archW * (portalCenterU - 0.5);
    const doorLocalY = archLocalY + archH * (portalCenterV - 0.5);
    doorwayWorldX = doorLocalX;
    doorwayWorldY = baseArchGroupY + doorLocalY;
    doorwayWorldW = Math.max(archW * DEFAULT_PORTAL_UV.halfWidth * 2.0, 0.35);

    // Layer 4: Doorway Threshold Ripple at z = 0.35 projected from doorway center
    const rippleRatio = (BASE_CAM_Z - RIPPLE_Z) / BASE_CAM_Z;
    const rippleLocalY = baseArchGroupY * (rippleRatio - 1.0) + doorLocalY * rippleRatio;
    const rippleSize = Math.max(archH * 1.15, Math.min(f0.w * 0.42, f0.h * 0.78));
    rippleMesh.position.set(doorLocalX * rippleRatio, rippleLocalY, RIPPLE_Z);
    rippleMesh.scale.set(rippleSize, rippleSize, 1);

    // Layer 6: Foreground Cloud Wisps wrapping lowest threshold steps
    const frontW = Math.max(fFront.w * 1.24, fFront.h * cloudAspect * 0.62);
    const frontH = Math.min(fFront.h * 0.72, frontW / Math.max(cloudAspect, 0.5));
    const fittedFrontW = Math.max(frontW, frontH * cloudAspect);
    frontCloudMesh.scale.set(fittedFrontW, frontH, 1);
    baseFrontY = -fFront.h * 0.5 + frontH * 0.35;
    frontCloudMesh.position.y = baseFrontY;

    // Keep WebGL layers hidden until BOTH primary textures load cleanly
    const bothReady = archReady && cloudsReady;
    backCloudMesh.visible = bothReady;
    portalMesh.visible = bothReady;
    archMesh.visible = bothReady;
    rippleMesh.visible = bothReady;
    frontCloudMesh.visible = bothReady;
    motes.points.visible = bothReady;
  };

  const checkReady = () => {
    if (destroyed || readyFired || !archReady || !cloudsReady) return;
    readyFired = true;
    const rect = element.getBoundingClientRect();
    updateFraming(rect.width, rect.height);
    // Gate data-gl-ready on one rAF so WebGL paints before static fallback <img>s fade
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

  // Primary Texture 1: Alabaster Classical Archway
  loader.load(
    ASSETS.arch,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      if (tex.image?.width && tex.image?.height) {
        archAspect = tex.image.width / tex.image.height;
      }
      configurePrimaryTex(tex);
      archTex = tex;
      archUniforms.uColor.value = tex;
      archReady = true;
      checkReady();
    },
    undefined,
    () => {
      delete element.dataset.glReady;
    }
  );

  // Primary Texture 2: Illuminated Dawn Cloud Bank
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

  // Optional helper texture: Architectural Relief Depth Map (graceful fallback)
  loader.load(
    ASSETS.archDepth,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      configureHelperTex(tex);
      depthTex = tex;
      archUniforms.uDepth.value = tex;
      archUniforms.uHasDepth.value = 1.0;
    },
    undefined,
    () => {
      archUniforms.uHasDepth.value = 0.0;
    }
  );

  // Optional helper texture: Hollow Doorway Portal Mask (graceful SDF fallback)
  loader.load(
    ASSETS.portalMask,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      configureHelperTex(tex);
      maskTex = tex;
      portalUniforms.uMask.value = tex;
      portalUniforms.uHasMask.value = 1.0;
    },
    undefined,
    () => {
      portalUniforms.uHasMask.value = 0.0;
    }
  );

  const record = glStage.add({
    id: 'connect-hero',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      const dt = Math.min(pointer.dt || 0.016, 0.05);
      const damp = 1 - Math.exp(-5.5 * dt);
      const moodDamp = 1 - Math.exp(-3.4 * dt);

      currentZoom += (targetZoom - currentZoom) * damp;
      currentScroll += (targetScroll - currentScroll) * damp;

      // Damped element-local pointer parallax from SharedGLStage
      const mx = THREE.MathUtils.clamp(pointer.lx ?? pointer.x ?? 0, -1, 1);
      const my = THREE.MathUtils.clamp(pointer.ly ?? pointer.y ?? 0, -1, 1);

      camera.position.x = mx * 0.24;
      camera.position.y = my * 0.11;
      camera.position.z = BASE_CAM_Z;
      camera.lookAt(0, 0.02, 0);

      // Advance delicate one-shot effects
      if (rippleProgress < 1.0) {
        rippleProgress = Math.min(1.0, rippleProgress + dt * 0.62);
      }
      if (pedimentSweep < 1.0) {
        pedimentSweep = Math.min(1.0, pedimentSweep + dt * 0.88);
      }
      if (stepPulse < 1.0) {
        stepPulse = Math.min(1.0, stepPulse + dt * 0.96);
      }

      const rippleFlash = rippleProgress < 1.0
        ? Math.sin(rippleProgress * Math.PI) * (1.0 - rippleProgress * 0.35)
        : 0.0;

      // Smoothly lerp channel focus mood
      const mood = CHANNEL_MOODS[activeChannel] || CHANNEL_MOODS.idle;
      curColorA.lerp(mood.colorA, moodDamp);
      curColorB.lerp(mood.colorB, moodDamp);
      curPortalColor.lerp(mood.portalColor, moodDamp);
      curRippleColor.lerp(mood.rippleColor, moodDamp);
      curPortalGlow += (mood.portalGlow - curPortalGlow) * moodDamp;
      curOpacity += (mood.opacity - curOpacity) * moodDamp;
      curSpeed += (mood.speed - curSpeed) * moodDamp;
      curSway += (mood.sway - curSway) * moodDamp;

      // Layer 1: Back Cloud Bank gentle horizontal drift + scroll parallax
      backCloudUniforms.uTime.value = time;
      backCloudUniforms.uGlowBounce.value = 0.14 * curPortalGlow + rippleFlash * 0.08;
      backCloudMesh.position.x = Math.sin(time * 0.075) * 0.24 - mx * 0.10;
      backCloudMesh.position.y = baseBackY + currentScroll * 0.14 - my * 0.04;

      // Archway Group zoom (1.0 -> 1.05) + gentle scroll settle
      archGroup.scale.setScalar(currentZoom);
      archGroup.position.x = mx * 0.035;
      archGroup.position.y = baseArchGroupY - currentScroll * 0.07;

      // Layer 2: Volumetric Dawn Portal uniforms
      portalUniforms.uTime.value = time;
      portalUniforms.uMouse.value.set(mx, my);
      portalUniforms.uGlowIntensity.value = curPortalGlow;
      portalUniforms.uRippleBoost.value = rippleFlash;
      portalUniforms.uPortalColor.value.copy(curPortalColor);

      // Layer 3: Archway relief, pediment sweep & threshold step pulse
      archUniforms.uMouse.value.set(mx, my);
      archUniforms.uGlowIntensity.value = curPortalGlow;
      archUniforms.uPortalColor.value.copy(curPortalColor);
      archUniforms.uPedimentSweep.value = pedimentSweep < 1.0 ? pedimentSweep : 0.0;
      archUniforms.uStepPulse.value = stepPulse < 1.0 ? stepPulse : 0.0;

      // Layer 4: Doorway Threshold Ripple
      rippleUniforms.uRippleProgress.value = rippleProgress;
      rippleUniforms.uColor.value.copy(curRippleColor);

      // Layer 6: Foreground Cloud Wisps with real parallax separation
      frontCloudUniforms.uTime.value = time;
      frontCloudUniforms.uGlowBounce.value = 0.10 * curPortalGlow + rippleFlash * 0.06;
      frontCloudMesh.position.x = Math.sin(time * 0.075 + 1.5) * 0.15 + mx * 0.22;
      frontCloudMesh.position.y = baseFrontY - currentScroll * 0.24 + my * 0.06;

      // Layer 5: 68 Radial-Textured Dawn Motes rising from archway threshold
      motes.mat.opacity = curOpacity;
      if (motes.points.visible) {
        const posAttr = motes.geo.attributes.position;
        const colAttr = motes.geo.attributes.color;
        const halfW = Math.max(viewW0 * 0.54, 3.0);
        const spanY = Math.max(viewH0 * 0.72, 2.8);

        for (let i = 0; i < MOTES_COUNT; i++) {
          const s = motes.seeds[i];
          const t = (s.progress + time * s.riseSpeed * curSpeed) % 1.0;
          const swayPhase = time * s.swayFreq * curSpeed + s.phase;

          let x;
          let y;
          if (s.nearPortal) {
            // Rise gracefully out of the hollow doorway opening and fan softly outward
            const fanSpread = t * t * s.fanDir * Math.min(halfW * 0.44, 1.45);
            const launchX = THREE.MathUtils.clamp(s.baseX * 0.22, -doorwayWorldW * 0.55, doorwayWorldW * 0.55);
            x = doorwayWorldX + launchX + fanSpread + Math.sin(swayPhase) * s.ampX * curSway + mx * 0.08;
            y = doorwayWorldY - 0.35 + t * spanY * 0.88 + currentScroll * 0.16;
          } else {
            // Calm sky drift framing the pediment
            const baseSkyX = THREE.MathUtils.clamp((s.baseX / 3.9) * halfW, -halfW, halfW);
            x = baseSkyX + Math.sin(swayPhase * 0.85) * s.ampX * 1.4 * curSway + mx * 0.07;
            y = -viewH0 * 0.32 + t * viewH0 * 0.82 + currentScroll * 0.18;
          }

          const z = s.baseZ + Math.sin(swayPhase * 0.7) * s.ampZ;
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
      portalGeo.dispose();
      portalMat.dispose();
      archGeo.dispose();
      archMat.dispose();
      rippleGeo.dispose();
      rippleMat.dispose();
      frontCloudGeo.dispose();
      frontCloudMat.dispose();
      motes.geo.dispose();
      motes.mat.dispose();
      glowTex.dispose();
      placeholderArch.dispose();
      placeholderDepth.dispose();
      placeholderMask.dispose();
      placeholderClouds.dispose();
      archTex?.dispose();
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
    setFocus(channel) {
      const key = String(channel || 'idle').toLowerCase();
      const next = CHANNEL_MOODS[key] ? key : 'idle';
      const changed = next !== activeChannel;
      activeChannel = next;
      // Trigger corresponding subtle sheen when focused directly (idempotent with explicit trigger calls)
      if (changed && next === 'x' && pedimentSweep >= 0.85) {
        pedimentSweep = 0.0;
      } else if (changed && next === 'github' && stepPulse >= 0.85) {
        stepPulse = 0.0;
      }
    },
    triggerRipple() {
      rippleProgress = 0.0;
    },
    triggerPedimentSweep() {
      pedimentSweep = 0.0;
    },
    triggerStepPulse() {
      stepPulse = 0.0;
    },
    dispose() {
      glStage.remove(record);
    },
  };
}
