# Website Specification — crescentiafoundation.me

Design and content blueprint for the official **Crescentia Foundation** website, hosted on GitHub Pages at `https://crescentiafoundation.me`.

## Purpose & Role

Serve as the **primary official hub** for Crescentia Foundation where visitors, researchers, builders, and partners can:

1. Understand what Crescentia Foundation is, its philosophy (*"crescere"*), vision, mission, and three pillars (**Open Lab**, **Studio**, **Ventures**).
2. Explore initiatives under Crescentia Foundation — starting with **Ana** (*AI Data Infrastructure*, `anadata.dev`).
3. Track upcoming plans and the foundation **roadmap**.
4. Read **latest updates** and announcements.
5. Find all verified **social media channels** and contact details (X `@crescentia_ai`, GitHub, Bluesky coming soon, and future channels).

## Proposed Site Structure (Single-Page Hub First)

1. **Header / Navigation**
   - Brand lockup (geometric rose logomark + `CRESCENTIA FOUNDATION`)
   - Anchor links: `About` · `Pillars` · `Ecosystem` · `Roadmap` · `Updates` · `Connect`
2. **Hero Section**
   - Editorial imagery (`hero-citadel.jpg`) styled in Warm Ivory / Rose Petal / Crescere Navy
   - Motto: *"Scaling the Intelligence Era at Full Velocity"*
   - Short 1–2 sentence intro
   - Primary CTA (`Explore Ecosystem` / `View Roadmap`) + Secondary CTA (`Follow on X`)
3. **About — Philosophy, Vision & Mission**
   - Rooted in Latin *"crescere"* (continuous growth)
   - Dedicated **Vision** and **Mission** blocks (drafted and editable by the foundation)
   - Tone: Visionary, Precise, Human-Centric, Sophisticated
4. **Three Pillars**
   - **Crescentia Open Lab**
   - **Crescentia Studio**
   - **Crescentia Ventures**
   - Clean geometric icons + concise purpose statement per pillar
5. **Ecosystem & Initiatives**
   - Featured card for **Ana — AI Data Infrastructure** (link to `https://anadata.dev`, short verified highlights, badge indicating *Under Crescentia Foundation*)
   - Clean slot for future initiatives as they launch
6. **Roadmap & Upcoming Plans**
   - Clear status indicators: `Completed` · `In Progress` · `Upcoming`
   - Organized chronologically or by phase (see [ROADMAP.md](./ROADMAP.md))
7. **Latest Updates**
   - Structured announcement cards (date, tag, short summary, optional external link)
   - Easy to maintain directly in a single data file (JSON/JS or clean HTML)
8. **Connect & Social Media**
   - Active channels: X (`@crescentia_ai`), GitHub (`crescentiafoundation`), Website (`anadata.dev`)
   - Coming soon badge: Bluesky
   - Extensible grid so new platforms can be added cleanly
9. **Footer**
   - Compact brand mark, copyright, domain link, quick links, and disclaimer

## Design & Technical Direction

- **Visual System:** Strictly follow [BRAND_GUIDELINES.md](./BRAND_GUIDELINES.md) (60% Warm Ivory `#F9F5F0`, 30% Rose Petal `#D89D9D`, 10% Crescere Navy `#1C2331` + Blush Gold `#E2B6A6`).
- **Typography:** Modern editorial serif for display headings + `Inter` for body text.
- **Hosting Constraints:** Static files served directly by GitHub Pages from branch `main` (path `/`). Keep deployment simple and fast — zero server runtime required.
- **Responsive & Accessible:** Mobile-first layout, high-contrast text (`Crescere Navy` / `Charcoal` on `Warm Ivory`), semantic HTML, and clean SEO/Open Graph meta tags.

## Confirmed Decisions

- **Language:** English only (aligned with Brand Guidelines v1.0 & motto).
- **Contact Email:** [`crescentiafoundation@protonmail.com`](mailto:crescentiafoundation@protonmail.com).
- **Vision & Mission Copy:** Aligned with Brand Guidelines v1.0 (*"crescere"* / *"Scaling the Intelligence Era at Full Velocity"*), easily editable directly in `index.html` / `assets/js/site-data.js`.
