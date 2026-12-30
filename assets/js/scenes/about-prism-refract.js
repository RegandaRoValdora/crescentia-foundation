import * as THREE from 'three';

const PRISM_ASSETS = {
  color: 'assets/art/about-hero-prism.webp',
  depth: 'assets/art/about-hero-prism-depth.webp',
  mask: 'assets/art/about-hero-prism-mask.png',
};

const DEPTH_SCALE = 1.55;
const CAM_FOV = 34;
const MOTES_COUNT = 52;

/**
 * Generates a soft circular radial glow sprite texture for THREE.Points.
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
  grad.addColorStop(0.0, 'rgba(255, 252, 248, 1.0)');
  grad.addColorStop(0.22, 'rgba(252, 236, 228, 0.85)');
  grad.addColorStop(0.52, 'rgba(232, 186, 178, 0.34)');
  grad.addColorStop(0.82, 'rgba(216, 157, 157, 0.08)');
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

const PRISM_VERTEX = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uHasDepth;
  uniform float uDepthScale;
  uniform float uTime;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vWorldPos;

  float fallbackDepth(vec2 uv) {
    float center = exp(-pow((uv.x - 0.5) / 0.16, 2.0)) * smoothstep(0.08, 0.88, uv.y);
    float crags = (
      exp(-pow((uv.x - 0.28) / 0.15, 2.0)) +
      exp(-pow((uv.x - 0.72) / 0.15, 2.0))
    ) * smoothstep(0.10, 0.62, uv.y) * 0.42;
    float clouds = smoothstep(0.46, 0.04, uv.y) * 0.28;
    return clamp(0.12 + center * 0.82 + crags + clouds, 0.0, 1.0);
  }

  void main() {
    vUv = uv;

    vec2 probeUv = clamp(uv, 0.002, 0.998);
    float d = uHasDepth > 0.5
      ? texture2D(uDepth, probeUv).r
      : fallbackDepth(probeUv);

    // Pin borders gently so mouse orbit never reveals a floating slab edge
    float edgePin =
      smoothstep(0.0, 0.065, uv.x) * smoothstep(1.0, 0.935, uv.x) *
      smoothstep(0.0, 0.075, uv.y) * smoothstep(1.0, 0.935, uv.y);

    float zOffset = (d - 0.30) * uDepthScale * mix(0.26, 1.0, edgePin);
    float breath = sin(uTime * 0.42 + uv.x * 4.0) * (1.0 - d) * 0.028 * edgePin;

    vec3 displaced = position + vec3(0.0, 0.0, zOffset + breath);
    vDepth = d;
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PRISM_FRAGMENT = /* glsl */ `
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

  void main() {
    vec2 uv = clamp(vUv, 0.001, 0.999);
    vec4 tex = texture2D(uColor, uv);
    float alpha = tex.a;
    if (alpha < 0.004) discard;

    vec3 color = tex.rgb;
    vec3 viewDir = normalize(uCamPos - vWorldPos);

    // Subtle pseudo-normal relief dawn shading across alabaster spires
    if (uHasDepth > 0.5 && alpha > 0.02) {
      vec2 e = vec2(0.005, 0.0085);
      float dL = texture2D(uDepth, clamp(uv - vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dR = texture2D(uDepth, clamp(uv + vec2(e.x, 0.0), 0.001, 0.999)).r;
      float dD = texture2D(uDepth, clamp(uv - vec2(0.0, e.y), 0.001, 0.999)).r;
      float dU = texture2D(uDepth, clamp(uv + vec2(0.0, e.y), 0.001, 0.999)).r;

      vec3 normal = normalize(vec3((dL - dR) * 4.5, (dD - dU) * 4.5, 1.0));
      vec3 keyDir = normalize(vec3(0.42 + uMouse.x * 0.55, 0.50 + uMouse.y * 0.25, 0.74));
      float ndl = clamp(dot(normal, keyDir), 0.0, 1.0);
      float relief = (ndl - 0.54) * 0.14 * smoothstep(0.22, 0.88, vDepth);
      color += mix(vec3(0.95, 0.86, 0.83), vec3(1.0, 0.975, 0.95), ndl) * relief;

      float farHaze = smoothstep(0.50, 0.10, vDepth) * 0.07;
      color = mix(color, vec3(0.976, 0.953, 0.941), farHaze);
    }

    // Masked chromatic crystal dispersion & travelling facet sheen
    if (uHasMask > 0.5) {
      float mask = texture2D(uMask, uv).r;
      if (mask > 0.01) {
        // Subtle RGB shift (~+-0.003) biased blush-rose (#D89D9D) / champagne-gold (#E2B6A6)
        vec2 angleBias = vec2(viewDir.x * 0.0028 + uMouse.x * 0.0014, viewDir.y * 0.0018);
        vec2 disp = clamp(vec2(0.003, 0.0012) + angleBias, vec2(-0.0055), vec2(0.0055)) * mask;

        float rCh = texture2D(uColor, clamp(uv + disp, 0.001, 0.999)).r;
        float gCh = texture2D(uColor, clamp(uv + disp * 0.15, 0.001, 0.999)).g;
        float bCh = texture2D(uColor, clamp(uv - disp, 0.001, 0.999)).b;
        vec3 dispersed = vec3(rCh, gCh, bCh);

        vec3 blushRose = vec3(0.847, 0.616, 0.616);     // #D89D9D
        vec3 champagne = vec3(0.886, 0.714, 0.651);     // #E2B6A6
        vec3 pearl     = vec3(1.0, 0.978, 0.958);

        // Travelling facet sheen driven by pointer angle + slow breathing motion
        float diag = uv.x * 0.78 + uv.y * 0.62;
        float sweepCenter = fract(uTime * 0.11 + uMouse.x * 0.22 + 0.5) * 1.9 - 0.45;
        float facetSweep = exp(-pow((diag - sweepCenter) * 7.5, 2.0));

        // Secondary crisp counter-facet glint tied directly to pointer Y
        float diagB = uv.x * 0.62 - uv.y * 0.78;
        float glintB = exp(-pow((diagB - (uMouse.y * 0.35 + uMouse.x * 0.25)) * 10.0, 2.0));

        // Crystal bevel edge highlight from mask gradient
        vec2 me = vec2(0.006, 0.0075);
        float mL = texture2D(uMask, clamp(uv - vec2(me.x, 0.0), 0.001, 0.999)).r;
        float mR = texture2D(uMask, clamp(uv + vec2(me.x, 0.0), 0.001, 0.999)).r;
        float mD = texture2D(uMask, clamp(uv - vec2(0.0, me.y), 0.001, 0.999)).r;
        float mU = texture2D(uMask, clamp(uv + vec2(0.0, me.y), 0.001, 0.999)).r;
        float bevel = clamp(length(vec2(mR - mL, mU - mD)) * 2.6, 0.0, 1.0);

        float tintWave = 0.5 + 0.5 * sin(uv.y * 12.0 - uv.x * 8.0 + uTime * 0.55 + viewDir.x * 2.4);
        vec3 prismTint = mix(blushRose, champagne, tintWave);

        vec3 crystal = mix(dispersed, prismTint, 0.16 + bevel * 0.14);
        crystal = mix(crystal, pearl, clamp(facetSweep * 0.44 + glintB * 0.20 + bevel * 0.28, 0.0, 0.68));
        color = mix(color, crystal, mask * 0.94);
      }
    }

    // Smooth 4-edge UV feathering against #F9F5F0
    float edgeX = smoothstep(0.0, 0.09, uv.x) * smoothstep(1.0, 0.91, uv.x);
    float edgeY = smoothstep(0.0, 0.13, uv.y) * smoothstep(1.0, 0.93, uv.y);
    float finalAlpha = alpha * edgeX * edgeY;
    if (finalAlpha < 0.004) discard;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), finalAlpha);
  }
`;

function createDriftingMotes(glowTex, spanX, spanY) {
  const positions = new Float32Array(MOTES_COUNT * 3);
  const colors = new Float32Array(MOTES_COUNT * 3);
  const seeds = [];

  const palette = [
    new THREE.Color(0xd89d9d), // blush rose
    new THREE.Color(0xe2b6a6), // champagne gold
    new THREE.Color(0xf6e6dc), // warm ivory
    new THREE.Color(0xecc8be), // soft rose-gold
  ];

  for (let i = 0; i < MOTES_COUNT; i++) {
    const bx = (Math.random() - 0.5) * spanX;
    const by = (Math.random() - 0.48) * spanY;
    const bz = -1.0 + Math.random() * 2.4;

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
      speed: 0.24 + Math.random() * 0.34,
      ampX: 0.12 + Math.random() * 0.22,
      ampY: 0.08 + Math.random() * 0.16,
      ampZ: 0.06 + Math.random() * 0.10,
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    map: glowTex,
    size: 4.5,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 3;
  return { points, geo, mat, seeds };
}

export function initAboutPrismRefract(stage) {
  const element = document.querySelector('[data-gl-scene="about-prism"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 16 / 10, 0.1, 45);
  camera.position.set(0, 0, 9.5);

  const placeholderColor = createEmptyTexture();
  const placeholderDepth = createEmptyTexture();
  const placeholderMask = createEmptyTexture();
  const glowTex = createGlowSpriteTexture();

  const baseH = 5.0;
  let imgAspect = 2037 / 1150;

  const uniforms = {
    uColor: { value: placeholderColor },
    uDepth: { value: placeholderDepth },
    uMask: { value: placeholderMask },
    uHasDepth: { value: 0.0 },
    uHasMask: { value: 0.0 },
    uDepthScale: { value: DEPTH_SCALE },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uCamPos: { value: new THREE.Vector3(0, 0, 9.5) },
  };

  const prismGeo = new THREE.PlaneGeometry(baseH, baseH, 144, 128);
  const prismMat = new THREE.ShaderMaterial({
    vertexShader: PRISM_VERTEX,
    fragmentShader: PRISM_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
  });

  const prismMesh = new THREE.Mesh(prismGeo, prismMat);
  prismMesh.renderOrder = 1;
  scene.add(prismMesh);

  const motes = createDriftingMotes(glowTex, baseH * 1.45, baseH * 0.92);
  scene.add(motes.points);

  let colorTex = null;
  let depthTex = null;
  let maskTex = null;
  let colorReady = false;
  let destroyed = false;
  let baseCamZ = 9.0;
  let targetZoom = 1.0;
  let currentZoom = 1.0;

  const syncAspect = () => {
    prismMesh.scale.set(imgAspect, 1, 1);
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
    // Gentle margin so orbit + depth protrusion remain cleanly framed
    baseCamZ = Math.max(distV, distH) * 1.08;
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
    PRISM_ASSETS.color,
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
    PRISM_ASSETS.depth,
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
    PRISM_ASSETS.mask,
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
    id: 'about-prism',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateFraming(w, h);
    },
    update(time, pointer) {
      currentZoom += (targetZoom - currentZoom) * 0.08;

      // Real PerspectiveCamera mouse orbit
      camera.position.x = pointer.x * 0.90;
      camera.position.y = pointer.y * 0.44;
      camera.position.z = baseCamZ / currentZoom;
      camera.lookAt(0, -0.02, 0);

      uniforms.uTime.value = time;
      uniforms.uMouse.value.set(pointer.x, pointer.y);
      uniforms.uCamPos.value.copy(camera.position);

      motes.points.visible = colorReady;
      const posAttr = motes.geo.attributes.position;
      for (let i = 0; i < MOTES_COUNT; i++) {
        const s = motes.seeds[i];
        const t = time * s.speed + s.phase;
        posAttr.setXYZ(
          i,
          s.bx + Math.sin(t * 0.85) * s.ampX,
          s.by + Math.cos(t * 0.68) * s.ampY,
          s.bz + Math.sin(t * 0.52 + s.phase) * s.ampZ
        );
      }
      posAttr.needsUpdate = true;
    },
    dispose() {
      destroyed = true;
      prismGeo.dispose();
      prismMat.dispose();
      motes.geo.dispose();
      motes.mat.dispose();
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
    setZoom(zoom) {
      targetZoom = Math.max(1.0, Math.min(1.16, Number(zoom) || 1.0));
    },
    destroy() {
      stage.remove(record);
    },
  };
}
