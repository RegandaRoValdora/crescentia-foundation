import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

import { SharedGLStage } from './core/gl-stage.js';
import { createSmoothScroll } from './core/smooth-scroll.js';
import { initCursor } from './core/cursor.js';
import { fetchLiveAnaMetrics } from './core/ana-live-sync.js';

import { initHeroDepth } from './scenes/hero-depth.js';
import { initAboutOrbit } from './scenes/about-orbit.js';
import { initAnaRefraction } from './scenes/ana-refraction.js';
import { initRoadmapOrb } from './scenes/roadmap-orb.js';
import { initSparkField } from './scenes/spark-field.js';
import { initAboutPrismRefract } from './scenes/about-prism-refract.js';
import { initAboutBridgeCaustics } from './scenes/about-bridge-caustics.js';
import { initAboutVaultRays } from './scenes/about-vault-rays.js';
import { initAboutRingOrbit } from './scenes/about-ring-orbit.js';
import { initAnaPageHero } from './scenes/ana-page-hero.js';
import { initRoadmapHeroOrb } from './scenes/roadmap/hero-orb.js';
import { initRoadmapScene } from './scenes/roadmap/roadmap-scene.js';
import { initUpdatesSanctuary } from './scenes/updates-sanctuary.js';
import { initConnectHero } from './scenes/connect-hero.js';
import { initNotFoundHero } from './scenes/not-found-hero.js';

gsap.registerPlugin(ScrollTrigger);

// ── Environment detection ────────────────────────────────────────────────────
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = reducedMotionQuery.matches;
const isMobile = window.innerWidth < 768;
const enableRichFX = !reducedMotion && !isMobile;

if (reducedMotion) {
  document.documentElement.dataset.reducedMotion = 'true';
}

// ── Toast notification helper (for [data-copy-cmd] and [data-copy]) ──────────
let toastTimer = null;
function showToast(message = 'Copied ✓') {
  let toast = document.querySelector('.copy-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'copy-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 1900);
}

async function copyText(text) {
  if (!text) return false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

// ── Unified smooth scroll, cursor & WebGL stage ──────────────────────────────
const smoothScroll = createSmoothScroll({ reducedMotion, isMobile });
const cursor = initCursor({ reducedMotion, isMobile });

let glStage = null;
let heroDepth = null;
let aboutOrbit = null;
let anaRefraction = null;
let roadmapOrb = null;
let sparkField = null;
let aboutPrism = null;
let aboutBridge = null;
let aboutVault = null;
let aboutRing = null;
let anaPageHero = null;
let roadmapHeroOrb = null;
let roadmapScene = null;
let updatesSanctuary = null;
let connectHero = null;
let notFoundHero = null;

const hasGLTargets = Boolean(
  document.getElementById('gl-stage') && document.querySelector('[data-gl-scene]')
);

if (enableRichFX && hasGLTargets) {
  glStage = new SharedGLStage(document.getElementById('gl-stage'));
  if (glStage.isSupported()) {
    heroDepth = initHeroDepth(glStage);
    aboutOrbit = initAboutOrbit(glStage);
    anaRefraction = initAnaRefraction(glStage);
    roadmapOrb = initRoadmapOrb(glStage);
    sparkField = initSparkField(glStage);
    aboutPrism = initAboutPrismRefract(glStage);
    aboutBridge = initAboutBridgeCaustics(glStage);
    aboutVault = initAboutVaultRays(glStage);
    aboutRing = initAboutRingOrbit(glStage);
    if (document.querySelector('#ana-page-hero')) {
      anaPageHero = initAnaPageHero(glStage);
    }
    if (document.querySelector('#roadmap-map')) {
      roadmapHeroOrb = initRoadmapHeroOrb(glStage);
      roadmapScene = initRoadmapScene(glStage);
    }
    if (document.querySelector('#updates-hero')) {
      updatesSanctuary = initUpdatesSanctuary(glStage);
    }
    if (document.querySelector('#connect-hero')) {
      connectHero = initConnectHero(glStage);
    }
    if (document.querySelector('#not-found-hero')) {
      notFoundHero = initNotFoundHero(glStage);
    }
  }
}

// Unified single RAF loop via gsap.ticker
const unifiedTick = (time) => {
  smoothScroll.tick(time);
  cursor.update();
  glStage?.render(time);
};

gsap.ticker.add(unifiedTick);
gsap.ticker.lagSmoothing(0);

// ── Floating glass pill nav scroll elevation ─────────────────────────────────
function initNavScrollState() {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;
  const sync = () => {
    nav.classList.toggle('is-scrolled', window.scrollY > 24);
  };
  sync();
  window.addEventListener('scroll', sync, { passive: true });
}

// ── Mobile glass menu drawer (`[data-menu-open]`, `[data-menu-close]`, `#mobile-drawer`) ─
function initMobileMenu() {
  const openBtn = document.querySelector('[data-menu-open], .nav-menu-toggle');
  const closeBtn = document.querySelector('[data-menu-close], .mobile-drawer-close');
  const drawer = document.getElementById('mobile-drawer');
  if (!openBtn || !drawer) return;

  let isOpen = false;
  let closeTimer = null;

  const setOpen = (next) => {
    if (next === isOpen) return;
    isOpen = next;
    clearTimeout(closeTimer);

    if (isOpen) {
      drawer.hidden = false;
      openBtn.setAttribute('aria-expanded', 'true');
      document.body.classList.add('is-menu-open');
      smoothScroll.stop();
      requestAnimationFrame(() => {
        drawer.classList.add('is-open');
        closeBtn?.focus?.({ preventScroll: true });
      });
    } else {
      drawer.classList.remove('is-open');
      openBtn.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('is-menu-open');
      smoothScroll.start();
      closeTimer = setTimeout(() => {
        if (!isOpen) drawer.hidden = true;
      }, 320);
    }
  };

  openBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(!isOpen);
  });

  closeBtn?.addEventListener('click', () => {
    setOpen(false);
    openBtn.focus();
  });

  drawer.addEventListener('click', (event) => {
    if (event.target === drawer || event.target.closest('a')) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen) {
      setOpen(false);
      openBtn.focus();
    }
  });

  window.addEventListener('resize', () => {
    if (isOpen && window.innerWidth >= 820) setOpen(false);
  });
}

// ── Copy-to-clipboard for CLI / MCP command tags (`data-copy-cmd`) ───────────
function initCommandCopy() {
  for (const el of document.querySelectorAll('[data-copy-cmd]')) {
    const handler = async () => {
      const cmd = el.getAttribute('data-copy-cmd');
      if (!cmd) return;
      const ok = await copyText(cmd);
      if (ok) {
        el.classList.add('is-copied');
        const badge = el.querySelector('.copy-feedback, [data-copy-status]');
        const prev = badge?.textContent;
        if (badge) badge.textContent = 'Copied ✓';
        showToast(`Copied ✓  ${cmd}`);
        setTimeout(() => {
          el.classList.remove('is-copied');
          if (badge && prev !== undefined) badge.textContent = prev;
        }, 1800);
      } else {
        showToast('Copy unavailable');
      }
    };

    el.addEventListener('click', handler);
    if (el.tagName !== 'BUTTON' && el.tagName !== 'A') {
      if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handler();
        }
      });
    }
  }
}

// ── One-click email/value copy (`data-copy`) ─────────────────────────────────
function initValueCopy() {
  for (const btn of document.querySelectorAll('[data-copy]')) {
    btn.addEventListener('click', async () => {
      const value = btn.getAttribute('data-copy');
      if (!value) return;
      const original = btn.textContent;
      const ok = await copyText(value);
      if (ok) {
        btn.classList.add('is-copied');
        btn.textContent = 'Copied ✓';
        showToast(`Copied ✓  ${value}`);
        setTimeout(() => {
          btn.classList.remove('is-copied');
          btn.textContent = original;
        }, 1800);
      } else {
        showToast('Copy failed');
      }
    });
  }
}

// ── Subpage filter pills (`[data-filter-target]`) ────────────────────────────
function initFilterPills() {
  for (const bar of document.querySelectorAll('[data-filter-target]')) {
    const targetSelector = bar.getAttribute('data-filter-target');
    const container = targetSelector ? document.querySelector(targetSelector) : null;
    if (!container) continue;

    const buttons = Array.from(bar.querySelectorAll('[data-filter]'));
    const items = Array.from(container.querySelectorAll('[data-category]'));

    bar.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-filter]');
      if (!btn) return;
      const value = btn.getAttribute('data-filter');

      for (const b of buttons) {
        const active = b === btn;
        b.setAttribute('aria-pressed', String(active));
        b.classList.toggle('is-active', active);
      }

      const shown = [];
      for (const item of items) {
        const cat = item.getAttribute('data-category');
        const visible = value === 'all' || cat === value;
        item.hidden = !visible;
        item.classList.toggle('is-hidden', !visible);
        if (visible) shown.push(item);
      }

      if (!reducedMotion && shown.length > 0) {
        gsap.fromTo(
          shown,
          { opacity: 0, y: 12 },
          { opacity: 1, y: 0, duration: 0.42, stagger: 0.04, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }

      ScrollTrigger.refresh();
    });
  }
}

// ── Active nav scroll spy (homepage `[data-nav-section]`) ────────────────────
function initScrollSpy() {
  const isHomePage =
    Boolean(document.getElementById('hero')) &&
    (window.location.pathname === '/' ||
      window.location.pathname.endsWith('/index.html') ||
      window.location.pathname.endsWith('/'));

  if (!isHomePage) return;

  const navLinks = Array.from(document.querySelectorAll('.site-nav a[data-nav-section]'));
  if (navLinks.length === 0) return;

  const pairs = navLinks
    .map((link) => {
      const id = link.getAttribute('data-nav-section');
      const section = id ? document.getElementById(id) : null;
      return section ? { link, section, id } : null;
    })
    .filter(Boolean);

  if (pairs.length === 0) return;

  const setActive = (activeId) => {
    for (const { link, id } of pairs) {
      const active = id === activeId;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };

  // Clear highlight when back at the top Hero section
  const hero = document.getElementById('hero');
  if (hero) {
    ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: 'bottom 42%',
      onEnter: () => setActive(null),
      onEnterBack: () => setActive(null),
    });
  }

  for (const { section, id } of pairs) {
    ScrollTrigger.create({
      trigger: section,
      start: 'top 42%',
      end: 'bottom 42%',
      onEnter: () => setActive(id),
      onEnterBack: () => setActive(id),
    });
  }
}

// ── Editorial reveal animations ──────────────────────────────────────────────
function initReveals() {
  const revealItems = Array.from(document.querySelectorAll('.reveal'));
  if (revealItems.length === 0) return;

  if (reducedMotion) {
    for (const el of revealItems) el.classList.add('is-visible');
    return;
  }

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries, obs) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-visible');
          obs.unobserve(entry.target);
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' }
    );

    for (const el of revealItems) observer.observe(el);
  } else {
    for (const el of revealItems) el.classList.add('is-visible');
  }

  // Editorial display heading subtle upward settle (non-hero sections)
  const headings = document.querySelectorAll(
    'main section:not(#hero) h2, .editorial-section h2'
  );
  for (const h of headings) {
    if (h.classList.contains('reveal')) continue;
    gsap.from(h, {
      y: 22,
      opacity: 0,
      duration: 0.85,
      ease: 'power3.out',
      clearProps: 'transform,opacity',
      scrollTrigger: {
        trigger: h,
        start: 'top 86%',
        once: true,
      },
    });
  }
}

// ── Section 1: Hero watermark tracking widen + Citadel scroll zoom ───────────
function initHeroMotion() {
  const hero = document.getElementById('hero');
  if (!hero) return;

  const watermark = hero.querySelector('.hero-watermark, .watermark-title, [data-hero-watermark]');
  const heroImg = hero.querySelector('[data-gl-scene="hero-depth"] img, .hero-citadel img');

  if (reducedMotion) return;

  if (watermark) {
    gsap.fromTo(
      watermark,
      { letterSpacing: '0.06em', opacity: 0.92 },
      {
        letterSpacing: '0.18em',
        opacity: 0.48,
        y: -26,
        ease: 'none',
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.9,
        },
      }
    );
  }

  const proxy = { zoom: 1.0 };
  gsap.to(proxy, {
    zoom: 1.11,
    ease: 'none',
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      end: 'bottom top',
      scrub: 1.0,
    },
    onUpdate: () => {
      if (heroDepth) {
        heroDepth.setZoom(proxy.zoom);
      } else if (heroImg) {
        heroImg.style.transform = `scale(${proxy.zoom.toFixed(4)})`;
      }
    },
  });
}

// ── Section 2: Sine levitation + spotlight hover dimming ─────────────────────
function initAboutSection() {
  const about = document.getElementById('about');
  if (!about) return;

  const grid = about.querySelector('.about-grid, .pillars-grid, .about-showcase, .about-columns');
  const items = grid
    ? Array.from(grid.children).filter((el) => el.nodeType === 1)
    : Array.from(about.querySelectorAll('.about-pillar, .about-col, .about-item'));

  if (items.length === 0) return;

  // Spotlight hover dimming fallback (pairs smoothly with CSS opacity transitions)
  for (const item of items) {
    item.addEventListener('pointerenter', () => {
      grid?.classList.add('has-hover');
      for (const sibling of items) {
        sibling.classList.toggle('is-dimmed', sibling !== item);
        sibling.classList.toggle('is-spotlight', sibling === item);
      }
    });
  }
  const container = grid || about;
  container.addEventListener('pointerleave', () => {
    grid?.classList.remove('has-hover');
    for (const sibling of items) {
      sibling.classList.remove('is-dimmed', 'is-spotlight');
    }
  });

  // Gentle staggered sine levitation honoring `[data-float-offset]`
  if (!reducedMotion) {
    items.forEach((item, idx) => {
      const visual = item.querySelector('.about-pillar-visual, .about-visual, .about-media, figure, img') || item;
      const phaseOffset = parseFloat(item.getAttribute('data-float-offset') || '');
      const delay = Number.isFinite(phaseOffset) ? phaseOffset * 0.25 : idx * 0.3;
      gsap.to(visual, {
        y: idx % 2 === 0 ? -8 : 8,
        duration: 3.6 + idx * 0.35,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
        delay,
      });
    });
  }
}

// ── Section 3: Hairline draw + odometer counters ─────────────────────────────
function parseMetricValue(text) {
  const trimmed = text.trim();
  const ratioMatch = trimmed.match(/^([\d,]+)(\s*\/\s*[\d,]+)$/);
  if (ratioMatch) {
    const rawNum = ratioMatch[1].replace(/,/g, '');
    return {
      target: parseInt(rawNum, 10),
      hasCommas: ratioMatch[1].includes(','),
      suffix: ratioMatch[2],
    };
  }
  const singleMatch = trimmed.match(/^([\d,]+)(.*)$/);
  if (singleMatch) {
    const rawNum = singleMatch[1].replace(/,/g, '');
    const target = parseInt(rawNum, 10);
    if (!Number.isNaN(target)) {
      return {
        target,
        hasCommas: singleMatch[1].includes(','),
        suffix: singleMatch[2] || '',
      };
    }
  }
  return null;
}

function initAnaSection() {
  const ana = document.getElementById('ana');
  if (!ana) return;

  const metricGrid = ana.querySelector('.ana-metrics, .metric-grid-editorial, .ana-stats');
  if (metricGrid && !reducedMotion) {
    ScrollTrigger.create({
      trigger: metricGrid,
      start: 'top 84%',
      once: true,
      onEnter: () => metricGrid.classList.add('is-drawn'),
    });
  } else if (metricGrid) {
    metricGrid.classList.add('is-drawn');
  }
}

// ── Global smooth odometer count-up (0 → 1 → 2 → … → target) + live API sync ─
function animateNumber(el, from, to, { hasCommas = false, suffix = '', duration = 1.5 } = {}) {
  const format = (n) => (hasCommas ? Math.round(n).toLocaleString('en-US') : String(Math.round(n)));
  const finalText = `${format(to)}${suffix}`;
  if (reducedMotion || from === to) {
    el.textContent = finalText;
    return;
  }
  const counter = { val: from };
  gsap.to(counter, {
    val: to,
    duration,
    ease: 'power3.out',
    onUpdate: () => {
      el.textContent = `${format(counter.val)}${suffix}`;
    },
    onComplete: () => {
      el.textContent = finalText;
    },
  });
}

function initGlobalCounters() {
  const counterEls = Array.from(
    document.querySelectorAll('[data-count-to], [data-count-text], [data-counter]')
  );
  if (counterEls.length === 0) return;

  const applyCounter = (el, fromZero = true) => {
    const countTo = el.getAttribute('data-count-to');
    const countText = el.getAttribute('data-count-text');

    if (countTo !== null) {
      const target = parseInt(countTo.replace(/,/g, ''), 10);
      if (Number.isNaN(target) || target <= 0) return;
      const hasCommas = target >= 1000;
      const dur = target > 1_000_000 ? 2.0 : target > 1000 ? 1.65 : 1.35;
      animateNumber(el, fromZero ? 0 : target, target, { hasCommas, duration: dur });
      return;
    }

    if (countText !== null) {
      const parsed = parseMetricValue(countText);
      if (!parsed || Number.isNaN(parsed.target)) return;
      const dur = parsed.target > 1000 ? 1.65 : 1.3;
      animateNumber(el, fromZero ? 0 : parsed.target, parsed.target, {
        hasCommas: parsed.hasCommas,
        suffix: parsed.suffix,
        duration: dur,
      });
      return;
    }

    const explicitTarget = el.getAttribute('data-counter');
    if (explicitTarget) {
      const suffix = el.getAttribute('data-counter-suffix') || '';
      const target = parseInt(explicitTarget.replace(/,/g, ''), 10);
      if (Number.isNaN(target) || target <= 0) return;
      animateNumber(el, fromZero ? 0 : target, target, {
        hasCommas: explicitTarget.includes(',') || target >= 1000,
        suffix,
        duration: target > 1000 ? 1.65 : 1.35,
      });
    }
  };

  if (reducedMotion) {
    for (const el of counterEls) applyCounter(el, false);
  } else {
    for (const el of counterEls) {
      ScrollTrigger.create({
        trigger: el,
        start: 'top 92%',
        once: true,
        onEnter: () => applyCounter(el, true),
      });
    }
  }

  // Hybrid background live sync from api.anadata.dev/v1/catalog (sessionStorage cached)
  const liveTargets = document.querySelectorAll('[data-ana-metric]');
  if (liveTargets.length > 0) {
    fetchLiveAnaMetrics().then((metrics) => {
      if (!metrics) return;
      for (const el of liveTargets) {
        const key = el.getAttribute('data-ana-metric');
        if (key === 'datasets' && metrics.datasets > 0) {
          const prev = parseInt(el.getAttribute('data-count-to') || '0', 10);
          el.setAttribute('data-count-to', String(metrics.datasets));
          if (metrics.datasets !== prev) {
            animateNumber(el, prev, metrics.datasets, { hasCommas: metrics.datasets >= 1000, duration: 1.1 });
          }
        } else if (key === 'rows' && metrics.rows > 0) {
          const prev = parseInt(el.getAttribute('data-count-to') || '0', 10);
          el.setAttribute('data-count-to', String(metrics.rows));
          if (metrics.rows !== prev) {
            animateNumber(el, prev, metrics.rows, { hasCommas: true, duration: 1.25 });
          }
        } else if (key === 'modalities' && metrics.modalities > 0) {
          const prev = parseInt(el.getAttribute('data-count-to') || '0', 10);
          el.setAttribute('data-count-to', String(metrics.modalities));
          if (metrics.modalities !== prev) {
            animateNumber(el, prev, metrics.modalities, { hasCommas: false, duration: 0.9 });
          }
        } else if (key === 'attestations' && metrics.datasets > 0) {
          const prev = parseInt(el.getAttribute('data-count-to') || '0', 10);
          el.setAttribute('data-count-to', String(metrics.datasets));
          if (metrics.datasets !== prev) {
            animateNumber(el, prev, metrics.datasets, { hasCommas: metrics.datasets >= 1000, duration: 1.1 });
          }
        }
      }
    });
  }
}

// ── Section 4: Crystal Orb interactive phase binding ─────────────────────────
function initRoadmapPhaseBinding() {
  const phaseRows = Array.from(document.querySelectorAll('[data-orb-phase]'));
  if (phaseRows.length === 0) return;

  const setActiveRow = (phase) => {
    for (const row of phaseRows) {
      const isActive = row.getAttribute('data-orb-phase') === String(phase);
      row.classList.toggle('is-active', isActive);
    }
    roadmapOrb?.setPhase(phase);
  };

  setActiveRow('1');

  for (const row of phaseRows) {
    const phase = row.getAttribute('data-orb-phase');
    if (!phase) continue;

    row.addEventListener('pointerenter', () => setActiveRow(phase));
    row.addEventListener('focus', () => setActiveRow(phase));
    row.addEventListener('click', () => setActiveRow(phase));
  }
}

// ── Section 5: Dual-figure ScrollTrigger scrub + pillars parallax ────────────
function initUpdatesStage() {
  const stageEl = document.querySelector('.dispatches-stage');
  if (!stageEl || reducedMotion) return;

  const figLeft = stageEl.querySelector('.fig-left');
  const figRight = stageEl.querySelector('.fig-right');
  const pillarsBg = stageEl.querySelector('.pillars-bg, img[src*="pillars"]');

  if (figLeft) {
    gsap.fromTo(
      figLeft,
      { x: isMobile ? -18 : -48 },
      {
        x: 0,
        ease: 'none',
        scrollTrigger: {
          trigger: stageEl,
          start: 'top 86%',
          end: 'center 48%',
          scrub: 1.2,
          onUpdate: (self) => {
            sparkField?.setGapProximity(self.progress);
          },
        },
      }
    );
  }

  if (figRight) {
    gsap.fromTo(
      figRight,
      { x: isMobile ? 18 : 48 },
      {
        x: 0,
        ease: 'none',
        scrollTrigger: {
          trigger: stageEl,
          start: 'top 86%',
          end: 'center 48%',
          scrub: 1.2,
        },
      }
    );
  }

  if (pillarsBg) {
    gsap.fromTo(
      pillarsBg,
      { y: 24 },
      {
        y: -22,
        ease: 'none',
        scrollTrigger: {
          trigger: stageEl,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
        },
      }
    );
  }
}

// ── Section 6: Engraving vertical parallax & ink-mask reveal ─────────────────
function initFooterEngraving() {
  const footer = document.querySelector('.site-footer');
  if (!footer) return;

  const engraving = footer.querySelector(
    '.footer-engraving img, .footer-engraving, img[src*="footer-engraving"]'
  );
  if (!engraving) return;

  if (reducedMotion) {
    engraving.classList.add('is-revealed');
    return;
  }

  gsap.fromTo(
    engraving,
    { y: -20, opacity: 0.72 },
    {
      y: 16,
      opacity: 1,
      ease: 'none',
      scrollTrigger: {
        trigger: footer,
        start: 'top bottom',
        end: 'bottom bottom',
        scrub: 0.8,
      },
    }
  );

  ScrollTrigger.create({
    trigger: footer,
    start: 'top 88%',
    once: true,
    onEnter: () => engraving.classList.add('is-revealed'),
  });
}

// ── About page (/about.html) GSAP choreography & 3D scene bindings ───────────
function initAboutPageFX() {
  const aboutHero = document.getElementById('about-hero');
  const visionMission = document.getElementById('vision-mission');
  const operatingModel = document.getElementById('operating-model');
  const thesis = document.getElementById('thesis');

  if (!aboutHero && !visionMission && !operatingModel && !thesis) return;

  // Section 1: About Hero watermark widen + 0.35x parallax + prism scroll zoom (1.0 -> 1.07)
  if (aboutHero && !reducedMotion) {
    const watermark = aboutHero.querySelector('.about-hero-watermark');
    const prismImg = aboutHero.querySelector('.about-prism-img');

    if (watermark) {
      gsap.fromTo(
        watermark,
        { letterSpacing: '0em', y: 0 },
        {
          letterSpacing: '0.14em',
          y: () => Math.round(aboutHero.offsetHeight * 0.35),
          ease: 'none',
          scrollTrigger: {
            trigger: aboutHero,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }

    const proxy = { zoom: 1.0 };
    gsap.to(proxy, {
      zoom: 1.07,
      ease: 'none',
      scrollTrigger: {
        trigger: aboutHero,
        start: 'top top',
        end: 'bottom top',
        scrub: 1.0,
      },
      onUpdate: () => {
        if (aboutPrism) {
          aboutPrism.setZoom(proxy.zoom);
        } else if (prismImg) {
          prismImg.style.transform = `scale(${proxy.zoom.toFixed(4)})`;
        }
      },
    });
  }

  // Section 2: Vertical hairline draw + staggered Vision / Mission reveal
  if (visionMission) {
    const divider = visionMission.querySelector('.about-vm-divider');
    const vmCols = Array.from(visionMission.querySelectorAll('.about-vm-col, .vm-col'));
    if (reducedMotion) {
      if (divider) gsap.set(divider, { scaleY: 1 });
    } else {
      if (divider) {
        gsap.fromTo(
          divider,
          { scaleY: 0, transformOrigin: 'top center' },
          {
            scaleY: 1,
            duration: 1.05,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: visionMission,
              start: 'top 78%',
              once: true,
            },
          }
        );
      }

      if (vmCols.length > 0) {
        gsap.from(vmCols, {
          y: 20,
          opacity: 0,
          duration: 0.85,
          stagger: 0.16,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: visionMission,
            start: 'top 80%',
            once: true,
          },
        });
      }
    }
  }

  // Section 3: Cross hairline draw + hover spotlight (opacity 0.48) + vault god-ray boost
  if (operatingModel) {
    const grid = operatingModel.querySelector('.about-principles-grid');
    const principles = Array.from(operatingModel.querySelectorAll('.about-principle[data-principle]'));

    if (grid) {
      if (reducedMotion) {
        grid.classList.add('is-drawn');
      } else {
        ScrollTrigger.create({
          trigger: grid,
          start: 'top 82%',
          once: true,
          onEnter: () => grid.classList.add('is-drawn'),
        });
      }
    }

    if (principles.length > 0) {
      const clearSpotlight = () => {
        grid?.classList.remove('has-hover');
        for (const p of principles) {
          p.classList.remove('is-spotlight', 'is-dimmed');
          p.style.opacity = '';
        }
        aboutVault?.setRayBoost(0);
      };

      for (const item of principles) {
        const activate = () => {
          grid?.classList.add('has-hover');
          for (const sibling of principles) {
            const isTarget = sibling === item;
            sibling.classList.toggle('is-spotlight', isTarget);
            sibling.classList.toggle('is-dimmed', !isTarget);
            sibling.style.opacity = isTarget ? '1' : '0.48';
          }
          aboutVault?.setRayBoost(1);
        };
        item.addEventListener('pointerenter', activate);
        item.addEventListener('focusin', activate);
      }

      (grid || operatingModel).addEventListener('pointerleave', clearSpotlight);
      (grid || operatingModel).addEventListener('focusout', (event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          clearSpotlight();
        }
      });
    }

    if (aboutVault && !reducedMotion) {
      ScrollTrigger.create({
        trigger: operatingModel,
        start: 'top bottom',
        end: 'bottom top',
        scrub: true,
        onUpdate: (self) => {
          aboutVault.setScrollProgress(self.progress);
        },
      });
    }
  }

  // Section 4: Sequential arrow pulse (01 -> 02 -> 03) + hover binding to 3D ring orbit
  if (thesis) {
    const thesisCols = Array.from(thesis.querySelectorAll('.thesis-col[data-thesis]'));
    const arrows = Array.from(thesis.querySelectorAll('.thesis-arrow, .thesis-step-arrow'));

    if (arrows.length > 0 && !reducedMotion) {
      gsap.to(arrows, {
        opacity: 1,
        x: 4,
        duration: 0.9,
        stagger: { each: 0.45, repeat: -1, yoyo: true },
        ease: 'sine.inOut',
      });
    }

    if (thesisCols.length > 0) {
      const container = thesisCols[0].parentElement || thesis;
      const clearThesis = () => {
        for (const col of thesisCols) {
          col.classList.remove('is-active');
        }
        aboutRing?.setThesisState(0);
      };

      for (const col of thesisCols) {
        const state = parseInt(col.getAttribute('data-thesis') || '0', 10);
        const activate = () => {
          for (const sibling of thesisCols) {
            sibling.classList.toggle('is-active', sibling === col);
          }
          aboutRing?.setThesisState(state);
        };
        col.addEventListener('pointerenter', activate);
        col.addEventListener('focusin', activate);
      }

      container.addEventListener('pointerleave', clearThesis);
      container.addEventListener('focusout', (event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          clearThesis();
        }
      });
    }

    if (aboutRing && !reducedMotion) {
      ScrollTrigger.create({
        trigger: thesis,
        start: 'top bottom',
        end: 'bottom top',
        scrub: true,
        onUpdate: (self) => {
          aboutRing.setScrollProgress(self.progress);
        },
      });
    }
  }
}

// ── Ana page (/ana.html) GSAP choreography & 3D sanctuary bindings ───────────
function initAnaPageFX() {
  const anaPageHeroEl = document.querySelector('#ana-page-hero');
  if (!anaPageHeroEl) return;

  // ScrollTrigger: watermark widens with subtle parallax while sanctuary zooms 1.0 -> 1.05
  if (!reducedMotion) {
    const watermark = anaPageHeroEl.querySelector('.ana-page-watermark');
    const sanctuaryImg = anaPageHeroEl.querySelector('.ana-sanctuary-img');

    if (watermark) {
      gsap.fromTo(
        watermark,
        { letterSpacing: '-0.04em', y: 0 },
        {
          letterSpacing: '0.08em',
          y: () => Math.round(anaPageHeroEl.offsetHeight * 0.08),
          ease: 'none',
          scrollTrigger: {
            trigger: anaPageHeroEl,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }

    const proxy = { zoom: 1.0 };
    gsap.to(proxy, {
      zoom: 1.05,
      ease: 'none',
      scrollTrigger: {
        trigger: anaPageHeroEl,
        start: 'top top',
        end: 'bottom top',
        scrub: 1.0,
      },
      onUpdate: () => {
        if (anaPageHero) {
          anaPageHero.setZoom(proxy.zoom);
        } else if (sanctuaryImg) {
          sanctuaryImg.style.transform = `scale(${proxy.zoom.toFixed(4)})`;
        }
      },
    });
  }

  // Telemetry hover / focus bindings driving 3D sanctuary & Entropy-to-Order matrix
  const telemetryEls = anaPageHeroEl.querySelectorAll('[data-ana-telemetry]');
  for (const el of telemetryEls) {
    const key = el.getAttribute('data-ana-telemetry');
    if (key === 'datasets' || key === 'modalities') {
      const firePulse = () => anaPageHero?.triggerChamberPulse();
      el.addEventListener('pointerenter', firePulse);
      el.addEventListener('focusin', firePulse);
    } else if (key === 'rows') {
      const speedUp = () => anaPageHero?.setFlowSpeed(1.5);
      const resetSpeed = () => anaPageHero?.setFlowSpeed(1.0);
      el.addEventListener('pointerenter', speedUp);
      el.addEventListener('focusin', speedUp);
      el.addEventListener('pointerleave', resetSpeed);
      el.addEventListener('focusout', (event) => {
        if (!el.contains(event.relatedTarget)) resetSpeed();
      });
    } else if (key === 'attestations') {
      const snapOn = () => anaPageHero?.setGridSnap(1.0);
      const snapOff = () => anaPageHero?.setGridSnap(0.0);
      el.addEventListener('pointerenter', snapOn);
      el.addEventListener('focusin', snapOn);
      el.addEventListener('pointerleave', snapOff);
      el.addEventListener('focusout', (event) => {
        if (!el.contains(event.relatedTarget)) snapOff();
      });
    }
  }

  // Copy command click / keyboard triggers crystal chamber radial ripple
  // (additive listener; preserves existing initCommandCopy() copy + toast behavior)
  for (const cmdEl of anaPageHeroEl.querySelectorAll('[data-copy-cmd]')) {
    cmdEl.addEventListener('click', () => {
      anaPageHero?.triggerRipple();
    });
    if (cmdEl.tagName !== 'BUTTON' && cmdEl.tagName !== 'A') {
      cmdEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          anaPageHero?.triggerRipple();
        }
      });
    }
  }
}

// ── Roadmap page (/roadmap.html) GSAP choreography & 15-island bindings ──────
function initRoadmapPageFX() {
  const roadmapMapEl = document.querySelector('#roadmap-map');
  if (!roadmapMapEl) return;

  const roadmapHeroEl = document.querySelector('#roadmap-hero');
  const islands = Array.from(roadmapMapEl.querySelectorAll('article[data-island]'));

  // Opening Hero ScrollTrigger: watermark widens (0em -> 0.14em + y parallax)
  // while the hero crystal orb scales down (1.0 -> 0.55)
  if (roadmapHeroEl && !reducedMotion) {
    const watermark = roadmapHeroEl.querySelector('.rm-hero-watermark');
    const orbFallback = roadmapHeroEl.querySelector('.rm-orb-fallback');

    if (watermark) {
      gsap.fromTo(
        watermark,
        { letterSpacing: '0em', y: 0 },
        {
          letterSpacing: '0.14em',
          y: () => Math.round(roadmapHeroEl.offsetHeight * 0.18),
          ease: 'none',
          scrollTrigger: {
            trigger: roadmapHeroEl,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }

    const orbProxy = { scale: 1.0 };
    gsap.to(orbProxy, {
      scale: 0.55,
      ease: 'none',
      scrollTrigger: {
        trigger: roadmapHeroEl,
        start: 'top top',
        end: 'bottom top',
        scrub: 0.95,
      },
      onUpdate: () => {
        if (roadmapHeroOrb) {
          roadmapHeroOrb.setScrollScale(orbProxy.scale);
        } else if (orbFallback) {
          orbFallback.style.transform = `scale(${orbProxy.scale.toFixed(4)})`;
        }
      },
    });
  }

  // Serpentine Ribbon draw ScrollTrigger (scrub: 1.0)
  if (reducedMotion) {
    roadmapScene?.setDrawProgress(1.0);
  } else {
    const ribbonTrigger = ScrollTrigger.create({
      trigger: roadmapMapEl,
      start: 'top 82%',
      end: 'bottom 68%',
      scrub: 1.0,
      onUpdate: (self) => {
        roadmapScene?.setDrawProgress(self.progress);
      },
      onRefresh: (self) => {
        roadmapScene?.setDrawProgress(self.progress);
      },
    });
    roadmapScene?.setDrawProgress(ribbonTrigger.progress);
  }

  // Island hover / focus spotlight dimming (syncs WebGL scene + subtle caption fade)
  if (islands.length > 0) {
    const clearActive = () => {
      roadmapScene?.setActiveIsland(null);
      for (const el of islands) {
        el.classList.remove('is-spotlight', 'is-dimmed');
        const meta = el.querySelector('.rm-island-meta');
        if (meta) meta.style.opacity = '';
        if (!roadmapScene) el.style.opacity = '';
      }
    };

    const setActive = (targetEl) => {
      const id = targetEl.getAttribute('data-island');
      roadmapScene?.setActiveIsland(id);
      for (const el of islands) {
        const active = el === targetEl;
        el.classList.toggle('is-spotlight', active);
        el.classList.toggle('is-dimmed', !active);
        const meta = el.querySelector('.rm-island-meta');
        if (meta) meta.style.opacity = active ? '1' : '0.50';
        if (!roadmapScene) el.style.opacity = active ? '1' : '0.50';
      }
    };

    for (const el of islands) {
      el.addEventListener('pointerenter', () => setActive(el));
      el.addEventListener('focusin', () => setActive(el));
      el.addEventListener('pointerleave', clearActive);
      el.addEventListener('focusout', (event) => {
        if (!el.contains(event.relatedTarget)) {
          clearActive();
        }
      });
    }
  }

  // Phase Jump Nav ([data-jump-island="01|06|10|13"])
  const jumpButtons = document.querySelectorAll('[data-jump-island]');
  for (const btn of jumpButtons) {
    btn.addEventListener('click', () => {
      const raw = btn.getAttribute('data-jump-island');
      if (!raw) return;
      const padded = String(raw).padStart(2, '0');
      const target = roadmapMapEl.querySelector(`article[data-island="${padded}"]`);
      if (!target) return;

      if (smoothScroll?.lenis) {
        smoothScroll.lenis.scrollTo(target, { offset: -110, duration: 1.15 });
      } else {
        target.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'center',
        });
      }
    });
  }

  // Sticky Left Progress Counter ([data-rm-current], 01 -> 15)
  const counterEl = document.querySelector('[data-rm-current]');
  if (counterEl && islands.length > 0 && 'IntersectionObserver' in window) {
    const visibleRatios = new Map();
    const updateCounter = () => {
      let bestId = null;
      let bestRatio = -1;
      for (const [id, ratio] of visibleRatios.entries()) {
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestId = id;
        }
      }
      if (bestId) {
        counterEl.textContent = String(bestId).padStart(2, '0');
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-island');
          if (!id) continue;
          if (entry.isIntersecting) {
            visibleRatios.set(id, entry.intersectionRatio);
          } else {
            visibleRatios.delete(id);
          }
        }
        updateCounter();
      },
      {
        rootMargin: '-28% 0px -36% 0px',
        threshold: [0, 0.2, 0.45, 0.7, 1.0],
      }
    );

    for (const el of islands) observer.observe(el);
  }
}

// ── Updates page (/updates.html) GSAP choreography & beacon bindings ─────────
function initUpdatesPageFX() {
  const updatesHero = document.querySelector('#updates-hero');
  const updatesLedger = document.querySelector('#updates-ledger');
  if (!updatesHero && !updatesLedger) return;

  // Hero scroll choreography: watermark widen + y parallax, spire zoom, cloud progress
  if (updatesHero && !reducedMotion) {
    const watermark = updatesHero.querySelector('.up-hero-watermark');
    const spireFallback = updatesHero.querySelector('.up-spire-fallback');

    if (watermark) {
      gsap.fromTo(
        watermark,
        { letterSpacing: '0em', y: 0 },
        {
          letterSpacing: '0.14em',
          y: () => Math.round(updatesHero.offsetHeight * 0.14),
          ease: 'none',
          scrollTrigger: {
            trigger: updatesHero,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }

    const spireProxy = { zoom: 1.0 };
    gsap.to(spireProxy, {
      zoom: 1.06,
      ease: 'none',
      scrollTrigger: {
        trigger: updatesHero,
        start: 'top top',
        end: 'bottom top',
        scrub: 1.0,
      },
      onUpdate: () => {
        if (updatesSanctuary) {
          updatesSanctuary.setZoom(spireProxy.zoom);
        } else if (spireFallback) {
          spireFallback.style.transform = `scale(${spireProxy.zoom.toFixed(4)})`;
        }
      },
    });

    ScrollTrigger.create({
      trigger: updatesHero,
      start: 'top top',
      end: 'bottom top',
      scrub: true,
      onUpdate: (self) => {
        updatesSanctuary?.setScrollProgress(self.progress);
      },
    });
  }

  // Flanking SVG arch hairline draw & botanical sprig vertical parallax
  if (updatesLedger && !reducedMotion) {
    const archPaths = Array.from(updatesLedger.querySelectorAll('.up-arch-path'));
    if (archPaths.length > 0) {
      for (const path of archPaths) {
        if (typeof path.getTotalLength !== 'function') continue;
        const length = path.getTotalLength();
        if (!Number.isFinite(length) || length <= 0) continue;
        gsap.set(path, {
          strokeDasharray: length,
          strokeDashoffset: length,
        });
      }

      ScrollTrigger.create({
        trigger: updatesLedger,
        start: 'top 82%',
        once: true,
        onEnter: () => {
          for (const path of archPaths) {
            if (typeof path.getTotalLength !== 'function') continue;
            const length = path.getTotalLength();
            if (!Number.isFinite(length) || length <= 0) continue;
            gsap.to(path, {
              strokeDashoffset: 0,
              duration: 1.25,
              ease: 'power2.out',
            });
          }
        },
      });
    }

    const botanicals = Array.from(updatesLedger.querySelectorAll('.up-botanical'));
    if (botanicals.length > 0) {
      gsap.fromTo(
        botanicals,
        { y: 22 },
        {
          y: -14,
          ease: 'none',
          scrollTrigger: {
            trigger: updatesLedger,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }
  }

  // Hybrid inline accordion, filter sync, hash deep-links & lantern boost
  const feed = document.querySelector('#updates-feed');
  const filterBar = document.querySelector('.up-filter-bar[data-filter-target="#updates-feed"]');
  const rows = feed ? Array.from(feed.querySelectorAll('.up-row')) : [];

  let refreshTimer = null;
  const scheduleScrollRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      ScrollTrigger.refresh();
    }, reducedMotion ? 20 : 440);
  };

  const hasOpenRow = () => rows.some((row) => row.classList.contains('is-open'));

  const getPanelForTrigger = (trigger, row) => {
    const panelId = trigger?.getAttribute('aria-controls');
    if (panelId) {
      const byId = document.getElementById(panelId);
      if (byId) return byId;
    }
    return row?.querySelector('.up-row-panel') || null;
  };

  const setRowOpen = (row, open) => {
    if (!row) return;
    const trigger = row.querySelector('[data-accordion-trigger]');
    const panel = getPanelForTrigger(trigger, row);
    row.classList.toggle('is-open', open);
    if (trigger) trigger.setAttribute('aria-expanded', String(open));
    if (panel) panel.setAttribute('aria-hidden', String(!open));
  };

  const syncLanternState = (boost) => {
    updatesSanctuary?.setLanternBoost(boost);
  };

  if (rows.length > 0) {
    // Keep .up-copy-link clicks isolated from accordion controls
    for (const copyBtn of feed.querySelectorAll('.up-copy-link')) {
      copyBtn.addEventListener('click', (event) => {
        event.stopPropagation();
      });
    }

    for (const row of rows) {
      const trigger = row.querySelector('[data-accordion-trigger]');
      if (trigger) {
        trigger.addEventListener('click', () => {
          const willOpen = !row.classList.contains('is-open');
          for (const sibling of rows) {
            if (sibling !== row && sibling.classList.contains('is-open')) {
              setRowOpen(sibling, false);
            }
          }
          setRowOpen(row, willOpen);
          syncLanternState(willOpen ? 0.65 : hasOpenRow() ? 0.65 : 0.0);
          scheduleScrollRefresh();
        });
      }

      const activateLantern = () => syncLanternState(1.0);
      const resetLantern = () => syncLanternState(hasOpenRow() ? 0.55 : 0.0);

      row.addEventListener('pointerenter', activateLantern);
      row.addEventListener('focusin', activateLantern);
      row.addEventListener('pointerleave', resetLantern);
      row.addEventListener('focusout', (event) => {
        if (!row.contains(event.relatedTarget)) {
          resetLantern();
        }
      });
    }
  }

  // Filter pill → WebGL category & beacon pulse sync (additive to initFilterPills)
  if (filterBar) {
    filterBar.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-filter]');
      if (!btn) return;
      const category = btn.getAttribute('data-filter') || 'all';

      updatesSanctuary?.setCategory(category);
      updatesSanctuary?.triggerBeaconPulse();

      let closedAny = false;
      for (const row of rows) {
        const rowCat = row.getAttribute('data-category');
        const hiddenByFilter =
          row.hidden ||
          row.classList.contains('is-hidden') ||
          (category !== 'all' && rowCat !== category);
        if (hiddenByFilter && row.classList.contains('is-open')) {
          setRowOpen(row, false);
          closedAny = true;
        }
      }

      if (closedAny) {
        syncLanternState(hasOpenRow() ? 0.65 : 0.0);
        scheduleScrollRefresh();
      }
    });
  }

  // Hash deep-link support (#dispatch-...) on initial load & hashchange
  const openRowFromHash = () => {
    const hash = window.location.hash;
    if (!hash || !hash.startsWith('#dispatch-') || !feed) return;
    const id = decodeURIComponent(hash.slice(1));
    const target = document.getElementById(id);
    if (!target || !target.classList.contains('up-row') || !feed.contains(target)) return;

    if ((target.hidden || target.classList.contains('is-hidden')) && filterBar) {
      const allBtn = filterBar.querySelector('[data-filter="all"]');
      allBtn?.click();
    }

    for (const sibling of rows) {
      if (sibling !== target && sibling.classList.contains('is-open')) {
        setRowOpen(sibling, false);
      }
    }
    setRowOpen(target, true);
    syncLanternState(0.65);
    scheduleScrollRefresh();

    requestAnimationFrame(() => {
      if (smoothScroll?.lenis) {
        smoothScroll.lenis.scrollTo(target, { offset: -120, duration: 0.9 });
      } else {
        target.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'center',
        });
      }
    });
  };

  if (rows.length > 0) {
    openRowFromHash();
    window.addEventListener('hashchange', openRowFromHash);
  }
}

// ── Connect page (/connect.html) GSAP choreography & archway bindings ────────
function initConnectPageFX() {
  const connectHeroEl = document.querySelector('#connect-hero');
  const connectDirectoryEl = document.querySelector('#connect-directory');
  if (!connectHeroEl && !connectDirectoryEl) return;

  // Hero scroll choreography: watermark widen + y parallax, arch zoom, cloud progress
  if (connectHeroEl && !reducedMotion) {
    const watermark = connectHeroEl.querySelector('.cn-hero-watermark');
    const archFallback = connectHeroEl.querySelector('.cn-arch-fallback');

    if (watermark) {
      gsap.fromTo(
        watermark,
        { letterSpacing: '0em', y: 0 },
        {
          letterSpacing: '0.12em',
          y: () => Math.round(connectHeroEl.offsetHeight * 0.14),
          ease: 'none',
          scrollTrigger: {
            trigger: connectHeroEl,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }

    const archProxy = { zoom: 1.0 };
    gsap.to(archProxy, {
      zoom: 1.05,
      ease: 'none',
      scrollTrigger: {
        trigger: connectHeroEl,
        start: 'top top',
        end: 'bottom top',
        scrub: 1.0,
      },
      onUpdate: () => {
        if (connectHero) {
          connectHero.setZoom(archProxy.zoom);
        } else if (archFallback) {
          archFallback.style.transform = `scale(${archProxy.zoom.toFixed(4)})`;
        }
      },
    });

    ScrollTrigger.create({
      trigger: connectHeroEl,
      start: 'top top',
      end: 'bottom top',
      scrub: true,
      onUpdate: (self) => {
        connectHero?.setScrollProgress(self.progress);
      },
    });
  }

  // Diamond hairline draw & corner engraving vertical parallax
  if (connectDirectoryEl && !reducedMotion) {
    const rowRules = Array.from(connectDirectoryEl.querySelectorAll('.cn-row-rule'));
    if (rowRules.length > 0) {
      gsap.fromTo(
        rowRules,
        { scaleX: 0, transformOrigin: 'center center' },
        {
          scaleX: 1,
          duration: 0.72,
          stagger: 0.08,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: connectDirectoryEl,
            start: 'top 84%',
            once: true,
          },
        }
      );
    }

    const dirRailLines = Array.from(connectDirectoryEl.querySelectorAll('.cn-dir-rail-line'));
    if (dirRailLines.length > 0) {
      gsap.fromTo(
        dirRailLines,
        { scaleY: 0, transformOrigin: 'top center' },
        {
          scaleY: 1,
          duration: 0.95,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: connectDirectoryEl,
            start: 'top 84%',
            once: true,
          },
        }
      );
    }

    const cornerEngravings = Array.from(connectDirectoryEl.querySelectorAll('.cn-corner-engraving'));
    if (cornerEngravings.length > 0) {
      gsap.fromTo(
        cornerEngravings,
        { y: 22 },
        {
          y: -14,
          ease: 'none',
          scrollTrigger: {
            trigger: connectDirectoryEl,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.9,
          },
        }
      );
    }
  }

  // DOM <-> WebGL row & CTA focus sync
  const bindChannelFocus = (el, channel) => {
    if (!channel) return;
    const activate = () => {
      connectHero?.setFocus(channel);
      if (channel === 'x') connectHero?.triggerPedimentSweep();
      if (channel === 'github') connectHero?.triggerStepPulse();
    };
    const reset = () => {
      connectHero?.setFocus('idle');
    };
    el.addEventListener('pointerenter', activate);
    el.addEventListener('focusin', activate);
    el.addEventListener('pointerleave', reset);
    el.addEventListener('focusout', (event) => {
      if (!el.contains(event.relatedTarget)) {
        reset();
      }
    });
  };

  for (const row of document.querySelectorAll('[data-connect-row]')) {
    bindChannelFocus(row, row.getAttribute('data-connect-row'));
  }

  for (const cta of document.querySelectorAll('[data-connect-cta]')) {
    bindChannelFocus(cta, cta.getAttribute('data-connect-cta'));
  }

  // Copy click -> doorway threshold ripple (additive to initValueCopy)
  if (connectDirectoryEl) {
    for (const copyBtn of connectDirectoryEl.querySelectorAll('.cn-copy-pill[data-copy]')) {
      copyBtn.addEventListener('click', () => {
        connectHero?.triggerRipple();
      });
    }
  }
}

// ── 404 page (/404.html) GSAP choreography & compass targeting ───────────────
function initNotFoundPageFX() {
  if (!document.querySelector('#not-found-hero')) return;

  // Subtle entrance & breathing choreography
  if (!reducedMotion) {
    const rules = Array.from(document.querySelectorAll('.nf-rule'));
    if (rules.length > 0) {
      gsap.fromTo(
        rules,
        { scaleX: 0, transformOrigin: 'center center' },
        {
          scaleX: 1,
          duration: 0.9,
          stagger: 0.12,
          ease: 'power2.out',
        }
      );
    }

    const watermark = document.querySelector('.nf-watermark');
    if (watermark) {
      gsap.fromTo(
        watermark,
        { opacity: 0.9 },
        {
          opacity: 0.68,
          duration: 4.2,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        }
      );
    }
  }

  // Compass targeting hooks for quick-links and primary CTAs
  const targetEls = document.querySelectorAll(
    '[data-nf-target], [data-cta-home], [data-cta-ana]'
  );
  for (const el of targetEls) {
    const isAnaLink =
      el.hasAttribute('data-cta-ana') || el.getAttribute('href') === '/ana.html';

    const activate = () => {
      notFoundHero?.setForcedTarget(el);
      if (isAnaLink) {
        notFoundHero?.setWarmTint(true);
      }
    };

    const reset = () => {
      notFoundHero?.setForcedTarget(null);
      notFoundHero?.setWarmTint(false);
    };

    el.addEventListener('pointerenter', activate);
    el.addEventListener('focusin', activate);
    el.addEventListener('pointerleave', reset);
    el.addEventListener('focusout', (event) => {
      if (!el.contains(event.relatedTarget)) {
        reset();
      }
    });
  }
}

// ── Boot everything cleanly ──────────────────────────────────────────────────
initNavScrollState();
initMobileMenu();
initCommandCopy();
initValueCopy();
initFilterPills();
initScrollSpy();
initReveals();
initHeroMotion();
initAboutSection();
initAnaSection();
initGlobalCounters();
initRoadmapPhaseBinding();
initUpdatesStage();
initFooterEngraving();
initAboutPageFX();
initAnaPageFX();
initRoadmapPageFX();
initUpdatesPageFX();
initConnectPageFX();
initNotFoundPageFX();

window.addEventListener('load', () => {
  ScrollTrigger.refresh();
});

window.addEventListener('pagehide', () => {
  gsap.ticker.remove(unifiedTick);
  cursor.destroy();
  smoothScroll.destroy();
  glStage?.destroy();
});

window.__crescentiaFX = {
  glStage,
  heroDepth,
  aboutOrbit,
  anaRefraction,
  roadmapOrb,
  sparkField,
  aboutPrism,
  aboutBridge,
  aboutVault,
  aboutRing,
  anaPageHero,
  roadmapHeroOrb,
  roadmapScene,
  updatesSanctuary,
  connectHero,
  notFoundHero,
  smoothScroll,
};
