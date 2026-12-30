import * as THREE from 'three';
import { computeFittedRect } from '../core/gl-stage.js';

const ANA_ASSETS = {
  color: 'assets/art/ana-monoliths.webp',
  mask: 'assets/art/ana-glass-mask.png',
};

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uColor;
  uniform sampler2D uMask;
  uniform float uHasMask;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform vec4 uUvTransform; // xy = scale, zw = offset

  varying vec2 vUv;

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
    vec2 imgUv = vUv * uUvTransform.xy + uUvTransform.zw;
    if (imgUv.x < 0.0 || imgUv.x > 1.0 || imgUv.y < 0.0 || imgUv.y > 1.0) discard;

    vec4 baseTex = texture2D(uColor, imgUv);
    if (baseTex.a < 0.004) discard;

    vec3 finalColor = baseTex.rgb;

    if (uHasMask > 0.5) {
      float mask = texture2D(uMask, imgUv).r;

      if (mask > 0.01) {
        // Gentle pointer-driven optical refraction strictly inside the twin glass voids
        vec2 refractOffset = uMouse * 0.011 * mask;
        vec2 sampleUv = clamp(imgUv - refractOffset, 0.001, 0.999);
        vec3 refracted = texture2D(uColor, sampleUv).rgb;

        // Subtle chromatic prism split near glass void edges
        float rShift = texture2D(uColor, clamp(sampleUv + uMouse * 0.003, 0.001, 0.999)).r;
        float bShift = texture2D(uColor, clamp(sampleUv - uMouse * 0.003, 0.001, 0.999)).b;
        vec3 prism = vec3(rShift, refracted.g, bShift);

        // Layered blush-gold caustic drift inside the frosted voids
        float t = uTime * 0.24;
        vec2 flowA = vec2(imgUv.x * 5.2 + uMouse.x * 0.35 + t * 0.4, imgUv.y * 7.8 - t * 0.75);
        float warp = fbm(flowA);
        float caustic = fbm(vec2(imgUv.x * 8.5 - warp * 1.4 - t * 0.3, imgUv.y * 10.2 + warp * 1.1 + t * 0.55));
        float causticRibbon = smoothstep(0.42, 0.86, caustic);

        // Travelling diagonal specular light sheen across both marble glass chambers
        float diag = imgUv.x * 0.82 + imgUv.y * 0.58;
        float sweepPos = fract(uTime * 0.14) * 2.1 - 0.55;
        float sweep = exp(-pow((diag - sweepPos - uMouse.x * 0.16) * 6.5, 2.0));

        // Subtle pointer-height luminous band
        float verticalGlow = exp(-pow((imgUv.y - (0.52 + uMouse.y * 0.16)) * 3.1, 2.0));

        // Delicate internal edge highlight from mask gradient
        float maskL = texture2D(uMask, clamp(imgUv - vec2(0.008, 0.0), 0.001, 0.999)).r;
        float maskR = texture2D(uMask, clamp(imgUv + vec2(0.008, 0.0), 0.001, 0.999)).r;
        float edgeSheen = clamp(abs(maskR - maskL) * 2.6, 0.0, 1.0);

        vec3 ivory = vec3(0.992, 0.976, 0.961);
        vec3 blush = vec3(0.945, 0.840, 0.835);
        vec3 gold  = vec3(0.886, 0.714, 0.651);

        vec3 tint = mix(blush, gold, causticRibbon);
        vec3 glassColor = mix(prism, tint, 0.14 + causticRibbon * 0.22);
        glassColor = mix(glassColor, ivory, clamp(sweep * 0.42 + verticalGlow * 0.12 + edgeSheen * 0.26, 0.0, 0.65));

        finalColor = mix(baseTex.rgb, glassColor, mask * 0.88);
      }
    }

    gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), baseTex.a);
  }
`;

function createEmptyTex() {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

export function initAnaRefraction(stage) {
  const element = document.querySelector('[data-gl-scene="ana-refraction"]');
  if (!element || !stage?.isSupported()) return null;

  const imgEl = element.querySelector('img');
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const placeholderColor = createEmptyTex();
  const placeholderMask = createEmptyTex();

  const uniforms = {
    uColor: { value: placeholderColor },
    uMask: { value: placeholderMask },
    uHasMask: { value: 0.0 },
    uTime: { value: 0 },
    uMouse: { value: new THREE.Vector2(0, 0) },
    uUvTransform: { value: new THREE.Vector4(1, 1, 0, 0) },
  };

  const geo = new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending,
  });

  const quad = new THREE.Mesh(geo, mat);
  scene.add(quad);

  let colorTex = null;
  let maskTex = null;
  let destroyed = false;
  let colorReady = false;

  const updateUvFit = (width, height) => {
    // Use the rendered image box inside the scene host so margins like `-6%` / `112%` match 1:1
    const hostRect = element.getBoundingClientRect();
    const fitted = imgEl
      ? computeFittedRect(
          {
            width: imgEl.getBoundingClientRect().width || width,
            height: imgEl.getBoundingClientRect().height || height,
          },
          imgEl
        )
      : computeFittedRect({ width, height }, null);

    if (imgEl && hostRect.width > 1 && hostRect.height > 1) {
      const iRect = imgEl.getBoundingClientRect();
      const relLeft = iRect.left - hostRect.left + fitted.x;
      const relBottom = hostRect.bottom - (iRect.top + fitted.y + fitted.height);
      const rw = Math.max(fitted.width, 1);
      const rh = Math.max(fitted.height, 1);
      uniforms.uUvTransform.value.set(
        hostRect.width / rw,
        hostRect.height / rh,
        -relLeft / rw,
        -relBottom / rh
      );
    } else {
      uniforms.uUvTransform.value.set(fitted.scaleX, fitted.scaleY, fitted.offsetX, fitted.offsetY);
    }
  };

  const markReady = () => {
    if (destroyed || !colorReady) return;
    const rect = element.getBoundingClientRect();
    updateUvFit(rect.width, rect.height);
    requestAnimationFrame(() => {
      if (destroyed) return;
      element.setAttribute('data-gl-ready', 'true');
    });
  };

  const loader = new THREE.TextureLoader();

  // Load main monoliths artwork so CSS fade-out on .ana-monoliths-img is completely seamless
  loader.load(
    ANA_ASSETS.color,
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
      tex.colorSpace = THREE.NoColorSpace; // 1:1 sRGB match with static <img>
      tex.premultiplyAlpha = false;
      colorTex = tex;
      uniforms.uColor.value = tex;
      colorReady = true;
      markReady();
    },
    undefined,
    () => {
      // Keep static <img> visible if WebP fails
      element.removeAttribute('data-gl-ready');
    }
  );

  // Load exact twin-tower glass cutout mask (optional; gracefully renders base monoliths if absent)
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

  if (imgEl && !imgEl.complete) {
    imgEl.addEventListener(
      'load',
      () => {
        const rect = element.getBoundingClientRect();
        updateUvFit(rect.width, rect.height);
      },
      { once: true }
    );
  }

  const record = stage.add({
    id: 'ana-refraction',
    element,
    scene,
    camera,
    onResize(w, h) {
      updateUvFit(w, h);
    },
    update(time, pointer) {
      uniforms.uTime.value = time;
      uniforms.uMouse.value.set(pointer.lx, pointer.ly);
    },
    dispose() {
      destroyed = true;
      geo.dispose();
      mat.dispose();
      placeholderColor.dispose();
      placeholderMask.dispose();
      colorTex?.dispose();
      maskTex?.dispose();
    },
  });

  return record ? { destroy: () => stage.remove(record) } : null;
}
