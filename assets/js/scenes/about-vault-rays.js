import * as THREE from 'three';

const VAULT_ASSETS = {
  color: 'assets/art/about-vault.webp',
  depth: 'assets/art/about-vault-depth.webp',
};

const DEPTH_SCALE = 0.62;
const CAM_FOV = 34;
const MOTES_COUNT = 28;

function createGlowSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 250, 242, 1.0)');
  grad.addColorStop(0.28, 'rgba(248, 224, 206, 0.72)');
  grad.addColorStop(0.60, 'rgba(232, 186, 170, 0.24)');
  grad.addColorStop(1.0, 'rgba(232, 186, 170, 0.0)');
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

const VAULT_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;

  float fallbackDepth(vec2 uv) {
    // Receding cathedral nave: outer side walls/top arch closest, central altar deepest
    float dx = abs(uv.x - 0.48) * 2.0;
    float tunnel = smoothstep(0.10, 0.92, dx);
    float ribTop = smoothstep(0.62, 0.98, uv.y) * 0.48;
    float floorClouds = smoothstep(0.30, 0.02, uv.y) * 0.34;
    return clamp(0.14 + tunnel * 0.72 + max(ribTop, floorClouds), 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 probeUv = clamp(uv, 0.002, 0.998);
    float d = uHasDepth > 0.5
      ? texture2D(uDepth, probeUv).r
      : fallbackDepth(probeUv);

    float edgePin =
      smoothstep(0.0, 0.055, uv.x) * smoothstep(1.0, 0.92, uv.x) *
      smoothstep(0.0, 0.06, uv.y) * smoothstep(1.0, 0.94, uv.y);

    // Aggressive Z tunnel displacement so viewer genuinely peers down a receding 3D nave
    float zOffset = (d - 0.42) * uDepthScale * mix(0.28, 1.0, edgePin);
    float cloudDrift = sin(uTime * 0.36 + uv.x * 3.8) * smoothstep(0.35, 0.02, uv.y) * 0.028 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + cloudDrift);
    vDepth = d;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const VAULT_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uRayBoost;
  uniform vec2 uMouse;

  varying vec2 vUv;
  varying float vDepth;

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float alpha = tex.a;
    if (alpha < 0.004) discard;

    vec3 color = tex.rgb;

    // Subtle stone relief lighting responding to pointer + principle hover boost
    if (uHasDepth > 0.5 && alpha > 0.02) {
      vec2 e = vec2(0.006, 0.005);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 4.8, (dD - dU) * 4.8, 1.0));
      vec3 keyDir = normalize(vec3(-0.52 + uMouse.x * 0.35, 0.62 + uMouse.y * 0.22, 0.68));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.50) * (0.14 + uRayBoost * 0.06) * smoothstep(0.18, 0.90, vDepth);
      color += mix(vec3(0.95, 0.87, 0.84), vec3(1.0, 0.96, 0.92), ndl) * relief;

      // Subtle atmospheric dawn wash in the deepest altar recess
      float altarGlow = smoothstep(0.42, 0.10, vDepth) * (0.08 + uRayBoost * 0.10);
      color = mix(color, vec3(0.985, 0.955, 0.935), altarGlow);
    }

    // Complement built-in right 14% & bottom 10% asset fade against #F9F5F0 (zero vertical seam!)
    float featherRight  = smoothstep(1.0, 0.88, uv.x);
    float featherBottom = smoothstep(0.0, 0.09, uv.y);
    float featherTop    = smoothstep(1.0, 0.96, uv.y);
    float finalAlpha = alpha * featherRight * featherBottom * featherTop;
    if (finalAlpha < 0.004) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

const GOD_RAY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GOD_RAY_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uSeed;
  uniform float uBaseOpacity;
  uniform float uBoost;
  uniform vec3 uColorWarm;
  uniform vec3 uColorPeak;
  varying vec2 vUv;

  void main() {
    // Soft bell curve across shaft width
    float across = sin(vUv.x * 3.14159265);
    float core = pow(max(across, 0.0), 2.2);

    // Subtle shifting volumetric dust bands inside shaft
    float streak = 0.78 + 0.22 * sin(vUv.x * 16.0 + uSeed * 4.0 + sin(uTime * 0.35 + uSeed));
    float shimmer = 0.86 + 0.14 * sin(uTime * 0.55 + uSeed * 2.7 + vUv.y * 3.2);

    // Fade gently from bright upper-left clerestory source down into the nave floor
    float lengthFade = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
    float edgeFade = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);

    float alpha = core * streak * shimmer * lengthFade * edgeFade * (uBaseOpacity + uBoost * 0.095);
    if (alpha < 0.002) discard;

    vec3 col = mix(uColorWarm, uColorPeak, clamp(vUv.y * 0.75 + uBoost * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

function createGodRayPlanes() {
  const configs = [
    { x: -1.15, y: 1.05, z: 0.42, w: 1.05, h: 6.2, rotZ: -0.56, seed: 0.8, opacity: 0.085 },
    { x: -0.45, y: 0.82, z: 0.58, w: 1.32, h: 6.5, rotZ: -0.50, seed: 2.3, opacity: 0.105 },
    { x: 0.22,  y: 0.65, z: 0.34, w: 0.96, h: 6.0, rotZ: -0.44, seed: 4.1, opacity: 0.072 },
    { x: -0.82, y: 0.40, z: 0.76, w: 0.82, h: 5.4, rotZ: -0.60, seed: 6.2, opacity: 0.068 },
  ];

  const group = new THREE.Group();
  const rays = configs.map((cfg) => {
    const geo = new THREE.PlaneGeometry(cfg.w, cfg.h, 1, 1);
    const mat = new THREE.ShaderMaterial({
      vertexShader: GOD_RAY_VERT,
      fragmentShader: GOD_RAY_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSeed: { value: cfg.seed },
        uBaseOpacity: { value: cfg.opacity },
        uBoost: { value: 0 },
        uColorWarm: { value: new THREE.Color(0xefcab8) },
        uColorPeak: { value: new THREE.Color(0xfff5e8) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cfg.x, cfg.y, cfg.z);
    mesh.rotation.z = cfg.rotZ;
    mesh.renderOrder = 3;
    group.add(mesh);
    return { mesh, geo, mat, baseRotZ: cfg.rotZ, baseX: cfg.x };
  });

  return { group, rays };
}

function createVaultMotes(glowTex) {
  const positions = new Float32Array(MOTES_COUNT * 3);
  const colors = new Float32Array(MOTES_COUNT * 3);
  const seeds = [];

  const palette = [
    new THREE.Color(0xfff2e4),
    new THREE.Color(0xe8c4b2),
    new THREE.Color(0xd8a89d),
  ];

  for (let i = 0; i < MOTES_COUNT; i++) {
    const bx = -1.6 + Math.random() * 2.8;
    const by = -1.6 + Math.random() * 3.4;
    const bz = 0.25 + Math.random() * 0.95;
    positions[i * 3] = bx;
    positions[i * 3 + 1] = by;
    positions[i * 3 + 2] = bz;

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    seeds.push({
      bx,
      by,
      bz,
      phase: Math.random() * Math.PI * 2,
      speed: 0.22 + Math.random() * 0.26,
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    map: glowTex,
    size: 3.4,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 4;
  return { points, geo, mat, seeds };
}

export function initAboutVaultRays(stage) {
  const element = document.querySelector('[data-gl-scene="about-vault"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 0.75, 0.1, 45);
  camera.position.set(0, 0, 9.0);

  const placeholderColor = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();

  const baseH = 5.4;
  let imgAspect = 1013 / 1350;

  const uniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uHasDepth: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uRayBoost: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
  };

  // True 3D Perspective Sanctuary Tunnel
  const vaultGeo = new THREE.PlaneGeometry(baseH, baseH, 128, 160);
  const vaultMat = new THREE.ShaderMaterial({
    vertexShader: VAULT_VERTEX,
    fragmentShader: VAULT_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });

  const vaultMesh = new THREE.Mesh(vaultGeo, vaultMat);
  vaultMesh.renderOrder = 1;
  scene.add(vaultMesh);

  // 4 Volumetric Diagonal God-Ray Planes
  const godRays = createGodRayPlanes();
  scene.add(godRays.group);

  // Ultra-soft floating dust motes catching dawn light shafts
  const motes = createVaultMotes(glowTex);
  scene.add(motes.points);

  let colorTex = null;
  let depthTex = null;
  let colorReady = false;
  let destroyed = false;
  let baseCamZ = 8.8;
  let targetBoost = 0;
  let currentBoost = 0;
  let targetScroll = 0;
  let currentScroll = 0;

  const syncAspect = () => {
    vaultMesh.scale.set(imgAspect, 1, 1);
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
    // Slight margin keeps deep 3D displacement comfortably framed
    baseCamZ = Math.max(distV, distH) * 1.04;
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
    VAULT_ASSETS.color,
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
    VAULT_ASSETS.depth,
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
    id: 'about-vault',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      currentBoost += (targetBoost - currentBoost) * 0.08;
      currentScroll += (targetScroll - currentScroll) * 0.08;

      // Subtle sanctuary tunnel camera orbit with pointer & scroll depth progression
      camera.position.x = pointer.x * 0.68;
      camera.position.y = pointer.y * 0.32 + (currentScroll - 0.5) * 0.28;
      camera.position.z = baseCamZ - currentScroll * 0.45;
      camera.lookAt(0, 0, -0.35);

      uniforms.uTime.value = time;
      uniforms.uRayBoost.value = currentBoost;
      uniforms.uMouse.value.set(pointer.x, pointer.y);

      godRays.group.visible = colorReady;
      const scrollTilt = (currentScroll - 0.5) * 0.14;
      for (const ray of godRays.rays) {
        ray.mat.uniforms.uTime.value = time;
        ray.mat.uniforms.uBoost.value = currentBoost;
        ray.mesh.rotation.z = ray.baseRotZ + scrollTilt + pointer.x * 0.03;
        ray.mesh.position.x = ray.baseX + Math.sin(time * 0.18 + ray.baseX) * 0.04;
      }

      motes.points.visible = colorReady;
      motes.mat.opacity = 0.42 + currentBoost * 0.28;
      const posAttr = motes.geo.attributes.position;
      for (let i = 0; i < MOTES_COUNT; i++) {
        const s = motes.seeds[i];
        const t = time * s.speed + s.phase;
        posAttr.setXYZ(
          i,
          s.bx + Math.sin(t) * 0.12,
          s.by + Math.cos(t * 0.72) * 0.10,
          s.bz
        );
      }
      posAttr.needsUpdate = true;
    },
    dispose() {
      destroyed = true;
      vaultGeo.dispose();
      vaultMat.dispose();
      for (const ray of godRays.rays) {
        ray.geo.dispose();
        ray.mat.dispose();
      }
      motes.geo.dispose();
      motes.mat.dispose();
      glowTex.dispose();
      placeholderColor.dispose();
      placeholderDepth.dispose();
      colorTex?.dispose();
      depthTex?.dispose();
    },
  });

  if (!record) return null;

  return {
    setRayBoost(val) {
      targetBoost = Math.max(0, Math.min(1, Number(val) || 0));
    },
    setScrollProgress(val) {
      targetScroll = Math.max(0, Math.min(1, Number(val) || 0));
    },
    destroy() {
      stage.remove(record);
    },
  };
}
