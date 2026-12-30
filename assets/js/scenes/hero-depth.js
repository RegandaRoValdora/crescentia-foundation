import * as THREE from 'three';
import { computeFittedRect } from '../core/gl-stage.js';

const HERO_ASSETS = {
  color: 'assets/art/hero-citadel.webp',
  depth: 'assets/art/hero-citadel-depth.webp',
};

const DEPTH_SCALE = 1.55;
const CAM_FOV = 34;
const MOTES_COUNT = 68;

const CITADEL_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float fallbackDepth(vec2 uv) {
    float spire = exp(-pow((uv.x - 0.5) / 0.18, 2.0)) * smoothstep(0.08, 0.88, uv.y);
    float peaks = (
      exp(-pow((uv.x - 0.25) / 0.16, 2.0)) +
      exp(-pow((uv.x - 0.75) / 0.16, 2.0))
    ) * smoothstep(0.10, 0.65, uv.y) * 0.42;
    float clouds = smoothstep(0.55, 0.04, uv.y) * 0.36;
    return clamp(0.14 + spire * 0.78 + peaks + clouds, 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 probeUv = clamp(uv, 0.002, 0.998);
    float d = uHasDepth > 0.5
      ? texture2D(uDepth, probeUv).r
      : fallbackDepth(probeUv);

    // Pin mesh outer edges gently so camera orbits never reveal a sharp floating slab
    float edgePin =
      smoothstep(0.0, 0.065, uv.x) * smoothstep(1.0, 0.935, uv.x) *
      smoothstep(0.0, 0.075, uv.y) * smoothstep(1.0, 0.935, uv.y);

    // Displace Z aggressively so central spires project forward while clouds recede behind
    float zOffset = (d - 0.30) * uDepthScale * mix(0.28, 1.0, edgePin);

    // Subtle atmospheric breathing along low-depth cloud strata
    float breath = sin(uTime * 0.38 + uv.x * 4.2) * (1.0 - d) * 0.035 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + breath);
    vDepth = d;
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CITADEL_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uTime;
  uniform vec2 uMouse;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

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

  void main() {
    vec4 tex = texture2D(uColor, clamp(vUv, 0.001, 0.999));
    float alpha = tex.a;

    // Subtle pseudo-normal lighting from depth gradient so spires catch dawn light as camera orbits
    vec3 color = tex.rgb;
    if (uHasDepth > 0.5 && alpha > 0.02) {
      vec2 e = vec2(0.0055, 0.0095);
      float dL = texture2D(uDepth, clamp(vUv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(vUv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(vUv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(vUv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 4.4, (dD - dU) * 4.4, 1.0));
      vec3 lightDir = normalize(vec3(0.45 + uMouse.x * 0.55, 0.52 + uMouse.y * 0.25, 0.72));
      float ndl = clamp(dot(normal, lightDir), 0.0, 1.0);
      float relief = (ndl - 0.55) * 0.14 * smoothstep(0.18, 0.85, vDepth);
      color += mix(vec3(0.96, 0.88, 0.84), vec3(1.0, 0.97, 0.94), ndl) * relief;

      // Subtle atmospheric perspective blush haze on far recessed ridges
      float farHaze = smoothstep(0.55, 0.10, vDepth) * 0.09;
      color = mix(color, vec3(0.976, 0.948, 0.935), farHaze);
    }

    // Soft drifting mist weaving over lower cloud banks
    float n1 = snoise(vec2(vUv.x * 2.5 + uTime * 0.032, vUv.y * 3.0 - uTime * 0.01));
    float n2 = snoise(vec2(vUv.x * 5.1 - uTime * 0.024, vUv.y * 5.4 + uTime * 0.014));
    float mistNoise = smoothstep(-0.22, 0.84, n1 * 0.65 + n2 * 0.35);
    float lowerBand = smoothstep(0.54, 0.06, vUv.y) * smoothstep(0.0, 0.16, vUv.y);
    vec3 dawnMist = mix(vec3(0.976, 0.961, 0.941), vec3(0.957, 0.902, 0.902), 0.45);
    color = mix(color, dawnMist, mistNoise * lowerBand * 0.26 * smoothstep(0.04, 0.5, alpha));

    // Smooth backlit blush rim on the hero spire tip responding to camera angle
    float spireGlow = exp(-pow((vUv.x - 0.5) / 0.24, 2.0)) * smoothstep(0.42, 0.92, vUv.y);
    color += vec3(0.96, 0.86, 0.82) * spireGlow * (0.04 + 0.04 * abs(uMouse.x)) * alpha;

    // Smooth UV edge feathering on ALL 4 edges so ZERO rectangular box seams ever appear on #F9F5F0
    float featherLeft   = smoothstep(0.0, 0.10, vUv.x);
    float featherRight  = smoothstep(1.0, 0.90, vUv.x);
    float featherBottom = smoothstep(0.0, 0.18, vUv.y);
    float featherTop    = smoothstep(1.0, 0.94, vUv.y);
    float edgeFeather = featherLeft * featherRight * featherBottom * featherTop;

    float finalAlpha = alpha * edgeFeather;
    if (finalAlpha < 0.004) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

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
  uniform float uSeed;
  uniform float uOpacity;
  uniform float uSpeed;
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
    vec2 p = vec2(vUv.x * 3.1 + uTime * uSpeed + uSeed, vUv.y * 2.2 - uTime * (uSpeed * 0.25));
    float n = snoise(p) * 0.62 + snoise(p * 2.15 + vec2(uSeed * 1.7, -uTime * uSpeed * 0.5)) * 0.38;
    float wisp = smoothstep(-0.18, 0.78, n);

    float maskX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
    float maskY = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
    float alpha = wisp * maskX * maskY * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const MOTES_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aWarmth;
  attribute float aAlpha;
  uniform float uTime;
  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec3 p = position;
    float t = uTime * 0.32 + aPhase * 6.2831;
    p.x += sin(t * 0.8 + p.z * 1.4) * 0.24;
    p.y += cos(t * 0.65 + p.x * 0.9) * 0.18;
    p.z += sin(t * 0.45 + aPhase * 4.0) * 0.14;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float twinkle = 0.42 + 0.58 * sin(uTime * 1.15 + aPhase * 15.0);
    vAlpha = aAlpha * twinkle;
    vWarmth = aWarmth;

    float perspectiveSize = aSize * (10.5 / max(-mvPos.z, 1.8));
    gl_PointSize = clamp(perspectiveSize * uPixelRatio, 1.8, 22.0);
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
    float core = exp(-d * d * 20.0);
    float halo = pow(max(0.0, 1.0 - d * 2.0), 2.2);
    vec3 ivory = vec3(1.0, 0.975, 0.94);
    vec3 blushGold = vec3(0.886, 0.714, 0.651);
    vec3 rosePetal = vec3(0.85, 0.63, 0.63);
    vec3 col = vWarmth < 0.5
      ? mix(ivory, blushGold, vWarmth * 2.0)
      : mix(blushGold, rosePetal, (vWarmth - 0.5) * 2.0);
    gl_FragColor = vec4(col, (core * 0.8 + halo * 0.45) * vAlpha * 0.72);
  }
`;

function createMistPlane(baseW, baseH, { z, yOffset, seed, opacity, speed, colorHex, renderOrder }) {
  const geo = new THREE.PlaneGeometry(baseW * 1.24, baseH * 0.46, 1, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
      uColor: { value: new THREE.Color(colorHex) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, yOffset, z);
  mesh.renderOrder = renderOrder;
  return { mesh, geo, mat };
}

function createMotesLayer(spanX, spanY) {
  const positions = new Float32Array(MOTES_COUNT * 3);
  const sizes = new Float32Array(MOTES_COUNT);
  const phases = new Float32Array(MOTES_COUNT);
  const warmths = new Float32Array(MOTES_COUNT);
  const alphas = new Float32Array(MOTES_COUNT);

  for (let i = 0; i < MOTES_COUNT; i++) {
    positions[i * 3] = (Math.random() - 0.5) * spanX;
    positions[i * 3 + 1] = (Math.random() - 0.46) * spanY;
    // Distributed across true Z depth layers (-1.2 to +1.6)
    positions[i * 3 + 2] = -1.2 + Math.random() * 2.8;
    sizes[i] = 2.6 + Math.random() * 5.6;
    phases[i] = Math.random();
    warmths[i] = Math.random();
    alphas[i] = 0.32 + Math.random() * 0.56;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aWarmth', new THREE.BufferAttribute(warmths, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: MOTES_VERTEX,
    fragmentShader: MOTES_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 5;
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
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 9, 0.1, 45);
  camera.position.set(0, 0, 10);

  const placeholderColor = createPlaceholderTexture();
  const placeholderDepth = createPlaceholderTexture();

  // Base world dimensions matching 1800x1012 (16:9) hero artwork
  const baseH = 5.4;
  const baseW = baseH * (1800 / 1012);

  const uniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uHasDepth: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
  };

  // High-subdivision 3D vertex-displaced Citadel mesh
  const citadelGeo = new THREE.PlaneGeometry(baseW, baseH, 160, 90);
  const citadelMat = new THREE.ShaderMaterial({
    vertexShader: CITADEL_VERTEX,
    fragmentShader: CITADEL_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });

  const citadelMesh = new THREE.Mesh(citadelGeo, citadelMat);
  citadelMesh.renderOrder = 1;
  scene.add(citadelMesh);

  // Two soft Z-layered drifting dawn mist planes
  const midMist = createMistPlane(baseW, baseH, {
    z: 0.42,
    yOffset: -baseH * 0.19,
    seed: 1.4,
    opacity: 0.24,
    speed: 0.036,
    colorHex: 0xfaf3ee,
    renderOrder: 2,
  });
  scene.add(midMist.mesh);

  const foreMist = createMistPlane(baseW, baseH, {
    z: 1.18,
    yOffset: -baseH * 0.28,
    seed: 7.3,
    opacity: 0.30,
    speed: -0.028,
    colorHex: 0xf6e9e8,
    renderOrder: 4,
  });
  scene.add(foreMist.mesh);

  // 68 3D floating blush-gold & ivory motes across real Z depths (-1.2 to +1.6)
  const motes = createMotesLayer(baseW * 0.92, baseH * 0.85);
  scene.add(motes.points);

  let colorTex = null;
  let depthTex = null;
  let destroyed = false;
  let targetZoom = 1.0;
  let currentZoom = 1.0;
  let colorReady = false;
  let baseCamZ = 9.2;
  let imgAspect = 1800 / 1012;

  const updateCameraFraming = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();

    const fitted = computeFittedRect({ width: safeW, height: safeH }, imgEl);
    const vFov = THREE.MathUtils.degToRad(CAM_FOV);
    const halfTan = Math.tan(vFov / 2);

    // Distance so the displaced Citadel matches the rendered <img> size with comfortable margin
    const meshHeightFraction = Math.max(fitted.height / safeH, 0.55);
    const targetWorldHAtZ0 = baseH / meshHeightFraction;
    baseCamZ = Math.max(6.8, Math.min(13.5, (targetWorldHAtZ0 * 0.5) / halfTan));

    // Align vertical shift gently if image uses object-position offset
    const imgCenterY = fitted.y + fitted.height * 0.5;
    const ndcOffsetY = -((imgCenterY / safeH) * 2 - 1);
    const visibleH = 2 * halfTan * baseCamZ;
    citadelMesh.position.y = ndcOffsetY * visibleH * 0.35;

    // Slight uniform scale keeps outer feathered edges generously off any seam during orbit
    const currentAspect = fitted.width / Math.max(fitted.height, 1);
    const scaleX = currentAspect / imgAspect;
    if (Number.isFinite(scaleX) && scaleX > 0.4 && scaleX < 2.2) {
      citadelMesh.scale.set(1.04, 1.04, 1.0);
    }

    midMist.mesh.position.y = citadelMesh.position.y - baseH * 0.21;
    foreMist.mesh.position.y = citadelMesh.position.y - baseH * 0.30;
    motes.mat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
  };

  const markReady = () => {
    if (destroyed || !colorReady) return;
    const rect = element.getBoundingClientRect();
    updateCameraFraming(rect.width, rect.height);
    requestAnimationFrame(() => {
      if (destroyed) return;
      element.setAttribute('data-gl-ready', 'true');
    });
  };

  const loader = new THREE.TextureLoader();

  loader.load(
    HERO_ASSETS.color,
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
      tex.colorSpace = THREE.NoColorSpace; // Preserve exact 1:1 sRGB match with <img>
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
      uniforms.uHasDepth.value = 0.0;
    }
  );

  const record = stage.add({
    id: 'hero-depth',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateCameraFraming(w, h);
    },
    update(time, pointer) {
      currentZoom += (targetZoom - currentZoom) * 0.08;

      // True perspective camera orbit for physical 3D parallax & foreshortening
      camera.position.x = pointer.x * 0.92;
      camera.position.y = pointer.y * 0.44;
      camera.position.z = baseCamZ / currentZoom;
      camera.lookAt(0, -0.05, 0);

      uniforms.uTime.value = time;
      uniforms.uMouse.value.set(pointer.x, pointer.y);

      midMist.mat.uniforms.uTime.value = time;
      foreMist.mat.uniforms.uTime.value = time;
      midMist.mesh.visible = colorReady;
      foreMist.mesh.visible = colorReady;

      motes.mat.uniforms.uTime.value = time;
      motes.points.visible = colorReady;
    },
    dispose() {
      destroyed = true;
      citadelGeo.dispose();
      citadelMat.dispose();
      midMist.geo.dispose();
      midMist.mat.dispose();
      foreMist.geo.dispose();
      foreMist.mat.dispose();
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
      targetZoom = Math.max(1.0, Math.min(1.18, zoom));
    },
    destroy() {
      stage.remove(record);
    },
  };
}
