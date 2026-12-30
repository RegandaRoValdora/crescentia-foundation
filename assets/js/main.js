// Feature-detect native popover support before loading fallback.
if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  import("https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js");
}

// Responsive navigation: inline when it fits, native popover when narrow.
const header = document.getElementById("site-header");
const inner = header?.querySelector(".header-inner");
const menu = document.getElementById("site-menu");

if (header && inner && menu) {
  let lastCollapsedWidth = 0;

  const updateNavLayout = () => {
    const wasWide = header.classList.contains("is-wide");
    const wasOpen = !wasWide && menu.matches(":popover-open");
    const currentWidth = header.clientWidth;

    if (!wasWide && currentWidth <= lastCollapsedWidth) return;

    header.classList.add("is-measuring", "is-wide");
    menu.removeAttribute("popover");

    const fitsInline = inner.scrollWidth <= inner.clientWidth + 1;

    if (fitsInline) {
      lastCollapsedWidth = 0;
    } else {
      header.classList.remove("is-wide");
      menu.setAttribute("popover", "auto");
      lastCollapsedWidth = currentWidth;
      if (wasOpen && typeof menu.showPopover === "function") {
        menu.showPopover();
      }
    }

    requestAnimationFrame(() => header.classList.remove("is-measuring"));
  };

  const observer = new ResizeObserver(() => updateNavLayout());
  observer.observe(header);
  observer.observe(menu);

  menu.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link || header.classList.contains("is-wide")) return;
    if (menu.matches(":popover-open") && typeof menu.hidePopover === "function") {
      menu.hidePopover();
    }
  });
}

// Gentle scroll-reveal for cards and sections.
const revealItems = document.querySelectorAll(".reveal");
if (revealItems.length > 0 && "IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries, obs) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-visible");
        obs.unobserve(entry.target);
      }
    },
    { threshold: 0.08, rootMargin: "0px 0px -40px 0px" }
  );

  for (const el of revealItems) {
    revealObserver.observe(el);
  }
} else {
  for (const el of revealItems) el.classList.add("is-visible");
}

// Generic filter controller for roadmap.html and updates.html.
for (const bar of document.querySelectorAll("[data-filter-target]")) {
  const targetSelector = bar.getAttribute("data-filter-target");
  const container = targetSelector ? document.querySelector(targetSelector) : null;
  if (!container) continue;

  const buttons = Array.from(bar.querySelectorAll("[data-filter]"));
  const items = Array.from(container.querySelectorAll("[data-category]"));

  bar.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-filter]");
    if (!btn) return;
    const value = btn.getAttribute("data-filter");

    for (const b of buttons) {
      b.setAttribute("aria-pressed", String(b === btn));
    }

    for (const item of items) {
      const cat = item.getAttribute("data-category");
      item.hidden = value !== "all" && cat !== value;
    }
  });
}

// One-click email copy on Connect page.
for (const copyBtn of document.querySelectorAll("[data-copy]")) {
  copyBtn.addEventListener("click", async () => {
    const value = copyBtn.getAttribute("data-copy");
    if (!value || !navigator.clipboard) return;
    const original = copyBtn.textContent;
    try {
      await navigator.clipboard.writeText(value);
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = original;
      }, 1800);
    } catch {
      copyBtn.textContent = "Copy failed";
      setTimeout(() => {
        copyBtn.textContent = original;
      }, 1800);
    }
  });
}
