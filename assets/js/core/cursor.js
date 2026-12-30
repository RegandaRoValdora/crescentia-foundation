/**
 * Desktop-only quiet-luxury custom halo cursor + subtle magnetic CTA pull.
 * - 6px navy core dot + 28px glass ring (expanding to 44px on interactive hover)
 * - Magnetic `.cta-dual-pill` pull capped at ±6px inside a 64px proximity radius
 * Automatically skipped on touch devices, narrow viewports, or reduced motion.
 */
const INTERACTIVE_SELECTOR = [
  'a',
  'button',
  '[role="button"]',
  '[data-copy]',
  '[data-copy-cmd]',
  '[data-orb-phase]',
  '[data-filter]',
  'input',
  'textarea',
  'select',
].join(',');

export function initCursor({ reducedMotion = false, isMobile = false } = {}) {
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches;
  if (reducedMotion || isMobile || !hasFinePointer) {
    return { update() {}, destroy() {} };
  }

  let dot = document.querySelector('.cursor-dot');
  let ring = document.querySelector('.cursor-ring');
  let createdDot = false;
  let createdRing = false;

  if (!dot) {
    dot = document.createElement('div');
    dot.className = 'cursor-dot';
    dot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(dot);
    createdDot = true;
  }

  if (!ring) {
    ring = document.createElement('div');
    ring.className = 'cursor-ring';
    ring.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ring);
    createdRing = true;
  }

  // Match main.css custom cursor selectors (`body.has-custom-cursor`, `body.cursor-hover`)
  document.body.classList.add('has-custom-cursor');

  const state = {
    tx: window.innerWidth * 0.5,
    ty: window.innerHeight * 0.5,
    dx: window.innerWidth * 0.5,
    dy: window.innerHeight * 0.5,
    rx: window.innerWidth * 0.5,
    ry: window.innerHeight * 0.5,
    visible: false,
    hovering: false,
    pressed: false,
  };

  const magneticItems = Array.from(document.querySelectorAll('.cta-dual-pill, .cta-dual-split')).map((el) => ({
    el,
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
  }));

  const MAX_PULL = 6;
  const PULL_RADIUS = 64;

  const setRingVisual = () => {
    document.body.classList.toggle('cursor-hover', state.hovering);
    ring.classList.toggle('is-hover', state.hovering);
    dot.classList.toggle('is-hover', state.hovering);
  };

  const onMove = (event) => {
    state.tx = event.clientX;
    state.ty = event.clientY;
    if (!state.visible) {
      state.visible = true;
      state.dx = state.tx;
      state.dy = state.ty;
      state.rx = state.tx;
      state.ry = state.ty;
      dot.classList.add('is-active');
      ring.classList.add('is-active');
    }

    const interactive = Boolean(event.target?.closest?.(INTERACTIVE_SELECTOR));
    if (interactive !== state.hovering) {
      state.hovering = interactive;
      setRingVisual();
    }

    // Update magnetic targets for `.cta-dual-pill`
    for (const item of magneticItems) {
      const rect = item.el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      // Distance from pointer to the pill's bounding box (0 if inside)
      const closestX = Math.max(rect.left, Math.min(state.tx, rect.right));
      const closestY = Math.max(rect.top, Math.min(state.ty, rect.bottom));
      const dist = Math.hypot(state.tx - closestX, state.ty - closestY);

      if (dist <= PULL_RADIUS) {
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const nx = (state.tx - cx) / (rect.width * 0.5 + PULL_RADIUS);
        const ny = (state.ty - cy) / (rect.height * 0.5 + PULL_RADIUS);
        const falloff = 1 - Math.min(dist / PULL_RADIUS, 1) * 0.45;
        item.tx = Math.max(-MAX_PULL, Math.min(MAX_PULL, nx * MAX_PULL * 1.65 * falloff));
        item.ty = Math.max(-MAX_PULL, Math.min(MAX_PULL, ny * MAX_PULL * 1.65 * falloff));
      } else {
        item.tx = 0;
        item.ty = 0;
      }
    }
  };

  const onDown = () => {
    state.pressed = true;
    dot.classList.add('is-pressed');
    ring.classList.add('is-pressed');
  };

  const onUp = () => {
    state.pressed = false;
    dot.classList.remove('is-pressed');
    ring.classList.remove('is-pressed');
  };

  const onLeave = () => {
    state.visible = false;
    dot.classList.remove('is-active');
    ring.classList.remove('is-active');
    for (const item of magneticItems) {
      item.tx = 0;
      item.ty = 0;
    }
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  document.addEventListener('pointerleave', onLeave, { passive: true });

  setRingVisual();

  const update = () => {
    state.dx += (state.tx - state.dx) * 0.45;
    state.dy += (state.ty - state.dy) * 0.45;
    state.rx += (state.tx - state.rx) * 0.14;
    state.ry += (state.ty - state.ry) * 0.14;

    dot.style.transform = `translate3d(${state.dx}px, ${state.dy}px, 0) translate(-50%, -50%)`;
    ring.style.transform = `translate3d(${state.rx}px, ${state.ry}px, 0) translate(-50%, -50%)`;

    for (const item of magneticItems) {
      item.x += (item.tx - item.x) * 0.16;
      item.y += (item.ty - item.y) * 0.16;
      if (Math.abs(item.x) > 0.02 || Math.abs(item.y) > 0.02) {
        item.el.style.transform = `translate3d(${item.x.toFixed(2)}px, ${item.y.toFixed(2)}px, 0)`;
      } else if (item.tx === 0 && item.ty === 0 && item.el.style.transform) {
        item.el.style.transform = '';
      }
    }
  };

  const destroy = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointerleave', onLeave);
    document.body.classList.remove('has-custom-cursor', 'cursor-hover');
    for (const item of magneticItems) {
      item.el.style.transform = '';
    }
    if (createdDot) dot.remove();
    if (createdRing) ring.remove();
  };

  return { update, destroy };
}
