import * as THREE from 'three';

const RING_ASSETS = {
  color: 'assets/art/about-thesis-ring.webp',
  depth: 'assets/art/about-thesis-ring-depth.webp',
};

const DEPTH_SCALE = 0.22;
const CAM_FOV = 34;
const PARTICLE_COUNT = 140;

/**
 * Exact normalized 2D colonnade upper rim ellipse parameters (0..1, top-left origin)
 * for `about-thesis-ring.webp` (`1800×807`), measured & visually verified by
 * `about-assets` against roof glass centerline (`n=74/76`, `err_mean=0.013`).
 */
export const THESIS_ELLIPSE = {
  cx: 0.4964,
  cy: 0.2240,
  rx: 0.3400,
  ry: 0.1557,
};

function createGlowSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 252, 248, 1.0)');
  grad.addColorStop(0.24, 'rgba(248, 224, 214, 0.88)');
  grad.addColorStop(0.55, 'rgba(226, 182, 166, 0.36)');
  grad.addColorStop(0.84, 'rgba(216, 157, 157, 0.08)');
  grad.addColorStop(1.0, 'rgba(216, 157, 157, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createEmptyTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

const RING_BG_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;

  float fallbackDepth(vec2 uv) {
    vec2 p = (uv - vec2(0.5, 0.46)) / vec2(0.42, 0.24);
    float ringDist = abs(length(p) - 1.0);
    float colonnade = exp(-pow(ringDist * 3.8, 2.0));
    float frontBoost = smoothstep(0.65, 0.18, uv.y) * 0.32;
    return clamp(0.12 + colonnade * (0.58 + frontBoost), 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 probeUv = clamp(uv, 0.002, 0.998);
    float d = uHasDepth > 0.5
      ? texture2D(uDepth, probeUv).r
      : fallbackDepth(probeUv);

    float edgePin =
      smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x) *
      smoothstep(0.0, 0.07, uv.y) * smoothstep(1.0, 0.93, uv.y);

    float zOffset = (d - 0.30) * uDepthScale * mix(0.22, 1.0, edgePin);
    float cloudBreath = sin(uTime * 0.35 + uv.x * 3.6) * (1.0 - d) * 0.022 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + cloudBreath);
    vDepth = d;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const RING_BG_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform vec2 uMouse;
  uniform float uEnergy;

  varying vec2 vUv;
  varying float vDepth;

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float alpha = tex.a;
    if (alpha < 0.004) discard;

    vec3 color = tex.rgb;

    if (uHasDepth > 0.5 && alpha > 0.02) {
      vec2 e = vec2(0.0045, 0.0085);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 4.2, (dD - dU) * 4.2, 1.0));
      vec3 keyDir = normalize(vec3(0.42 + uMouse.x * 0.5, 0.52 + uMouse.y * 0.25, 0.72));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.54) * (0.12 + uEnergy * 0.04) * smoothstep(0.24, 0.88, vDepth);
      color += mix(vec3(0.95, 0.87, 0.84), vec3(1.0, 0.97, 0.94), ndl) * relief;
    }

    // Smooth 4-edge alpha feather into #F9F5F0 and seamlessly down toward footer
    float edgeX = smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x);
    float edgeY = smoothstep(0.0, 0.14, uv.y) * smoothstep(1.0, 0.93, uv.y);
    float finalAlpha = alpha * edgeX * edgeY;
    if (finalAlpha < 0.004) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

const RIBBON_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIBBON_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec3 uBaseColor;
  uniform vec3 uAccentColor;
  uniform float uArcCenter;
  uniform float uArcWidth;
  uniform float uArcStrength;
  uniform float uFullLoopBoost;
  uniform float uSpeed;
  varying vec2 vUv;

  float circularDist(float a, float b) {
    float d = abs(fract(a) - fract(b));
    return min(d, 1.0 - d);
  }

  void main() {
    // Traveling luminous pulse gliding continuously around the closed colonnade loop
    float pulsePos = fract(uTime * 0.12 * uSpeed);
    float dPulse = circularDist(vUv.x, pulsePos);
    float pulse = exp(-pow(dPulse * 8.5, 2.0));

    float dPulse2 = circularDist(vUv.x, pulsePos + 0.5);
    float pulse2 = exp(-pow(dPulse2 * 10.0, 2.0)) * 0.55;

    // Active thesis sector highlight (1: left arc, 2: center arc, 3: full loop)
    float dArc = circularDist(vUv.x, uArcCenter);
    float arcMask = exp(-pow(dArc / max(uArcWidth, 0.06), 2.0)) * uArcStrength;
    float fullMask = uFullLoopBoost;

    float highlight = clamp(arcMask + fullMask * 0.72 + pulse * 0.78 + pulse2 * 0.35, 0.0, 1.0);
    vec3 col = mix(uBaseColor, uAccentColor, clamp(arcMask * 0.85 + fullMask * 0.45 + pulse * 0.65, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.978, 0.955), pulse * 0.42 + fullMask * 0.18);

    float alpha = clamp(0.28 + highlight * 0.62, 0.0, 0.94);
    gl_FragColor = vec4(col, alpha);
  }
`;

function buildEllipseCurve(worldW, worldH, ellipse) {
  const segments = 72;
  const pts = [];
  const centerX = (ellipse.cx - 0.5) * worldW;
  const centerY = (0.5 - ellipse.cy) * worldH;
  const rx = ellipse.rx * worldW;
  const ry = ellipse.ry * worldH;

  // Match surface displacement depth of front (~240/255 => +0.74) & rear (~145/255 => +0.31) colonnade rim
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const x = centerX + Math.cos(theta) * rx;
    const y = centerY + Math.sin(theta) * ry;
    const z = 0.56 - Math.sin(theta) * 0.21;
    pts.push(new THREE.Vector3(x, y, z));
  }
  return { curve: new THREE.CatmullRomCurve3(pts, true, 'centripetal'), centerX, centerY, rx, ry };
}

function sampleEllipsePoint(theta, geomInfo, radialOffset, zOffset) {
  const x = geomInfo.centerX + Math.cos(theta) * (geomInfo.rx + radialOffset);
  const y = geomInfo.centerY + Math.sin(theta) * (geomInfo.ry + radialOffset * 0.46);
  const z = 0.60 - Math.sin(theta) * 0.21 + zOffset;
  return { x, y, z };
}

const THESIS_PRESETS = {
  0: {
    baseColor: new THREE.Color(0xdcb4a8),
    accentColor: new THREE.Color(0xe2b6a6),
    arcCenter: 0.75,
    arcWidth: 0.26,
    arcStrength: 0.16,
    fullLoopBoost: 0.0,
    speed: 1.0,
    particleColorA: new THREE.Color(0xd89d9d),
    particleColorB: new THREE.Color(0xe2b6a6),
  },
  1: {
    // Left arc — blush rose (#D89D9D)
    baseColor: new THREE.Color(0xd8a8a8),
    accentColor: new THREE.Color(0xd89d9d),
    arcCenter: 0.50, // theta = PI (left side of ellipse)
    arcWidth: 0.15,
    arcStrength: 0.95,
    fullLoopBoost: 0.0,
    speed: 1.25,
    particleColorA: new THREE.Color(0xd89d9d),
    particleColorB: new THREE.Color(0xefc8c8),
  },
  2: {
    // Center arc — champagne gold (#E2B6A6)
    baseColor: new THREE.Color(0xdec0b0),
    accentColor: new THREE.Color(0xe2b6a6),
    arcCenter: 0.75, // theta = 3*PI/2 (front center facing viewer)
    arcWidth: 0.16,
    arcStrength: 0.95,
    fullLoopBoost: 0.0,
    speed: 1.32,
    particleColorA: new THREE.Color(0xe2b6a6),
    particleColorB: new THREE.Color(0xf6dfd0),
  },
  3: {
    // Full luminous closed-loop ring accelerating 1.7x
    baseColor: new THREE.Color(0xdc9d9d),
    accentColor: new THREE.Color(0xf3d1bc),
    arcCenter: 0.25,
    arcWidth: 0.35,
    arcStrength: 0.65,
    fullLoopBoost: 1.0,
    speed: 1.7,
    particleColorA: new THREE.Color(0xf6e2d4),
    particleColorB: new THREE.Color(0xd89d9d),
  },
};

export function initAboutRingOrbit(stage) {
  const element = document.querySelector('[data-gl-scene="about-ring"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 8, 0.1, 45);
  camera.position.set(0, 0, 9.0);

  const placeholderColor = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();

  const baseH = 4.6;
  let imgAspect = 1800 / 807;

  const bgUniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uHasDepth: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uEnergy: { value: 0 },
  };

  const bgGeo = new THREE.PlaneGeometry(baseH, baseH, 160, 90);
  const bgMat = new THREE.ShaderMaterial({
    vertexShader: RING_BG_VERTEX,
    fragmentShader: RING_BG_FRAGMENT,
    uniforms: bgUniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });

  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.renderOrder = 1;
  scene.add(bgMesh);

  // Orbital energy ribbon + companion hairline ring + 140 soft-glow particles
  const orbitGroup = new THREE.Group();
  orbitGroup.renderOrder = 2;
  scene.add(orbitGroup);

  const ribbonMat = new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: THESIS_PRESETS[0].baseColor.clone() },
      uAccentColor: { value: THESIS_PRESETS[0].accentColor.clone() },
      uArcCenter: { value: THESIS_PRESETS[0].arcCenter },
      uArcWidth: { value: THESIS_PRESETS[0].arcWidth },
      uArcStrength: { value: THESIS_PRESETS[0].arcStrength },
      uFullLoopBoost: { value: THESIS_PRESETS[0].fullLoopBoost },
      uSpeed: { value: THESIS_PRESETS[0].speed },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const companionMat = new THREE.MeshBasicMaterial({
    color: 0xf4e3da,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  let geomInfo = buildEllipseCurve(baseH * imgAspect, baseH, THESIS_ELLIPSE);
  let ribbonGeo = new THREE.TubeGeometry(geomInfo.curve, 144, 0.015, 8, true);
  let ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.renderOrder = 2;
  orbitGroup.add(ribbonMesh);

  let companionGeo = new THREE.TubeGeometry(geomInfo.curve, 144, 0.0055, 6, true);
  let companionMesh = new THREE.Mesh(companionGeo, companionMat);
  companionMesh.position.y = 0.032;
  companionMesh.renderOrder = 2;
  orbitGroup.add(companionMesh);

  // 140 soft circular glowing orbiting particles (2 subtle size groups: 3.5px & 4.8px)
  const smallCount = 90;
  const largeCount = PARTICLE_COUNT - smallCount;

  const makeParticleGroup = (count, sizePx, seedOffset) => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const seeds = [];

    for (let i = 0; i < count; i++) {
      const idx = i + seedOffset;
      const baseTheta = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
      const radialOffset = (Math.random() - 0.5) * 0.16;
      const zOffset = (Math.random() - 0.5) * 0.14;
      const speedMul = 0.72 + Math.random() * 0.56;
      const phase = Math.random() * Math.PI * 2;
      const mixT = Math.random();

      seeds.push({ theta: baseTheta, radialOffset, zOffset, speedMul, phase, mixT });

      const p = sampleEllipsePoint(baseTheta, geomInfo, radialOffset, zOffset);
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;

      const c = new THREE.Color().lerpColors(
        THESIS_PRESETS[0].particleColorA,
        THESIS_PRESETS[0].particleColorB,
        idx % 2 === 0 ? mixT : 1.0 - mixT
      );
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      map: glowTex,
      size: sizePx,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const points = new THREE.Points(geo, mat);
    points.renderOrder = 3;
    return { points, geo, mat, seeds, count };
  };

  const smallParticles = makeParticleGroup(smallCount, 3.6, 0);
  const largeParticles = makeParticleGroup(largeCount, 4.9, smallCount);
  orbitGroup.add(smallParticles.points);
  orbitGroup.add(largeParticles.points);

  const rebuildOrbitGeometry = () => {
    geomInfo = buildEllipseCurve(baseH * imgAspect, baseH, THESIS_ELLIPSE);

    ribbonGeo.dispose();
    ribbonGeo = new THREE.TubeGeometry(geomInfo.curve, 144, 0.015, 8, true);
    ribbonMesh.geometry = ribbonGeo;

    companionGeo.dispose();
    companionGeo = new THREE.TubeGeometry(geomInfo.curve, 144, 0.0055, 6, true);
    companionMesh.geometry = companionGeo;
  };

  let colorTex = null;
  let depthTex = null;
  let colorReady = false;
  let destroyed = false;
  let baseCamZ = 8.4;

  let activeThesis = 0;
  let currentSpeed = 1.0;
  let orbitPhase = 0;
  let targetScroll = 0;
  let currentScroll = 0;
  const tmpColor = new THREE.Color();

  const syncAspect = () => {
    bgMesh.scale.set(imgAspect, 1, 1);
    rebuildOrbitGeometry();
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
    baseCamZ = Math.max(distV, distH) * 1.03;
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
    RING_ASSETS.color,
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
      tex.colorSpace = THREE.NoColorSpace;
      tex.premultiplyAlpha = false;
      colorTex = tex;
      bgUniforms.uColor.value = tex;
      colorReady = true;
      markReady();
    },
    undefined,
    () => {
      element.removeAttribute('data-gl-ready');
    }
  );

  loader.load(
    RING_ASSETS.depth,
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
      bgUniforms.uDepth.value = tex;
      bgUniforms.uHasDepth.value = 1.0;
    },
    undefined,
    () => {
      bgUniforms.uHasDepth.value = 0.0;
    }
  );

  const updateParticleGroup = (grp, preset, time, lerpRate) => {
    const posAttr = grp.geo.attributes.position;
    const colAttr = grp.geo.attributes.color;

    for (let i = 0; i < grp.count; i++) {
      const s = grp.seeds[i];
      const theta = s.theta + orbitPhase * s.speedMul;
      const radialWobble = Math.sin(time * 0.9 + s.phase) * 0.035;
      const zWobble = Math.cos(time * 0.72 + s.phase) * 0.03;

      const p = sampleEllipsePoint(theta, geomInfo, s.radialOffset + radialWobble, s.zOffset + zWobble);
      posAttr.setXYZ(i, p.x, p.y, p.z);

      tmpColor.lerpColors(preset.particleColorA, preset.particleColorB, s.mixT);
      const r = colAttr.getX(i) + (tmpColor.r - colAttr.getX(i)) * lerpRate;
      const g = colAttr.getY(i) + (tmpColor.g - colAttr.getY(i)) * lerpRate;
      const b = colAttr.getZ(i) + (tmpColor.b - colAttr.getZ(i)) * lerpRate;
      colAttr.setXYZ(i, r, g, b);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  };

  const record = stage.add({
    id: 'about-ring',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      const preset = THESIS_PRESETS[activeThesis] || THESIS_PRESETS[0];
      const dt = pointer.dt || 0.016;
      const lerpRate = 0.06;

      currentScroll += (targetScroll - currentScroll) * 0.07;
      currentSpeed += (preset.speed - currentSpeed) * 0.05;
      orbitPhase += dt * 0.24 * currentSpeed;

      // Subtle scroll-scrubbed camera tilt + gentle mouse orbit
      camera.position.x = pointer.x * 0.48;
      camera.position.y = pointer.y * 0.24 + (currentScroll - 0.5) * 0.34;
      camera.position.z = baseCamZ;
      camera.lookAt(0, -0.02, 0);

      bgUniforms.uTime.value = time;
      bgUniforms.uMouse.value.set(pointer.x, pointer.y);
      bgUniforms.uEnergy.value += ((activeThesis === 3 ? 1.0 : activeThesis > 0 ? 0.55 : 0.0) - bgUniforms.uEnergy.value) * lerpRate;

      // Smoothly morph orbital ribbon shader uniforms
      const ru = ribbonMat.uniforms;
      ru.uTime.value = time;
      ru.uBaseColor.value.lerp(preset.baseColor, lerpRate);
      ru.uAccentColor.value.lerp(preset.accentColor, lerpRate);
      ru.uArcCenter.value += (preset.arcCenter - ru.uArcCenter.value) * lerpRate;
      ru.uArcWidth.value += (preset.arcWidth - ru.uArcWidth.value) * lerpRate;
      ru.uArcStrength.value += (preset.arcStrength - ru.uArcStrength.value) * lerpRate;
      ru.uFullLoopBoost.value += (preset.fullLoopBoost - ru.uFullLoopBoost.value) * lerpRate;
      ru.uSpeed.value = currentSpeed;

      companionMat.opacity = 0.36 + (activeThesis === 3 ? 0.38 : activeThesis > 0 ? 0.16 : 0.0);

      orbitGroup.visible = colorReady;
      smallParticles.mat.opacity = activeThesis === 3 ? 0.88 : activeThesis > 0 ? 0.78 : 0.66;
      largeParticles.mat.opacity = activeThesis === 3 ? 0.82 : activeThesis > 0 ? 0.72 : 0.60;

      updateParticleGroup(smallParticles, preset, time, lerpRate);
      updateParticleGroup(largeParticles, preset, time, lerpRate);
    },
    dispose() {
      destroyed = true;
      bgGeo.dispose();
      bgMat.dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      companionGeo.dispose();
      companionMat.dispose();
      smallParticles.geo.dispose();
      smallParticles.mat.dispose();
      largeParticles.geo.dispose();
      largeParticles.mat.dispose();
      glowTex.dispose();
      placeholderColor.dispose();
      placeholderDepth.dispose();
      colorTex?.dispose();
      depthTex?.dispose();
    },
  });

  if (!record) return null;

  return {
    setThesisState(state) {
      const n = Number(state);
      activeThesis = n === 1 || n === 2 || n === 3 ? n : 0;
    },
    setScrollProgress(val) {
      targetScroll = Math.max(0, Math.min(1, Number(val) || 0));
    },
    setThesisEllipse(next) {
      if (!next) return;
      if (typeof next.cx === 'number') THESIS_ELLIPSE.cx = next.cx;
      if (typeof next.cy === 'number') THESIS_ELLIPSE.cy = next.cy;
      if (typeof next.rx === 'number') THESIS_ELLIPSE.rx = next.rx;
      if (typeof next.ry === 'number') THESIS_ELLIPSE.ry = next.ry;
      rebuildOrbitGeometry();
    },
    destroy() {
      stage.remove(record);
    },
  };
}
