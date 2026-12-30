import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const ORB_ASSETS = {
  env: 'assets/art/orb-env-dawn.webp',
  inner: 'assets/art/orb-inner-refl.webp',
};

/**
 * Warm studio fallback environment map used only if `orb-env-dawn.webp` fails to load.
 */
function buildWarmStudioEnvMap(pmrem) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xf3dfd7);

  const baseRoom = new RoomEnvironment();
  const warmTints = [
    new THREE.Color(0xfcf6f1),
    new THREE.Color(0xe6bfb4),
    new THREE.Color(0xd8a6a0),
    new THREE.Color(0xa6b9cc),
  ];
  let idx = 0;
  baseRoom.traverse((obj) => {
    if (obj.isMesh && obj.material && 'color' in obj.material) {
      const mat = obj.material.clone();
      mat.color.lerp(warmTints[idx % warmTints.length], 0.58);
      if ('emissive' in mat && mat.emissive) {
        mat.emissive.lerp(warmTints[(idx + 1) % warmTints.length], 0.35);
      }
      obj.material = mat;
      idx++;
    }
  });
  envScene.add(baseRoom);

  const envRT = pmrem.fromScene(envScene, 0.04);
  baseRoom.dispose();
  return envRT;
}

/**
 * Delicate warm white lower-left sun-glint specular sprite matching Home v2.
 */
function createSunGlintTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 118);
  halo.addColorStop(0.0, 'rgba(255, 252, 248, 0.96)');
  halo.addColorStop(0.18, 'rgba(255, 244, 236, 0.72)');
  halo.addColorStop(0.45, 'rgba(246, 214, 202, 0.24)');
  halo.addColorStop(1.0, 'rgba(246, 214, 202, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2; i++) {
    ctx.rotate(i === 0 ? 0 : Math.PI / 2);
    const g = ctx.createLinearGradient(-74, 0, 74, 0);
    g.addColorStop(0, 'rgba(255, 250, 245, 0)');
    g.addColorStop(0.5, 'rgba(255, 252, 248, 0.55)');
    g.addColorStop(1, 'rgba(255, 250, 245, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-74, -2, 148, 4);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const RIM_FLARE_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RIM_FLARE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uTopBias;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec3 viewDir = normalize(vViewPos);
    vec3 n = normalize(vNormal);
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.55);
    float heightMix = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    float biasMask = mix(1.0, smoothstep(-0.35, 0.72, n.y), uTopBias);
    float pulse = 0.92 + 0.08 * sin(uTime * 1.8);
    vec3 col = mix(uColorA, uColorB, heightMix);
    float alpha = fresnel * biasMask * uIntensity * pulse;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const INNER_DOME_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalDir;
  void main() {
    vUv = uv;
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const INNER_DOME_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uInnerMap;
  uniform sampler2D uEnvMap;
  uniform float uHasInner;
  uniform float uHasEnv;
  uniform vec2 uParallax;
  varying vec2 vUv;
  varying vec3 vLocalDir;

  void main() {
    vec3 fallbackLower = mix(vec3(0.57, 0.65, 0.75), vec3(0.76, 0.81, 0.86), smoothstep(-0.85, -0.05, vLocalDir.y));
    vec3 fallbackUpper = mix(vec3(0.92, 0.83, 0.79), vec3(0.86, 0.69, 0.64), smoothstep(0.05, 0.82, vLocalDir.y));
    vec3 col = mix(fallbackLower, fallbackUpper, smoothstep(-0.18, 0.25, vLocalDir.y));

    if (uHasInner > 0.5) {
      vec2 projUv = vec2(0.5 + vLocalDir.x * 0.445, 0.5 + vLocalDir.y * 0.445);
      projUv += uParallax * 0.042;
      projUv = clamp(projUv, 0.04, 0.96);
      vec3 innerCol = texture2D(uInnerMap, projUv).rgb;
      col = mix(col, innerCol, 0.94);
    } else if (uHasEnv > 0.5) {
      vec2 eqUv = vec2(fract(vUv.x + uParallax.x * 0.04), clamp(vUv.y + uParallax.y * 0.025, 0.01, 0.99));
      col = mix(col, texture2D(uEnvMap, eqUv).rgb, 0.92);
    }

    float sun = exp(-pow(length(vLocalDir.xy - vec2(-0.36, 0.34)) * 2.5, 2.0));
    col += vec3(0.09, 0.07, 0.05) * sun;
    float edgeFres = pow(clamp(length(vLocalDir.xy), 0.0, 1.0), 2.8);
    col = mix(col, vec3(0.95, 0.89, 0.87), edgeFres * 0.24);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

/**
 * Init Roadmap Hero Crystal Orb (`[data-gl-scene="roadmap-hero-orb"]`).
 * Reuses the proven Home v2 crystal sphere recipe with ZERO transmission
 * render-target overhead inside scissored viewports.
 */
export function initRoadmapHeroOrb(stage) {
  const element = document.querySelector('[data-gl-scene="roadmap-hero-orb"]');
  if (!element || !stage?.isSupported()) return null;

  const pmrem = stage.getPMREMGenerator();
  if (!pmrem) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
  camera.position.set(0, 0, 6.2);

  let envRT = buildWarmStudioEnvMap(pmrem);
  scene.environment = envRT.texture;
  let envRawTex = null;
  let innerTex = null;
  let destroyed = false;

  // Lighting tuned for dawn-lit translucent blush crystal & brushed gold astrolabe rings
  const hemi = new THREE.HemisphereLight(0xfff7f0, 0x9db0c4, 1.45);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff6ed, 2.6);
  keyLight.position.set(-3.2, 4.2, 5.2);
  scene.add(keyLight);

  const blushFill = new THREE.PointLight(0xe3bdb0, 4.2, 10, 1.5);
  blushFill.position.set(2.4, 1.4, 2.2);
  scene.add(blushFill);

  const goldRim = new THREE.PointLight(0xe2b6a6, 5.0, 12, 1.5);
  goldRim.position.set(-2.2, -1.6, 2.4);
  scene.add(goldRim);

  const orbGroup = new THREE.Group();
  scene.add(orbGroup);

  const assembly = new THREE.Group();
  orbGroup.add(assembly);

  // ── Flush BackSide Refraction Dome (r=0.985) ──
  const innerDomeGeo = new THREE.SphereGeometry(0.985, 64, 64);
  const innerDomeMat = new THREE.ShaderMaterial({
    vertexShader: INNER_DOME_VERT,
    fragmentShader: INNER_DOME_FRAG,
    uniforms: {
      uInnerMap: { value: null },
      uEnvMap: { value: null },
      uHasInner: { value: 0.0 },
      uHasEnv: { value: 0.0 },
      uParallax: { value: new THREE.Vector2(0, 0) },
    },
    side: THREE.BackSide,
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });
  const innerDome = new THREE.Mesh(innerDomeGeo, innerDomeMat);
  innerDome.renderOrder = 0;
  assembly.add(innerDome);

  // ── Clear Physical Crystal Glazing (transmission: 0 -> zero scissor artifacts) ──
  const orbGeo = new THREE.SphereGeometry(1, 64, 64);
  const orbMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 0.0,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    ior: 1.48,
    roughness: 0.04,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    iridescence: 0.65,
    iridescenceIOR: 1.35,
    envMapIntensity: 1.85,
  });
  const crystalOrb = new THREE.Mesh(orbGeo, orbMat);
  crystalOrb.renderOrder = 2;
  assembly.add(crystalOrb);

  // Subtle warm blush-gold upper rim Fresnel glow
  const upperRimGeo = new THREE.SphereGeometry(1.008, 64, 64);
  const upperRimMat = new THREE.ShaderMaterial({
    vertexShader: RIM_FLARE_VERT,
    fragmentShader: RIM_FLARE_FRAG,
    uniforms: {
      uIntensity: { value: 0.42 },
      uTime: { value: 0 },
      uTopBias: { value: 0.65 },
      uColorA: { value: new THREE.Color(0xf2d5c8) },
      uColorB: { value: new THREE.Color(0xfff4ea) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const upperRimShell = new THREE.Mesh(upperRimGeo, upperRimMat);
  upperRimShell.renderOrder = 3;
  assembly.add(upperRimShell);

  // Crisp delicate lower-left warm white sun glint + secondary upper-left pearl dot
  const glintTex = createSunGlintTexture();
  const glintMat = new THREE.SpriteMaterial({
    map: glintTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
    blending: THREE.AdditiveBlending,
  });
  const sunGlint = new THREE.Sprite(glintMat);
  sunGlint.position.set(-0.48, -0.34, 0.88);
  sunGlint.scale.set(0.46, 0.46, 1);
  sunGlint.renderOrder = 5;
  assembly.add(sunGlint);

  const miniGlintMat = new THREE.SpriteMaterial({
    map: glintTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
  });
  const miniGlint = new THREE.Sprite(miniGlintMat);
  miniGlint.position.set(-0.32, 0.52, 0.84);
  miniGlint.scale.set(0.22, 0.22, 1);
  miniGlint.renderOrder = 5;
  assembly.add(miniGlint);

  // ── 2 Tilted Brushed Blush-Gold (#E2B6A6) TorusGeometry Astrolabe Rings ──
  const ringInnerPivot = new THREE.Group();
  ringInnerPivot.rotation.set(Math.PI * 0.38, -Math.PI * 0.14, Math.PI * 0.12);
  assembly.add(ringInnerPivot);

  const ringInnerGeo = new THREE.TorusGeometry(1.34, 0.015, 18, 128);
  const ringInnerMat = new THREE.MeshStandardMaterial({
    color: 0xe2b6a6,
    emissive: 0xd89d9d,
    emissiveIntensity: 0.14,
    metalness: 0.9,
    roughness: 0.22,
    envMapIntensity: 1.6,
  });
  const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
  ringInner.renderOrder = 4;
  ringInnerPivot.add(ringInner);

  const ringOuterPivot = new THREE.Group();
  ringOuterPivot.rotation.set(-Math.PI * 0.32, Math.PI * 0.18, -Math.PI * 0.16);
  assembly.add(ringOuterPivot);

  const ringOuterGeo = new THREE.TorusGeometry(1.52, 0.010, 16, 128);
  const ringOuterMat = new THREE.MeshStandardMaterial({
    color: 0xe8c4b4,
    emissive: 0xe2b6a6,
    emissiveIntensity: 0.12,
    metalness: 0.88,
    roughness: 0.24,
    transparent: true,
    opacity: 0.82,
    envMapIntensity: 1.5,
  });
  const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
  ringOuter.renderOrder = 4;
  ringOuterPivot.add(ringOuter);

  // Tiny warm-ivory astrolabe node bead orbiting the outer ring
  const beadMat = new THREE.SpriteMaterial({
    map: glintTex,
    color: 0xfff8f0,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
  });
  const ringBead = new THREE.Sprite(beadMat);
  ringBead.scale.set(0.18, 0.18, 1);
  ringBead.position.set(1.52, 0, 0);
  ringBead.renderOrder = 6;
  ringOuterPivot.add(ringBead);

  // Load dawn cloud & alpine mountain equirectangular env map
  const loader = new THREE.TextureLoader();

  loader.load(
    ORB_ASSETS.env,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      envRawTex = tex;

      const nextRT = pmrem.fromEquirectangular(tex);
      const prevRT = envRT;
      envRT = nextRT;
      scene.environment = envRT.texture;
      prevRT?.dispose();

      innerDomeMat.uniforms.uEnvMap.value = tex;
      innerDomeMat.uniforms.uHasEnv.value = 1.0;
    },
    undefined,
    () => {
      // Keep warm studio fallback active
    }
  );

  loader.load(
    ORB_ASSETS.inner,
    (tex) => {
      if (destroyed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      innerTex = tex;
      innerDomeMat.uniforms.uInnerMap.value = tex;
      innerDomeMat.uniforms.uHasInner.value = 1.0;
    },
    undefined,
    () => {
      // Fallback stays env map or shader gradient
    }
  );

  let targetScrollScale = 1.0;
  let currentScrollScale = 1.0;

  element.setAttribute('data-gl-ready', 'true');

  const record = stage.add({
    id: 'roadmap-hero-orb',
    element,
    scene,
    camera,
    usesTransmission: false,
    onResize(w, h) {
      const safeW = Math.max(w, 1);
      const safeH = Math.max(h, 1);
      const aspect = safeW / safeH;
      camera.aspect = aspect;
      // Guarantee full r=1.52 astrolabe ring fits comfortably with breathing margin
      camera.position.z = 6.25 / Math.min(1.0, aspect);
      camera.updateProjectionMatrix();
    },
    update(time, pointer) {
      currentScrollScale += (targetScrollScale - currentScrollScale) * 0.14;
      orbGroup.scale.setScalar(currentScrollScale);

      // Gentle levitation
      assembly.position.y = Math.sin(time * 0.95) * 0.045;

      // Smooth pointer orbit + counter-rotating internal refraction dome
      orbGroup.rotation.y += (pointer.lx * 0.24 - orbGroup.rotation.y) * 0.06;
      orbGroup.rotation.x += (-pointer.ly * 0.16 - orbGroup.rotation.x) * 0.06;

      innerDome.rotation.y = -pointer.lx * 0.28 + Math.sin(time * 0.20) * 0.05;
      innerDome.rotation.x = pointer.ly * 0.18;
      innerDomeMat.uniforms.uParallax.value.set(-pointer.lx, pointer.ly);

      // Subtle sun-glint shift following pointer
      sunGlint.position.x = -0.48 + pointer.lx * 0.07;
      sunGlint.position.y = -0.34 + pointer.ly * 0.05;
      miniGlint.position.x = -0.32 + pointer.lx * 0.04;
      miniGlint.position.y = 0.52 + pointer.ly * 0.04;

      upperRimMat.uniforms.uTime.value = time;

      // Gentle counter-rotation of the two blush-gold astrolabe rings
      ringInnerPivot.rotation.z = Math.PI * 0.12 + time * 0.16;
      ringInnerPivot.rotation.x = Math.PI * 0.38 + Math.sin(time * 0.32) * 0.07;

      ringOuterPivot.rotation.z = -Math.PI * 0.16 - time * 0.11;
      ringOuterPivot.rotation.y = Math.PI * 0.18 + Math.cos(time * 0.26) * 0.08;

      const beadAngle = time * 0.72;
      ringBead.position.set(Math.cos(beadAngle) * 1.52, Math.sin(beadAngle) * 1.52, 0);
    },
    dispose() {
      destroyed = true;
      envRT?.dispose();
      envRawTex?.dispose();
      innerTex?.dispose();
      glintTex.dispose();
      innerDomeGeo.dispose();
      innerDomeMat.dispose();
      orbGeo.dispose();
      orbMat.dispose();
      upperRimGeo.dispose();
      upperRimMat.dispose();
      glintMat.dispose();
      miniGlintMat.dispose();
      beadMat.dispose();
      ringInnerGeo.dispose();
      ringInnerMat.dispose();
      ringOuterGeo.dispose();
      ringOuterMat.dispose();
    },
  });

  if (!record) return null;

  return {
    setScrollScale(s) {
      const clamped = Math.max(0.55, Math.min(1.0, Number(s) || 1.0));
      targetScrollScale = clamped;
    },
    destroy() {
      stage.remove(record);
    },
  };
}
