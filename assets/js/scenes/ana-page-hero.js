import * as THREE from 'three';

const SANCTUARY_ASSETS = {
  color: 'assets/art/ana-hero-sanctuary.webp',
  depth: 'assets/art/ana-hero-sanctuary-depth.webp',
  mask: 'assets/art/ana-sanctuary-glass-mask.png',
};

// Moderate depth scale keeps vertical classical marble sanctuary lines crisp & straight
// while preserving unmistakable 3D perspective orbit.
const DEPTH_SCALE = 0.56;
const CAM_FOV = 34;
const PARTICLE_COUNT = 220;

/**
 * Exact normalized bounding boxes (top-left origin 0..1) of the rose-crystal
 * openings inside `ana-hero-sanctuary.webp` (`1800×1033`, tower axis `cx ≈ 0.494`)
 * reported by `ana-assets` (#24).
 */
export const ANA_CHAMBER_BBOXES = {
  center: { x0: 0.4638, y0: 0.1610, x1: 0.5245, y1: 0.6975 },
  leftSlit: { x0: 0.4328, y0: 0.4338, x1: 0.4430, y1: 0.6310 },
  rightSlit: { x0: 0.5458, y0: 0.4338, x1: 0.5552, y1: 0.6310 },
};

// WebGL bottom-left UV center of central vertical rose-crystal chamber:
// cx = (0.4638 + 0.5245) / 2 = 0.4942, cy = 1 - (0.1610 + 0.6975) / 2 = 0.5708
const CHAMBER_CENTER_UV = new THREE.Vector2(0.4942, 0.5708);

/**
 * Generates a soft circular radial glow sprite texture for particle rendering.
 * Ensures zero hard square particles ever appear.
 */
function createGlowSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 252, 250, 0.88)');
  grad.addColorStop(0.52, 'rgba(255, 240, 236, 0.42)');
  grad.addColorStop(0.80, 'rgba(255, 224, 220, 0.10)');
  grad.addColorStop(1.0, 'rgba(255, 224, 220, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createEmptyTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

// ── Layer 1 & 2: Displaced Sanctuary + Masked Vertical Crystal Chamber Caustics ─
const SANCTUARY_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float fallbackDepth(vec2 uv) {
    float spire = exp(-pow((uv.x - 0.5) / 0.14, 2.0)) * smoothstep(0.08, 0.88, uv.y);
    float peaks = (
      exp(-pow((uv.x - 0.24) / 0.16, 2.0)) +
      exp(-pow((uv.x - 0.76) / 0.16, 2.0))
    ) * smoothstep(0.08, 0.58, uv.y) * 0.44;
    float clouds = smoothstep(0.45, 0.04, uv.y) * 0.28;
    return clamp(0.10 + spire * 0.82 + peaks + clouds, 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 probeUv = clamp(uv, 0.002, 0.998);
    float d = uHasDepth > 0.5
      ? texture2D(uDepth, probeUv).r
      : fallbackDepth(probeUv);

    // Pin outer borders smoothly so orbiting never reveals floating slab edges
    float edgePin =
      smoothstep(0.0, 0.07, uv.x) * smoothstep(1.0, 0.93, uv.x) *
      smoothstep(0.0, 0.08, uv.y) * smoothstep(1.0, 0.92, uv.y);

    // Moderate displacement keeps classical marble vertical edges crisp & architecturally straight
    float zOffset = (d - 0.30) * uDepthScale * mix(0.20, 1.0, edgePin);
    float breath = sin(uTime * 0.36 + uv.x * 3.8) * (1.0 - d) * 0.016 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + breath);
    vDepth = d;
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SANCTUARY_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform sampler2D uMask;
  uniform float uHasDepth;
  uniform float uHasMask;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform vec3 uCamPos;
  uniform vec2 uChamberCenter;
  uniform float uChamberPulse;
  uniform float uPulseStrength;
  uniform float uRipple;
  uniform float uRippleStrength;
  uniform float uShimmerBoost;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p = p * 2.04 + vec2(0.29, -0.43);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float alpha = tex.a;
    if (alpha < 0.004) discard;

    vec3 color = tex.rgb;
    vec3 viewDir = normalize(uCamPos - vWorldPos);

    // Subtle pseudo-normal relief dawn shading across classical marble ridges
    if (uHasDepth > 0.5 && alpha > 0.02) {
      vec2 e = vec2(0.0045, 0.008);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 4.2, (dD - dU) * 4.2, 1.0));
      vec3 keyDir = normalize(vec3(0.40 + uMouse.x * 0.52, 0.48 + uMouse.y * 0.24, 0.78));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.54) * 0.12 * smoothstep(0.24, 0.90, vDepth);
      color += mix(vec3(0.95, 0.87, 0.84), vec3(1.0, 0.975, 0.95), ndl) * relief;

      float farHaze = smoothstep(0.46, 0.10, vDepth) * 0.075;
      color = mix(color, vec3(0.976, 0.961, 0.941), farHaze);
    }

    // Layer 2: Masked vertical rose-crystal chamber & side slits caustics
    if (uHasMask > 0.5) {
      float mask = texture2D(uMask, uv).r;
      if (mask > 0.01) {
        // Click-triggered radial ripple distortion inside crystal chamber
        vec2 toCenter = uv - uChamberCenter;
        float dist = length(toCenter * vec2(1.45, 1.0));
        float rippleWave = 0.0;
        vec2 rippleOffset = vec2(0.0);
        if (uRippleStrength > 0.001) {
          float ringRadius = uRipple * 0.52;
          float ring = exp(-pow((dist - ringRadius) / 0.048, 2.0));
          rippleWave = ring * uRippleStrength;
          vec2 dir = dist > 0.0005 ? normalize(toCenter) : vec2(0.0, 1.0);
          rippleOffset = dir * rippleWave * 0.0075 * sin((dist - ringRadius) * 65.0);
        }

        // Delicate chromatic micro-dispersion tied to camera angle
        vec2 angleBias = vec2(viewDir.x * 0.0022 + uMouse.x * 0.0014, viewDir.y * 0.0014);
        vec2 disp = clamp(vec2(0.0022, 0.0008) + angleBias, vec2(-0.0045), vec2(0.0045)) * mask;
        vec2 sampleUv = clamp(uv - angleBias * 1.4 * mask + rippleOffset * mask, 0.001, 0.999);

        float rCh = texture2D(uColor, clamp(sampleUv + disp, 0.001, 0.999)).r;
        float gCh = texture2D(uColor, sampleUv).g;
        float bCh = texture2D(uColor, clamp(sampleUv - disp, 0.001, 0.999)).b;
        vec3 dispersed = vec3(rCh, gCh, bCh);

        // Blush-gold (#E2B6A6) <-> soft plum (#9E5E7A) palette
        vec3 blushGold = vec3(0.886, 0.714, 0.651);
        vec3 softPlum  = vec3(0.620, 0.369, 0.478);
        vec3 pearl     = vec3(1.0, 0.976, 0.957);

        // Animated vertical caustic shimmer inside the crystal shaft
        float t = uTime * 0.24;
        float warp = fbm(vec2(uv.x * 7.5 + viewDir.x * 1.1 + t * 0.25, uv.y * 9.5 - t * 0.65));
        float caustic = fbm(vec2(
          uv.x * 11.0 - warp * 1.25 - t * 0.18,
          uv.y * 13.0 + warp * 1.05 + t * 0.52
        ));
        float causticRibbon = smoothstep(0.36, 0.84, caustic);

        // Directional specular sweep reactive to uMouse
        float diag = uv.x * 0.80 + uv.y * 0.60;
        float sweepCenter = fract(uTime * 0.095 + uMouse.x * 0.24 + 0.5) * 1.7 - 0.35;
        float specSweep = exp(-pow((diag - sweepCenter) * 8.0, 2.0));

        // Counter sheen tied directly to pointer angle around true tower axis (0.4942)
        float vertSheen = exp(-pow((uv.x - (0.4942 + uMouse.x * 0.12)) * 12.0, 2.0)) * 0.55;

        // Vertical traveling wave uChamberPulse (bottom -> top of central chamber: v=0.29 -> 0.85)
        float pulseY = mix(0.29, 0.85, uChamberPulse);
        float pulseBand = exp(-pow((uv.y - pulseY) / 0.068, 2.0)) * uPulseStrength;

        // Mask bevel highlight so vertical crystal edges glow crisply
        vec2 me = vec2(0.005, 0.007);
        float mL = texture2D(uMask, clamp(uv - vec2(me.x, 0.0), 0.001, 0.999)).r;
        float mR = texture2D(uMask, clamp(uv + vec2(me.x, 0.0), 0.001, 0.999)).r;
        float mD = texture2D(uMask, clamp(uv - vec2(0.0, me.y), 0.001, 0.999)).r;
        float mU = texture2D(uMask, clamp(uv + vec2(0.0, me.y), 0.001, 0.999)).r;
        float bevel = clamp(length(vec2(mR - mL, mU - mD)) * 2.4, 0.0, 1.0);

        float tintPhase = 0.5 + 0.5 * sin(uv.y * 14.0 - uTime * 0.65 + viewDir.x * 2.2);
        vec3 crystalTint = mix(softPlum, blushGold, tintPhase);

        float shimmerGain = 1.0 + uShimmerBoost * 0.85;
        vec3 crystal = mix(dispersed, crystalTint, (0.14 + causticRibbon * 0.22) * shimmerGain);
        crystal += mix(blushGold, pearl, 0.55) * (specSweep * 0.34 + vertSheen * 0.12 + bevel * 0.18) * shimmerGain;
        crystal += mix(blushGold, pearl, 0.68) * pulseBand * 0.58;
        crystal += mix(pearl, blushGold, 0.35) * rippleWave * 0.62;

        // Gentle atmospheric sparkle boost on attestations hover
        crystal += mix(softPlum, blushGold, causticRibbon) * uShimmerBoost * 0.18;

        color = mix(color, crystal, mask * 0.94);
      }
    }

    // Subtle radial ripple halo outside glass on click (very delicate)
    if (uRippleStrength > 0.001) {
      vec2 toC = uv - uChamberCenter;
      float d = length(toC * vec2(1.45, 1.0));
      float outerRing = exp(-pow((d - uRipple * 0.52) / 0.036, 2.0)) * uRippleStrength;
      color += vec3(0.95, 0.84, 0.82) * outerRing * 0.14 * smoothstep(0.25, 0.85, alpha);
    }

    // Smooth 4-edge UV feathering against #F9F5F0 Warm Ivory
    float edgeX = smoothstep(0.0, 0.085, uv.x) * smoothstep(1.0, 0.915, uv.x);
    float edgeY = smoothstep(0.0, 0.13, uv.y) * smoothstep(1.0, 0.94, uv.y);
    float finalAlpha = alpha * edgeX * edgeY;
    if (finalAlpha < 0.004) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

// ── Layer 3: Entropy-to-Order 3D Particle Matrix (220 soft radial glow dots) ───
const MATRIX_VERTEX = /* glsl */ `
  attribute vec3 aPosScattered;
  attribute vec3 aPosGrid;
  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  attribute float aTone;

  uniform float uTime;
  uniform float uFlowTime;
  uniform float uGridSnap;
  uniform float uPixelRatio;
  uniform vec2 uMousePx;
  uniform vec2 uResolution;
  uniform float uMouseActive;

  varying float vProgress;
  varying float vAlpha;
  varying float vTone;
  varying float vGlowBoost;

  // Lightweight trig curl-like flow field
  vec3 curlOffset(vec3 p, float t) {
    float cx = sin(p.y * 1.45 + t * 0.72) * cos(p.z * 1.2 - t * 0.45);
    float cy = cos(p.x * 1.25 - t * 0.58) * sin(p.z * 1.35 + t * 0.52);
    float cz = sin(p.x * 1.1 + p.y * 0.95 + t * 0.42);
    return vec3(cx, cy, cz);
  }

  void main() {
    // Organic entropy-to-order cycle per particle driven by speed-accumulated uFlowTime
    float rawCycle = fract(uFlowTime * 0.115 + aPhase);
    // Smooth eased progression from left cloud (0) -> right vertical matrix (1)
    float flowT = smoothstep(0.08, 0.84, rawCycle);

    // Subtle hold at the structured right matrix before gracefully recycling
    float fadeIn = smoothstep(0.0, 0.12, rawCycle);
    float fadeOut = 1.0 - smoothstep(0.90, 1.0, rawCycle);
    float lifeFade = mix(fadeIn * fadeOut, 1.0, uGridSnap * 0.85);

    // Blend seamlessly toward ordered grid when attestations telemetry is hovered
    float orderMix = clamp(mix(flowT, 1.0, uGridSnap * 0.88), 0.0, 1.0);

    vec3 pos = mix(aPosScattered, aPosGrid, orderMix);

    // Gentle upward arc while flowing across the sanctuary chamber
    float arc = sin(orderMix * 3.14159265);
    pos.y += arc * (0.28 + sin(aPhase * 18.0) * 0.22) * (1.0 - uGridSnap * 0.75);
    pos.z += arc * 0.34 * (aTone - 0.35);

    // Curl noise turbulence strong in scattered entropy cloud, serene in structured grid
    float chaos = (1.0 - orderMix) * (1.0 - uGridSnap * 0.85);
    vec3 swirl = curlOffset(aPosScattered, uTime + aPhase * 6.2831);
    pos += swirl * (0.04 + chaos * 0.24);

    // Subtle micro-breathing even when snapped to lattice
    pos.y += sin(uTime * 0.9 + aPhase * 12.0) * 0.018 * (1.0 - uGridSnap * 0.5);

    vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);

    // Screen-space magnetic cursor repulsion (~120px radius)
    float repelGlow = 0.0;
    if (uMouseActive > 0.5 && clipPos.w > 0.001) {
      vec2 ndc = clipPos.xy / clipPos.w;
      vec2 ptPx = vec2(
        (ndc.x * 0.5 + 0.5) * uResolution.x,
        (0.5 - ndc.y * 0.5) * uResolution.y
      );
      vec2 delta = ptPx - uMousePx;
      float d = length(delta);
      float radius = 120.0;
      if (d < radius && d > 0.001) {
        float strength = smoothstep(radius, 0.0, d);
        float push = strength * strength * 34.0;
        vec2 offsetPx = (delta / d) * push;
        // Convert CSS pixel offset back to clip space (invert Y for WebGL NDC)
        clipPos.x += (offsetPx.x / max(uResolution.x, 1.0)) * 2.0 * clipPos.w;
        clipPos.y -= (offsetPx.y / max(uResolution.y, 1.0)) * 2.0 * clipPos.w;
        repelGlow = strength;
      }
    }

    gl_Position = clipPos;

    // Constant screen-space size (3.0 - 5.2px logical CSS px, sizeAttenuation: false style)
    float pulseSize = 1.0 + sin(uTime * 1.4 + aPhase * 22.0) * 0.08 + uGridSnap * 0.10 + repelGlow * 0.16;
    gl_PointSize = clamp(aSize * pulseSize * uPixelRatio, 2.5, 11.0);

    vProgress = orderMix;
    vAlpha = aAlpha * lifeFade;
    vTone = aTone;
    vGlowBoost = repelGlow * 0.18 + uGridSnap * 0.08;
  }
`;

const MATRIX_FRAGMENT = /* glsl */ `
  precision mediump float;

  uniform sampler2D uGlowMap;

  varying float vProgress;
  varying float vAlpha;
  varying float vTone;
  varying float vGlowBoost;

  void main() {
    // Always sample the soft circular radial glow sprite texture (zero squares!)
    vec4 sprite = texture2D(uGlowMap, gl_PointCoord);
    vec2 centered = gl_PointCoord - 0.5;
    float radialMask = smoothstep(0.5, 0.10, length(centered));
    float shape = sprite.a * radialMask;
    if (shape < 0.01) discard;

    // Organic left cloud coral (#F27B6E) -> structured right matrix muted plum-indigo (#7D3C68 / #220B3B)
    vec3 coral       = vec3(0.949, 0.482, 0.431); // #F27B6E
    vec3 blushRose   = vec3(0.847, 0.616, 0.616); // #D89D9D
    vec3 mutedPlum   = vec3(0.490, 0.235, 0.408); // #7D3C68
    vec3 anaIndigo   = vec3(0.133, 0.043, 0.231); // #220B3B

    vec3 leftCol = mix(coral, blushRose, vTone * 0.35);
    vec3 rightCol = mix(mutedPlum, anaIndigo, smoothstep(0.25, 0.85, vTone));
    vec3 color = mix(leftCol, rightCol, smoothstep(0.18, 0.88, vProgress));

    float finalAlpha = shape * clamp(vAlpha + vGlowBoost, 0.0, 0.60);
    if (finalAlpha < 0.005) discard;

    gl_FragColor = vec4(color, finalAlpha);
  }
`;

// ── Layer 4: Subtle Drifting Simplex-Noise Dawn Mist ───────────────────────────
const MIST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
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
    g.x  = a0.x  * x0.x  + h.x  * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  void main() {
    vec2 p = vec2(vUv.x * 2.9 + uTime * 0.028, vUv.y * 2.1 - uTime * 0.008);
    float n = snoise(p) * 0.64 + snoise(p * 2.12 + vec2(3.1, -uTime * 0.015)) * 0.36;
    float wisp = smoothstep(-0.20, 0.80, n);

    float maskX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
    float maskY = smoothstep(0.0, 0.36, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
    float alpha = wisp * maskX * maskY * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function createEntropyToOrderMatrix(glowTex, spanW, spanH) {
  const posBase = new Float32Array(PARTICLE_COUNT * 3);
  const posScattered = new Float32Array(PARTICLE_COUNT * 3);
  const posGrid = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const alphas = new Float32Array(PARTICLE_COUNT);
  const tones = new Float32Array(PARTICLE_COUNT);

  // Structured right-side vertical matrix: 11 columns × 20 rows = 220 dots
  const cols = 11;
  const rows = 20;
  const gridOriginX = spanW * 0.14;
  const gridWidth = spanW * 0.26;
  const gridHeight = spanH * 0.64;
  const gridOriginY = -spanH * 0.24;

  // Deterministic pseudo-random helper so layout is artfully balanced on every load
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);

    // Organic left-hand entropy cloud
    const angle = rand() * Math.PI * 2;
    const radius = Math.pow(rand(), 0.62);
    const sx = -spanW * 0.27 + Math.cos(angle) * radius * spanW * 0.18;
    const sy = 0.04 * spanH + Math.sin(angle) * radius * spanH * 0.30;
    const sz = -0.35 + rand() * 1.15;

    // Crisp right-hand structured vertical matrix
    const gx = gridOriginX + (col / (cols - 1)) * gridWidth;
    const gy = gridOriginY + (row / (rows - 1)) * gridHeight;
    const gz = 0.32 + (col / (cols - 1)) * 0.18;

    posBase[i * 3] = sx;
    posBase[i * 3 + 1] = sy;
    posBase[i * 3 + 2] = sz;

    posScattered[i * 3] = sx;
    posScattered[i * 3 + 1] = sy;
    posScattered[i * 3 + 2] = sz;

    posGrid[i * 3] = gx;
    posGrid[i * 3 + 1] = gy;
    posGrid[i * 3 + 2] = gz;

    // Restrained crisp dot sizes (3.0 - 5.2 logical CSS px)
    sizes[i] = 3.0 + rand() * 2.2;
    // Stagger cycle phases across the cloud so flow reads as a continuous living stream
    phases[i] = (i / PARTICLE_COUNT + rand() * 0.12) % 1.0;
    // Airy restrained opacity (0.30 - 0.52)
    alphas[i] = 0.30 + rand() * 0.22;
    tones[i] = (row / (rows - 1)) * 0.55 + (col / (cols - 1)) * 0.45;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posBase, 3));
  geo.setAttribute('aPosScattered', new THREE.BufferAttribute(posScattered, 3));
  geo.setAttribute('aPosGrid', new THREE.BufferAttribute(posGrid, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aTone', new THREE.BufferAttribute(tones, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: MATRIX_VERTEX,
    fragmentShader: MATRIX_FRAGMENT,
    uniforms: {
      uGlowMap: { value: glowTex },
      uTime: { value: 0 },
      uFlowTime: { value: 0 },
      uGridSnap: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
      uMousePx: { value: new THREE.Vector2(-9999, -9999) },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uMouseActive: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return { points, geo, mat };
}

function createMistPlane(baseW, baseH) {
  const geo = new THREE.PlaneGeometry(baseW * 1.18, baseH * 0.42, 1, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.22 },
      uColor: { value: new THREE.Color(0xf8eee9) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, -baseH * 0.25, 0.44);
  mesh.renderOrder = 2;
  return { mesh, geo, mat };
}

export function initAnaPageHero(stage) {
  const element = document.querySelector('[data-gl-scene="ana-hero"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 45);
  camera.position.set(0, 0, 9.6);

  const placeholderColor = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const placeholderMask = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();

  const baseH = 5.2;
  let imgAspect = 1800 / 1033;

  const uniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uMask: { value: placeholderMask },
    uHasDepth: { value: 0.0 },
    uHasMask: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uCamPos: { value: new THREE.Vector3(0, 0, 9.6) },
    uChamberCenter: { value: CHAMBER_CENTER_UV.clone() },
    uChamberPulse: { value: 0.0 },
    uPulseStrength: { value: 0.0 },
    uRipple: { value: 0.0 },
    uRippleStrength: { value: 0.0 },
    uShimmerBoost: { value: 0.0 },
  };

  // High-subdivision 3D displaced sanctuary tower plane
  const sanctuaryGeo = new THREE.PlaneGeometry(baseH, baseH, 160, 90);
  const sanctuaryMat = new THREE.ShaderMaterial({
    vertexShader: SANCTUARY_VERTEX,
    fragmentShader: SANCTUARY_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });
  const sanctuaryMesh = new THREE.Mesh(sanctuaryGeo, sanctuaryMat);
  sanctuaryMesh.renderOrder = 1;
  scene.add(sanctuaryMesh);

  // Layer 4: Drifting lower-cloud dawn mist
  const mist = createMistPlane(baseH * 1.65, baseH);
  scene.add(mist.mesh);

  // Layer 3: 220 soft circular glow dots ("Entropy-to-Order")
  const matrix = createEntropyToOrderMatrix(glowTex, baseH * 1.68, baseH);
  scene.add(matrix.points);

  let colorTex = null;
  let depthTex = null;
  let maskTex = null;
  let colorReady = false;
  let destroyed = false;

  let baseCamZ = 9.2;
  let targetZoom = 1.0;
  let currentZoom = 1.0;

  // Luxurious camera orbit inertia (lerp 0.07)
  let orbitX = 0;
  let orbitY = 0;

  // Telemetry interactive states
  let flowTime = 0;
  let targetFlowSpeed = 1.0;
  let currentFlowSpeed = 1.0;

  let targetGridSnap = 0.0;
  let currentGridSnap = 0.0;

  let targetShimmerBoost = 0.0;
  let currentShimmerBoost = 0.0;

  let pulseProgress = 0.0;
  let pulseActive = false;

  let rippleProgress = 0.0;
  let rippleActive = false;

  const syncAspect = () => {
    sanctuaryMesh.scale.set(imgAspect, 1, 1);
    const mistScaleX = imgAspect / 1.65;
    mist.mesh.scale.set(Math.max(0.85, Math.min(1.4, mistScaleX)), 1, 1);
  };

  const updateFraming = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();

    const vFov = THREE.MathUtils.degToRad(CAM_FOV);
    const halfTan = Math.tan(vFov / 2);

    const meshW = baseH * imgAspect;
    const meshH = baseH;
    const distV = (meshH * 0.5) / halfTan;
    const distH = (meshW * 0.5) / (halfTan * Math.max(camera.aspect, 0.35));
    baseCamZ = Math.max(distV, distH) * 1.06;

    matrix.mat.uniforms.uResolution.value.set(safeW, safeH);
    matrix.mat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
  };

  const markReady = () => {
    if (destroyed || !colorReady) return;
    syncAspect();
    const rect = element.getBoundingClientRect();
    updateFraming(rect.width, rect.height);
    requestAnimationFrame(() => {
      if (destroyed) return;
      element.setAttribute('data-gl-ready', 'true');
    });
  };

  const loader = new THREE.TextureLoader();

  loader.load(
    SANCTUARY_ASSETS.color,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      if (tex.image?.width && tex.image?.height) {
        imgAspect = tex.image.width / tex.image.height;
      }
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.NoColorSpace; // 1:1 sRGB match with fallback <img>
      tex.premultiplyAlpha = false;
      colorTex = tex;
      uniforms.uColor.value = tex;
      colorReady = true;
      markReady();
    },
    undefined,
    () => {
      element.removeAttribute('data-gl-ready');
    }
  );

  loader.load(
    SANCTUARY_ASSETS.depth,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      depthTex = tex;
      uniforms.uDepth.value = tex;
      uniforms.uHasDepth.value = 1.0;
    },
    undefined,
    () => {
      uniforms.uHasDepth.value = 0.0;
    }
  );

  loader.load(
    SANCTUARY_ASSETS.mask,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      maskTex = tex;
      uniforms.uMask.value = tex;
      uniforms.uHasMask.value = 1.0;
    },
    undefined,
    () => {
      uniforms.uHasMask.value = 0.0;
    }
  );

  const record = stage.add({
    id: 'ana-hero',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      const dt = Math.min(pointer.dt || 0.016, 0.05);

      // Gentle luxurious camera orbit inertia (lerp 0.07)
      orbitX += (pointer.x - orbitX) * 0.07;
      orbitY += (pointer.y - orbitY) * 0.07;
      currentZoom += (targetZoom - currentZoom) * 0.08;

      camera.position.x = orbitX * 0.78;
      camera.position.y = orbitY * 0.36;
      camera.position.z = baseCamZ / currentZoom;
      camera.lookAt(0, 0.0, 0);

      // Accumulate flow time smoothly so speed shifts never jump particles
      currentFlowSpeed += (targetFlowSpeed - currentFlowSpeed) * 0.08;
      flowTime += dt * currentFlowSpeed;

      currentGridSnap += (targetGridSnap - currentGridSnap) * 0.08;
      currentShimmerBoost += (targetShimmerBoost - currentShimmerBoost) * 0.08;

      // Advance vertical crystal chamber pulse wave (bottom -> top)
      let pulseStrength = 0.0;
      if (pulseActive) {
        pulseProgress += dt * 0.85;
        if (pulseProgress >= 1.0) {
          pulseActive = false;
          pulseProgress = 0.0;
        } else {
          pulseStrength = Math.sin(pulseProgress * Math.PI);
        }
      }

      // Advance click-triggered radial ripple
      let rippleStrength = 0.0;
      if (rippleActive) {
        rippleProgress += dt * 0.92;
        if (rippleProgress >= 1.0) {
          rippleActive = false;
          rippleProgress = 0.0;
        } else {
          rippleStrength = Math.sin(rippleProgress * Math.PI) * (1.0 - rippleProgress * 0.35);
        }
      }

      uniforms.uTime.value = time;
      uniforms.uMouse.value.set(orbitX, orbitY);
      uniforms.uCamPos.value.copy(camera.position);
      uniforms.uChamberPulse.value = pulseProgress;
      uniforms.uPulseStrength.value = pulseStrength;
      uniforms.uRipple.value = rippleProgress;
      uniforms.uRippleStrength.value = rippleStrength;
      uniforms.uShimmerBoost.value = currentShimmerBoost;

      mist.mesh.visible = colorReady;
      mist.mat.uniforms.uTime.value = time;

      matrix.points.visible = colorReady;
      const mUniforms = matrix.mat.uniforms;
      mUniforms.uTime.value = time;
      mUniforms.uFlowTime.value = flowTime;
      mUniforms.uGridSnap.value = currentGridSnap;
      mUniforms.uResolution.value.set(Math.max(pointer.width || 1, 1), Math.max(pointer.height || 1, 1));
      if (pointer.active && pointer.rect) {
        mUniforms.uMousePx.value.set(
          pointer.clientX - pointer.rect.left,
          pointer.clientY - pointer.rect.top
        );
        mUniforms.uMouseActive.value = 1.0;
      } else {
        mUniforms.uMouseActive.value = 0.0;
      }
    },
    dispose() {
      destroyed = true;
      sanctuaryGeo.dispose();
      sanctuaryMat.dispose();
      mist.geo.dispose();
      mist.mat.dispose();
      matrix.geo.dispose();
      matrix.mat.dispose();
      glowTex.dispose();
      placeholderColor.dispose();
      placeholderDepth.dispose();
      placeholderMask.dispose();
      colorTex?.dispose();
      depthTex?.dispose();
      maskTex?.dispose();
    },
  });

  if (!record) return null;

  return {
    triggerChamberPulse() {
      pulseProgress = 0.0;
      pulseActive = true;
    },
    setFlowSpeed(speed = 1.0) {
      targetFlowSpeed = Math.max(1.0, Math.min(1.5, Number(speed) || 1.0));
    },
    setGridSnap(snap = 0.0) {
      const clamped = Math.max(0.0, Math.min(1.0, Number(snap) || 0.0));
      targetGridSnap = clamped;
      targetShimmerBoost = clamped * 0.65;
    },
    triggerRipple() {
      rippleProgress = 0.0;
      rippleActive = true;
    },
    setZoom(zoom = 1.0) {
      targetZoom = Math.max(1.0, Math.min(1.12, Number(zoom) || 1.0));
    },
    destroy() {
      stage.remove(record);
    },
  };
}
