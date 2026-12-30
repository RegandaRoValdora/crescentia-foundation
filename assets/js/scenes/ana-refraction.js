import * as THREE from 'three';
import { computeFittedRect } from '../core/gl-stage.js';

const ANA_ASSETS = {
  color: 'assets/art/ana-monoliths.webp',
  mask: 'assets/art/ana-glass-mask.png',
  depth: 'assets/art/ana-monoliths-depth.webp',
};

const DEPTH_SCALE = 1.25;
const CAM_FOV = 34;
const PARTICLE_COUNT = 58;

/**
 * Exact normalized bounding boxes (top-left origin 0..1) of the two translucent
 * glass cutout shafts inside `ana-monoliths.webp` (`1346×1280`, aspect `1.0516`)
 * reported by `assets-v2` (thr > 128).
 */
export const ANA_WINDOW_BBOXES = {
  left: { x0: 0.3620, y0: 0.2630, x1: 0.5039, y1: 0.7753 },
  right: { x0: 0.5560, y0: 0.3452, x1: 0.6680, y1: 0.7767 },
};

const MONOLITH_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float fallbackDepth(vec2 uv) {
    float leftTower = exp(-pow((uv.x - 0.34) / 0.14, 2.0)) * smoothstep(0.06, 0.88, uv.y);
    float rightTower = exp(-pow((uv.x - 0.66) / 0.14, 2.0)) * smoothstep(0.06, 0.88, uv.y);
    float towers = max(leftTower, rightTower);
    float clouds = smoothstep(0.45, 0.05, uv.y) * 0.35;
    return clamp(0.16 + towers * 0.72 + clouds, 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 probeUv = clamp(uv, 0.002, 0.998);
    float d = uHasDepth > 0.5
      ? texture2D(uDepth, probeUv).r
      : fallbackDepth(probeUv);

    // Pin mesh borders smoothly so perspective orbit never reveals a detached edge
    float edgePin =
      smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x) *
      smoothstep(0.0, 0.06, uv.y) * smoothstep(1.0, 0.94, uv.y);

    // True 3D Z displacement so twin marble towers visibly turn & reveal thickness
    float zOffset = (d - 0.32) * uDepthScale * mix(0.22, 1.0, edgePin);
    float breath = sin(uTime * 0.42 + uv.x * 3.8) * (1.0 - d) * 0.022 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + breath);
    vDepth = d;
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MONOLITH_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uMask;
  uniform sampler2D uDepth;
  uniform float uHasMask;
  uniform float uHasDepth;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform vec3 uCamPos;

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
      p = p * 2.03 + vec2(0.31, -0.47);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 imgUv = clamp(vUv, 0.001, 0.999);
    vec4 baseTex = texture2D(uColor, imgUv);
    if (baseTex.a < 0.004) discard;

    vec3 viewDir = normalize(uCamPos - vWorldPos);
    vec3 finalColor = baseTex.rgb;

    // Subtle carved-marble relief shading driven by depth map normals
    if (uHasDepth > 0.5) {
      vec2 e = vec2(0.006, 0.008);
      float dL = texture2D(uDepth, clamp(imgUv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(imgUv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(imgUv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(imgUv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 n = normalize(vec3((dL - dR) * 4.8, (dD - dU) * 4.8, 1.0));
      vec3 keyDir = normalize(vec3(0.42 + uMouse.x * 0.45, 0.48 + uMouse.y * 0.2, 0.78));
      float ndl = clamp(dot(n, keyDir), 0.0, 1.0);
      float marbleSheen = (ndl - 0.52) * 0.13 * smoothstep(0.32, 0.92, vDepth);
      finalColor += mix(vec3(0.95, 0.87, 0.84), vec3(1.0, 0.97, 0.94), ndl) * marbleSheen;
    }

    // Volumetric glass refraction & caustics inside twin cutout shafts
    if (uHasMask > 0.5) {
      float mask = texture2D(uMask, imgUv).r;

      if (mask > 0.01) {
        vec2 viewParallax = vec2(viewDir.x, viewDir.y) * 0.032 + uMouse * 0.009;
        vec2 sampleUv = clamp(imgUv - viewParallax * mask, 0.001, 0.999);
        vec3 refracted = texture2D(uColor, sampleUv).rgb;

        // Chromatic RGB micro-split tied to view angle
        vec2 disp = (viewDir.xy * 0.009 + uMouse * 0.0028) * mask;
        float rShift = texture2D(uColor, clamp(sampleUv + disp, 0.001, 0.999)).r;
        float bShift = texture2D(uColor, clamp(sampleUv - disp, 0.001, 0.999)).b;
        vec3 prism = vec3(rShift, refracted.g, bShift);

        // Flowing blush-gold / dawn caustic light ribbons reactive to camera angle
        float t = uTime * 0.26;
        vec2 angleWarp = viewDir.xy * 1.45;
        vec2 flowA = vec2(imgUv.x * 5.8 + angleWarp.x + t * 0.35, imgUv.y * 8.4 - t * 0.72);
        float warp = fbm(flowA);
        float caustic = fbm(vec2(
          imgUv.x * 9.0 - warp * 1.55 - angleWarp.x * 0.5 - t * 0.28,
          imgUv.y * 11.2 + warp * 1.2 + angleWarp.y * 0.4 + t * 0.58
        ));
        float causticRibbon = smoothstep(0.38, 0.84, caustic);

        // Travelling diagonal specular sweep across both shafts
        float diag = imgUv.x * 0.84 + imgUv.y * 0.54;
        float sweepPos = fract(uTime * 0.13) * 2.1 - 0.55;
        float sweep = exp(-pow((diag - sweepPos - viewDir.x * 0.38) * 6.2, 2.0));

        // Vertical internal glow rising smoothly inside glass chambers
        float verticalGlow = exp(-pow((imgUv.y - (0.52 + uMouse.y * 0.18)) * 2.8, 2.0));

        // Glass bevel edge highlight from mask gradient
        float maskL = texture2D(uMask, clamp(imgUv - vec2(0.008, 0.0), 0.001, 0.999)).r;
        float maskR = texture2D(uMask, clamp(imgUv + vec2(0.008, 0.0), 0.001, 0.999)).r;
        float maskD = texture2D(uMask, clamp(imgUv - vec2(0.0, 0.008), 0.001, 0.999)).r;
        float maskU = texture2D(uMask, clamp(imgUv + vec2(0.0, 0.008), 0.001, 0.999)).r;
        float edgeSheen = clamp(length(vec2(maskR - maskL, maskU - maskD)) * 2.8, 0.0, 1.0);

        vec3 ivory = vec3(1.0, 0.978, 0.958);
        vec3 blush = vec3(0.955, 0.845, 0.835);
        vec3 gold  = vec3(0.906, 0.735, 0.662);

        vec3 causticCol = mix(blush, gold, causticRibbon);
        vec3 glassColor = mix(prism, causticCol, 0.18 + causticRibbon * 0.28);
        glassColor = mix(
          glassColor,
          ivory,
          clamp(sweep * 0.48 + verticalGlow * 0.15 + edgeSheen * 0.36, 0.0, 0.72)
        );

        finalColor = mix(finalColor, glassColor, mask * 0.92);
      }
    }

    // Smooth UV edge feathering so zero rectangular seams appear against #F9F5F0
    float edgeX = smoothstep(0.0, 0.075, imgUv.x) * smoothstep(1.0, 0.925, imgUv.x);
    float edgeY = smoothstep(0.0, 0.09, imgUv.y) * smoothstep(1.0, 0.95, imgUv.y);
    float finalAlpha = baseTex.a * edgeX * edgeY;
    if (finalAlpha < 0.004) discard;

    gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), finalAlpha);
  }
`;

const SHAFT_PARTICLES_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aShaft; // 0 = left, 1 = right
  attribute float aMinY;
  attribute float aMaxY;
  attribute float aWarmth;

  uniform float uTime;
  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec3 p = position;
    float span = max(aMaxY - aMinY, 0.2);
    float progress = fract((p.y - aMinY) / span + uTime * aSpeed + aPhase);
    p.y = aMinY + progress * span;
    p.x += sin(uTime * 0.9 + aPhase * 12.0 + aShaft * 3.1) * 0.055;
    p.z += cos(uTime * 0.7 + aPhase * 8.0) * 0.04;

    float envY = smoothstep(0.0, 0.18, progress) * smoothstep(1.0, 0.80, progress);
    float twinkle = 0.5 + 0.5 * sin(uTime * 2.2 + aPhase * 16.0);
    vAlpha = envY * twinkle;
    vWarmth = aWarmth;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float pSize = aSize * (7.2 / max(-mvPos.z, 1.5));
    gl_PointSize = clamp(pSize * uPixelRatio, 1.8, 18.0);
  }
`;

const SHAFT_PARTICLES_FRAG = /* glsl */ `
  precision mediump float;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;

    float core = exp(-d * d * 24.0);
    float halo = pow(max(0.0, 1.0 - d * 2.0), 2.3);
    vec3 ivory = vec3(1.0, 0.98, 0.95);
    vec3 gold  = vec3(0.910, 0.745, 0.665);
    vec3 rose  = vec3(0.865, 0.640, 0.640);
    vec3 col = vWarmth < 0.5
      ? mix(ivory, gold, vWarmth * 2.0)
      : mix(gold, rose, (vWarmth - 0.5) * 2.0);

    gl_FragColor = vec4(col, (core * 0.9 + halo * 0.45) * vAlpha * 0.82);
  }
`;

function createEmptyTex() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function populateShaftParticles(geo, worldW, worldH, bboxes) {
  const posArr = geo.attributes.position.array;
  const minYArr = geo.attributes.aMinY.array;
  const maxYArr = geo.attributes.aMaxY.array;
  const shaftArr = geo.attributes.aShaft.array;
  const seedArr = geo.userData.seeds;

  const boxList = [bboxes.left, bboxes.right];
  // Glass window sits recessed around depth 0.64
  const shaftBaseZ = (0.64 - 0.32) * DEPTH_SCALE;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const shaftIdx = i % 2;
    const b = boxList[shaftIdx];
    const seed = seedArr[i];

    // Shrink horizontal span slightly inside marble frame edges
    const padX = (b.x1 - b.x0) * 0.14;
    const nx = b.x0 + padX + seed.u * ((b.x1 - b.x0) - padX * 2);
    // Flip top-left image coords -> UV bottom-left
    const vMin = 1.0 - b.y1;
    const vMax = 1.0 - b.y0;
    const ny = vMin + seed.v * (vMax - vMin);

    posArr[i * 3] = (nx - 0.5) * worldW;
    posArr[i * 3 + 1] = (ny - 0.5) * worldH;
    posArr[i * 3 + 2] = shaftBaseZ + (seed.w - 0.35) * 0.28;

    minYArr[i] = (vMin - 0.5) * worldH;
    maxYArr[i] = (vMax - 0.5) * worldH;
    shaftArr[i] = shaftIdx;
  }

  geo.attributes.position.needsUpdate = true;
  geo.attributes.aMinY.needsUpdate = true;
  geo.attributes.aMaxY.needsUpdate = true;
  geo.attributes.aShaft.needsUpdate = true;
}

function createShaftParticles(worldW, worldH, bboxes) {
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const speeds = new Float32Array(PARTICLE_COUNT);
  const shafts = new Float32Array(PARTICLE_COUNT);
  const minYs = new Float32Array(PARTICLE_COUNT);
  const maxYs = new Float32Array(PARTICLE_COUNT);
  const warmths = new Float32Array(PARTICLE_COUNT);
  const seeds = [];

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    seeds.push({
      u: Math.random(),
      v: Math.random(),
      w: Math.random(),
    });
    sizes[i] = 3.2 + Math.random() * 5.8;
    phases[i] = Math.random();
    speeds[i] = 0.08 + Math.random() * 0.14;
    warmths[i] = Math.random();
  }

  const geo = new THREE.BufferGeometry();
  geo.userData.seeds = seeds;
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geo.setAttribute('aShaft', new THREE.BufferAttribute(shafts, 1));
  geo.setAttribute('aMinY', new THREE.BufferAttribute(minYs, 1));
  geo.setAttribute('aMaxY', new THREE.BufferAttribute(maxYs, 1));
  geo.setAttribute('aWarmth', new THREE.BufferAttribute(warmths, 1));

  populateShaftParticles(geo, worldW, worldH, bboxes);

  const mat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_PARTICLES_VERT,
    fragmentShader: SHAFT_PARTICLES_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 3;
  return { points, geo, mat };
}

export function initAnaRefraction(stage) {
  const element = document.querySelector('[data-gl-scene="ana-refraction"]');
  if (!element || !stage?.isSupported()) return null;

  const imgEl = element.querySelector('img');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 40);
  camera.position.set(0, 0, 8.2);

  const placeholderColor = createEmptyTex();
  const placeholderMask = createEmptyTex();
  const placeholderDepth = createEmptyTex();

  const baseH = 4.6;
  let imgAspect = 1346 / 1280; // exact aspect ratio of tightly cropped ana-monoliths.webp

  const uniforms = {
    uColor: { value: placeholderColor },
    uMask: { value: placeholderMask },
    uDepth: { value: placeholderDepth },
    uHasMask: { value: 0.0 },
    uHasDepth: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uCamPos: { value: new THREE.Vector3(0, 0, 8.2) },
  };

  // High-subdivision 3D vertex-displaced Twin Monoliths mesh
  const geo = new THREE.PlaneGeometry(baseH, baseH, 128, 128);
  const mat = new THREE.ShaderMaterial({
    vertexShader: MONOLITH_VERTEX,
    fragmentShader: MONOLITH_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    blending: THREE.NormalBlending,
  });

  const monolithMesh = new THREE.Mesh(geo, mat);
  monolithMesh.renderOrder = 1;
  scene.add(monolithMesh);

  // Rising 3D luminous data particles inside both recessed glass shafts
  const shaftParticles = createShaftParticles(baseH * imgAspect, baseH, ANA_WINDOW_BBOXES);
  scene.add(shaftParticles.points);

  let colorTex = null;
  let maskTex = null;
  let depthTex = null;
  let destroyed = false;
  let colorReady = false;
  let baseCamZ = 8.4;

  const syncGeometryAspect = () => {
    monolithMesh.scale.set(imgAspect, 1, 1);
    populateShaftParticles(shaftParticles.geo, baseH * imgAspect, baseH, ANA_WINDOW_BBOXES);
  };

  const updateFraming = (width, height) => {
    const safeW = Math.max(width, 1);
    const safeH = Math.max(height, 1);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();

    const fitted = imgEl ? computeFittedRect({ width: safeW, height: safeH }, imgEl) : null;
    if (fitted && imgEl?.naturalWidth > 0 && imgEl?.naturalHeight > 0 && !colorReady) {
      imgAspect = imgEl.naturalWidth / imgEl.naturalHeight;
      syncGeometryAspect();
    }

    const vFov = THREE.MathUtils.degToRad(CAM_FOV);
    const halfTan = Math.tan(vFov / 2);

    const meshW = baseH * imgAspect;
    const meshH = baseH;
    const distV = (meshH * 0.5) / halfTan;
    const distH = (meshW * 0.5) / (halfTan * Math.max(camera.aspect, 0.35));
    // Slight breathing margin so 3D camera orbit & depth protrusion never clip
    baseCamZ = Math.max(distV, distH) * 1.12;
    shaftParticles.mat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
  };

  const markReady = () => {
    if (destroyed || !colorReady) return;
    syncGeometryAspect();
    const rect = element.getBoundingClientRect();
    updateFraming(rect.width, rect.height);
    requestAnimationFrame(() => {
      if (destroyed) return;
      element.setAttribute('data-gl-ready', 'true');
    });
  };

  const loader = new THREE.TextureLoader();

  loader.load(
    ANA_ASSETS.color,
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
      tex.colorSpace = THREE.NoColorSpace; // 1:1 sRGB match with static <img>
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
    ANA_ASSETS.mask,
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

  loader.load(
    ANA_ASSETS.depth,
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
    id: 'ana-refraction',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      // Real perspective camera orbit revealing 3D tower thickness
      camera.position.x = pointer.x * 0.78;
      camera.position.y = pointer.y * 0.36;
      camera.position.z = baseCamZ;
      camera.lookAt(0, 0, 0);

      uniforms.uTime.value = time;
      uniforms.uMouse.value.set(pointer.lx, pointer.ly);
      uniforms.uCamPos.value.copy(camera.position);

      shaftParticles.mat.uniforms.uTime.value = time;
      shaftParticles.points.visible = colorReady;
    },
    dispose() {
      destroyed = true;
      geo.dispose();
      mat.dispose();
      shaftParticles.geo.dispose();
      shaftParticles.mat.dispose();
      placeholderColor.dispose();
      placeholderMask.dispose();
      placeholderDepth.dispose();
      colorTex?.dispose();
      maskTex?.dispose();
      depthTex?.dispose();
    },
  });

  if (!record) return null;

  return {
    setWindowBboxes(bboxes) {
      if (bboxes?.left) Object.assign(ANA_WINDOW_BBOXES.left, bboxes.left);
      if (bboxes?.right) Object.assign(ANA_WINDOW_BBOXES.right, bboxes.right);
      populateShaftParticles(shaftParticles.geo, baseH * imgAspect, baseH, ANA_WINDOW_BBOXES);
    },
    destroy() {
      stage.remove(record);
    },
  };
}
