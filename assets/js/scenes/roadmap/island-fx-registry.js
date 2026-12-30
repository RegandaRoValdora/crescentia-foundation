import * as THREE from 'three';

const _tempVec = new THREE.Vector3();

function readMouse(mouseLocal) {
  if (!mouseLocal) return { x: 0, y: 0 };
  const x = typeof mouseLocal.x === 'number' ? mouseLocal.x : (mouseLocal.lx || 0);
  const y = typeof mouseLocal.y === 'number' ? mouseLocal.y : (mouseLocal.ly || 0);
  return { x, y };
}

/**
 * Shared soft circular radial glow sprite texture (`alpha=0` at edges).
 * Guarantees zero square point artifacts across every roadmap particle layer.
 */
export function createGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 252, 248, 1.0)');
  grad.addColorStop(0.24, 'rgba(250, 228, 218, 0.86)');
  grad.addColorStop(0.55, 'rgba(226, 182, 166, 0.34)');
  grad.addColorStop(0.84, 'rgba(216, 157, 157, 0.08)');
  grad.addColorStop(1.0, 'rgba(216, 157, 157, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 2-pass True 3D Z-Occlusion island layer builder:
 * - Pass 1 (`softMesh`, `renderOrder: 1`, `depthWrite: false`): clean sRGB artwork
 * - Pass 2 (`depthMask`, `renderOrder: 2`, `alphaTest: 0.65`, `colorWrite: false`, `depthWrite: true`):
 *   writes opaque island silhouette pixels to the depth buffer so `renderOrder: 3`
 *   3D rings & halos naturally pass BEHIND solid alabaster and IN FRONT of it!
 */
export function createIslandLayers(texture, w, h) {
  const group = new THREE.Group();
  group.name = 'rm-island-layer-group';

  const geo = new THREE.PlaneGeometry(Math.max(w, 1), Math.max(h, 1));

  const softMat = new THREE.MeshBasicMaterial({
    map: texture || null,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });
  const softMesh = new THREE.Mesh(geo, softMat);
  softMesh.renderOrder = 1;
  softMesh.position.z = 0;
  group.add(softMesh);

  const maskMat = new THREE.MeshBasicMaterial({
    map: texture || null,
    alphaTest: 0.65,
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    transparent: false,
  });
  const depthMask = new THREE.Mesh(geo, maskMat);
  depthMask.renderOrder = 2;
  depthMask.position.z = 0;
  group.add(depthMask);

  return {
    group,
    softMesh,
    depthMask,
    setDim(alpha) {
      const a = Math.max(0, Math.min(1, Number(alpha)));
      softMat.opacity = a;
    },
    setSize(newW, newH) {
      const nextGeo = new THREE.PlaneGeometry(Math.max(newW, 1), Math.max(newH, 1));
      const oldGeo = softMesh.geometry;
      softMesh.geometry = nextGeo;
      depthMask.geometry = nextGeo;
      oldGeo.dispose();
    },
    dispose() {
      softMesh.geometry.dispose();
      softMat.dispose();
      maskMat.dispose();
    },
  };
}

// ── Shared Shader Helpers ──

const SURVEY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SURVEY_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uHover;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - vec2(0.5)) * 2.0;
    float r = length(vec2(p.x * 0.92, p.y * 1.12));
    if (r > 0.98) discard;

    // Gentle organic topographic contour warp
    float warp = 0.08 * sin(p.x * 4.2 + uTime * 0.45) * cos(p.y * 3.8 - uTime * 0.35)
               + 0.04 * sin((p.x + p.y) * 5.0 + uTime * 0.3);
    float d = r + warp;

    // Iso-contour hairlines (analytic AA, zero derivative-extension dependency)
    float freq = 10.0;
    float wave = abs(fract(d * freq - 0.5) - 0.5);
    float iso = 1.0 - smoothstep(0.0, 0.14, wave);

    float fadeOuter = 1.0 - smoothstep(0.45, 0.96, r);
    float fadeCenter = smoothstep(0.10, 0.32, r);
    float pulse = 0.85 + 0.15 * sin(r * 9.0 - uTime * 1.1);

    vec3 col = mix(vec3(0.847, 0.616, 0.616), vec3(0.886, 0.714, 0.651), smoothstep(0.1, 0.85, r));
    float alpha = iso * fadeOuter * fadeCenter * pulse * (0.28 + uHover * 0.34);
    if (alpha < 0.005) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

const COLLECTOR_SWEEP_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uHover;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - vec2(0.5)) * 2.0;
    float r = length(p);
    float ring = exp(-pow((r - 0.76) / 0.045, 2.0));
    float innerRing = exp(-pow((r - 0.62) / 0.015, 2.0));

    float angle = atan(p.y, p.x);
    float sweepPos = mod(uTime * (0.95 + uHover * 0.75), 6.2831853) - 3.1415926;
    float diff = mod(sweepPos - angle + 6.2831853, 6.2831853);
    float arcTrail = exp(-diff * 1.85) * step(diff, 3.6);
    float arcHead = exp(-pow(diff / 0.16, 2.0));

    vec3 colGold = vec3(0.886, 0.714, 0.651);
    vec3 colIvory = vec3(1.0, 0.972, 0.945);
    vec3 col = mix(colGold, colIvory, clamp(arcHead * 0.85, 0.0, 1.0));

    float baseTrack = (ring * 0.14 + innerRing * 0.12);
    float sweepAlpha = ring * (arcTrail * 0.44 + arcHead * 0.62);
    float alpha = (baseTrack + sweepAlpha) * (0.78 + uHover * 0.38);
    if (alpha < 0.005) discard;

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
  }
`;

const SHIMMER_BAND_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uHover;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv - vec2(0.5);
    float mask = exp(-dot(p * vec2(2.3, 3.4), p * vec2(2.3, 3.4)) * 2.1);
    float diag = vUv.x * 0.82 + vUv.y * 0.58;
    float sweepPhase = fract(uTime * (0.24 + uHover * 0.16)) * 2.2 - 0.55;
    float band = exp(-pow((diag - sweepPhase) / 0.095, 2.0));
    float band2 = exp(-pow((diag - sweepPhase + 0.14) / 0.055, 2.0)) * 0.38;

    vec3 col = mix(uColorA, uColorB, smoothstep(0.15, 0.85, vUv.x));
    float alpha = mask * (band * 0.42 + band2 * 0.25) * (0.72 + uHover * 0.55);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

function disposeObjectTree(root) {
  root.traverse((obj) => {
    if (obj.geometry && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && typeof m.dispose === 'function') m.dispose();
      }
    }
  });
}

function makeGlowPoints(positions, glowTex, opts = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (opts.colors) {
    geo.setAttribute('color', new THREE.BufferAttribute(opts.colors, 3));
  }
  const mat = new THREE.PointsMaterial({
    map: glowTex,
    color: opts.colors ? 0xffffff : (opts.color ?? 0xfff4ea),
    vertexColors: Boolean(opts.colors),
    size: opts.size ?? 3.5,
    sizeAttenuation: false,
    transparent: true,
    opacity: opts.opacity ?? 0.55,
    depthWrite: false,
    blending: opts.blending ?? THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.renderOrder = 3;
  return { pts, geo, mat };
}

function makeRing(radius, tube, color, opacity = 0.65, opts = {}) {
  const geo = new THREE.TorusGeometry(radius, tube, opts.radialSegs ?? 12, opts.tubularSegs ?? 96);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: opts.blending ?? THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}

/**
 * Attaches a bespoke, quiet-luxury 3D WebGL effect (`renderOrder: 3`) to
 * each of the 15 roadmap floating islands (`1..15`).
 *
 * All effects respect the 2-pass Z-occlusion depth mask written at `renderOrder: 2`,
 * and ALL particle effects share the circular radial `glowTex` (`sizeAttenuation: false`).
 *
 * @param {number|string} id
 * @param {THREE.Group} group
 * @param {number} w
 * @param {number} h
 * @param {THREE.Texture} glowTex
 * @returns {{ update(t: number, mouseLocal?: any, hoverAmount?: number, scrollProgress?: number): void, dispose(): void }}
 */
export function attachIslandFX(id, group, w, h, glowTex) {
  const stepId = Math.max(1, Math.min(15, Number(id) || 1));
  const ownGlow = !glowTex;
  const tex = glowTex || createGlowTexture();

  const fxRoot = new THREE.Group();
  fxRoot.name = `rm-fx-${String(stepId).padStart(2, '0')}`;
  fxRoot.renderOrder = 3;
  group.add(fxRoot);

  const s = Math.max(40, Math.min(w, h));
  let updateFn = () => {};

  switch (stepId) {
    // ── 01 Official Hub: dawn rim halo + 10 rising dome dust motes ──
    case 1: {
      const haloMat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xf6dcd0,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(0, h * 0.08, -s * 0.08);
      halo.scale.set(s * 0.96, s * 0.72, 1);
      halo.renderOrder = 0; // soft dawn halo glowing delicately behind pavilion
      fxRoot.add(halo);

      const count = 10;
      const arr = new Float32Array(count * 3);
      const seeds = Array.from({ length: count }, (_, i) => ({
        x: (Math.sin(i * 12.9898) * 0.5) * w * 0.42,
        phase: (i / count) + (i * 0.13) % 1,
        speed: 0.09 + (i % 3) * 0.025,
        sway: s * (0.018 + (i % 4) * 0.008),
        z: s * 0.08 + (i % 2) * s * 0.04,
      }));
      const { pts, geo, mat } = makeGlowPoints(arr, tex, { color: 0xfff5eb, size: 3.4, opacity: 0.52 });
      fxRoot.add(pts);

      updateFn = (t, _m, hover = 0) => {
        haloMat.opacity = 0.28 + hover * 0.20 + Math.sin(t * 1.1) * 0.05;
        halo.scale.set(s * (0.94 + hover * 0.08), s * (0.70 + hover * 0.06), 1);
        const attr = geo.attributes.position;
        for (let i = 0; i < count; i++) {
          const sd = seeds[i];
          const p = (sd.phase + t * sd.speed * (1 + hover * 0.5)) % 1;
          const x = sd.x + Math.sin(t * 0.9 + i * 1.7) * sd.sway;
          const y = h * 0.04 + p * h * 0.36;
          attr.setXYZ(i, x, y, sd.z);
        }
        attr.needsUpdate = true;
        mat.opacity = 0.44 + hover * 0.30;
      };
      break;
    }

    // ── 02 Public Channels: 3 expanding concentric blush-gold radar rings (1.8x hover speed) ──
    case 2: {
      const rings = [];
      let accumPhase = 0;
      let lastT = null;
      const basePivot = new THREE.Group();
      basePivot.position.set(0, -h * 0.04, 0);
      basePivot.rotation.x = Math.PI * 0.36;
      fxRoot.add(basePivot);

      for (let i = 0; i < 3; i++) {
        const ring = makeRing(s * 0.24, Math.max(0.75, s * 0.008), 0xe2b6a6, 0.55);
        basePivot.add(ring);
        rings.push({ mesh: ring, offset: i / 3 });
      }

      updateFn = (t, _m, hover = 0) => {
        const dt = lastT === null ? 0.016 : Math.min(Math.max(t - lastT, 0), 0.08);
        lastT = t;
        accumPhase += dt * (0.28 * (1 + hover * 0.8)); // exactly 1.8x at hover=1

        for (let i = 0; i < 3; i++) {
          const r = rings[i];
          const p = (accumPhase + r.offset) % 1;
          const scale = 0.85 + p * 1.65;
          r.mesh.scale.setScalar(scale);
          r.mesh.material.opacity = Math.sin(p * Math.PI) * (0.42 + hover * 0.26);
        }
      };
      break;
    }

    // ── 03 Ana Data Core: subtle coral-to-plum crystal shimmer + 28 entropy-to-order micro dots ──
    case 3: {
      const shimmerMat = new THREE.ShaderMaterial({
        vertexShader: SURVEY_VERT,
        fragmentShader: SHIMMER_BAND_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uHover: { value: 0 },
          uColorA: { value: new THREE.Color(0xf27b6e) },
          uColorB: { value: new THREE.Color(0x7d3c68) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const shimmer = new THREE.Mesh(new THREE.PlaneGeometry(s * 0.52, s * 0.52), shimmerMat);
      shimmer.position.set(0, h * 0.08, s * 0.06);
      shimmer.renderOrder = 3;
      fxRoot.add(shimmer);

      const count = 28;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const cCoral = new THREE.Color(0xf27b6e);
      const cPlum = new THREE.Color(0x7d3c68);
      const colTmp = new THREE.Color();

      const particles = [];
      const cols = 4;
      const rows = 7;
      for (let i = 0; i < count; i++) {
        const seedA = Math.sin(i * 45.12) * 0.5;
        const seedB = Math.cos(i * 29.73) * 0.5;
        const sx = -w * 0.28 + seedA * w * 0.16;
        const sy = seedB * h * 0.34;
        const sz = s * 0.06 + (i % 3) * s * 0.03;

        const c = i % cols;
        const r = Math.floor(i / cols);
        const gx = w * 0.16 + (c - (cols - 1) * 0.5) * (s * 0.065);
        const gy = (r - (rows - 1) * 0.5) * (s * 0.052);
        const gz = s * 0.08;

        particles.push({ sx, sy, sz, gx, gy, gz, phase: (i / count) });
      }
      const { pts, geo, mat } = makeGlowPoints(positions, tex, {
        colors,
        size: 3.4,
        opacity: 0.62,
        blending: THREE.NormalBlending,
      });
      fxRoot.add(pts);

      updateFn = (t, _m, hover = 0) => {
        shimmerMat.uniforms.uTime.value = t;
        shimmerMat.uniforms.uHover.value = hover;
        const posAttr = geo.attributes.position;
        const colAttr = geo.attributes.color;

        for (let i = 0; i < count; i++) {
          const p = particles[i];
          const u = (p.phase + t * (0.14 + hover * 0.12)) % 1;
          const ease = u * u * (3 - 2 * u);
          const snap = Math.min(1, ease + hover * 0.24);
          const curl = Math.sin(t * 1.4 + i) * s * 0.025 * (1 - snap);

          posAttr.setXYZ(
            i,
            p.sx + (p.gx - p.sx) * snap + curl,
            p.sy + (p.gy - p.sy) * snap + Math.cos(t * 1.2 + i) * s * 0.018 * (1 - snap),
            p.sz + (p.gz - p.sz) * snap
          );

          colTmp.copy(cCoral).lerp(cPlum, snap);
          colAttr.setXYZ(i, colTmp.r, colTmp.g, colTmp.b);
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        mat.opacity = 0.50 + hover * 0.30;
      };
      break;
    }

    // ── 04 Audit & Attestation: stepped-snap Octahedron EdgesGeometry wireframe (45° snaps) ──
    case 4: {
      const octBase = new THREE.OctahedronGeometry(s * 0.19, 0);
      const octEdges = new THREE.EdgesGeometry(octBase);
      octBase.dispose();
      const octMat = new THREE.LineBasicMaterial({
        color: 0xd89d9d,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
      const oct = new THREE.LineSegments(octEdges, octMat);
      oct.position.set(0, h * 0.16, s * 0.10);
      oct.renderOrder = 3;
      fxRoot.add(oct);

      // Subtle inner tick halo
      const innerRing = makeRing(s * 0.23, Math.max(0.6, s * 0.005), 0xe2b6a6, 0.36);
      innerRing.position.copy(oct.position);
      innerRing.rotation.x = Math.PI * 0.42;
      fxRoot.add(innerRing);

      updateFn = (t, _m, hover = 0) => {
        const period = 1.65;
        const rawStep = t / period;
        const whole = Math.floor(rawStep);
        const frac = rawStep - whole;
        // Crisp 45-degree mechanical snap with smooth cubic settle
        const eased = Math.min(1, frac / 0.28);
        const snapFrac = eased * eased * (3 - 2 * eased);
        const angle = (whole + snapFrac) * (Math.PI / 4);

        oct.rotation.y = angle;
        oct.rotation.x = Math.PI * 0.10 + Math.sin(t * 0.65) * 0.06;
        oct.position.y = h * 0.16 + Math.sin(t * 1.1) * s * 0.018;
        octMat.opacity = 0.46 + hover * 0.38;

        innerRing.rotation.z = -angle * 0.5;
        innerRing.scale.setScalar(1 + hover * 0.12);
        innerRing.material.opacity = 0.26 + hover * 0.28;
      };
      break;
    }

    // ── 05 Market Readiness (CURRENT): warm beacon halo + 2 radar rings + rising gold motes ──
    case 5: {
      const beaconMat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xf4cfb8,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beacon = new THREE.Sprite(beaconMat);
      beacon.position.set(0, h * 0.06, -s * 0.08);
      beacon.scale.set(s * 1.16, s * 0.88, 1);
      beacon.renderOrder = 0;
      fxRoot.add(beacon);

      const radarPivot = new THREE.Group();
      radarPivot.position.set(0, -h * 0.02, 0);
      radarPivot.rotation.x = Math.PI * 0.37;
      fxRoot.add(radarPivot);

      const radarRings = [
        { mesh: makeRing(s * 0.26, Math.max(0.85, s * 0.009), 0xe2b6a6, 0.58), offset: 0.0 },
        { mesh: makeRing(s * 0.26, Math.max(0.75, s * 0.007), 0xf6dcd0, 0.52), offset: 0.5 },
      ];
      radarRings.forEach((r) => radarPivot.add(r.mesh));

      const count = 16;
      const arr = new Float32Array(count * 3);
      const motes = Array.from({ length: count }, (_, i) => ({
        x: Math.sin(i * 19.37) * w * 0.30,
        phase: (i / count + (i * 0.17) % 1) % 1,
        speed: 0.11 + (i % 4) * 0.02,
        z: s * 0.06 + (i % 3) * s * 0.03,
      }));
      const { pts, geo, mat } = makeGlowPoints(arr, tex, { color: 0xffe9cf, size: 3.8, opacity: 0.62 });
      fxRoot.add(pts);

      updateFn = (t, _m, hover = 0) => {
        const pulse = 0.88 + 0.12 * Math.sin(t * 1.8);
        beaconMat.opacity = (0.38 + hover * 0.24) * pulse;
        beacon.scale.set(s * (1.14 + hover * 0.10) * pulse, s * (0.86 + hover * 0.08) * pulse, 1);

        for (const r of radarRings) {
          const p = (t * (0.28 + hover * 0.16) + r.offset) % 1;
          r.mesh.scale.setScalar(0.82 + p * 1.72);
          r.mesh.material.opacity = Math.sin(p * Math.PI) * (0.48 + hover * 0.28);
        }

        const attr = geo.attributes.position;
        for (let i = 0; i < count; i++) {
          const m = motes[i];
          const p = (m.phase + t * m.speed * (1 + hover * 0.4)) % 1;
          attr.setXYZ(
            i,
            m.x + Math.sin(t * 1.0 + i) * s * 0.024,
            -h * 0.04 + p * h * 0.44,
            m.z
          );
        }
        attr.needsUpdate = true;
        mat.opacity = 0.54 + hover * 0.28;
      };
      break;
    }

    // ── 06 Site Feasibility: GLSL curved survey contour iso-lines subtly tilting under base ──
    case 6: {
      const mat = new THREE.ShaderMaterial({
        vertexShader: SURVEY_VERT,
        fragmentShader: SURVEY_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uHover: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s * 0.96, s * 0.62), mat);
      mesh.position.set(0, -h * 0.16, -s * 0.02);
      mesh.rotation.x = Math.PI * 0.28;
      mesh.renderOrder = 3;
      fxRoot.add(mesh);

      updateFn = (t, mouseLocal, hover = 0) => {
        const m = readMouse(mouseLocal);
        mat.uniforms.uTime.value = t;
        mat.uniforms.uHover.value = hover;
        mesh.rotation.x = Math.PI * 0.28 + m.y * 0.10;
        mesh.rotation.y = m.x * 0.14;
      };
      break;
    }

    // ── 07 Blueprint & Design: 2 tilted translucent CAD wireframe panels with hover parallax ──
    case 7: {
      const makeCadPanel = (pw, ph, color) => {
        const g = new THREE.Group();
        const fill = new THREE.Mesh(
          new THREE.PlaneGeometry(pw, ph),
          new THREE.MeshBasicMaterial({
            color: 0xf4e6e6,
            transparent: true,
            opacity: 0.14,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        fill.renderOrder = 3;
        g.add(fill);

        const pGeo = new THREE.PlaneGeometry(pw, ph);
        const edges = new THREE.EdgesGeometry(pGeo);
        pGeo.dispose();
        const frame = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.56, depthWrite: false })
        );
        frame.renderOrder = 3;
        g.add(frame);

        // Delicate architectural crosshair lines inside panel
        const crossPts = [
          new THREE.Vector3(-pw * 0.42, 0, 0), new THREE.Vector3(pw * 0.42, 0, 0),
          new THREE.Vector3(0, -ph * 0.42, 0), new THREE.Vector3(0, ph * 0.42, 0),
        ];
        const crossGeo = new THREE.BufferGeometry().setFromPoints(crossPts);
        const cross = new THREE.LineSegments(
          crossGeo,
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false })
        );
        cross.renderOrder = 3;
        g.add(cross);
        return { group: g, fill, frame };
      };

      const pA = makeCadPanel(s * 0.44, s * 0.30, 0xd89d9d);
      pA.group.position.set(-s * 0.22, h * 0.10, s * 0.08);
      pA.group.rotation.set(-0.18, 0.28, -0.06);
      fxRoot.add(pA.group);

      const pB = makeCadPanel(s * 0.38, s * 0.26, 0xc99c8c);
      pB.group.position.set(s * 0.20, -h * 0.02, s * 0.14);
      pB.group.rotation.set(0.14, -0.26, 0.05);
      fxRoot.add(pB.group);

      updateFn = (t, mouseLocal, hover = 0) => {
        const m = readMouse(mouseLocal);
        const drift = Math.sin(t * 0.85) * s * 0.014;
        const spread = 1 + hover * 0.28;

        pA.group.position.x = -s * 0.22 * spread + m.x * s * 0.04;
        pA.group.position.y = h * 0.10 + drift + m.y * s * 0.03;
        pA.frame.material.opacity = 0.42 + hover * 0.38;
        pA.fill.material.opacity = 0.10 + hover * 0.14;

        pB.group.position.x = s * 0.20 * spread - m.x * s * 0.05;
        pB.group.position.y = -h * 0.02 - drift - m.y * s * 0.03;
        pB.frame.material.opacity = 0.38 + hover * 0.38;
        pB.fill.material.opacity = 0.09 + hover * 0.14;
      };
      break;
    }

    // ── 08 Solar Pilot: angled champagne-gold specular sweep across solar array + pulse dot ──
    case 8: {
      const mat = new THREE.ShaderMaterial({
        vertexShader: SURVEY_VERT,
        fragmentShader: SHIMMER_BAND_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uHover: { value: 0 },
          uColorA: { value: new THREE.Color(0xeed4b5) },
          uColorB: { value: new THREE.Color(0xfff6e8) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sweep = new THREE.Mesh(new THREE.PlaneGeometry(s * 0.68, s * 0.40), mat);
      sweep.position.set(0, h * 0.04, s * 0.07);
      sweep.rotation.z = -0.18;
      sweep.renderOrder = 3;
      fxRoot.add(sweep);

      const dotMat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xffe4bc,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const dot = new THREE.Sprite(dotMat);
      dot.position.set(s * 0.16, h * 0.09, s * 0.12);
      dot.scale.set(s * 0.14, s * 0.14, 1);
      dot.renderOrder = 4;
      fxRoot.add(dot);

      updateFn = (t, _m, hover = 0) => {
        mat.uniforms.uTime.value = t;
        mat.uniforms.uHover.value = hover;
        const pulse = 0.65 + 0.35 * Math.sin(t * 2.6);
        dotMat.opacity = (0.48 + hover * 0.35) * pulse;
        dot.scale.setScalar(s * (0.12 + 0.04 * pulse + hover * 0.04));
      };
      break;
    }

    // ── 09 Hydroponic Pilot: 40 gravity-driven waterfall micro-droplets fading into base mist ──
    case 9: {
      const count = 40;
      const arr = new Float32Array(count * 3);
      const drops = Array.from({ length: count }, (_, i) => ({
        xOffset: (Math.sin(i * 31.7) * 0.5) * s * 0.24,
        phase: (i / count + (i * 0.09) % 1) % 1,
        speed: 0.36 + (i % 5) * 0.06,
        z: s * 0.06 + (i % 2) * s * 0.03,
      }));
      const { pts, geo, mat } = makeGlowPoints(arr, tex, {
        color: 0xeef5fa,
        size: 3.1,
        opacity: 0.56,
        blending: THREE.NormalBlending,
      });
      fxRoot.add(pts);

      const mistMat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xf4eeea,
        transparent: true,
        opacity: 0.30,
        depthWrite: false,
      });
      const mist = new THREE.Sprite(mistMat);
      mist.position.set(0, -h * 0.36, s * 0.05);
      mist.scale.set(s * 0.54, s * 0.20, 1);
      mist.renderOrder = 3;
      fxRoot.add(mist);

      updateFn = (t, _m, hover = 0) => {
        const attr = geo.attributes.position;
        for (let i = 0; i < count; i++) {
          const d = drops[i];
          const p = (d.phase + t * d.speed * (1 + hover * 0.35)) % 1;
          // Gravity acceleration (p^2) from island rim down into mist
          const y = -h * 0.06 - p * p * h * 0.36;
          const driftX = d.xOffset * (1 + p * 0.24) + Math.sin(t * 1.4 + i) * s * 0.008;
          attr.setXYZ(i, driftX, y, d.z);
        }
        attr.needsUpdate = true;
        mat.opacity = 0.44 + hover * 0.26;
        mistMat.opacity = 0.24 + hover * 0.14 + Math.sin(t * 0.9) * 0.04;
      };
      break;
    }

    // ── 10 Solar Expansion: 360° rotating radial collector light sweep ring ──
    case 10: {
      const mat = new THREE.ShaderMaterial({
        vertexShader: SURVEY_VERT,
        fragmentShader: COLLECTOR_SWEEP_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uHover: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const sweepDisc = new THREE.Mesh(new THREE.PlaneGeometry(s * 1.06, s * 1.06), mat);
      sweepDisc.position.set(0, -h * 0.02, 0);
      sweepDisc.rotation.x = Math.PI * 0.32;
      sweepDisc.renderOrder = 3;
      fxRoot.add(sweepDisc);

      updateFn = (t, _m, hover = 0) => {
        mat.uniforms.uTime.value = t;
        mat.uniforms.uHover.value = hover;
      };
      break;
    }

    // ── 11 Multi-Site Rollout: 4 Bezier arc light packets shuttling between the 4 islets ──
    case 11: {
      const nodes = [
        new THREE.Vector3(-s * 0.30, -h * 0.02, s * 0.06),
        new THREE.Vector3(-s * 0.08, h * 0.14, s * 0.09),
        new THREE.Vector3(s * 0.18, h * 0.10, s * 0.07),
        new THREE.Vector3(s * 0.28, -h * 0.08, s * 0.05),
      ];
      const arcCurves = [];
      const packetSprites = [];
      const arcMat = new THREE.LineBasicMaterial({
        color: 0xe2b6a6,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });

      for (let i = 0; i < 4; i++) {
        const a = nodes[i];
        const b = nodes[(i + 1) % 4];
        const mid = a.clone().lerp(b, 0.5);
        mid.y += s * (i % 2 === 0 ? 0.16 : 0.11);
        mid.z += s * 0.08;
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        arcCurves.push(curve);

        const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(28));
        const line = new THREE.Line(lineGeo, arcMat);
        line.renderOrder = 3;
        fxRoot.add(line);

        const pMat = new THREE.SpriteMaterial({
          map: tex,
          color: 0xfff3e5,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const sprite = new THREE.Sprite(pMat);
        sprite.scale.set(s * 0.11, s * 0.11, 1);
        sprite.renderOrder = 4;
        fxRoot.add(sprite);
        packetSprites.push(sprite);
      }

      updateFn = (t, _m, hover = 0) => {
        arcMat.opacity = 0.26 + hover * 0.32;
        for (let i = 0; i < 4; i++) {
          const u = (t * (0.34 + hover * 0.22) + i * 0.25) % 1;
          arcCurves[i].getPoint(u, _tempVec);
          packetSprites[i].position.copy(_tempVec);
          packetSprites[i].material.opacity = Math.sin(u * Math.PI) * (0.72 + hover * 0.26);
        }
      };
      break;
    }

    // ── 12 Asset Stabilization: 2 crossed-axis true Z-occluded gimbal TorusGeometry rings ──
    case 12: {
      const gimbalA = makeRing(s * 0.44, Math.max(1.0, s * 0.0085), 0xe2b6a6, 0.62);
      const gimbalB = makeRing(s * 0.38, Math.max(0.85, s * 0.007), 0xd89d9d, 0.54);
      gimbalA.position.set(0, h * 0.02, 0);
      gimbalB.position.set(0, h * 0.02, 0);
      gimbalA.rotation.set(Math.PI * 0.36, 0.22, 0);
      gimbalB.rotation.set(-Math.PI * 0.34, -0.32, Math.PI * 0.28);
      fxRoot.add(gimbalA, gimbalB);

      updateFn = (t, mouseLocal, hover = 0) => {
        const m = readMouse(mouseLocal);
        gimbalA.rotation.y = 0.22 + t * 0.24 + m.x * 0.18;
        gimbalA.rotation.x = Math.PI * 0.36 + Math.sin(t * 0.45) * 0.08 + m.y * 0.12;
        gimbalB.rotation.z = Math.PI * 0.28 - t * 0.19;
        gimbalB.rotation.x = -Math.PI * 0.34 + Math.cos(t * 0.38) * 0.09;
        gimbalA.material.opacity = 0.50 + hover * 0.34;
        gimbalB.material.opacity = 0.42 + hover * 0.32;
      };
      break;
    }

    // ── 13 Fund Governance: octagonal hairline projection frame locking symmetry on hover ──
    case 13: {
      const sides = 8;
      const makeOctagon = (radius, opacity) => {
        const pts = [];
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
          pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
          color: 0xd89d9d,
          transparent: true,
          opacity,
          depthWrite: false,
        });
        const loop = new THREE.LineLoop(geo, mat);
        loop.renderOrder = 3;
        return loop;
      };

      const outerOct = makeOctagon(s * 0.46, 0.46);
      const innerOct = makeOctagon(s * 0.39, 0.30);
      outerOct.position.set(0, h * 0.02, 0);
      innerOct.position.set(0, h * 0.02, s * 0.04);
      fxRoot.add(outerOct, innerOct);

      updateFn = (t, _m, hover = 0) => {
        // Relaxes gently when idle; locks into crisp upright bilateral symmetry on hover
        const lock = 1 - Math.min(1, hover);
        outerOct.rotation.z = Math.sin(t * 0.38) * 0.14 * lock;
        innerOct.rotation.z = (Math.PI / 8 - Math.sin(t * 0.38) * 0.18) * lock;
        const breathe = 1 + Math.sin(t * 0.9) * 0.025 * lock;
        outerOct.scale.setScalar(breathe + hover * 0.04);
        innerOct.scale.setScalar(1 - hover * 0.02);
        outerOct.material.opacity = 0.36 + hover * 0.48;
        innerOct.material.opacity = 0.22 + hover * 0.42;
      };
      break;
    }

    // ── 14 Hedge Fund Launch: 3 true Z-occluded tilted astrolabe rings gyro-tracking pointer ──
    case 14: {
      const gyroRoot = new THREE.Group();
      gyroRoot.position.set(0, h * 0.04, 0);
      fxRoot.add(gyroRoot);

      const r1 = makeRing(s * 0.48, Math.max(1.0, s * 0.0085), 0xe2b6a6, 0.60);
      const r2 = makeRing(s * 0.40, Math.max(0.85, s * 0.007), 0xd89d9d, 0.50);
      const r3 = makeRing(s * 0.31, Math.max(0.75, s * 0.006), 0xf4dfd4, 0.46);
      r1.rotation.set(Math.PI * 0.35, 0.15, 0);
      r2.rotation.set(-Math.PI * 0.28, -0.35, Math.PI * 0.2);
      r3.rotation.set(Math.PI * 0.46, 0.22, -Math.PI * 0.15);
      gyroRoot.add(r1, r2, r3);

      let curX = 0;
      let curY = 0;

      updateFn = (t, mouseLocal, hover = 0) => {
        const m = readMouse(mouseLocal);
        curX += (m.x - curX) * 0.08;
        curY += (m.y - curY) * 0.08;

        gyroRoot.rotation.y = curX * 0.36;
        gyroRoot.rotation.x = -curY * 0.26;

        r1.rotation.z = t * 0.16;
        r2.rotation.z = -t * 0.22;
        r3.rotation.y = 0.22 + t * 0.28;

        r1.material.opacity = 0.48 + hover * 0.34;
        r2.material.opacity = 0.40 + hover * 0.34;
        r3.material.opacity = 0.36 + hover * 0.32;
      };
      break;
    }

    // ── 15 Circular Economy (END-STATE): grand loop ring + 80 particles + twin waterfalls ──
    case 15: {
      const grandHaloMat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xf4d8ca,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const grandHalo = new THREE.Sprite(grandHaloMat);
      grandHalo.position.set(0, h * 0.04, -s * 0.12);
      grandHalo.scale.set(s * 1.18, s * 0.96, 1);
      grandHalo.renderOrder = 0;
      fxRoot.add(grandHalo);

      const loopPivot = new THREE.Group();
      loopPivot.position.set(0, h * 0.01, 0);
      loopPivot.rotation.set(Math.PI * 0.35, 0, -0.06);
      fxRoot.add(loopPivot);

      const loopR = s * 0.49;
      const grandRing = makeRing(loopR, Math.max(1.2, s * 0.009), 0xe2b6a6, 0.72);
      const secondaryRing = makeRing(loopR * 1.12, Math.max(0.7, s * 0.0045), 0xd89d9d, 0.38);
      loopPivot.add(grandRing, secondaryRing);

      // 80 circulating loop particles along the closed orbit
      const orbitCount = 80;
      const orbitArr = new Float32Array(orbitCount * 3);
      const orbitSeeds = Array.from({ length: orbitCount }, (_, i) => ({
        angle: (i / orbitCount) * Math.PI * 2,
        radialOffset: ((i % 5) - 2) * s * 0.016,
        zOffset: Math.sin(i * 1.7) * s * 0.025,
        speed: 0.28 + (i % 3) * 0.04,
      }));
      const { pts: orbitPts, geo: orbitGeo, mat: orbitMat } = makeGlowPoints(orbitArr, tex, {
        color: 0xfff5eb,
        size: 3.3,
        opacity: 0.62,
      });
      loopPivot.add(orbitPts);

      // Twin gravity-driven waterfall droplets cascading on left & right flanks
      const dropCount = 36;
      const dropArr = new Float32Array(dropCount * 3);
      const drops = Array.from({ length: dropCount }, (_, i) => ({
        side: i % 2 === 0 ? -1 : 1,
        jitter: (Math.sin(i * 17.3) * 0.5) * s * 0.06,
        phase: (i / dropCount + (i * 0.11) % 1) % 1,
        speed: 0.34 + (i % 4) * 0.05,
      }));
      const { pts: dropPts, geo: dropGeo, mat: dropMat } = makeGlowPoints(dropArr, tex, {
        color: 0xf1f6fa,
        size: 2.9,
        opacity: 0.50,
        blending: THREE.NormalBlending,
      });
      fxRoot.add(dropPts);

      updateFn = (t, mouseLocal, hover = 0) => {
        const m = readMouse(mouseLocal);
        grandHaloMat.opacity = 0.28 + hover * 0.20 + Math.sin(t * 0.9) * 0.04;
        loopPivot.rotation.y = m.x * 0.14;
        loopPivot.rotation.x = Math.PI * 0.35 - m.y * 0.08;
        secondaryRing.rotation.z = -t * 0.08;
        grandRing.material.opacity = 0.58 + hover * 0.30;

        const oAttr = orbitGeo.attributes.position;
        for (let i = 0; i < orbitCount; i++) {
          const sd = orbitSeeds[i];
          const a = sd.angle + t * sd.speed * (1 + hover * 0.45);
          const r = loopR + sd.radialOffset;
          oAttr.setXYZ(i, Math.cos(a) * r, Math.sin(a) * r, sd.zOffset);
        }
        oAttr.needsUpdate = true;
        orbitMat.opacity = 0.52 + hover * 0.30;

        const dAttr = dropGeo.attributes.position;
        for (let i = 0; i < dropCount; i++) {
          const d = drops[i];
          const p = (d.phase + t * d.speed) % 1;
          const x = d.side * s * 0.24 + d.jitter * (1 + p * 0.22);
          const y = -h * 0.07 - p * p * h * 0.34;
          dAttr.setXYZ(i, x, y, s * 0.06);
        }
        dAttr.needsUpdate = true;
        dropMat.opacity = 0.42 + hover * 0.24;
      };
      break;
    }

    default:
      break;
  }

  return {
    update(t, mouseLocal, hoverAmount = 0, scrollProgress = 0) {
      updateFn(t, mouseLocal, hoverAmount, scrollProgress);
    },
    dispose() {
      group.remove(fxRoot);
      disposeObjectTree(fxRoot);
      if (ownGlow) tex.dispose();
    },
  };
}
