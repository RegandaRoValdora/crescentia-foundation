import * as THREE from 'three';
import { computeFittedRect } from '../core/gl-stage.js';

/**
 * Measured fingertip coordinates inside `updates-fig-left.webp` and
 * `updates-fig-right.webp` (1400×788, normalized 0..1 top-left origin):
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
  centerX: 0.5,
  centerY: 0.5,
};

const PARTICLE_COUNT = 88;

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
    gl_PointSize = aSize * uPixelRatio * (0.92 + uProximity * 0.42);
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

    // Luminous pinpoint core + subtle star glint + soft airy halo
    float core = exp(-d * d * 28.0);
    float halo = pow(max(0.0, 1.0 - d * 2.0), 2.6);
    float glint = exp(-abs(c.x) * 28.0) * exp(-abs(c.y) * 5.2) +
                  exp(-abs(c.y) * 28.0) * exp(-abs(c.x) * 5.2);
    float twinkle = 0.52 + 0.48 * sin(uTime * 2.3 + vPhase * 17.0);

    vec3 ivory = vec3(1.0, 0.98, 0.95);
    vec3 gold  = vec3(0.906, 0.741, 0.663);
    vec3 rose  = vec3(0.867, 0.642, 0.642);

    vec3 col = vKind < 0.5
      ? mix(ivory, gold, vKind * 2.0)
      : mix(gold, rose, (vKind - 0.5) * 2.0);

    float intensity = core * 0.95 + halo * 0.46 + glint * 0.14 * step(0.68, fract(vPhase * 5.3));
    float alpha = intensity * twinkle * (0.46 + vProx * 0.54);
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

// Soft luminous dual-ring halo spark glowing gracefully between the fingertips
const GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uProximity;
  varying vec2 vUv;

  void main() {
    vec2 d = (vUv - 0.5) * 2.0;
    float dist = length(d);
    if (dist > 1.0) discard;

    float breathe = 0.90 + 0.10 * sin(uTime * 2.0);
    float angle = atan(d.y, d.x);

    // Inner incandescent core
    float core = exp(-dist * dist * 24.0);
    float aura = exp(-dist * dist * 5.4);

    // Subtle rotating 4-point star flare between fingertips
    float starAng = angle + uTime * 0.18;
    float rays = pow(abs(cos(starAng * 2.0)), 14.0) * exp(-dist * 3.8);

    // Dual delicate concentric halo rings
    float r1 = 0.28 + 0.025 * sin(uTime * 1.9);
    float ring1 = exp(-pow((dist - r1) * 28.0, 2.0)) * (0.7 + 0.3 * sin(angle * 2.0 - uTime * 1.4));

    float r2 = 0.49 + 0.03 * cos(uTime * 1.35);
    float ring2 = exp(-pow((dist - r2) * 32.0, 2.0)) * (0.45 + 0.55 * sin(angle * 3.0 + uTime * 0.9));

    vec3 ivory = vec3(1.0, 0.985, 0.96);
    vec3 gold  = vec3(0.910, 0.745, 0.665);
    vec3 rose  = vec3(0.865, 0.640, 0.640);

    vec3 col = mix(gold, ivory, clamp(core * 1.15 + rays * 0.7, 0.0, 1.0));
    col = mix(col, rose, smoothstep(0.24, 0.68, dist) * 0.45);

    float energy =
      core * 0.85 +
      aura * 0.34 +
      rays * 0.36 +
      ring1 * 0.42 +
      ring2 * 0.26;

    float alpha = energy * breathe * (0.34 + uProximity * 0.48);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

export function initSparkField(stage) {
  const element = document.querySelector('[data-gl-scene="spark-field"]');
  if (!element || !stage?.isSupported()) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;

  // Dual-ring luminous spark halo centered cleanly between the fingertips
  const glowGeo = new THREE.PlaneGeometry(0.92, 0.92);
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uProximity: { value: 0.78 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);
  glowMesh.renderOrder = 1;
  scene.add(glowMesh);

  // ~88 warm blush-gold, ivory & petal-rose particles drifting and bending toward pointer
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const kinds = new Float32Array(PARTICLE_COUNT);
  const seeds = [];

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const isOuter = i >= 54;
    const angle = Math.random() * Math.PI * 2;
    const radius = isOuter
      ? 0.22 + Math.random() * 0.38
      : Math.pow(Math.random(), 0.78) * 0.28;
    const speed = isOuter
      ? 0.14 + Math.random() * 0.28
      : 0.28 + Math.random() * 0.58;
    const ecc = 0.58 + Math.random() * 0.65;

    seeds.push({
      angle,
      radius,
      speed,
      ecc,
      bias: Math.random(),
      driftY: (Math.random() - 0.5) * (isOuter ? 0.18 : 0.08),
      isOuter,
    });
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = Math.sin(angle) * radius * ecc;
    positions[i * 3 + 2] = 0;

    sizes[i] = isOuter ? 4.0 + Math.random() * 9.5 : 6.0 + Math.random() * 14.5;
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
      uProximity: { value: 0.78 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 2;
  scene.add(points);

  let gapProximity = 0.78;
  let targetProximity = 0.78;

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

      // Halo glow subtly leans toward cursor while anchored cleanly at fingertips
      glowMesh.position.x = ax + (pointer.active ? (mouseX - ax) * 0.045 : 0);
      glowMesh.position.y = ay + (pointer.active ? (mouseY - ay) * 0.045 : 0);
      const glowScale = 0.88 + gapProximity * 0.24;
      glowMesh.scale.setScalar(glowScale);

      glowMat.uniforms.uTime.value = time;
      glowMat.uniforms.uProximity.value = gapProximity;

      mat.uniforms.uTime.value = time;
      mat.uniforms.uProximity.value = gapProximity;

      const posAttr = geo.attributes.position;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const s = seeds[i];
        const dir = i % 2 === 0 ? 1 : -0.82;
        const a = s.angle + time * s.speed * dir;
        const radialBreath = 0.8 + 0.28 * Math.sin(time * (s.isOuter ? 0.65 : 1.05) + s.bias * 11.0);
        const spread = s.isOuter ? 1.18 + (1.0 - gapProximity) * 0.45 : 1.0 + (1.0 - gapProximity) * 0.35;

        let px = ax + Math.cos(a) * s.radius * radialBreath * spread;
        let py = ay + Math.sin(a) * s.radius * radialBreath * s.ecc + Math.sin(time * 0.55 + s.bias * 9.0) * s.driftY;

        // Magnetic bend toward nearby pointer cursor
        if (pointer.active) {
          const dx = mouseX - px;
          const dy = mouseY - py;
          const dist = Math.hypot(dx, dy);
          if (dist < 1.15 && dist > 0.002) {
            const falloff = Math.pow(1.0 - dist / 1.15, 1.5);
            const pull = falloff * (s.isOuter ? 0.26 : 0.16) * (0.45 + s.bias * 0.55);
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
