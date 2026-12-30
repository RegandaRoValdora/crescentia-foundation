import * as THREE from 'three';
import { computeFittedRect } from '../core/gl-stage.js';

const HERO_ASSETS = {
  color: 'assets/art/hero-citadel.webp',
  depth: 'assets/art/hero-citadel-depth.webp',
};

const PARALLAX_INTENSITY = 0.018;

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform vec2 uMouse;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uZoom;
  uniform vec4 uUvTransform; // xy = scale, zw = offset

  varying vec2 vUv;

  // Compact 2D simplex noise (Ashima)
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

  float fallbackDepth(vec2 uv) {
    // Gentle architectural depth proxy when depth map is absent:
    // central spire protrudes forward, lower cloud bank sits moderately close.
    float spire = exp(-pow((uv.x - 0.5) / 0.20, 2.0)) * smoothstep(0.10, 0.85, uv.y);
    float clouds = smoothstep(0.52, 0.04, uv.y) * 0.42;
    return clamp(0.18 + spire * 0.72 + clouds, 0.0, 1.0);
  }

  void main() {
    // Map container UV -> rendered <img> UV so shader aligns 1:1 with DOM layout
    vec2 imgUv = vUv * uUvTransform.xy + uUvTransform.zw;

    // Gentle scroll-linked zoom centered near the citadel spire base
    vec2 pivot = vec2(0.5, 0.42);
    vec2 zoomedUv = (imgUv - pivot) / uZoom + pivot;

    // Sample depth smoothly
    vec2 clampedProbe = clamp(zoomedUv, 0.002, 0.998);
    float dSample = uHasDepth > 0.5
      ? texture2D(uDepth, clampedProbe).r
      : fallbackDepth(clampedProbe);

    // Subtle parallax UV displacement
    vec2 offset = uMouse * (dSample - 0.34) * uIntensity;
    vec2 displacedUv = zoomedUv - offset;

    // Softly discard pixels strictly outside the image bounds (for object-fit: contain)
    float inside =
      step(0.0, displacedUv.x) * step(displacedUv.x, 1.0) *
      step(0.0, displacedUv.y) * step(displacedUv.y, 1.0);

    vec4 tex = texture2D(uColor, clamp(displacedUv, 0.001, 0.999));
    float alpha = tex.a * inside;

    // Animated low-opacity simplex-noise dawn mist sweeping across lower clouds
    float n1 = snoise(vec2(imgUv.x * 2.4 + uTime * 0.032, imgUv.y * 3.1 - uTime * 0.012));
    float n2 = snoise(vec2(imgUv.x * 4.8 - uTime * 0.022, imgUv.y * 5.2 + uTime * 0.015));
    float mistNoise = smoothstep(-0.25, 0.82, n1 * 0.65 + n2 * 0.35);

    float lowerBand = smoothstep(0.54, 0.06, imgUv.y) * smoothstep(0.0, 0.14, imgUv.y);
    float mistMask = mistNoise * lowerBand * smoothstep(0.02, 0.42, alpha);

    vec3 dawnMistColor = mix(vec3(0.976, 0.961, 0.941), vec3(0.957, 0.902, 0.902), 0.42);
    vec3 color = mix(tex.rgb, dawnMistColor, mistMask * 0.28);

    // Subtle sunlit blush rim sheen on upper spire as mouse shifts
    float spireGlow = exp(-pow((imgUv.x - 0.5) / 0.28, 2.0)) * smoothstep(0.35, 0.92, imgUv.y);
    float rimLight = (0.04 + 0.035 * uMouse.x) * spireGlow;
    color += vec3(0.94, 0.84, 0.80) * rimLight * alpha;

    // Softly feather bottom edge so hero dissolves effortlessly into Warm Ivory #F9F5F0
    float bottomFeather = smoothstep(0.0, 0.08, imgUv.y);
    float finalAlpha = alpha * mix(0.88, 1.0, bottomFeather);

    if (finalAlpha < 0.004) discard;
    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

const MOTES_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec3 p = position;
    float t = uTime * 0.28 + aPhase * 6.2831;
    p.x += sin(t * 0.85 + p.y * 2.5) * 0.045 + uMouse.x * 0.03 * aSize;
    p.y += mod(p.y + 0.9 + uTime * (0.012 + aSize * 0.008), 1.8) - 0.9 - p.y;
    p.y = mix(position.y, position.y + sin(t * 0.6) * 0.055, 0.5);
    p.y += cos(t * 0.45) * 0.025 + uMouse.y * 0.022 * aSize;

    vAlpha = aAlpha * (0.45 + 0.55 * sin(uTime * 1.1 + aPhase * 12.0));
    vWarmth = fract(aPhase * 3.7);

    gl_Position = vec4(p.xy, 0.0, 1.0);
    gl_PointSize = aSize * uPixelRatio * 10.0;
  }
`;

const MOTES_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float glow = pow(1.0 - d * 2.0, 2.2);
    vec3 ivory = vec3(0.99, 0.96, 0.93);
    vec3 blushGold = vec3(0.886, 0.714, 0.651);
    vec3 col = mix(blushGold, ivory, vWarmth);
    gl_FragColor = vec4(col, glow * vAlpha * 0.58);
  }
`;

function createMotesLayer() {
  const count = 28;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const alphas = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    // Cluster gently around the spire and mid-cloud horizon
    const spreadX = (Math.random() - 0.5) * 1.55;
    const spreadY = -0.62 + Math.random() * 1.32;
    positions[i * 3] = spreadX;
    positions[i * 3 + 1] = spreadY;
    positions[i * 3 + 2] = 0.0;
    sizes[i] = 0.45 + Math.random() * 0.95;
    phases[i] = Math.random();
    alphas[i] = 0.35 + Math.random() * 0.55;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: MOTES_VERTEX,
    fragmentShader: MOTES_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2() },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 2;
  return { points, geo, mat };
}

function createPlaceholderTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

export function initHeroDepth(stage) {
  const element = document.querySelector('[data-gl-scene="hero-depth"]');
  if (!element || !stage?.isSupported()) return null;

  const imgEl = element.querySelector('img');
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const placeholderColor = createPlaceholderTexture();
  const placeholderDepth = createPlaceholderTexture();

  const uniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uHasDepth: { value: 0.0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uIntensity: { value: PARALLAX_INTENSITY },
    uTime: { value: 0 },
    uZoom: { value: 1.0 },
    uUvTransform: { value: new THREE.Vector4(1, 1, 0, 0) },
  };

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMat = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });

  const quad = new THREE.Mesh(quadGeo, quadMat);
  quad.renderOrder = 1;
  scene.add(quad);

  const motes = createMotesLayer();
  scene.add(motes.points);

  let colorTex = null;
  let depthTex = null;
  let destroyed = false;
  let targetZoom = 1.0;
  let currentZoom = 1.0;
  let colorReady = false;

  const loader = new THREE.TextureLoader();

  const updateUvFit = (width, height) => {
    const fitted = computeFittedRect({ width, height }, imgEl);
    uniforms.uUvTransform.value.set(fitted.scaleX, fitted.scaleY, fitted.offsetX, fitted.offsetY);
  };

  const markReady = () => {
    if (destroyed || !colorReady) return;
    const rect = element.getBoundingClientRect();
    updateUvFit(rect.width, rect.height);
    // Render one clean frame before hiding static <img> so zero flash occurs
    requestAnimationFrame(() => {
      if (destroyed) return;
      element.setAttribute('data-gl-ready', 'true');
    });
  };

  // Load main hero artwork
  loader.load(
    HERO_ASSETS.color,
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
      tex.colorSpace = THREE.NoColorSpace; // Preserve exact 1:1 sRGB match with <img>
      tex.premultiplyAlpha = false;
      colorTex = tex;
      uniforms.uColor.value = tex;
      colorReady = true;
      markReady();
    },
    undefined,
    () => {
      // Keep static <img> visible if WebP fails to load
      element.removeAttribute('data-gl-ready');
    }
  );

  // Load optional depth map gracefully
  loader.load(
    HERO_ASSETS.depth,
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
      // Smooth procedural fallback stays active
      uniforms.uHasDepth.value = 0.0;
    }
  );

  const record = stage.add({
    id: 'hero-depth',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateUvFit(w, h);
      motes.mat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
    },
    update(time, pointer) {
      currentZoom += (targetZoom - currentZoom) * 0.08;
      uniforms.uTime.value = time;
      uniforms.uZoom.value = currentZoom;
      uniforms.uMouse.value.set(pointer.x, pointer.y);

      motes.mat.uniforms.uTime.value = time;
      motes.mat.uniforms.uMouse.value.set(pointer.x, pointer.y);
      motes.points.visible = colorReady;
    },
    dispose() {
      destroyed = true;
      quadGeo.dispose();
      quadMat.dispose();
      motes.geo.dispose();
      motes.mat.dispose();
      placeholderColor.dispose();
      placeholderDepth.dispose();
      colorTex?.dispose();
      depthTex?.dispose();
    },
  });

  if (!record) return null;

  return {
    setZoom(zoom) {
      targetZoom = Math.max(1.0, Math.min(1.16, zoom));
    },
    destroy() {
      stage.remove(record);
    },
  };
}
