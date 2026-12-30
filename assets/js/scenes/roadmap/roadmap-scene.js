import * as THREE from 'three';
import { buildSerpentineCurve, buildRibbonGeometry, sampleIslandUs } from './spline-builder.js';
import { ribbonVertex, ribbonFragment } from './ribbon-shader.js';
import {
  createGlowTexture,
  createIslandLayers,
  attachIslandFX,
} from './island-fx-registry.js';

const TOTAL_ISLANDS = 15;
const EAGER_MAX_ID = 8; // Rows 1-2 (01..08) load eagerly; rows 3-4 (09..15) lazy-load gently
const TABLET_BREAKPOINT = 1024;
const CAMERA_Z = 1000;

function normalizeIslandId(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = parseInt(String(raw), 10);
  if (!Number.isFinite(n) || n < 1 || n > TOTAL_ISLANDS) return null;
  return n;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getTranslateY(el) {
  if (!el) return 0;
  const style = window.getComputedStyle(el);
  const t = style.transform;
  if (!t || t === 'none') return 0;
  if (typeof DOMMatrixReadOnly !== 'undefined') {
    try {
      return new DOMMatrixReadOnly(t).m42 || 0;
    } catch {
      return 0;
    }
  }
  const m = t.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([-\d.]+)\)/);
  return m ? parseFloat(m[1]) || 0 : 0;
}

/**
 * Computes object-fit: contain dimensions inside an anchor box so the WebGL
 * island plane matches the fallback <img> pixel-for-pixel.
 */
function computeContainSize(boxW, boxH, img) {
  const w = Math.max(boxW || 1, 1);
  const h = Math.max(boxH || 1, 1);
  const nw = img?.naturalWidth || img?.width || 0;
  const nh = img?.naturalHeight || img?.height || 0;
  if (nw <= 0 || nh <= 0) return { width: w, height: h };

  const boxAspect = w / h;
  const imgAspect = nw / nh;
  if (imgAspect > boxAspect) {
    return { width: w, height: w / imgAspect };
  }
  return { width: h * imgAspect, height: h };
}

/**
 * Serpentine 15-island floating roadmap map for `[data-gl-scene="roadmap-map"]`.
 *
 * Uses a section-sized OrthographicCamera aligned directly to `SharedGLStage`'s
 * viewport (`left=-w/2, right=w/2, top=0, bottom=-h`), which `gl-stage.js`
 * clips cleanly with `setScissor` to the visible screen intersection. That keeps
 * every ribbon vertex, island plane, and 3D ring pixel-locked to its DOM
 * `<article data-island="XX">` during Lenis inertia scrolling at any height.
 */
export function initRoadmapScene(stage) {
  const sectionEl = document.querySelector('[data-gl-scene="roadmap-map"]');
  if (!sectionEl || !stage?.isSupported?.()) return null;

  const articles = Array.from(sectionEl.querySelectorAll('article[data-island]'));
  const anchorMap = new Map();
  const articleMap = new Map();

  for (const article of articles) {
    const id = normalizeIslandId(article.getAttribute('data-island'));
    if (!id) continue;
    const anchor = article.querySelector('[data-island-anchor]') || article;
    articleMap.set(id, article);
    anchorMap.set(id, anchor);
  }

  if (anchorMap.size === 0) return null;

  let destroyed = false;
  let glReady = false;
  let eagerSucceeded = 0;
  let eagerSettled = 0;

  // Orthographic camera matching SharedGLStage's full-section viewport + scissor slice
  const initRect = sectionEl.getBoundingClientRect();
  const initW = Math.max(initRect.width || window.innerWidth || 1, 2);
  const initH = Math.max(initRect.height || window.innerHeight || 1, 2);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(
    -initW * 0.5,
    initW * 0.5,
    0,
    -initH,
    1,
    2000
  );
  camera.position.set(0, 0, CAMERA_Z);
  camera.lookAt(0, 0, 0);

  // Shared radial glow texture for zero-square particles across all 15 islands
  const glowTex = createGlowTexture();
  const textureLoader = new THREE.TextureLoader();
  const maxAnisotropy = stage.getMaxAnisotropy?.() || 1;

  // Serpentine silk ribbon at z = -18 (naturally occluded by islands at z = 0)
  const ribbonMat = new THREE.ShaderMaterial({
    vertexShader: ribbonVertex,
    fragmentShader: ribbonFragment,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uDrawProgress: { value: 0 },
      uCurrentU: { value: 0.3 },
      uActiveU: { value: -1.0 },
    },
  });

  const ribbonMesh = new THREE.Mesh(new THREE.BufferGeometry(), ribbonMat);
  ribbonMesh.name = 'rm-serpentine-ribbon';
  ribbonMesh.renderOrder = 0;
  ribbonMesh.frustumCulled = false;
  scene.add(ribbonMesh);

  let drawProgressTarget = 0;
  let drawProgressCurrent = 0;
  let activeIslandId = null;
  let islandUs = {};
  let layoutMeasureW = 0;
  let layoutMeasureH = 0;
  let pendingRemeasure = false;
  let resizeObserver = null;
  let lazyObserver = null;
  let idleHandle = null;
  let idleTimer = null;

  // Per-island state
  const islands = [];
  const islandById = new Map();

  for (let id = 1; id <= TOTAL_ISLANDS; id++) {
    const anchorEl = anchorMap.get(id);
    const articleEl = articleMap.get(id);
    if (!anchorEl) continue;

    const record = {
      id,
      padded: pad2(id),
      anchorEl,
      articleEl,
      src: `assets/art/roadmap/island-${pad2(id)}.webp`,
      texture: null,
      layers: null,
      fx: null,
      group: null,
      loading: false,
      loaded: false,
      failed: false,
      baseX: 0,
      baseY: 0,
      boxW: id === 15 ? 320 : 220,
      boxH: id === 15 ? 320 : 220,
      fittedW: id === 15 ? 320 : 220,
      fittedH: id === 15 ? 320 : 220,
      fxBaseW: 0,
      fxBaseH: 0,
      liftY: 0,
      scale: 1,
      hoverAmt: 0,
      dim: 1,
      inView: true,
    };

    islands.push(record);
    islandById.set(id, record);
  }

  function updateAnchorPositions() {
    const secRect = sectionEl.getBoundingClientRect();
    if (secRect.width < 2 || secRect.height < 2) return null;

    const syntheticAnchors = new Map();

    for (const item of islands) {
      const aRect = item.anchorEl.getBoundingClientRect();
      if (aRect.width < 1 || aRect.height < 1) continue;

      // Cancel any temporary CSS hover translateY so layout anchors stay rock-solid
      const hoverShiftY = getTranslateY(item.articleEl);
      const cleanTop = aRect.top - hoverShiftY;
      const cx = aRect.left + aRect.width * 0.5;
      const cy = cleanTop + aRect.height * 0.5;

      item.baseX = cx - (secRect.left + secRect.width * 0.5);
      item.baseY = -(cy - secRect.top);
      item.boxW = aRect.width;
      item.boxH = aRect.height;

      syntheticAnchors.set(item.id, {
        left: aRect.left,
        top: cleanTop,
        width: aRect.width,
        height: aRect.height,
      });

      if (item.layers && item.texture) {
        const fitted = computeContainSize(item.boxW, item.boxH, item.texture.image);
        if (
          Math.abs(fitted.width - item.fittedW) > 0.75 ||
          Math.abs(fitted.height - item.fittedH) > 0.75
        ) {
          item.fittedW = fitted.width;
          item.fittedH = fitted.height;
          item.layers.setSize(fitted.width, fitted.height);
        }
        if (item.fx && item.fxBaseW > 0 && item.fxBaseH > 0) {
          // Keep bespoke FX matched smoothly if container resizes significantly
          const sx = fitted.width / item.fxBaseW;
          const sy = fitted.height / item.fxBaseH;
          item.layers.group.scale.setScalar(1); // reset before setting per-axis scale below
          if (Math.abs(sx - 1) > 0.14 || Math.abs(sy - 1) > 0.14) {
            rebuildIslandFX(item);
          }
        }
      }
    }

    return { secRect, syntheticAnchors };
  }

  function rebuildRibbon(secRect, syntheticAnchors) {
    if (!secRect || !syntheticAnchors || syntheticAnchors.size < 2) return;

    const isTablet = window.innerWidth < TABLET_BREAKPOINT;
    const bendPad = isTablet ? 46 : Math.min(82, Math.max(54, secRect.width * 0.056));
    const curve = buildSerpentineCurve(sectionEl, syntheticAnchors, { bendPad, isTablet });
    if (!curve) return;

    const newGeo = buildRibbonGeometry(curve, isTablet ? 260 : 320, isTablet ? 3.8 : 4.6);
    if (!newGeo) return;

    const oldGeo = ribbonMesh.geometry;
    ribbonMesh.geometry = newGeo;
    oldGeo?.dispose();

    islandUs = sampleIslandUs(curve, syntheticAnchors, sectionEl) || {};
    if (typeof islandUs[5] === 'number') {
      ribbonMat.uniforms.uCurrentU.value = islandUs[5];
    }
    if (activeIslandId !== null && typeof islandUs[activeIslandId] === 'number') {
      ribbonMat.uniforms.uActiveU.value = islandUs[activeIslandId];
    }
  }

  function remeasureNow() {
    if (destroyed) return;
    const measured = updateAnchorPositions();
    if (!measured) return;

    layoutMeasureW = measured.secRect.width;
    layoutMeasureH = measured.secRect.height;

    camera.left = -measured.secRect.width * 0.5;
    camera.right = measured.secRect.width * 0.5;
    camera.top = 0;
    camera.bottom = -measured.secRect.height;
    camera.updateProjectionMatrix();

    rebuildRibbon(measured.secRect, measured.syntheticAnchors);
  }

  function scheduleRemeasure() {
    if (destroyed || pendingRemeasure) return;
    pendingRemeasure = true;
    requestAnimationFrame(() => {
      pendingRemeasure = false;
      remeasureNow();
    });
  }

  function rebuildIslandFX(item) {
    if (!item.layers) return;
    if (item.fx) {
      item.fx.dispose?.();
      item.fx = null;
    }
    // Remove any previously attached FX children (keep softMesh & depthMask)
    const keep = new Set([item.layers.softMesh, item.layers.depthMask]);
    for (const child of item.layers.group.children.slice()) {
      if (!keep.has(child)) {
        item.layers.group.remove(child);
      }
    }
    item.fxBaseW = item.fittedW;
    item.fxBaseH = item.fittedH;
    item.fx = attachIslandFX(item.id, item.layers.group, item.fittedW, item.fittedH, glowTex);
  }

  function mountIslandMesh(item, tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;

    const fitted = computeContainSize(item.boxW, item.boxH, tex.image);
    item.texture = tex;
    item.fittedW = fitted.width;
    item.fittedH = fitted.height;

    const layers = createIslandLayers(tex, fitted.width, fitted.height);
    item.layers = layers;
    item.group = layers.group;
    item.group.name = `rm-island-${item.padded}`;
    item.group.position.set(item.baseX, item.baseY, 0);

    // Apply current dimming state immediately so late lazy-loaded islands match spotlight
    if (activeIslandId !== null && activeIslandId !== item.id) {
      item.dim = 0.5;
      layers.setDim(0.5);
    }

    item.fxBaseW = fitted.width;
    item.fxBaseH = fitted.height;
    item.fx = attachIslandFX(item.id, layers.group, fitted.width, fitted.height, glowTex);
    scene.add(layers.group);
  }

  function checkEagerReady() {
    if (glReady || destroyed) return;
    if (eagerSettled >= EAGER_MAX_ID && eagerSucceeded === EAGER_MAX_ID) {
      glReady = true;
      sectionEl.setAttribute('data-gl-ready', 'true');
      scheduleRemeasure();
      scheduleIdlePrefetch();
    } else if (eagerSettled >= EAGER_MAX_ID) {
      // Partial failure safety: keep static fallback visible rather than flashing blanks,
      // but still allow lazy prefetch of remaining islands
      scheduleIdlePrefetch();
    }
  }

  function loadIslandTexture(item) {
    if (destroyed || item.loading || item.loaded || item.failed) return;
    item.loading = true;

    textureLoader.load(
      item.src,
      (tex) => {
        if (destroyed) {
          tex.dispose();
          return;
        }
        item.loading = false;
        item.loaded = true;
        mountIslandMesh(item, tex);

        if (item.id <= EAGER_MAX_ID) {
          eagerSettled += 1;
          eagerSucceeded += 1;
          checkEagerReady();
        }
      },
      undefined,
      () => {
        if (destroyed) return;
        item.loading = false;
        item.failed = true;
        if (item.id <= EAGER_MAX_ID) {
          eagerSettled += 1;
          checkEagerReady();
        }
      }
    );
  }

  function prefetchNextLazy() {
    if (destroyed) return;
    const next = islands.find(
      (item) => item.id > EAGER_MAX_ID && !item.loading && !item.loaded && !item.failed
    );
    if (!next) return;
    loadIslandTexture(next);
    scheduleIdlePrefetch();
  }

  function scheduleIdlePrefetch() {
    if (destroyed) return;
    const hasMore = islands.some(
      (item) => item.id > EAGER_MAX_ID && !item.loading && !item.loaded && !item.failed
    );
    if (!hasMore) return;

    if (typeof window.requestIdleCallback === 'function') {
      idleHandle = window.requestIdleCallback(
        () => {
          idleHandle = null;
          prefetchNextLazy();
        },
        { timeout: 1400 }
      );
    } else {
      idleTimer = window.setTimeout(() => {
        idleTimer = null;
        prefetchNextLazy();
      }, 260);
    }
  }

  // Initial measurement + ribbon build before loading textures
  remeasureNow();

  // Eagerly load rows 1-2 (islands 01..08)
  for (const item of islands) {
    if (item.id <= EAGER_MAX_ID) {
      loadIslandTexture(item);
    }
  }

  // Lazily observe rows 3-4 (islands 09..15) so fast scroll triggers immediate loading
  if ('IntersectionObserver' in window) {
    lazyObserver = new IntersectionObserver(
      (entries, obs) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = normalizeIslandId(entry.target.getAttribute('data-island'));
          const item = id ? islandById.get(id) : null;
          if (item) {
            loadIslandTexture(item);
          }
          obs.unobserve(entry.target);
        }
      },
      { rootMargin: '120% 0px 120% 0px' }
    );

    for (const item of islands) {
      if (item.id > EAGER_MAX_ID && item.articleEl) {
        lazyObserver.observe(item.articleEl);
      }
    }
  } else {
    scheduleIdlePrefetch();
  }

  // Re-measure anchors & rebuild ribbon on resize / layout shift / webfont load
  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(() => {
      scheduleRemeasure();
    });
    resizeObserver.observe(sectionEl);
    const inner = sectionEl.querySelector('.rm-map-inner');
    if (inner) resizeObserver.observe(inner);
  }

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (!destroyed) scheduleRemeasure();
    });
  }

  const onWindowLoad = () => {
    if (!destroyed) scheduleRemeasure();
  };
  window.addEventListener('load', onWindowLoad);

  const stageEntry = stage.add({
    id: 'roadmap-map',
    element: sectionEl,
    scene,
    camera,
    usesTransmission: false,
    onResize(w, h) {
      camera.left = -w * 0.5;
      camera.right = w * 0.5;
      camera.top = 0;
      camera.bottom = -h;
      camera.updateProjectionMatrix();

      if (Math.abs(w - layoutMeasureW) > 1 || Math.abs(h - layoutMeasureH) > 1) {
        scheduleRemeasure();
      }
    },
    update(elapsed, info) {
      const dt = Math.min(info?.dt || 0.016, 0.05);
      const vh = window.innerHeight || 900;
      const rect = info?.rect || sectionEl.getBoundingClientRect();
      const width = info?.width || rect.width || 1;

      // Smoothly damp ribbon scroll-draw progress
      const drawLerp = 1 - Math.exp(-9.0 * dt);
      drawProgressCurrent += (drawProgressTarget - drawProgressCurrent) * drawLerp;
      ribbonMat.uniforms.uTime.value = elapsed;
      ribbonMat.uniforms.uDrawProgress.value = drawProgressCurrent;

      // Pointer in section-local orthographic world coordinates
      const hasPointer = Boolean(info?.active && info.clientX > -5000);
      const mouseWorldX = hasPointer ? info.clientX - rect.left - width * 0.5 : 0;
      const mouseWorldY = hasPointer ? -(info.clientY - rect.top) : -99999;

      // Viewport culling bounds in world Y (viewport ± 0.6 × height)
      const cullPad = vh * 0.6;
      const cullTop = rect.top + cullPad;
      const cullBottom = rect.top - vh - cullPad;

      const damp = 1 - Math.exp(-10.5 * dt);
      const dimDamp = 1 - Math.exp(-8.5 * dt);

      for (const item of islands) {
        if (!item.group || !item.layers) continue;

        const inRange = item.baseY <= cullTop && item.baseY >= cullBottom;
        item.inView = inRange;
        item.group.visible = inRange;

        if (!inRange) {
          continue;
        }

        const isTarget = activeIslandId === item.id;
        const targetLift = isTarget ? 10 : 0;
        const targetScale = isTarget ? 1.06 : 1.0;
        const targetHover = isTarget ? 1.0 : 0.0;
        const targetDim = activeIslandId === null ? 1.0 : isTarget ? 1.0 : 0.5;

        item.liftY += (targetLift - item.liftY) * damp;
        item.scale += (targetScale - item.scale) * damp;
        item.hoverAmt += (targetHover - item.hoverAmt) * damp;
        item.dim += (targetDim - item.dim) * dimDamp;

        const floatY = Math.sin(elapsed * 0.72 + item.id * 0.85) * 3.0;
        item.group.position.set(item.baseX, item.baseY + floatY + item.liftY, 0);
        item.group.scale.setScalar(item.scale);
        item.layers.setDim(item.dim);

        const mouseLocal = hasPointer
          ? {
              x: THREE.MathUtils.clamp((mouseWorldX - item.baseX) / Math.max(item.fittedW * 0.5, 1), -2.5, 2.5),
              y: THREE.MathUtils.clamp((mouseWorldY - item.baseY) / Math.max(item.fittedH * 0.5, 1), -2.5, 2.5),
            }
          : { x: 0, y: 0 };

        item.fx?.update?.(elapsed, mouseLocal, item.hoverAmt, drawProgressCurrent);
      }
    },
    dispose() {
      cleanup();
    },
  });

  function cleanup() {
    if (destroyed) return;
    destroyed = true;

    window.removeEventListener('load', onWindowLoad);
    resizeObserver?.disconnect();
    resizeObserver = null;
    lazyObserver?.disconnect();
    lazyObserver = null;

    if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleHandle);
      idleHandle = null;
    }
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }

    for (const item of islands) {
      item.fx?.dispose?.();
      item.fx = null;
      item.layers?.dispose?.();
      item.layers = null;
      item.texture?.dispose?.();
      item.texture = null;
    }

    ribbonMesh.geometry?.dispose?.();
    ribbonMat.dispose();
    glowTex.dispose();
  }

  return {
    setDrawProgress(progress) {
      const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
      drawProgressTarget = clamped;
      // Snap on very first value so mid-page reloads draw immediately
      if (ribbonMat.uniforms.uTime.value === 0) {
        drawProgressCurrent = clamped;
        ribbonMat.uniforms.uDrawProgress.value = clamped;
      }
    },
    setActiveIsland(id) {
      const normalized = normalizeIslandId(id);
      activeIslandId = normalized;
      if (normalized !== null && typeof islandUs[normalized] === 'number') {
        ribbonMat.uniforms.uActiveU.value = islandUs[normalized];
      } else {
        ribbonMat.uniforms.uActiveU.value = -1.0;
      }
    },
    remeasure() {
      remeasureNow();
    },
    destroy() {
      if (stageEntry) {
        stage.remove(stageEntry);
      } else {
        cleanup();
      }
    },
  };
}
