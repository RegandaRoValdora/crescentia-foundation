import * as THREE from 'three';

const BRIDGE_ASSETS = {
  color: 'assets/art/about-vision-bridge.webp',
  depth: 'assets/art/about-vision-bridge-depth.webp',
  mask: 'assets/art/about-bridge-glass-mask.png',
};

const DEPTH_SCALE = 0.35;
const CAM_FOV = 34;

function createEmptyTexture() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

const BRIDGE_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float fallbackDepth(vec2 uv) {
    float pavilion = exp(-pow((uv.x - 0.5) / 0.14, 2.0)) * smoothstep(0.18, 0.85, uv.y);
    float bridge = exp(-pow((uv.y - 0.42) / 0.18, 2.0)) * 0.58;
    float clouds = smoothstep(0.42, 0.04, uv.y) * 0.25;
    return clamp(0.10 + max(pavilion * 0.82, bridge) + clouds, 0.0, 1.0);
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

    float zOffset = (d - 0.28) * uDepthScale * mix(0.20, 1.0, edgePin);
    float breath = sin(uTime * 0.34 + uv.x * 3.4) * (1.0 - d) * 0.025 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + breath);
    vDepth = d;
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BRIDGE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform sampler2D uMask;
  uniform float uHasDepth;
  uniform float uHasMask;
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
      p = p * 2.02 + vec2(0.27, -0.41);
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

    // Subtle dawn relief shading across the marble bridge colonnade
    if (uHasDepth > 0.5 && alpha > 0.02) {
      vec2 e = vec2(0.0045, 0.0085);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 4.2, (dD - dU) * 4.2, 1.0));
      vec3 keyDir = normalize(vec3(0.35 + uMouse.x * 0.65, 0.48 + uMouse.y * 0.22, 0.78));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.55) * 0.13 * smoothstep(0.22, 0.86, vDepth);
      color += mix(vec3(0.95, 0.87, 0.84), vec3(1.0, 0.97, 0.94), ndl) * relief;

      float farHaze = smoothstep(0.45, 0.08, vDepth) * 0.08;
      color = mix(color, vec3(0.976, 0.953, 0.941), farHaze);
    }

    // Masked central rose-crystal pavilion caustics sweeping Vision -> Mission
    if (uHasMask > 0.5) {
      float mask = texture2D(uMask, uv).r;
      if (mask > 0.01) {
        vec2 disp = vec2(viewDir.x * 0.003 + uMouse.x * 0.002, viewDir.y * 0.0015) * mask;
        float rCh = texture2D(uColor, clamp(uv + disp, 0.001, 0.999)).r;
        float bCh = texture2D(uColor, clamp(uv - disp, 0.001, 0.999)).b;
        vec3 refracted = vec3(rCh, color.g, bCh);

        // Golden-rose dawn caustic shimmer reactive to horizontal pointer glide
        float t = uTime * 0.22;
        vec2 cUv = vec2(uv.x * 7.5 + uMouse.x * 1.15 + t * 0.35, uv.y * 9.5 - t * 0.48);
        float warp = fbm(cUv);
        float caustic = fbm(vec2(
          uv.x * 11.0 - warp * 1.45 - t * 0.22,
          uv.y * 12.5 + warp * 1.15 + t * 0.36
        ));
        float ribbon = smoothstep(0.40, 0.84, caustic);

        // Pointer-tracked sweeping dawn sheen across the central crystal pavilion (v ∈ [0.48, 0.93])
        float sweepX = 0.495 + uMouse.x * 0.24 + sin(uTime * 0.32) * 0.05;
        float sweep = exp(-pow((uv.x - sweepX) * 11.5, 2.0)) *
                      exp(-pow((uv.y - (0.705 + uMouse.y * 0.14)) * 3.4, 2.0));

        vec3 roseGold = vec3(0.910, 0.725, 0.655);
        vec3 petal    = vec3(0.945, 0.825, 0.820);
        vec3 pearl    = vec3(1.0, 0.980, 0.960);

        vec3 causticTint = mix(petal, roseGold, ribbon);
        vec3 pavilionCol = mix(refracted, causticTint, 0.18 + ribbon * 0.26);
        pavilionCol = mix(pavilionCol, pearl, clamp(sweep * 0.52, 0.0, 0.64));
        color = mix(color, pavilionCol, mask * 0.92);
      }
    }

    // Smooth 4-edge alpha feather matching #F9F5F0 seamlessly
    float edgeX = smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x);
    float edgeY = smoothstep(0.0, 0.15, uv.y) * smoothstep(1.0, 0.93, uv.y);
    float finalAlpha = alpha * edgeX * edgeY;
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
    vec2 p = vec2(vUv.x * 3.4 + uTime * uSpeed + uSeed, vUv.y * 2.1 - uTime * (uSpeed * 0.22));
    float n = snoise(p) * 0.62 + snoise(p * 2.1 + vec2(uSeed * 1.9, -uTime * uSpeed * 0.45)) * 0.38;
    float wisp = smoothstep(-0.16, 0.80, n);

    float maskX = smoothstep(0.0, 0.20, vUv.x) * smoothstep(1.0, 0.80, vUv.x);
    float maskY = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
    float alpha = wisp * maskX * maskY * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function createMistRibbon(width, height, { z, yOffset, seed, opacity, speed, colorHex, renderOrder }) {
  const geo = new THREE.PlaneGeometry(width, height, 1, 1);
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

export function initAboutBridgeCaustics(stage) {
  const element = document.querySelector('[data-gl-scene="about-bridge"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 8, 0.1, 45);
  camera.position.set(0, 0, 9.0);

  const placeholderColor = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const placeholderMask = createEmptyTexture();

  const baseH = 4.6;
  let imgAspect = 1800 / 912;

  const uniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uMask: { value: placeholderMask },
    uHasDepth: { value: 0.0 },
    uHasMask: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uCamPos: { value: new THREE.Vector3(0, 0, 9.0) },
  };

  const bridgeGeo = new THREE.PlaneGeometry(baseH, baseH, 160, 90);
  const bridgeMat = new THREE.ShaderMaterial({
    vertexShader: BRIDGE_VERTEX,
    fragmentShader: BRIDGE_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });

  const bridgeMesh = new THREE.Mesh(bridgeGeo, bridgeMat);
  bridgeMesh.renderOrder = 1;
  scene.add(bridgeMesh);

  // Two Z-layered flowing simplex-noise cloud mist ribbons beneath the marble arches
  const midMist = createMistRibbon(baseH * 2.4, baseH * 0.44, {
    z: 0.46,
    yOffset: -baseH * 0.24,
    seed: 2.8,
    opacity: 0.24,
    speed: 0.032,
    colorHex: 0xfaf3ee,
    renderOrder: 2,
  });
  scene.add(midMist.mesh);

  const foreMist = createMistRibbon(baseH * 2.5, baseH * 0.40, {
    z: 0.92,
    yOffset: -baseH * 0.31,
    seed: 9.1,
    opacity: 0.28,
    speed: -0.025,
    colorHex: 0xf6e9e8,
    renderOrder: 3,
  });
  scene.add(foreMist.mesh);

  let colorTex = null;
  let depthTex = null;
  let maskTex = null;
  let colorReady = false;
  let destroyed = false;
  let baseCamZ = 8.4;

  const syncAspect = () => {
    bridgeMesh.scale.set(imgAspect, 1, 1);
    const mistScaleX = imgAspect / 2.0;
    midMist.mesh.scale.set(mistScaleX, 1, 1);
    foreMist.mesh.scale.set(mistScaleX, 1, 1);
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
    // Match panoramic container cleanly while keeping orbit headroom
    baseCamZ = Math.min(distV, distH) * 1.03;
    if (camera.aspect < imgAspect * 0.85) {
      baseCamZ = distH * 1.03;
    }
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
    BRIDGE_ASSETS.color,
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
    BRIDGE_ASSETS.depth,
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
    BRIDGE_ASSETS.mask,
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
    id: 'about-bridge',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      // Smooth perspective camera drift on pointer across Vision -> Mission
      camera.position.x = pointer.x * 0.62;
      camera.position.y = pointer.y * 0.26;
      camera.position.z = baseCamZ;
      camera.lookAt(0, -0.02, 0);

      uniforms.uTime.value = time;
      uniforms.uMouse.value.set(pointer.x, pointer.y);
      uniforms.uCamPos.value.copy(camera.position);

      midMist.mat.uniforms.uTime.value = time;
      foreMist.mat.uniforms.uTime.value = time;
      midMist.mesh.visible = colorReady;
      foreMist.mesh.visible = colorReady;
    },
    dispose() {
      destroyed = true;
      bridgeGeo.dispose();
      bridgeMat.dispose();
      midMist.geo.dispose();
      midMist.mat.dispose();
      foreMist.geo.dispose();
      foreMist.mat.dispose();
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
    destroy() {
      stage.remove(record);
    },
  };
}
