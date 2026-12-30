import * as THREE from 'three';
import { computeFittedRect } from '../core/gl-stage.js';

/**
 * Exact measured fingertip coordinates inside `updates-fig-left.webp` and
 * `updates-fig-right.webp` (1400×788, normalized 0..1 top-left origin) from assets-worker:
 * - Left figure right index tip: (0.4702, 0.4691)
 * - Right figure left index tip: (0.4787, 0.4691)
 */
export const FINGERTIP_ANCHORS = {
  left: { x: 0.4702, y: 0.4691 },
  right: { x: 0.4787, y: 0.4691 },
  midX: 0.47445,
  midY: 0.4691,
};

/**
 * Fallback normalized 0..1 anchor inside `[data-gl-scene="spark-field"]`
 * used only when `.dispatches-stage` / `.fig-left` is unavailable.
 */
export const SPARK_ANCHOR = {
  centerX: 0.4161,
  centerY: 0.5723,
};

const PARTICLE_COUNT = 52;

const SPARK_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aKind; // 0 = ivory, 0.5 = blush-gold, 1 = petal-rose
  uniform float uPixelRatio;
  uniform float uProximity;
  varying float vPhase;
  varying float vKind;
  varying float vProx;

  void main() {
    vPhase = aPhase;
    vKind = aKind;
    vProx = uProximity;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = aSize * uPixelRatio * (1.0 + uProximity * 0.45);
  }
`;

const SPARK_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  varying float vPhase;
  varying float vKind;
  varying float vProx;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;

    float core = exp(-d * d * 24.0);
    float halo = pow(max(0.0, 1.0 - d * 2.0), 2.4);
    float twinkle = 0.55 + 0.45 * sin(uTime * 2.1 + vPhase * 15.0);

    vec3 ivory = vec3(1.0, 0.975, 0.945);
    vec3 gold  = vec3(0.886, 0.714, 0.651);
    vec3 rose  = vec3(0.847, 0.616, 0.616);

    vec3 col = vKind < 0.5
      ? mix(ivory, gold, vKind * 2.0)
      : mix(gold, rose, (vKind - 0.5) * 2.0);

    float alpha = (core * 0.85 + halo * 0.48) * twinkle * (0.48 + vProx * 0.52);
    gl_FragColor = vec4(col, alpha);
  }
`;

const GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uProximity;
  varying vec2 vUv;

  void main() {
    vec2 d = vUv - 0.5;
    float dist = length(d) * 2.0;
    if (dist > 1.0) discard;
    float breathe = 0.88 + 0.12 * sin(uTime * 1.85);
    float falloff = exp(-dist * dist * 5.2);
    vec3 col = mix(vec3(0.886, 0.714, 0.651), vec3(1.0, 0.98, 0.95), exp(-dist * dist * 14.0));
    float alpha = falloff * breathe * (0.28 + uProximity * 0.34);
    gl_FragColor = vec4(col, alpha);
  }
`;

const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export function initSparkField(stage) {
  const element = document.querySelector('[data-gl-scene="spark-field"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;

  // Soft radiant central glow nestled right in the fingertip gap
  const glowGeo = new THREE.PlaneGeometry(0.46, 0.46);
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uProximity: { value: 0.75 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);
  scene.add(glowMesh);

  // ~48-52 warm blush-gold & ivory motes drifting and bending softly toward cursor
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const kinds = new Float32Array(PARTICLE_COUNT);
  const seeds = [];

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.pow(Math.random(), 0.75) * 0.24;
    const speed = 0.25 + Math.random() * 0.55;
    const ecc = 0.55 + Math.random() * 0.7;

    seeds.push({ angle, radius, speed, ecc, bias: Math.random() });
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = Math.sin(angle) * radius * ecc;
    positions[i * 3 + 2] = 0;

    sizes[i] = 5.0 + Math.random() * 14.0;
    phases[i] = Math.random();
    kinds[i] = Math.random();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: SPARK_VERT,
    fragmentShader: SPARK_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
      uProximity: { value: 0.75 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  scene.add(points);

  let gapProximity = 0.75;
  let targetProximity = 0.75;

  const stageHost = element.closest('.dispatches-stage');
  const figLeft = stageHost?.querySelector('.fig-left');

  const resolveAnchor = (hostRect) => {
    if (stageHost && figLeft && figLeft.naturalWidth > 0) {
      const sRect = stageHost.getBoundingClientRect();
      const fitted = computeFittedRect(sRect, figLeft);
      // Resting fingertip midpoint inside the stage (independent of GSAP scrub x offset)
      const tipStageX = sRect.left + fitted.x + FINGERTIP_ANCHORS.midX * fitted.width;
      const tipStageY = sRect.top + fitted.y + FINGERTIP_ANCHORS.midY * fitted.height;
      return {
        nx: (tipStageX - hostRect.left) / Math.max(hostRect.width, 1),
        ny: (tipStageY - hostRect.top) / Math.max(hostRect.height, 1),
      };
    }
    return { nx: SPARK_ANCHOR.centerX, ny: SPARK_ANCHOR.centerY };
  };

  const updateProjection = (w, h) => {
    const aspect = w / Math.max(h, 1);
    camera.left = -aspect;
    camera.right = aspect;
    camera.top = 1;
    camera.bottom = -1;
    camera.updateProjectionMatrix();

    const { nx, ny } = resolveAnchor(element.getBoundingClientRect());
    const anchorX = (nx * 2 - 1) * aspect;
    const anchorY = -(ny * 2 - 1);
    glowMesh.position.set(anchorX, anchorY, -0.1);
    mat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
  };

  if (figLeft && !figLeft.complete) {
    figLeft.addEventListener(
      'load',
      () => {
        const rect = element.getBoundingClientRect();
        updateProjection(rect.width, rect.height);
      },
      { once: true }
    );
  }

  element.setAttribute('data-gl-ready', 'true');

  const record = stage.add({
    id: 'spark-field',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateProjection(w, h);
    },
    update(time, pointer) {
      gapProximity += (targetProximity - gapProximity) * 0.08;
      const aspect = pointer.width / Math.max(pointer.height, 1);
      const { nx, ny } = resolveAnchor(pointer.rect);
      const ax = (nx * 2 - 1) * aspect;
      const ay = -(ny * 2 - 1);

      const mouseX = pointer.lx * aspect;
      const mouseY = pointer.ly;

      glowMesh.position.x = ax + (pointer.hovering ? (mouseX - ax) * 0.05 : 0);
      glowMesh.position.y = ay + (pointer.hovering ? (mouseY - ay) * 0.05 : 0);
      glowMat.uniforms.uTime.value = time;
      glowMat.uniforms.uProximity.value = gapProximity;

      mat.uniforms.uTime.value = time;
      mat.uniforms.uProximity.value = gapProximity;

      const posAttr = geo.attributes.position;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const s = seeds[i];
        const a = s.angle + time * s.speed * (i % 2 === 0 ? 1 : -0.8);
        const r = s.radius * (0.78 + 0.32 * Math.sin(time * 0.9 + s.bias * 10.0));
        let px = ax + Math.cos(a) * r * (1.2 + (1.0 - gapProximity) * 0.5);
        let py = ay + Math.sin(a) * r * s.ecc;

        // Bend gently toward nearby pointer cursor
        if (pointer.active) {
          const dx = mouseX - px;
          const dy = mouseY - py;
          const dist = Math.hypot(dx, dy);
          if (dist < 0.72 && dist > 0.001) {
            const pull = (1.0 - dist / 0.72) * 0.14 * (0.4 + s.bias * 0.6);
            px += (dx / dist) * pull;
            py += (dy / dist) * pull;
          }
        }

        posAttr.setXYZ(i, px, py, 0);
      }
      posAttr.needsUpdate = true;
    },
    dispose() {
      glowGeo.dispose();
      glowMat.dispose();
      geo.dispose();
      mat.dispose();
    },
  });

  if (!record) return null;

  return {
    setGapProximity(val) {
      targetProximity = Math.max(0, Math.min(1, val));
    },
    setAnchor(x, y) {
      if (typeof x === 'number') SPARK_ANCHOR.centerX = x;
      if (typeof y === 'number') SPARK_ANCHOR.centerY = y;
      const rect = element.getBoundingClientRect();
      updateProjection(rect.width, rect.height);
    },
    destroy() {
      stage.remove(record);
    },
  };
}
