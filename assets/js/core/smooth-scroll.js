import Lenis from 'lenis';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/**
 * Inertial smooth scroll controller powered by Lenis, driven externally by
 * the unified `gsap.ticker` loop in `main.js`. Disabled gracefully on
 * `prefers-reduced-motion: reduce` or viewports narrower than 768px.
 */
export function createSmoothScroll({ reducedMotion = false, isMobile = false } = {}) {
  const enabled = !reducedMotion && !isMobile;

  if (!enabled) {
    return {
      lenis: null,
      active: false,
      tick() {},
      scrollTo(target, options = {}) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (el instanceof HTMLElement) {
          el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
        } else if (typeof target === 'number') {
          window.scrollTo({ top: target, behavior: options.immediate || reducedMotion ? 'auto' : 'smooth' });
        }
      },
      stop() {},
      start() {},
      destroy() {},
    };
  }

  let lenis = null;
  try {
    lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      wheelMultiplier: 0.92,
      touchMultiplier: 1.15,
      autoRaf: false,
    });

    lenis.on('scroll', ScrollTrigger.update);
  } catch (err) {
    console.warn('[smooth-scroll] Lenis failed to initialize, falling back to native scroll.', err);
    return {
      lenis: null,
      active: false,
      tick() {},
      scrollTo(target) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (el instanceof HTMLElement) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      stop() {},
      start() {},
      destroy() {},
    };
  }

  const handleAnchorClick = (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const href = link.getAttribute('href');
    if (!href || href === '#') return;
    const target = document.querySelector(href);
    if (!target) return;

    event.preventDefault();
    lenis.scrollTo(target, { offset: -24, duration: 1.05 });
    if (history.pushState) {
      history.pushState(null, '', href);
    }
  };

  document.addEventListener('click', handleAnchorClick);

  return {
    lenis,
    active: true,
    tick(timeSeconds) {
      lenis.raf(timeSeconds * 1000);
    },
    scrollTo(target, options = {}) {
      lenis.scrollTo(target, options);
    },
    stop() {
      lenis.stop();
    },
    start() {
      lenis.start();
    },
    destroy() {
      document.removeEventListener('click', handleAnchorClick);
      lenis.destroy();
    },
  };
}
