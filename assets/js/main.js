// Feature-detect native popover support before loading fallback.
if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  import("https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js");
}

const header = document.getElementById("site-header");
const inner = header?.querySelector(".header-inner");
const menu = document.getElementById("site-menu");

if (header && inner && menu) {
  let lastCollapsedWidth = 0;

  const updateNavLayout = () => {
    const wasWide = header.classList.contains("is-wide");
    const wasOpen = !wasWide && menu.matches(":popover-open");
    const currentWidth = header.clientWidth;

    if (!wasWide && currentWidth <= lastCollapsedWidth) {
      return;
    }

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

    requestAnimationFrame(() => {
      header.classList.remove("is-measuring");
    });
  };

  const observer = new ResizeObserver(() => updateNavLayout());
  observer.observe(header);
  observer.observe(menu);

  // Close collapsed popover when clicking an anchor link.
  menu.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link || header.classList.contains("is-wide")) return;
    if (menu.matches(":popover-open") && typeof menu.hidePopover === "function") {
      menu.hidePopover();
    }
  });

  // Highlight active navigation link while scrolling.
  const navLinks = Array.from(menu.querySelectorAll('a[href^="#"]'));
  const sectionMap = new Map();
  for (const link of navLinks) {
    const target = document.querySelector(link.getAttribute("href"));
    if (target) sectionMap.set(target, link);
  }

  if (sectionMap.size > 0 && "IntersectionObserver" in window) {
    const activeObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const activeLink = sectionMap.get(entry.target);
          if (!activeLink) continue;
          for (const link of navLinks) {
            if (link === activeLink) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
          }
        }
      },
      { rootMargin: "-30% 0px -60% 0px", threshold: 0 }
    );

    for (const section of sectionMap.keys()) {
      activeObserver.observe(section);
    }
  }
}
