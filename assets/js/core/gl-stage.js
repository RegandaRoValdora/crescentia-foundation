import * as THREE from 'three';

/**
 * SharedGLStage — Single-canvas scissored WebGL orchestrator.
 *
 * Mounts on `<canvas id="gl-stage">` and renders each registered
 * `[data-gl-scene]` viewport via `setScissorTest(true)` inside one
 * unified animation tick. Falls back cleanly if WebGL is unavailable.
 */
export class SharedGLStage {
  constructor(canvas = document.getElementById('gl-stage')) {
    this.canvas = canvas;
    this.renderer = null;
    this.pmremGenerator = null;
    this.entries = [];
    this.supported = false;
    this.contextLost = false;
    this.lastTime = 0;

    this.mouse = {
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      clientX: -9999,
      clientY: -9999,
      active: false,
    };

    this._viewportW = window.innerWidth;
    this._viewportH = window.innerHeight;
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onResize = this.resize.bind(this);
    this._onContextLost = this._handleContextLost.bind(this);
    this._onContextRestored = this._handleContextRestored.bind(this);

    if (!this.canvas) return;
    this._initRenderer();
  }

  _initRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        premultipliedAlpha: true,
      });

      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.autoClear = false;
      this.renderer.setClearColor(0x000000, 0);

      this.supported = true;
      this.resize();

      window.addEventListener('pointermove', this._onPointerMove, { passive: true });
      document.addEventListener('pointerleave', this._onPointerLeave, { passive: true });
      window.addEventListener('resize', this._onResize, { passive: true });
      this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
    } catch (err) {
      this.supported = false;
      this.renderer = null;
      document.documentElement.dataset.glFallback = 'true';
      console.warn('[SharedGLStage] WebGL unavailable, keeping static artwork.', err);
    }
  }

  isSupported() {
    return this.supported && !this.contextLost && Boolean(this.renderer);
  }

  getRenderer() {
    return this.renderer;
  }

  getMaxAnisotropy() {
    return this.renderer ? Math.min(this.renderer.capabilities.getMaxAnisotropy(), 4) : 1;
  }

  getPMREMGenerator() {
    if (!this.renderer) return null;
    if (!this.pmremGenerator) {
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.pmremGenerator.compileEquirectangularShader();
    }
    return this.pmremGenerator;
  }

  _handlePointerMove(event) {
    const w = this._viewportW || window.innerWidth || 1;
    const h = this._viewportH || window.innerHeight || 1;
    this.mouse.clientX = event.clientX;
    this.mouse.clientY = event.clientY;
    this.mouse.tx = (event.clientX / w) * 2 - 1;
    this.mouse.ty = -((event.clientY / h) * 2 - 1);
    this.mouse.active = true;
  }

  _handlePointerLeave() {
    this.mouse.tx = 0;
    this.mouse.ty = 0;
    this.mouse.active = false;
  }

  _handleContextLost(event) {
    event.preventDefault();
    this.contextLost = true;
    document.documentElement.dataset.glFallback = 'true';
  }

  _handleContextRestored() {
    this.contextLost = false;
    delete document.documentElement.dataset.glFallback;
    this.resize();
  }

  /**
   * Register a scene bound to a DOM element (`[data-gl-scene]`).
   * @param {{ id?: string, element: HTMLElement, scene: THREE.Scene, camera: THREE.Camera, update?: Function, onResize?: Function, dispose?: Function }} entry
   */
  add(entry) {
    if (!this.isSupported() || !entry?.element || !entry?.scene || !entry?.camera) {
      return null;
    }

    const rect = entry.element.getBoundingClientRect();
    const record = {
      id: entry.id || entry.element.getAttribute('data-gl-scene') || `scene-${this.entries.length}`,
      element: entry.element,
      scene: entry.scene,
      camera: entry.camera,
      update: entry.update || null,
      onResize: entry.onResize || null,
      dispose: entry.dispose || null,
      usesTransmission: Boolean(entry.usesTransmission),
      _w: rect.width,
      _h: rect.height,
      _lx: 0,
      _ly: 0,
    };

    if (record.onResize && rect.width > 1 && rect.height > 1) {
      try {
        record.onResize(rect.width, rect.height, record.camera);
      } catch (err) {
        console.warn(`[SharedGLStage] Resize error in "${record.id}":`, err);
      }
    }

    this.entries.push(record);
    return record;
  }

  remove(idOrRecord) {
    const idx = this.entries.findIndex(
      (item) => item === idOrRecord || item.id === idOrRecord
    );
    if (idx === -1) return;
    const [removed] = this.entries.splice(idx, 1);
    removed.dispose?.();
  }

  resize() {
    if (!this.renderer) return;
    this._viewportW = window.innerWidth;
    this._viewportH = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(this._viewportW, this._viewportH, false);

    for (const entry of this.entries) {
      const rect = entry.element.getBoundingClientRect();
      entry._w = rect.width;
      entry._h = rect.height;
      if (entry.onResize && rect.width > 1 && rect.height > 1) {
        try {
          entry.onResize(rect.width, rect.height, entry.camera);
        } catch (err) {
          console.warn(`[SharedGLStage] Resize error in "${entry.id}":`, err);
        }
      }
    }
  }

  render(elapsedSeconds) {
    if (!this.isSupported() || this.entries.length === 0) return;

    const dt = this.lastTime > 0 ? Math.min(elapsedSeconds - this.lastTime, 0.05) : 0.016;
    this.lastTime = elapsedSeconds;

    // Smooth global mouse interpolation (lerp = 0.08)
    const lerpFactor = 0.08;
    this.mouse.x += (this.mouse.tx - this.mouse.x) * lerpFactor;
    this.mouse.y += (this.mouse.ty - this.mouse.y) * lerpFactor;

    const renderer = this.renderer;
    const vw = this._viewportW;
    const vh = this._viewportH;

    renderer.setScissorTest(false);
    renderer.clear(true, true, true);
    renderer.setScissorTest(true);

    for (const entry of this.entries) {
      const rect = entry.element.getBoundingClientRect();

      // Skip offscreen or collapsed elements
      if (
        rect.width < 2 ||
        rect.height < 2 ||
        rect.bottom < 0 ||
        rect.top > vh ||
        rect.right < 0 ||
        rect.left > vw
      ) {
        continue;
      }

      if (Math.abs(rect.width - entry._w) > 0.5 || Math.abs(rect.height - entry._h) > 0.5) {
        entry._w = rect.width;
        entry._h = rect.height;
        entry.onResize?.(rect.width, rect.height, entry.camera);
      }

      // Convert DOM top-left coordinates to WebGL bottom-left coordinates
      const bottom = vh - rect.bottom;
      renderer.setViewport(rect.left, bottom, rect.width, rect.height);

      // Clip scissor strictly to the visible intersection with the screen
      const scissorLeft = Math.max(0, rect.left);
      const scissorBottom = Math.max(0, bottom);
      const scissorRight = Math.min(vw, rect.right);
      const scissorTop = Math.min(vh, bottom + rect.height);
      const scissorW = Math.max(0, scissorRight - scissorLeft);
      const scissorH = Math.max(0, scissorTop - scissorBottom);
      if (scissorW < 1 || scissorH < 1) continue;

      renderer.setScissor(scissorLeft, scissorBottom, scissorW, scissorH);
      renderer.clearDepth();

      // Element-local normalized pointer in [-1, 1] (gentle clamp when outside)
      let targetLX = 0;
      let targetLY = 0;
      let hovering = false;

      if (this.mouse.active) {
        hovering =
          this.mouse.clientX >= rect.left &&
          this.mouse.clientX <= rect.right &&
          this.mouse.clientY >= rect.top &&
          this.mouse.clientY <= rect.bottom;

        const rawLX = ((this.mouse.clientX - rect.left) / rect.width) * 2 - 1;
        const rawLY = -(((this.mouse.clientY - rect.top) / rect.height) * 2 - 1);
        targetLX = Math.max(-1.45, Math.min(1.45, rawLX));
        targetLY = Math.max(-1.45, Math.min(1.45, rawLY));
      }

      entry._lx += (targetLX - entry._lx) * lerpFactor;
      entry._ly += (targetLY - entry._ly) * lerpFactor;

      try {
        entry.update?.(elapsedSeconds, {
          x: this.mouse.x,
          y: this.mouse.y,
          lx: entry._lx,
          ly: entry._ly,
          clientX: this.mouse.clientX,
          clientY: this.mouse.clientY,
          hovering,
          active: this.mouse.active,
          dt,
          width: rect.width,
          height: rect.height,
          rect,
        });
        // Three.js transmission pass renders to an internal render target; disabling
        // screen-space scissor during that single draw prevents clipping the refraction buffer.
        if (entry.usesTransmission) {
          renderer.setScissorTest(false);
        }
        renderer.render(entry.scene, entry.camera);
        if (entry.usesTransmission) {
          renderer.setScissorTest(true);
        }
      } catch (err) {
        console.warn(`[SharedGLStage] Render error in "${entry.id}", disabling scene.`, err);
        entry._broken = true;
      }
    }

    renderer.setScissorTest(false);
    // Prune any scene that threw during render so the rest stay healthy
    if (this.entries.some((e) => e._broken)) {
      this.entries = this.entries.filter((e) => {
        if (e._broken) {
          e.dispose?.();
          return false;
        }
        return true;
      });
    }
  }

  destroy() {
    window.removeEventListener('pointermove', this._onPointerMove);
    document.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('resize', this._onResize);

    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
      this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    }

    for (const entry of this.entries) {
      entry.dispose?.();
    }
    this.entries = [];

    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
      this.pmremGenerator = null;
    }

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

/**
 * Computes the rendered image box inside a container element taking
 * CSS `object-fit` and `object-position` into account, so WebGL shaders
 * and 3D anchors align pixel-perfectly with the underlying `<img>`.
 */
export function computeFittedRect(containerRect, imgEl) {
  const cw = containerRect.width || 1;
  const ch = containerRect.height || 1;
  if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) {
    return { x: 0, y: 0, width: cw, height: ch, scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 };
  }

  const iw = imgEl.naturalWidth;
  const ih = imgEl.naturalHeight;
  const style = window.getComputedStyle(imgEl);
  const fit = style.objectFit || 'fill';
  const pos = (style.objectPosition || '50% 50%').split(/\s+/);

  const parsePos = (token, fallback = 0.5) => {
    if (!token) return fallback;
    if (token === 'left' || token === 'top') return 0;
    if (token === 'right' || token === 'bottom') return 1;
    if (token === 'center') return 0.5;
    if (token.endsWith('%')) return parseFloat(token) / 100;
    return fallback;
  };

  const px = parsePos(pos[0], 0.5);
  const py = parsePos(pos[1], 0.5);

  let rw = cw;
  let rh = ch;
  const cAspect = cw / ch;
  const iAspect = iw / ih;

  if (fit === 'contain') {
    if (iAspect > cAspect) {
      rw = cw;
      rh = cw / iAspect;
    } else {
      rh = ch;
      rw = ch * iAspect;
    }
  } else if (fit === 'cover') {
    if (iAspect > cAspect) {
      rh = ch;
      rw = ch * iAspect;
    } else {
      rw = cw;
      rh = cw / iAspect;
    }
  } else if (fit === 'scale-down') {
    if (iw < cw && ih < ch) {
      rw = iw;
      rh = ih;
    } else if (iAspect > cAspect) {
      rw = cw;
      rh = cw / iAspect;
    } else {
      rh = ch;
      rw = ch * iAspect;
    }
  }

  const rx = (cw - rw) * px;
  const ry = (ch - rh) * py;

  return {
    x: rx,
    y: ry,
    width: rw,
    height: rh,
    // UV mapping helpers from container UV [0..1] to image UV [0..1]
    scaleX: cw / rw,
    scaleY: ch / rh,
    offsetX: -rx / rw,
    offsetY: -(ch - (ry + rh)) / rh,
  };
}
